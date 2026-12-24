import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import PDFDocument from "pdfkit";
import { office } from "./helpers.mjs";
import { base, good } from "./ai-helpers.mjs";
import { validate } from "../server/ai/provider.mjs";
import { mask, readText, shorten } from "../server/ai/text.mjs";
import { checkConfig } from "../server/extension.mjs";

test("Extraction: PDF, Word, Excel, PowerPoint, character sets, damaged files", async (t) => {
  const dir = fs.mkdtempSync(path.join(process.env.TEMP || "/tmp", "fc-text-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const at = (name) => path.join(dir, name);
  const zip = (name, parts) => { const z = new AdmZip(); for (const [k, v] of Object.entries(parts)) z.addFile(k, Buffer.from(v)); z.writeZip(at(name)); };
  office(at("a.docx"), { document: '<w:p><w:r><w:t>Müller &amp; Söhne</w:t></w:r></w:p><w:p><w:r><w:t>Zeile 2</w:t></w:r></w:p>' });
  zip("a.xlsx", { "xl/sharedStrings.xml": "<sst><si><t>Gehalt</t></si><si><r><t>Er</t></r><r><t>ika</t></r></si></sst>", "xl/worksheets/sheet1.xml": '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1"><v>4250</v></c></row><row r="2"><c r="A2" t="s"><v>1</v></c><c r="B2" t="inlineStr"><is><t>direkt</t></is></c></row>' });
  zip("a.pptx", { "ppt/slides/slide1.xml": "<a:p><a:r><a:t>Folie eins</a:t></a:r></a:p>", "ppt/notesSlides/notesSlide1.xml": "<a:p><a:r><a:t>Notiz</a:t></a:r></a:p>" });
  await new Promise((resolve) => { const doc = new PDFDocument(), out = fs.createWriteStream(at("a.pdf")); doc.pipe(out); doc.text("Größe im PDF"); doc.end(); out.on("finish", resolve); });
  fs.writeFileSync(at("a.txt"), Buffer.from("Größe", "latin1")); fs.writeFileSync(at("u.txt"), Buffer.from("\ufeffGröße", "utf16le")); fs.writeFileSync(at("k.docx"), "broken");
  const read = async (name, kind) => (await readText(at(name), kind)).text;
  assert.deepEqual(await Promise.all([read("a.docx", "docx"), read("a.xlsx", "xlsx"), read("a.pptx", "pptx"), read("a.pdf", "pdf"), read("a.txt", "text"), read("u.txt", "text")]),
    ["Müller & Söhne\nZeile 2", "Gehalt | 4250\nErika | direkt", "Notiz\nFolie eins", "Größe im PDF", "Größe", "Größe"]);
  await assert.rejects(read("k.docx", "docx"), /cannot be extracted/);
  await assert.rejects(readText(at("a.pdf"), "pdf", undefined, 5), /Time limit/);
});

test("Masking, shortening, checking of answers and addresses", () => {
  const { text, found } = mask("DE02120300000000202051, DE02 1203 0000 0000 2020 52, 4111-1111-1111-1111, 1234567890123456, password=hidden123 AKIAABCDEFGHIJKLMNOP");
  assert.deepEqual(found, { IBAN: 1, "Card number": 1, Credentials: 2 });
  assert.ok(text.includes("2020 52") && text.includes("1234567890123456") && !text.includes("hidden123"));
  assert.match(shorten("a".repeat(100) + "Last", 40).text, /64 characters omitted[\s\S]*Last$/);
  assert.throws(() => validate({ ...good, protection_need: "whatever" }));
  assert.throws(() => validate(null));
  assert.deepEqual(validate({ ...good, data_types: ["Made up"] }).data_types, []);
  for (const baseUrl of ["http://ai.example/v1", "http://192.0.2.5:11434/v1", "https://a:b@ai.example", "file:///c:/x", "https://ai.example/?q=1", "nonsense"]) assert.throws(() => checkConfig({ ...base, baseUrl }), undefined, baseUrl);
  assert.equal(checkConfig({ ...base, baseUrl: "http://localhost:11434/v1/" }).baseUrl, "http://localhost:11434/v1");
});
