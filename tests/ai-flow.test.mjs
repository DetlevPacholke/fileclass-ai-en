import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { scan } from "./helpers.mjs";
import { mock, prepare } from "./ai-helpers.mjs";

test("Flow: rate, show separately, adopt, report", async (t) => {
  const ai = await mock(t), ctx = await prepare(t, ai);
  ctx.put("List.txt", "Salary Max Sample 4250 euros, IBAN DE02 1203 0000 0000 2020 51, max@sample.example");
  await scan(ctx);
  const run = await ctx.run();
  assert.deepEqual([run.status, run.rated, run.errors, run.tokensIn], ["Completed", 1, 0, 10]);
  const sent = JSON.stringify(ai.requests[0].body);
  assert.ok(sent.includes("4250") && sent.includes("[IBAN]") && sent.includes("[EMAIL]"));
  assert.ok(!sent.includes("2020 51") && !sent.includes("max@sample") && !sent.includes(path.basename(ctx.dir)), "Path and masked values must not be transferred");
  assert.equal(ai.requests[0].headers.authorization, undefined);
  const file = (await ctx.list())["List.txt"];
  assert.deepEqual([file.classification, file.ai_need, file.ai_level], ["Not classified", "high", "Confidential"]);
  assert.equal(Object.keys(await ctx.list("?ai=Differs")).length, 1);
  const html = (await ctx.admin.get("/api/reports/html")).data.toString();
  assert.match(html, /Differences between AI and classification/);
  assert.match(html, /Contains salary details/);
  assert.match((await ctx.admin.get("/api/reports/csv")).data.toString(), /AI assessment: protection need/);
  assert.equal((await ctx.admin.get("/api/reports/pdf")).data.subarray(0, 5).toString(), "%PDF-");
  const adopted = await ctx.admin.post(`/api/ai/files/${file.id}/adopt`);
  assert.deepEqual([adopted.data.classification, adopted.data.classification_source], ["Confidential", "Manual, AI suggestion adopted"]);
  await scan(ctx);
  assert.equal((await ctx.list())["List.txt"].classification, "Confidential");
});

test("Unchanged files are not transferred again, changed ones are", async (t) => {
  const ai = await mock(t), ctx = await prepare(t, ai);
  ctx.put("a.txt", "first content");
  await scan(ctx); await ctx.run();
  assert.equal((await ctx.run()).status, 409);
  ctx.put("a.txt", "second, longer content");
  await scan(ctx);
  const file = (await ctx.list())["a.txt"];
  assert.equal(file.ai_stale, 1);
  assert.equal((await ctx.admin.post(`/api/ai/files/${file.id}/adopt`)).status, 409);
  await ctx.run();
  assert.equal(ai.requests.length, 2);
  fs.utimesSync(path.join(ctx.files, "a.txt"), new Date(), new Date(Date.now() + 5000));
  await scan(ctx);
  assert.equal((await ctx.run()).unchanged, 1);
  assert.equal(ai.requests.length, 2);
  await ctx.run({ force: true });
  assert.equal(ai.requests.length, 3);
});

test("Nothing is transferred without approval", async (t) => {
  const ai = await mock(t), ctx = await prepare(t, ai, { consent: false });
  ctx.put("a.txt", "Content");
  await scan(ctx);
  const res = await ctx.run();
  assert.equal(res.status, 409);
  assert.match(res.data.error, /not been approved/);
  assert.equal(ai.requests.length, 0);
});
