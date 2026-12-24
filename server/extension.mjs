// FileClassAI adds an AI assessment to FileClass. The rule-based classification is not affected by it.
import { AppError } from "./auth.mjs";
import { rank } from "./classify.mjs";
import { AiError, NEEDS, createProvider } from "./ai/provider.mjs";
import { buildPrompt, createRunner, isLocal } from "./ai/runner.mjs";
import { createKeyStore } from "./ai/keystore.mjs";

export const product = { name: "FileClassAI", slug: "fileclass-ai-en", port: 8793 };
export const schema = `CREATE TABLE IF NOT EXISTS ai_results(
  file_id TEXT PRIMARY KEY REFERENCES files(id) ON DELETE CASCADE, status TEXT NOT NULL, need TEXT, level TEXT, confidence TEXT, reason TEXT, data_types TEXT, notes TEXT,
  model TEXT, content_key TEXT, file_state TEXT, tokens_in INTEGER, tokens_out INTEGER, error TEXT, analyzed_at TEXT NOT NULL);`;
export const select = `, a.status ai_status, a.need ai_need, a.level ai_level, a.confidence ai_confidence, a.reason ai_reason, a.data_types ai_data_types, a.notes ai_notes, a.model ai_model, a.error ai_error, a.analyzed_at ai_analyzed_at,
  (a.file_state<>f.modified_at||'|'||f.size) ai_stale`;
export const join = "LEFT JOIN ai_results a ON a.file_id=f.id";

const RANK_SQL = (column) => `CASE ${column} WHEN 'Public' THEN 1 WHEN 'Internal' THEN 2 WHEN 'Confidential' THEN 3 WHEN 'Strictly confidential' THEN 4 ELSE 0 END`;
const HIGHER = `(a.need<>'' AND ${RANK_SQL("a.level")}>${RANK_SQL("f.classification")})`, DIFFERENT = "(a.need<>'' AND a.level<>f.classification)";
const FILTERS = {
  "Protection need normal": "a.need='normal'", "Protection need high": "a.need='high'", "Protection need very high": "a.need='very high'", "Differs": DIFFERENT, "AI higher than classification": HIGHER,
  "With note": "(a.notes IS NOT NULL AND a.notes<>'[]')", "Not assessed": "(a.need IS NULL OR a.need='')", Error: "a.status IN ('Error','Declined')",
};
export function filters(query, where) { if (Object.hasOwn(FILTERS, query.ai)) where.push(FILTERS[query.ai]); }

const list = (value) => JSON.parse(value || "[]").join("; ");
const rated = (file) => Boolean(file.ai_need);
export const reportColumns = [
  { title: "AI assessment: protection need", value: (f) => (rated(f) ? f.ai_need : f.ai_status || "not reviewed") },
  { title: "AI assessment: level", value: (f) => f.ai_level || "" },
  { title: "AI: confidence", value: (f) => f.ai_confidence || "" },
  { title: "AI: reason", value: (f) => f.ai_reason || "" },
  { title: "AI: data types", value: (f) => list(f.ai_data_types) },
  { title: "AI: notes", value: (f) => [list(f.ai_notes), rated(f) && f.ai_stale ? "File changed since then" : "", f.ai_error].filter(Boolean).join("; ") },
  { title: "AI: model", value: (f) => f.ai_model || "" },
];
export function summary(files) {
  const done = files.filter(rated), different = done.filter((f) => f.ai_level !== f.classification);
  const needs = [...NEEDS].reverse();
  different.sort((a, b) => needs.indexOf(a.ai_need) - needs.indexOf(b.ai_need) || (rank(b.ai_level) - rank(b.classification)) - (rank(a.ai_level) - rank(a.classification)));
  return [
    { kind: "ai", title: "AI assessment of protection need", note: "Suggestion generated automatically by an AI, not a review result. It does not change the classification and may be wrong.", heads: ["Protection need according to AI", "Files"], rows: [...needs.map((n) => [n, done.filter((f) => f.ai_need === n).length]), ["not assessed", files.length - done.length]] },
    { kind: "ai", title: "Differences between AI and classification", note: "Review these files first.", heads: ["File", "Classification", "Level according to AI", "Protection need according to AI", "Confidence", "Reason given by the AI"], rows: different.map((f) => [f.name, f.classification, f.ai_level, f.ai_need, f.ai_confidence, f.ai_reason]) },
  ];
}

const DEFAULTS = { provider: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-opus-5-6", effort: "low", mask: true, allowStrict: false, maxChars: 40000, perRun: 200, parallel: 2, consent: null };
const whole = (value, min, max, name) => { const n = Number(value); if (!Number.isInteger(n) || n < min || n > max) throw new AppError(400, `${name}: whole number from ${min} to ${max}.`); return n; };

export function checkConfig(body) {
  let url;
  try { url = new URL(String(body.baseUrl || "").trim()); } catch { throw new AppError(400, "The address is invalid."); }
  if (url.username || url.password || url.search || url.hash) throw new AppError(400, "The address must not contain credentials or extra parts.");
  if (url.protocol !== "https:" && !(url.protocol === "http:" && isLocal(url.href))) throw new AppError(400, "Outside this computer only https is allowed.");
  const model = String(body.model || "").trim();
  if (!/^[\w.:/@+-]{1,120}$/.test(model)) throw new AppError(400, "Please enter a valid model name.");
  if (!["anthropic", "openai"].includes(body.provider)) throw new AppError(400, "Unknown type of provider.");
  return {
    provider: body.provider, baseUrl: url.href.replace(/\/+$/, ""), model, effort: ["low", "medium", "high"].includes(body.effort) ? body.effort : "low", mask: body.mask !== false, allowStrict: body.allowStrict === true,
    maxChars: whole(body.maxChars, 1000, 400000, "Characters per file"), perRun: whole(body.perRun, 1, 10000, "Files per run"), parallel: whole(body.parallel, 1, 8, "Parallel requests"),
  };
}

export function routes(app, { store, need, getFile, listFiles, setClassification, env }) {
  const keys = createKeyStore(store.dataDir, env);
  const origin = (config) => new URL(config.baseUrl).origin;
  function getConfig() {
    const config = { ...DEFAULTS, ...store.setting("ai", {}) };
    const local = isLocal(config.baseUrl), keySource = keys.source(origin(config));
    const missing = !keySource && !(local && config.provider === "openai") ? "The API key is still missing." : config.consent?.target !== config.baseUrl ? "The transfer of file contents has not been approved yet." : "";
    return { ...config, local, keySource, canStoreKey: keys.canStore, ready: !missing, missing };
  }
  const runner = createRunner(store, { getConfig, keys });

  app.get("/api/ai", (_req, res) => {
    res.json({
      config: getConfig(), run: runner.state(),
      stats: store.one(`SELECT COUNT(*) total, COALESCE(SUM(a.need='normal'),0) normal, COALESCE(SUM(a.need='high'),0) high, COALESCE(SUM(a.need='very high'),0) very_high, COALESCE(SUM(${DIFFERENT}),0) different, COALESCE(SUM(${HIGHER}),0) higher,
        COALESCE(SUM(a.need<>'' AND a.file_state<>f.modified_at||'|'||f.size),0) stale FROM files f ${join} WHERE f.present=1`),
    });
  });
  app.put("/api/ai/config", need("admin"), async (req, res) => {
    if (runner.state()?.status === "Running") throw new AppError(409, "Please stop the running review first.");
    const config = checkConfig(req.body), before = getConfig();
    const key = typeof req.body.key === "string" ? req.body.key.trim() : "";
    if (key && !/^[\x21-\x7e]{8,500}$/.test(key)) throw new AppError(400, "The key contains characters that are not allowed.");
    if (key) await keys.save(origin(config), key);
    else if (req.body.removeKey || origin(config) !== origin(before)) keys.remove(); // a key is never sent to another address
    config.consent = req.body.consent === true ? (before.consent?.target === config.baseUrl ? before.consent : { target: config.baseUrl, by: req.user.name, at: new Date().toISOString() }) : null;
    store.setSetting("ai", config);
    store.audit(req.user.name, "AI settings changed", `${config.baseUrl}, ${config.model}, transfer ${config.consent ? "approved" : "not approved"}, masking ${config.mask ? "on" : "off"}, Strictly confidential ${config.allowStrict ? "allowed" : "blocked"}`);
    res.json(getConfig());
  });
  app.post("/api/ai/test", need("admin"), async (req, res) => {
    const config = getConfig();
    if (!config.keySource && !config.local) throw new AppError(409, "The API key is still missing.");
    try {
      const answer = await createProvider(config, await keys.read(origin(config)))(buildPrompt("menu.txt", "Canteen menu: Monday vegetable stew, Tuesday pasta.", { partial: false }), AbortSignal.timeout(120000));
      res.json({ model: answer.model, need: answer.result.protection_need, level: answer.result.level, tokens: answer.tokensIn + answer.tokensOut });
    } catch (error) { throw error instanceof AiError ? new AppError(502, error.message) : error; }
  });
  const choose = (body) => (Array.isArray(body.ids) ? body.ids.slice(0, 1000).map((id) => getFile(String(id))) : listFiles(body.filters && typeof body.filters === "object" ? body.filters : {})).filter((f) => f.present);
  app.post("/api/ai/plan", need("admin"), (req, res) => {
    const config = getConfig(), { open, reasons } = runner.plan(choose(req.body), config, req.body.force === true);
    res.json({ open: open.length, now: Math.min(open.length, config.perRun), reasons, target: config.baseUrl, model: config.model });
  });
  app.post("/api/ai/run", need("admin"), async (req, res) => res.status(202).json(await runner.start(req.user.name, choose(req.body), req.body.force === true)));
  app.delete("/api/ai/run", need("admin"), (_req, res) => { runner.cancel(); res.json({ ok: true }); });
  app.post("/api/ai/files/:id/adopt", need("reviewer"), (req, res) => {
    const file = getFile(req.params.id);
    if (!rated(file)) throw new AppError(409, "There is no AI assessment for this file.");
    if (file.ai_stale) throw new AppError(409, "The file has changed since the AI assessment. Please review it again.");
    res.json(setClassification(file.id, file.ai_level, "Manual, AI suggestion adopted", req.user.name));
  });
  return () => runner.close();
}
