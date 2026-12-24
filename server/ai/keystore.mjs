// The API key is stored in the data folder, encrypted with Windows DPAPI, and is bound to the provider's address.
import fs from "node:fs";
import path from "node:path";
import { AppError } from "../auth.mjs";
import { powershell } from "../windows.mjs";

const DPAPI = (method) => `Add-Type -AssemblyName System.Security;$b=[Security.Cryptography.ProtectedData]::${method}([Convert]::FromBase64String($in.data),[Text.Encoding]::UTF8.GetBytes($in.origin),[Security.Cryptography.DataProtectionScope]::CurrentUser);$out=[Convert]::ToBase64String($b);`;

export function createKeyStore(dataDir, env) {
  const file = path.join(dataDir, "ai-key.json");
  const stored = () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return null; } };
  const envOrigin = () => new URL(env.FILECLASS_AI_URL || "https://api.anthropic.com").origin;
  const canStore = process.platform === "win32";
  return {
    canStore,
    source(origin) { return env.FILECLASS_AI_KEY && envOrigin() === origin ? "environment variable" : stored()?.origin === origin ? "stored" : ""; },
    async save(origin, key) {
      if (!canStore) throw new AppError(409, "Storing a key only works on Windows. Otherwise use the environment variable FILECLASS_AI_KEY.");
      const data = await powershell(DPAPI("Protect"), { data: Buffer.from(key, "utf8").toString("base64"), origin });
      fs.writeFileSync(file, JSON.stringify({ origin, data }), { mode: 0o600 });
    },
    remove() { fs.rmSync(file, { force: true }); },
    async read(origin) {
      const from = this.source(origin);
      if (from === "environment variable") return env.FILECLASS_AI_KEY;
      if (!from) return "";
      const plain = await powershell(DPAPI("Unprotect"), { data: stored().data, origin }).catch(() => { throw new AppError(409, "The stored key cannot be read with this Windows account. Please enter it again."); });
      return Buffer.from(plain, "base64").toString("utf8");
    },
  };
}
