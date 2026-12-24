import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { scan } from "./helpers.mjs";
import { base, good, mock, prepare } from "./ai-helpers.mjs";
import { SYSTEM } from "../server/ai/provider.mjs";

const windows = process.platform === "win32";

test("Faulty answers: format, refusal, rejected key, retry", async (t) => {
  let mode = "";
  const ai = await mock(t, (_req, n) => ({ broken: { value: "not JSON" }, wrong: { value: { ...good, level: "Hidden" } }, no: { stop: "content_filter" }, long: { stop: "length" }, 401: { status: 401 }, 429: n % 2 ? { status: 429, headers: { "Retry-After": "0.01" } } : {} })[mode] || {});
  const ctx = await prepare(t, ai, { parallel: 1 });
  for (const name of ["a.txt", "b.txt"]) ctx.put(name, `Content of ${name}`);
  await scan(ctx);
  for (const [next, status, text] of [["broken", "Error", /JSON/], ["wrong", "Error", /format/], ["long", "Error", /Incomplete/], ["no", "Declined", /declined/]]) {
    mode = next;
    const run = await ctx.run();
    assert.deepEqual([run.errors, run.rated], [2, 0], next);
    const file = (await ctx.list())["a.txt"];
    assert.equal(file.ai_status, status); assert.match(file.ai_error, text); assert.equal(file.ai_need, "");
  }
  mode = "401";
  const before = ai.requests.length, stopped = await ctx.run();
  assert.equal(stopped.status, "Stopped");
  assert.equal(ai.requests.length, before + 1);
  mode = "429";
  ai.requests.length = 0;
  assert.equal((await ctx.run()).rated, 2);
});

test("A service without json_schema is still used", async (t) => {
  const ai = await mock(t, (req) => (req.body.response_format ? { status: 400 } : { value: `<think>whatever {</think>\n\`\`\`json\n${JSON.stringify(good)}\n\`\`\`` }));
  const ctx = await prepare(t, ai);
  ctx.put("a.txt", "Content");
  await scan(ctx);
  assert.equal((await ctx.run()).rated, 1);
});

test("Anthropic: call through the SDK, key encrypted and bound to the address", { skip: !windows }, async (t) => {
  const ai = await mock(t), key = "sk-ant-test-only-for-tests-0001";
  const url = ai.url.replace("/v1", "");
  const ctx = await prepare(t, ai, { provider: "anthropic", baseUrl: url, model: "claude-opus-5-6", key });
  assert.equal(ctx.config.keySource, "stored");
  assert.ok(!JSON.stringify(ctx.config).includes(key));
  for (const name of fs.readdirSync(path.join(ctx.dir, "data"))) assert.ok(!fs.readFileSync(path.join(ctx.dir, "data", name)).includes(key), name);
  ctx.put("a.txt", "Content");
  await scan(ctx);
  assert.equal((await ctx.run()).rated, 1);
  const { body, headers } = ai.requests[0];
  assert.equal(headers.authorization, `Bearer ${key}`);
  assert.equal(headers["anthropic-beta"], "server-side-fallback-2026-07-01");
  assert.deepEqual([body.fallbacks, body.output_config.effort, body.output_config.format.type, body.temperature, body.system], ["default", "low", "json_schema", undefined, SYSTEM]);
  assert.equal((await ctx.admin.post("/api/ai/test")).data.level, "Confidential");
  const other = await ctx.admin.call("PUT", "/api/ai/config", { ...base, provider: "anthropic", baseUrl: "https://other.example", consent: true });
  assert.deepEqual([other.data.keySource, other.data.ready], ["", false]);
  assert.equal((await ctx.admin.call("PUT", "/api/ai/config", { ...base, provider: "anthropic", baseUrl: url })).data.keySource, "");
});

test("A key from the environment is only valid for its address", async (t) => {
  const ai = await mock(t), ctx = await prepare(t, ai, {}, { FILECLASS_AI_KEY: "environment-123", FILECLASS_AI_URL: "https://ai.example/v1" });
  assert.equal(ctx.config.keySource, "");
  assert.equal((await ctx.admin.call("PUT", "/api/ai/config", { ...base, baseUrl: "https://ai.example/v1" })).data.keySource, "environment variable");
});
