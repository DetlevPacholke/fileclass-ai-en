import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { office, scan, setup, start } from "./helpers.mjs";

const windows = process.platform === "win32";
const write = (ctx, name, text = "x") => { const file = path.join(ctx.files, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); return file; };
const list = async (ctx, query = "") => (await ctx.admin.get(`/api/files${query}`)).data;

test("Scan: classification, label, manual classification stays, history, missing files", async (t) => {
  const ctx = await start(t);
  await setup(ctx);
  office(path.join(ctx.files, "Letter.docx"), { creator: "M &amp; K", label: "Confidential" });
  const gone = write(ctx, "Internet invoice.pdf");
  write(ctx, "Internal/Plan.txt");
  write(ctx, "Broken.docx", "not Office");
  const first = await scan(ctx, { hashFiles: true });
  assert.deepEqual([first.status, first.files_found, first.errors], ["Completed", 4, 0]);
  const by = Object.fromEntries((await list(ctx)).files.map((f) => [f.name, f]));
  assert.deepEqual([by["Letter.docx"].author, by["Letter.docx"].classification, by["Letter.docx"].classification_source], ["M & K", "Confidential", "Sensitivity label"]);
  assert.equal(by["Internet invoice.pdf"].classification, "Not classified");
  assert.equal(by["Plan.txt"].classification_source, "Rule: folder");
  assert.equal(by["Plan.txt"].hash.length, 64);
  await ctx.admin.post(`/api/files/${by["Plan.txt"].id}/classification`, { classification: "Strictly confidential" });
  fs.rmSync(gone);
  await scan(ctx);
  const after = await list(ctx);
  assert.equal(after.total, 3);
  const plan = after.files.find((f) => f.name === "Plan.txt");
  assert.deepEqual([plan.classification, plan.hash.length], ["Strictly confidential", 64]);
  assert.equal((await list(ctx, "?missing=1")).files[0].name, "Internet invoice.pdf");
  const events = (await ctx.admin.get("/api/events")).data.events;
  assert.ok(events.some((e) => e.event_type === "Classified" && e.actor === "Alex"));
  assert.ok(events.some((e) => e.event_type === "No longer found"));
  await ctx.admin.post(`/api/files/${plan.id}/classification`, {});
  assert.equal((await list(ctx)).files.find((f) => f.name === "Plan.txt").classification, "Internal");
});

test("An incomplete scan marks nothing as missing", async (t) => {
  const ctx = await start(t);
  await setup(ctx);
  for (let i = 0; i < 5; i += 1) write(ctx, `d${i}.txt`);
  await scan(ctx);
  assert.match((await scan(ctx, { maxFiles: 2 })).message, /Limit reached/);
  assert.equal((await list(ctx)).total, 5);
});

test("Real Windows permissions raise the risk", { skip: !windows }, async (t) => {
  const ctx = await start(t);
  await setup(ctx);
  const open = write(ctx, "Confidential open.txt"), closed = write(ctx, "Confidential closed ä €.txt");
  execFileSync("icacls", [open, "/grant", "*S-1-1-0:F"], { stdio: "ignore" });
  await scan(ctx);
  const files = Object.fromEntries((await list(ctx)).files.map((f) => [f.path, f]));
  assert.ok(JSON.parse(files[open].broad).some((b) => b.group === "Everyone" && b.write));
  assert.equal(files[closed].acl_state, "read");
  assert.ok(files[closed].owner);
  assert.ok(files[open].risk_score > files[closed].risk_score);
  const acl = (await ctx.admin.get(`/api/files/${files[open].id}/acl`)).data;
  assert.ok(acl.ok && acl.entries.some((e) => e.sid === "S-1-1-0" && e.name && e.rights));
});
