import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import net from "node:net";
import AdmZip from "adm-zip";
import { createApp } from "../server/app.mjs";

export const PASSWORD = "only-for-testing-1";
const freePort = () => new Promise((resolve) => { const s = net.createServer().listen(0, "127.0.0.1", () => { const { port } = s.address(); s.close(() => resolve(port)); }); });

export function client(base) {
  let cookie = "", csrf = "";
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, { method, headers: { ...(method !== "GET" ? { "Content-Type": "application/json", "X-CSRF": csrf } : {}), ...(cookie ? { Cookie: cookie } : {}), ...headers }, body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body) });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    const buffer = Buffer.from(await res.arrayBuffer());
    let data = buffer;
    try { data = JSON.parse(buffer.toString("utf8")); } catch { /* not JSON */ }
    return { status: res.status, data, headers: res.headers, setCookie: set };
  };
  const refresh = async () => { csrf = (await call("GET", "/api/state")).data.csrf; };
  return { call, refresh, get: (u, h) => call("GET", u, undefined, h), post: (u, b = {}, h) => call("POST", u, b, h) };
}

export async function start(t, env = {}, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "fileclass-test-"));
  const files = path.join(dir, "files"), port = await freePort();
  fs.mkdirSync(files);
  const service = await createApp({ dataDir: path.join(dir, "data"), port, env, ...options });
  const server = await new Promise((resolve) => { const s = service.app.listen(port, "127.0.0.1", () => resolve(s)); });
  t.after(async () => { server.closeAllConnections(); await new Promise((r) => server.close(r)); await service.close(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });
  const base = `http://127.0.0.1:${port}`, admin = client(base);
  return { ...service, dir, files, port, base, admin, client: () => client(base) };
}

export async function setup(ctx) {
  const res = await ctx.admin.post("/api/setup", { name: "Alex", password: PASSWORD, code: ctx.auth.setupCode });
  if (res.status !== 200) throw new Error(JSON.stringify(res.data));
  await ctx.admin.refresh();
}

export async function addUser(ctx, name, newRole) {
  await ctx.admin.post("/api/users", { name, password: PASSWORD, newRole });
  const user = ctx.client();
  await user.post("/api/login", { name, password: PASSWORD });
  await user.refresh();
  return user;
}

export async function scan(ctx, body = {}) {
  let { status, data } = await ctx.admin.post("/api/scans", { source: ctx.files, ...body });
  if (status !== 202) throw new Error(JSON.stringify(data));
  while (data.status === "Running") { await new Promise((r) => setTimeout(r, 60)); data = (await ctx.admin.get(`/api/scans/${data.id}`)).data; }
  return data;
}

export function office(file, { creator = "", label = "", document = "" } = {}) {
  const zip = new AdmZip(), id = "11111111-2222-3333-4444-555555555555";
  zip.addFile("docProps/core.xml", Buffer.from(`<cp:coreProperties><dc:creator>${creator}</dc:creator></cp:coreProperties>`));
  if (label) zip.addFile("docProps/custom.xml", Buffer.from(`<Properties><property fmtid="x" pid="2" name="MSIP_Label_${id}_Enabled"><vt:lpwstr>true</vt:lpwstr></property><property fmtid="x" pid="3" name="MSIP_Label_${id}_Name"><vt:lpwstr>${label}</vt:lpwstr></property></Properties>`));
  zip.addFile("word/document.xml", Buffer.from(document || "<w:document/>"));
  zip.writeZip(file);
}
