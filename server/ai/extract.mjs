// Runs as a separate process per file: no write access, limited memory and a time limit.
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";

const MAX_TEXT_FILE = 8 * 1024 * 1024, MAX_PART = 60 * 1024 * 1024, MAX_COLLECT = 4_000_000, MAX_PAGES = 400;
const decode = (s) => s.replace(/&(?:#(\d+)|#x([0-9a-f]+)|(lt|gt|quot|apos|amp));/gi, (_, d, h, n) => (n ? { lt: "<", gt: ">", quot: '"', apos: "'", amp: "&" }[n.toLowerCase()] : String.fromCodePoint(Math.min(Number(d ?? `0x${h}`), 0x10ffff))));

class Sammler {
  parts = []; size = 0; full = false;
  add(text) {
    if (this.full || !text) return;
    this.parts.push(text); this.size += text.length;
    if (this.size > MAX_COLLECT) this.full = true;
  }
  get text() { return this.parts.join("\n"); }
}

function office(file, kind) {
  const zip = new AdmZip(file), out = new Sammler();
  let skipped = false;
  const names = zip.getEntries().map((e) => e.entryName).sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
  const read = (name) => {
    const entry = zip.getEntry(name);
    if (!entry) return "";
    if (entry.header.size > MAX_PART) { skipped = true; return ""; }
    return entry.getData().toString("utf8");
  };
  const paragraphs = (xml, ns) => decode(xml.replace(new RegExp(`<${ns}:(?:tab|br|cr)\\b[^>]*>`, "g"), " ").replace(new RegExp(`</${ns}:p>`, "g"), "\n").replace(/<[^>]*>/g, "")).replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  if (kind === "docx") for (const name of ["word/document.xml", ...names.filter((n) => /^word\/(header\d*|footer\d*|comments|footnotes|endnotes)\.xml$/.test(n))]) out.add(paragraphs(read(name).replace(/<w:(?:instrText|delText)\b[^>]*>[^<]*/g, ""), "w"));
  if (kind === "pptx") for (const name of names.filter((n) => /^ppt\/(slides|notesSlides)\/[^/]+\.xml$/.test(n))) out.add(paragraphs(read(name), "a"));
  if (kind === "xlsx") {
    const texts = (xml) => [...xml.matchAll(/<t\b[^>]*>([^<]*)<\/t>/g)].map((m) => decode(m[1])).join("");
    const shared = read("xl/sharedStrings.xml").split("<si>").slice(1).map(texts);
    for (const name of names.filter((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n))) {
      for (const row of read(name).split(/<row\b/).slice(1)) {
        const cells = row.split(/<c\b/).slice(1).map((cell) => {
          const value = cell.match(/<v>([^<]*)<\/v>/)?.[1];
          return /^[^>]*\bt="s"/.test(cell) ? shared[Number(value)] ?? "" : value !== undefined ? decode(value) : texts(cell);
        }).filter(Boolean);
        if (cells.length) out.add(cells.join(" | "));
        if (out.full) break;
      }
    }
    for (const name of names.filter((n) => /^xl\/comments[^/]*\.xml$/.test(n))) out.add(texts(read(name)));
  }
  return { text: out.text, incomplete: out.full || skipped };
}

async function pdf(file) {
  const { getDocument, VerbosityLevel } = await import("pdfjs-dist/legacy/build/pdf.mjs");
  const base = path.join(import.meta.dirname, "..", "..", "node_modules", "pdfjs-dist");
  const doc = await getDocument({
    data: new Uint8Array(fs.readFileSync(file)), verbosity: VerbosityLevel.ERRORS, isEvalSupported: false, disableFontFace: true, useSystemFonts: false,
    cMapUrl: `${path.join(base, "cmaps").replaceAll("\\", "/")}/`, cMapPacked: true, standardFontDataUrl: `${path.join(base, "standard_fonts").replaceAll("\\", "/")}/`,
  }).promise;
  const out = new Sammler();
  let empty = 0;
  const pages = Math.min(doc.numPages, MAX_PAGES);
  for (let i = 1; i <= pages && !out.full; i += 1) {
    const page = await doc.getPage(i);
    const text = (await page.getTextContent()).items.map((item) => (item.str ?? "") + (item.hasEOL ? "\n" : "")).join("");
    if (text.trim()) out.add(text); else empty += 1;
    page.cleanup();
  }
  return { text: out.text, incomplete: out.full || doc.numPages > MAX_PAGES || empty > 0 };
}

function plain(file) {
  const size = fs.statSync(file).size, buffer = Buffer.alloc(Math.min(size, MAX_TEXT_FILE));
  const handle = fs.openSync(file, "r");
  fs.readSync(handle, buffer, 0, buffer.length, 0);
  fs.closeSync(handle);
  const incomplete = size > buffer.length;
  if (buffer[0] === 0xff && buffer[1] === 0xfe) return { text: new TextDecoder("utf-16le").decode(buffer), incomplete };
  if (buffer[0] === 0xfe && buffer[1] === 0xff) return { text: new TextDecoder("utf-16be").decode(buffer), incomplete };
  if (buffer.subarray(0, 8192).includes(0)) return { text: "", incomplete };
  try { return { text: new TextDecoder("utf-8", { fatal: !incomplete }).decode(buffer), incomplete }; } catch { return { text: new TextDecoder("windows-1252").decode(buffer), incomplete }; }
}

process.once("message", async ({ file, kind }) => {
  let result;
  try { result = await (kind === "pdf" ? pdf(file) : kind === "text" ? plain(file) : office(file, kind)); } catch { result = { error: true }; }
  process.send(result, () => process.exit(0));
});
