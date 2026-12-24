import fsp from "node:fs/promises";
import { existsSync, realpathSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { createAuth, AppError, RANK } from "./auth.mjs";
import { DEFAULT_TERMS, LEVELS, NONE, classify, riskScore } from "./classify.mjs";
import { now, openStore } from "./db.mjs";
import * as extension from "./extension.mjs";
import * as reports from "./reports.mjs";
import { CATEGORIES, allowedPath, createScanner } from "./scan.mjs";
import { readAcls } from "./windows.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const like = (value) => `%${String(value).slice(0, 200).replace(/[\\%_]/g, "\\$&")}%`;

function checkRules(body) {
  const terms = {}, labels = {};
  for (const level of LEVELS) {
    const list = body?.terms?.[level];
    if (!Array.isArray(list) || list.length > 200 || list.some((t) => typeof t !== "string" || t.trim().length < 2 || t.length > 80)) throw new AppError(400, `Terms for “${level}”: at most 200, 2 to 80 characters each.`);
    terms[level] = [...new Set(list.map((t) => t.trim()))];
  }
  for (const [name, level] of Object.entries(body.labels || {})) {
    if (!name.trim() || name.length > 200 || !LEVELS.includes(level)) throw new AppError(400, "A label is not assigned to a valid level.");
    labels[name.trim()] = level;
  }
  if (Object.keys(labels).length > 200) throw new AppError(400, "At most 200 labels.");
  return { terms, labels };
}

export async function createApp({ dataDir, port, env = process.env, aclReader }) {
  const publicUrl = env.FILECLASS_PUBLIC_URL ? new URL(env.FILECLASS_PUBLIC_URL) : null;
  const roots = (env.FILECLASS_ROOTS || "").split(";").map((item) => item.trim()).filter(Boolean).map((item) => realpathSync.native(item));
  const store = openStore(dataDir);
  const auth = await createAuth(store, { secureCookie: publicUrl?.protocol === "https:" });
  const scanner = createScanner(store, roots, aclReader);
  const azure = { endpoint: env.AZURE_SEARCH_ENDPOINT, key: env.AZURE_SEARCH_KEY, index: env.AZURE_SEARCH_INDEX };
  const azureReady = Boolean(azure.endpoint?.startsWith("https://") && azure.key && azure.index);
  const app = express();
  app.disable("x-powered-by");

  const origins = new Map([`127.0.0.1:${port}`, `localhost:${port}`].map((host) => [host, `http://${host}`]));
  if (publicUrl) origins.set(publicUrl.host, publicUrl.origin);

  app.use((req, res, next) => {
    res.set({
      "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      "X-Content-Type-Options": "nosniff", "X-Frame-Options": "DENY", "Referrer-Policy": "no-referrer", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Resource-Policy": "same-origin",
    });
    // Only answer on known addresses, otherwise another website could gain access through DNS rebinding
    if (!origins.has(req.headers.host)) return res.status(421).json({ error: "Unknown address. See FILECLASS_PUBLIC_URL in the documentation." });
    if (!["GET", "HEAD"].includes(req.method) && req.headers.origin && ![...origins.values()].includes(req.headers.origin)) return res.status(403).json({ error: "Request from another origin." });
    next();
  });
  app.get("/api/health", (_req, res) => res.json({ ok: true, product: extension.product.name }));
  app.use("/api", (req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (!["GET", "HEAD"].includes(req.method) && !req.is("application/json")) return res.status(415).json({ error: "JSON is expected." });
    next();
  }, express.json({ limit: "200kb" }), (req, _res, next) => { req.body ??= {}; next(); });

  const state = (req, user = auth.current(req)) => ({
    product: extension.product, setupNeeded: !auth.hasUsers(), user: user && { name: user.name, role: user.role }, csrf: user?.csrf || "",
    levels: LEVELS, categories: CATEGORIES, roots: user?.role === "admin" ? roots : [], azure: azureReady, windows: process.platform === "win32",
  });
  app.get("/api/state", (req, res) => res.json(state(req)));
  app.post("/api/setup", async (req, res) => { await auth.setup(res, req.body); res.json({ ok: true }); });
  app.post("/api/login", async (req, res) => { await auth.login(res, req.body); res.json({ ok: true }); });

  app.use("/api", (req, _res, next) => {
    const user = auth.current(req);
    if (!user) throw new AppError(401, "Please sign in.");
    if (!["GET", "HEAD"].includes(req.method) && req.headers["x-csrf"] !== user.csrf) throw new AppError(403, "The session has expired. Please reload the page.");
    req.user = user;
    next();
  });
  const need = (role) => (req, _res, next) => { if (RANK[req.user.role] < RANK[role]) throw new AppError(403, "You do not have permission for this."); next(); };

  app.post("/api/logout", (req, res) => { auth.logout(req, res); res.json({ ok: true }); });
  app.post("/api/password", async (req, res) => { await auth.changePassword(req.user, req.body); res.json({ ok: true }); });
  app.get("/api/users", need("admin"), (_req, res) => res.json(auth.users()));
  app.post("/api/users", need("admin"), async (req, res) => { await auth.addUser(req.user, req.body); res.json(auth.users()); });
  app.patch("/api/users/:id", need("admin"), async (req, res) => { await auth.updateUser(req.user, req.params.id, req.body); res.json(auth.users()); });
  app.get("/api/audit", need("admin"), (_req, res) => res.json(store.all("SELECT * FROM audit ORDER BY id DESC LIMIT 300")));

  // Inventory
  function where(query) {
    const parts = ["f.present=1"], params = [];
    if (query.missing === "1") parts[0] = "f.present=0";
    if (query.q) { parts.push("(f.path LIKE ? ESCAPE '\\' OR f.author LIKE ? ESCAPE '\\' OR f.owner LIKE ? ESCAPE '\\' OR f.label LIKE ? ESCAPE '\\')"); params.push(...Array(4).fill(like(query.q))); }
    if (CATEGORIES.includes(query.category)) { parts.push("f.category=?"); params.push(query.category); }
    if ([...LEVELS, NONE].includes(query.classification)) { parts.push("f.classification=?"); params.push(query.classification); }
    if (query.risk === "High") parts.push("f.risk_score>=70");
    if (query.risk === "Medium") parts.push("f.risk_score BETWEEN 40 AND 69");
    if (query.risk === "Low") parts.push("f.risk_score<40");
    if (query.broad === "1") parts.push("f.broad<>'[]'");
    extension.filters(query, parts, params);
    return { sql: `FROM files f ${extension.join} WHERE ${parts.join(" AND ")}`, params };
  }
  const listFiles = (query, limit = -1, offset = 0) => {
    const { sql, params } = where(query);
    return store.all(`SELECT f.*${extension.select} ${sql} ORDER BY f.risk_score DESC, f.path LIMIT ? OFFSET ?`, ...params, limit, offset);
  };
  const getFile = (id) => {
    const file = store.one(`SELECT f.*${extension.select} FROM files f ${extension.join} WHERE f.id=?`, id);
    if (!file) throw new AppError(404, "File not in the inventory.");
    return file;
  };

  app.get("/api/dashboard", (_req, res) => {
    const cutoff = new Date(Date.now() - 90 * 86400e3).toISOString();
    res.json({
      stats: store.one(`SELECT COUNT(*) total, COALESCE(SUM(size),0) bytes, COALESCE(SUM(classification=?),0) unclassified, COALESCE(SUM(risk_score>=70),0) high,
        COALESCE(SUM(broad<>'[]'),0) broad, COALESCE(SUM(acl_state<>'read'),0) unreadable, COALESCE(SUM(label<>'' OR label_id<>''),0) labeled FROM files WHERE present=1`, NONE),
      categories: store.all("SELECT category label, COUNT(*) value FROM files WHERE present=1 GROUP BY category ORDER BY value DESC"),
      classifications: store.all("SELECT classification label, COUNT(*) value FROM files WHERE present=1 GROUP BY classification"),
      events: store.all("SELECT * FROM file_events WHERE occurred_at>=? ORDER BY id DESC LIMIT 6", cutoff),
      scans: store.all("SELECT * FROM scans ORDER BY started_at DESC LIMIT 5"),
    });
  });
  app.get("/api/files", (req, res) => {
    const { sql, params } = where(req.query);
    const page = Math.max(0, Math.trunc(Number(req.query.page)) || 0);
    res.json({ total: store.one(`SELECT COUNT(*) n ${sql}`, ...params).n, page, size: 100, files: listFiles(req.query, 100, page * 100) });
  });
  app.get("/api/files/:id", (req, res) => res.json({ file: getFile(req.params.id), events: store.all("SELECT * FROM file_events WHERE file_id=? ORDER BY id DESC LIMIT 30", req.params.id) }));
  app.get("/api/files/:id/acl", async (req, res) => {
    const [acl] = await readAcls([getFile(req.params.id).path], true).catch(() => [{ ok: false }]);
    res.json(acl);
  });
  app.get("/api/events", (req, res) => {
    const cutoff = new Date(Date.now() - 90 * 86400e3).toISOString();
    res.json({ total: store.one("SELECT COUNT(*) n FROM file_events WHERE occurred_at>=?", cutoff).n, events: store.all("SELECT * FROM file_events WHERE occurred_at>=? ORDER BY id DESC LIMIT 300", cutoff) });
  });

  function setClassification(id, level, source, actor) {
    if (!LEVELS.includes(level)) throw new AppError(400, "Unknown level.");
    const file = getFile(id);
    store.run("UPDATE files SET classification=?,classification_source=?,risk_score=? WHERE id=?", level, source, riskScore(level, JSON.parse(file.broad)), id);
    store.event(file, "Classified", "classification", file.classification, `${level} (${source})`, actor);
    return getFile(id);
  }
  app.post("/api/files/:id/classification", need("reviewer"), (req, res) => {
    if (req.body.classification) return res.json(setClassification(req.params.id, req.body.classification, "Manual", req.user.name));
    const file = getFile(req.params.id); // back to automatic classification
    store.run("UPDATE files SET classification_source='None' WHERE id=?", file.id);
    scanner.reclassify(req.user.name);
    res.json(getFile(file.id));
  });

  // Sources and scans
  app.get("/api/browse", need("admin"), async (req, res) => {
    if (!req.query.path) {
      if (roots.length) return res.json({ path: "", parent: null, folders: roots.map((p) => ({ name: p, path: p })) });
      const drives = process.platform === "win32" ? [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"].map((c) => `${c}:\\`).filter((p) => existsSync(p)) : ["/"];
      const cloud = [...new Set([env.OneDrive, env.OneDriveCommercial, env.OneDriveConsumer].filter((p) => p && existsSync(p)))];
      return res.json({ path: "", parent: null, folders: [{ name: "User folder", path: os.homedir() }, ...cloud.map((p) => ({ name: path.basename(p), path: p })), ...drives.map((p) => ({ name: p, path: p }))] });
    }
    const current = await allowedPath(req.query.path, roots);
    const entries = await fsp.readdir(current, { withFileTypes: true }).catch(() => { throw new AppError(404, "The folder cannot be read."); });
    const parent = path.dirname(current);
    res.json({
      path: current, parent: parent === current || roots.includes(current) ? "" : parent,
      folders: entries.filter((e) => e.isDirectory()).map((e) => ({ name: e.name, path: path.join(current, e.name) })).sort((a, b) => a.name.localeCompare(b.name, "en")).slice(0, 1000),
    });
  });
  app.get("/api/scans", (_req, res) => res.json(store.all("SELECT * FROM scans ORDER BY started_at DESC LIMIT 50")));
  app.post("/api/scans", need("admin"), async (req, res) => res.status(202).json(await scanner.start(req.user.name, req.body)));
  app.get("/api/scans/:id", (req, res) => { const scan = scanner.state(req.params.id); if (!scan) throw new AppError(404, "Scan not found."); res.json(scan); });
  app.delete("/api/scans/:id", need("admin"), (req, res) => { scanner.cancel(req.params.id); res.json({ ok: true }); });

  // Rules
  const rules = () => ({ terms: store.setting("terms", DEFAULT_TERMS), labels: store.setting("labels", {}) });
  app.get("/api/rules", (_req, res) => res.json(rules()));
  app.put("/api/rules", need("admin"), (req, res) => {
    const next = checkRules(req.body);
    store.setSetting("terms", next.terms);
    store.setSetting("labels", next.labels);
    store.audit(req.user.name, "Rules changed");
    res.json({ ...rules(), changed: scanner.reclassify(req.user.name) });
  });
  app.post("/api/rules/test", (req, res) => {
    const parts = String(req.body.name || "").slice(0, 500).split(/[\\/]/).filter(Boolean);
    res.json(classify({ name: parts.pop() || "", folders: parts }, rules()));
  });

  // Reports
  app.get("/api/reports/:kind", (req, res) => {
    const { kind } = req.params;
    if (!["html", "pdf", "csv"].includes(kind)) throw new AppError(404, "Unknown report.");
    const files = listFiles(req.query);
    const filter = Object.entries(req.query).filter(([, v]) => typeof v === "string" && v && v !== "All").map(([k, v]) => `${{ q: "search", category: "file type", classification: "level", risk: "Risk", broad: "broad permissions" }[k] || k} = ${v}`).join(", ").slice(0, 400) || "none";
    store.audit(req.user.name, "Report created", `${kind}, ${files.length} files`);
    res.set("Content-Disposition", `attachment; filename="${extension.product.slug}-report-${now().slice(0, 10)}.${kind}"`);
    const info = { filter, actor: req.user.name };
    if (kind === "pdf") return reports.pdf(files, info, res.type("application/pdf"));
    res.type(kind === "csv" ? "text/csv; charset=utf-8" : "html").send(kind === "csv" ? reports.csv(files) : reports.html(files, info));
  });

  app.post("/api/cloud-search/sync", need("admin"), async (req, res) => {
    if (!azureReady) throw new AppError(409, "Azure AI Search is not set up.");
    const files = store.all("SELECT * FROM files WHERE present=1");
    for (let i = 0; i < files.length; i += 1000) {
      const value = files.slice(i, i + 1000).map((f) => ({ "@search.action": "mergeOrUpload", id: f.id, name: f.name, path: f.path, category: f.category, classification: f.classification, author: f.author || "", riskScore: f.risk_score, modifiedAt: f.modified_at }));
      const answer = await fetch(`${azure.endpoint.replace(/\/$/, "")}/indexes/${encodeURIComponent(azure.index)}/docs/index?api-version=2024-07-01`, {
        method: "POST", headers: { "Content-Type": "application/json", "api-key": azure.key }, body: JSON.stringify({ value }), signal: AbortSignal.timeout(60000), redirect: "error",
      }).catch(() => null);
      if (!answer?.ok || answer.status === 207) throw new AppError(502, `Azure AI Search did not fully accept part ${i / 1000 + 1}.`);
    }
    store.audit(req.user.name, "Azure AI Search synchronized", `${files.length} files`);
    res.json({ synced: files.length });
  });

  const stopExtension = extension.routes(app, { store, scanner, need, getFile, listFiles, setClassification, env });

  app.use("/api", () => { throw new AppError(404, "Unknown function."); });
  app.use(express.static(path.join(here, "..", "dist"), { index: "index.html" }));
  app.use((error, _req, res, _next) => {
    const status = error.status >= 400 && error.status < 600 ? error.status : 500;
    if (status === 500) console.error("Internal error:", error);
    if (res.headersSent) return res.end();
    res.status(status).json({ error: error instanceof AppError ? error.message : status === 500 ? "Internal error. See the console window for details." : "The request is invalid." });
  });

  return { app, store, auth, scanner, async close() { await stopExtension?.(); await scanner.close(); store.close(); } };
}
