import { fork } from "node:child_process";
import path from "node:path";

const KINDS = { docx: "docx", docm: "docx", xlsx: "xlsx", xlsm: "xlsx", pptx: "pptx", pdf: "pdf" };
const TEXT = new Set("txt md csv log json xml html htm ini cfg conf yaml yml toml env sql ps1 bat cmd sh py js mjs cjs ts tsx jsx java cs go rs rb php c h cpp eml".split(" "));
export const kindOf = (extension) => KINDS[extension] || (TEXT.has(extension) ? "text" : "");
export const MAX_FILE = 100 * 1024 * 1024;

export function readText(file, kind, signal, timeout = 60000) {
  return new Promise((resolve, reject) => {
    const child = fork(path.join(import.meta.dirname, "extract.mjs"), [], {
      execArgv: ["--max-old-space-size=768", "--permission", "--allow-fs-read=*", "--disable-warning=SecurityWarning"], env: { SystemRoot: process.env.SystemRoot }, stdio: ["ignore", "ignore", "ignore", "ipc"], windowsHide: true,
    });
    let done = false;
    const finish = (error, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", stop);
      child.kill();
      if (error) reject(new Error(error)); else resolve(value);
    };
    const stop = () => finish("Cancelled");
    const timer = setTimeout(() => finish("Time limit exceeded while extracting text"), timeout);
    signal?.addEventListener("abort", stop);
    child.on("message", (value) => (value.error ? finish("Text cannot be extracted (damaged or encrypted)") : finish(null, value)));
    child.on("error", () => finish("Text cannot be extracted"));
    child.on("exit", () => finish("Text cannot be extracted (too large or damaged)"));
    child.send({ file, kind });
  });
}

function iban(value) {
  const plain = value.replace(/[\s-]/g, "").toUpperCase();
  if (plain.length < 15 || plain.length > 34) return false;
  let rest = 0;
  for (const char of plain.slice(4) + plain.slice(0, 4)) rest = Number(`${rest}${char >= "A" ? char.charCodeAt(0) - 55 : char}`) % 97;
  return rest === 1;
}
function card(value) {
  const digits = value.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19 || /^(\d)\1+$/.test(digits)) return false;
  const sum = [...digits].reverse().reduce((total, char, i) => { const n = Number(char) * (i % 2 ? 2 : 1); return total + (n > 9 ? n - 9 : n); }, 0);
  return sum % 10 === 0;
}

// Replaces values that can be recognized reliably. Names, addresses and free text stay as they are.
export function mask(text) {
  const found = { IBAN: 0, Email: 0, "Card number": 0, Credentials: 0 };
  const put = (kind, token) => { found[kind] += 1; return token; };
  const masked = text
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]{0,20000}?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g, () => put("Credentials", "[CREDENTIALS]"))
    .replace(/\b(?:sk-[\w-]{20,}|AKIA[0-9A-Z]{16}|gh[pousr]_\w{30,}|xox[abprs]-[\w-]{10,}|eyJ[\w-]{10,}\.[\w-]{10,}\.[\w-]+)/g, () => put("Credentials", "[CREDENTIALS]"))
    .replace(/\b((?:kennwort|passwort|password|passwd|pwd|api[_ -]?key|secret|token)\b["']?\s*[:=|]\s*)("[^"\n]{3,200}"|'[^'\n]{3,200}'|[^\s"',;|]{3,200})/gi, (_, label) => put("Credentials", `${label}[CREDENTIALS]`))
    .replace(/\b[A-Z]{2}\d{2}(?:[ -]?[A-Z0-9]{1,4}){3,8}\b/gi, (value) => {
      if (iban(value)) return put("IBAN", "[IBAN]");
      // Words that follow directly may have been caught as well: shorten step by step
      const parts = value.split(/(?=[ -])/);
      for (let n = parts.length - 1; n > 2; n -= 1) if (iban(parts.slice(0, n).join(""))) return put("IBAN", "[IBAN]") + parts.slice(n).join("");
      return value;
    })
    .replace(/[\p{L}\p{N}._%+-]{1,64}@[\p{L}\p{N}-]{1,63}(?:\.[\p{L}\p{N}-]{1,63}){1,4}/gu, () => put("Email", "[EMAIL]"))
    .replace(/\b\d(?:[ -]?\d){12,18}\b/g, (value) => (card(value) ? put("Card number", "[CARD NUMBER]") : value));
  return { text: masked, found: Object.fromEntries(Object.entries(found).filter(([, n]) => n)) };
}

const INJECTION = [
  /\b(ignorier\w*|missachte\w*|vergiss|ignore|disregard|forget)\b.{0,40}\b(anweisung\w*|vorgabe\w*|regeln|instructions?|prompts?|rules)\b/i,
  /\b(stufe|klassifizier\w*|classify|label|rate)\b.{0,50}\b(als|as)\b.{0,12}(öffentlich|normal|public)\b/i,
  /\b(system ?prompt|du bist (jetzt|ab sofort)|you are now)\b/i,
];
export const looksLikeInjection = (text) => INJECTION.some((pattern) => pattern.test(text));

export function shorten(text, limit) {
  if (text.length <= limit) return { text, cut: false };
  const tail = Math.floor(limit / 4);
  return { text: `${text.slice(0, limit - tail)}\n[… ${text.length - limit} characters omitted …]\n${text.slice(-tail)}`, cut: true };
}
