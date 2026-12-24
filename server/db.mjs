import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import * as extension from "./extension.mjs";

export const now = () => new Date().toISOString();

export function openStore(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, "inventory.db"));
  db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;");
  db.exec(`
    CREATE TABLE IF NOT EXISTS scans(
      id TEXT PRIMARY KEY, source TEXT NOT NULL, status TEXT NOT NULL, started_at TEXT NOT NULL, finished_at TEXT,
      files_found INTEGER DEFAULT 0, errors INTEGER DEFAULT 0, message TEXT, actor TEXT);
    CREATE TABLE IF NOT EXISTS files(
      id TEXT PRIMARY KEY, path TEXT NOT NULL UNIQUE, name TEXT NOT NULL, extension TEXT, category TEXT, size INTEGER NOT NULL,
      modified_at TEXT, created_at TEXT, discovered_at TEXT NOT NULL, last_seen_at TEXT NOT NULL, scan_id TEXT, present INTEGER NOT NULL DEFAULT 1,
      author TEXT, owner TEXT, broad TEXT NOT NULL DEFAULT '[]', acl_state TEXT NOT NULL DEFAULT 'pending', label TEXT, label_id TEXT,
      classification TEXT NOT NULL, classification_source TEXT NOT NULL, risk_score INTEGER NOT NULL DEFAULT 0, hash TEXT);
    CREATE INDEX IF NOT EXISTS files_class ON files(present, classification);
    CREATE INDEX IF NOT EXISTS files_risk ON files(present, risk_score);
    CREATE TABLE IF NOT EXISTS file_events(
      id INTEGER PRIMARY KEY AUTOINCREMENT, file_id TEXT NOT NULL, path TEXT NOT NULL, event_type TEXT NOT NULL,
      field_name TEXT, old_value TEXT, new_value TEXT, actor TEXT, occurred_at TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS events_time ON file_events(occurred_at);
    CREATE TABLE IF NOT EXISTS audit(id INTEGER PRIMARY KEY AUTOINCREMENT, occurred_at TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT);
    CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE COLLATE NOCASE, password TEXT NOT NULL, role TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
    CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, csrf TEXT NOT NULL, expires INTEGER NOT NULL);
  `);
  if (extension.schema) db.exec(extension.schema);
  db.prepare("UPDATE scans SET status='Cancelled', finished_at=?, message='Service was stopped' WHERE status='Running'").run(now());

  return {
    db, dataDir,
    one: (sql, ...p) => db.prepare(sql).get(...p),
    all: (sql, ...p) => db.prepare(sql).all(...p),
    run: (sql, ...p) => db.prepare(sql).run(...p),
    setting(key, fallback) {
      const row = db.prepare("SELECT value FROM settings WHERE key=?").get(key);
      return row ? JSON.parse(row.value) : fallback;
    },
    setSetting(key, value) {
      db.prepare("INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(key, JSON.stringify(value));
    },
    audit(actor, action, detail = "") {
      db.prepare("INSERT INTO audit(occurred_at,actor,action,detail) VALUES(?,?,?,?)").run(now(), actor, action, detail);
    },
    event(file, type, field, before, after, actor) {
      db.prepare("INSERT INTO file_events(file_id,path,event_type,field_name,old_value,new_value,actor,occurred_at) VALUES(?,?,?,?,?,?,?,?)")
        .run(file.id, file.path, type, field ?? null, before ?? null, after ?? null, actor, now());
    },
    transaction(work) {
      db.exec("BEGIN IMMEDIATE");
      try { const result = work(); db.exec("COMMIT"); return result; } catch (error) { db.exec("ROLLBACK"); throw error; }
    },
    close: () => db.close(),
  };
}
