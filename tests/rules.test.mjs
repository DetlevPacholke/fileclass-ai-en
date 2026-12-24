import test from "node:test";
import assert from "node:assert/strict";
import { classify, riskScore } from "../server/classify.mjs";
import { broadAccess } from "../server/windows.mjs";
import { csv } from "../server/reports.mjs";

const level = (name, folders = []) => classify({ name, folders }).level;

test("File names are classified by whole words, in English and German", () => {
  const cases = {
    "Nicht-öffentlich.docx": "Internal", "nichtöffentlich.pdf": "Internal", "Öffentlicher Bericht.pdf": "Public", "oeffentlich_2026.txt": "Public",
    "Internet invoice.pdf": "Not classified", "anstrengend.txt": "Not classified", "Secretary.docx": "Not classified", "Republic.pdf": "Not classified", "Not confidential.txt": "Not classified", "Public report.pdf": "Public", "Not public.txt": "Internal",
    "Unvertraulich.txt": "Not classified", "Nicht vertraulich.txt": "Not classified", "Confidential list.xlsx": "Confidential", "Strictly-confidential_plan.docx": "Strictly confidential",
    "strictlyConfidential.docx": "Strictly confidential", "Internal note.md": "Internal", "TOP SECRET.txt": "Strictly confidential", "Minutes.docx": "Not classified", "Non-Public.txt": "Internal",
  };
  for (const [name, expected] of Object.entries(cases)) assert.equal(level(name), expected, name);
});

test("Decomposed umlauts are recognized", () => assert.equal(level("Öffentlich.txt".normalize("NFD")), "Public"));

test("File name before folder, nearer folder before distant one", () => {
  assert.equal(level("Plan.txt", ["Confidential"]), "Confidential");
  assert.equal(level("öffentlich.txt", ["Confidential"]), "Public");
  assert.equal(level("Plan.txt", ["Confidential", "Internal"]), "Internal");
});

test("The label takes precedence and can be assigned", () => {
  assert.equal(classify({ name: "öffentlich.docx", label: "Confidential" }).level, "Confidential");
  assert.equal(classify({ name: "x.docx", label: "C3" }, { labels: { C3: "Strictly confidential" } }).level, "Strictly confidential");
  assert.deepEqual(classify({ name: "intern.docx", label: "Unknown label" }), { level: "Internal", source: "Rule: file name" });
});

test("Broad permissions are recognized by their identifier", () => {
  const all = 0x1f01ff, read = 0x1200a9;
  assert.deepEqual(broadAccess([{ sid: "S-1-1-0", mask: all, allow: true }]), [{ group: "Everyone", wide: true, write: true }]);
  assert.deepEqual(broadAccess([{ sid: "S-1-5-32-545", mask: read, allow: true }]), [{ group: "Users", wide: false, write: false }]);
  assert.deepEqual(broadAccess([{ sid: "S-1-1-0", mask: all, allow: false }, { sid: "S-1-1-0", mask: all, allow: true }]), []);
  assert.deepEqual(broadAccess([{ sid: "S-1-5-18", mask: all, allow: true }]), []);
});

test("Risk rises with level and permissions", () => {
  const everyone = [{ group: "Everyone", wide: true, write: true }];
  assert.equal(riskScore("Strictly confidential", everyone), 100);
  assert.ok(riskScore("Confidential", everyone) > riskScore("Confidential"));
  assert.equal(riskScore("Public", [{ group: "Everyone", wide: true, write: false }]), riskScore("Public"));
});

test("CSV neutralizes formulas", () => {
  const text = csv([{ name: "=1+1.txt", path: "C:\\a\"b", broad: "[]", acl_state: "read", risk_score: 5 }]);
  assert.match(text, /"'=1\+1\.txt"/);
  assert.match(text, /a""b/);
});
