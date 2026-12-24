import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { setup, start } from "./helpers.mjs";

export const good = { protection_need: "high", level: "Confidential", reason: "Contains salary details.", data_types: ["Employee data"], confidence: "high", instructions_in_document: false };

// Simulated AI service: remembers requests, answers as told
export async function mock(t, answer = () => ({})) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    const request = { url: req.url, headers: req.headers, body: JSON.parse(body) };
    requests.push(request);
    const reply = { status: 200, value: good, ...(await answer(request, requests.length)) };
    const text = typeof reply.value === "string" ? reply.value : JSON.stringify(reply.value);
    const data = req.url.includes("/chat/completions")
      ? { model: "test-model", choices: [{ finish_reason: reply.stop || "stop", message: { role: "assistant", content: text } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }
      : { id: "msg_1", type: "message", role: "assistant", model: request.body.model, content: [{ type: "text", text }], stop_reason: reply.stop || "end_turn", stop_sequence: null, usage: { input_tokens: 10, output_tokens: 5 } };
    res.writeHead(reply.status, { "Content-Type": "application/json", ...reply.headers });
    res.end(JSON.stringify(reply.status === 200 ? data : { type: "error", error: { type: "x", message: "Error" } }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { requests, url: `http://127.0.0.1:${server.address().port}/v1` };
}

export const base = { provider: "openai", model: "test-model", effort: "low", mask: true, allowStrict: false, maxChars: 40000, perRun: 200, parallel: 2, consent: true };
export async function prepare(t, ai, config = {}, env = {}) {
  const ctx = await start(t, env, { aclReader: async (paths) => paths.map(() => ({ ok: true, owner: "Test", entries: [] })) });
  await setup(ctx);
  const res = await ctx.admin.call("PUT", "/api/ai/config", { ...base, baseUrl: ai.url, ...config });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  ctx.config = res.data;
  ctx.put = (name, text) => fs.writeFileSync(path.join(ctx.files, name), text);
  ctx.run = async (body = {}) => {
    const res = await ctx.admin.post("/api/ai/run", body);
    if (res.status !== 202) return res;
    let run = res.data;
    while (run.status === "Running") { await new Promise((r) => setTimeout(r, 40)); run = (await ctx.admin.get("/api/ai")).data.run; }
    return run;
  };
  ctx.list = async (query = "") => Object.fromEntries((await ctx.admin.get(`/api/files${query}`)).data.files.map((f) => [f.name, f]));
  return ctx;
}
