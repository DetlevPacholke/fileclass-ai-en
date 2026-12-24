import crypto from "node:crypto";
import fs from "node:fs";
import { AppError } from "../auth.mjs";
import { now } from "../db.mjs";
import { AiError, PROMPT_VERSION, createProvider } from "./provider.mjs";
import { MAX_FILE, kindOf, looksLikeInjection, mask, readText, shorten } from "./text.mjs";

export const isLocal = (url) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname);
export const fileState = (file) => `${file.modified_at}|${file.size}`;

export function buildPrompt(name, text, { partial }) {
  const mark = crypto.randomBytes(12).toString("hex");
  return `File name: ${JSON.stringify(name)}\n${partial ? "Note: Only part of the content is available.\n" : ""}The document content is between the two lines with the marker ${mark}.\n\n=== BEGIN ${mark} ===\n${text}\n=== END ${mark} ===\n\nAssess the protection need.`;
}

export function createRunner(store, { getConfig, keys }) {
  let active = null, finished = Promise.resolve(), last = store.setting("ai-run", null);

  // Explains why a file is not sent to the AI. Empty means: may be reviewed.
  function blocked(file, config) {
    if (!kindOf(file.extension)) return "File type not supported";
    if (file.size > MAX_FILE) return "File too large";
    if (file.classification === "Strictly confidential" && !config.allowStrict && !isLocal(config.baseUrl)) return "Strictly confidential, transfer blocked";
    return "";
  }

  function save(file, fields, actor) {
    const old = store.one("SELECT need,level FROM ai_results WHERE file_id=?", file.id);
    const row = { need: "", level: "", confidence: "", reason: "", data_types: "[]", notes: "[]", model: "", content_key: "", tokens_in: 0, tokens_out: 0, error: "", ...fields };
    store.run(`INSERT INTO ai_results(file_id,status,need,level,confidence,reason,data_types,notes,model,content_key,file_state,tokens_in,tokens_out,error,analyzed_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(file_id) DO UPDATE SET status=excluded.status,need=excluded.need,level=excluded.level,confidence=excluded.confidence,reason=excluded.reason,data_types=excluded.data_types,notes=excluded.notes,model=excluded.model,
        content_key=excluded.content_key,file_state=excluded.file_state,tokens_in=excluded.tokens_in,tokens_out=excluded.tokens_out,error=excluded.error,analyzed_at=excluded.analyzed_at`,
      file.id, row.status, row.need, row.level, row.confidence, row.reason, row.data_types, row.notes, row.model, row.content_key, fileState(file), row.tokens_in, row.tokens_out, row.error, now());
    if (row.need && (old?.need !== row.need || old?.level !== row.level)) store.event(file, "AI assessment", "ai", old?.need ? `${old.need}, ${old.level}` : "", `${row.need}, ${row.level}`, `AI (${actor})`);
  }

  async function analyse(file, state, config, ask, actor) {
    const { signal } = state.abort;
    const stat = fs.statSync(file.path);
    file = { ...file, size: stat.size, modified_at: stat.mtime.toISOString() };
    const reason = blocked(file, config);
    if (reason) { state.skipped += 1; return; }
    const { text, incomplete } = await readText(file.path, kindOf(file.extension), signal);
    if (text.replace(/\s/g, "").length < 3) { save(file, { status: "No text" }, actor); state.empty += 1; return; }
    const { text: safe, found } = config.mask ? mask(text) : { text, found: mask(text).found };
    const { text: part, cut } = shorten(safe, config.maxChars);
    const partial = incomplete || cut;
    const name = config.mask ? mask(file.name).text : file.name;
    const contentKey = crypto.createHash("sha256").update(JSON.stringify([PROMPT_VERSION, config.provider, config.baseUrl, config.model, config.effort, partial, name, part])).digest("hex");
    const old = store.one("SELECT content_key FROM ai_results WHERE file_id=? AND status='Rated'", file.id);
    if (!state.force && old?.content_key === contentKey) {
      store.run("UPDATE ai_results SET file_state=? WHERE file_id=?", fileState(file), file.id);
      state.unchanged += 1;
      return;
    }
    const { result, model, tokensIn, tokensOut } = await ask(buildPrompt(name, part, { partial }), signal);
    const notes = [];
    if (partial) notes.push("Only part of the content was rated");
    if (Object.keys(found).length) notes.push(`Detected in the text: ${Object.entries(found).map(([k, n]) => `${n}× ${k}`).join(", ")}${config.mask ? " (replaced before the transfer)" : ""}`);
    if (result.instructions_in_document || looksLikeInjection(text)) notes.push("The document may contain instructions to an AI. Please check it yourself");
    if (result.level === "Public" && Object.keys(found).some((k) => k !== "Email")) notes.push("Contradiction: rated as public but contains recognized sensitive data");
    save(file, {
      status: "Rated", need: result.protection_need, level: result.level, confidence: result.confidence, reason: mask(result.reason).text, data_types: JSON.stringify(result.data_types),
      notes: JSON.stringify(notes), model, content_key: contentKey, tokens_in: tokensIn, tokens_out: tokensOut,
    }, actor);
    state.rated += 1; state.tokensIn += tokensIn; state.tokensOut += tokensOut;
  }

  async function work(files, state, config, key, actor) {
    const ask = createProvider(config, key);
    let next = 0, failures = 0;
    const lane = async () => {
      while (next < files.length && !state.abort.signal.aborted) {
        const file = files[next];
        next += 1;
        try { await analyse(file, state, config, ask, actor); failures = 0; } catch (error) {
          if (state.abort.signal.aborted) return;
          const known = error instanceof AiError;
          const text = known ? error.message : error.code ? "File not readable" : error.message;
          state.errors += 1;
          // An earlier rating is kept if the connection fails
          if (!store.one("SELECT 1 FROM ai_results WHERE file_id=? AND status='Rated'", file.id)) save(file, { status: known ? error.status : "Error", error: text }, actor);
          state.lastError = text;
          if (known) failures += 1;
          if (error.fatal || failures >= 5) { state.stopped = true; state.abort.abort(); return; }
        } finally { state.done += 1; }
      }
    };
    await Promise.all(Array.from({ length: config.parallel }, lane));
    state.status = state.stopped ? "Stopped" : state.abort.signal.aborted ? "Cancelled" : "Completed";
    state.finishedAt = now();
    last = publicState(state);
    store.setSetting("ai-run", last);
    store.audit(actor, "AI review finished", `${state.status}: ${state.rated} rated, ${state.unchanged} unchanged, ${state.errors} errors`);
    active = null;
  }

  const publicState = ({ abort, force, stopped, ...rest }) => rest;

  function plan(files, config, force) {
    const reasons = {}, open = [];
    for (const file of files) {
      const reason = blocked(file, config) || (!force && file.ai_status === "Rated" && !file.ai_stale ? "Already rated" : "");
      if (reason) reasons[reason] = (reasons[reason] || 0) + 1; else open.push(file);
    }
    return { open, reasons };
  }

  return {
    plan,
    state: () => (active ? publicState(active) : last),
    async start(actor, files, force) {
      if (active) throw new AppError(409, "An AI review is already running.");
      const config = getConfig();
      if (!config.ready) throw new AppError(409, config.missing);
      const { open } = plan(files, config, force);
      if (!open.length) throw new AppError(409, "There is nothing to review in this selection.");
      const chosen = open.slice(0, config.perRun);
      const state = active = { id: crypto.randomUUID(), status: "Running", total: chosen.length, left: open.length - chosen.length, done: 0, rated: 0, unchanged: 0, skipped: 0, empty: 0, errors: 0, tokensIn: 0, tokensOut: 0, lastError: "", target: config.baseUrl, model: config.model, startedAt: now(), force, abort: new AbortController() };
      let key;
      try { key = await keys.read(new URL(config.baseUrl).origin); } catch (error) { active = null; throw error; }
      store.audit(actor, "AI review started", `${chosen.length} files to ${config.baseUrl} (${config.model})`);
      finished = work(chosen, state, config, key, actor).catch((error) => { console.error("AI review:", error); active = null; });
      return publicState(state);
    },
    cancel() { active?.abort.abort(); },
    async close() { active?.abort.abort(); await finished; },
  };
}
