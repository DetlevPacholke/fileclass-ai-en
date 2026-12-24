// Creates a small, entirely made-up set of files for trying things out.
// Usage: npm run sample -- C:\path\to\new\folder
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";

const target = process.argv[2];
if (!target) { console.error("Please specify a new folder."); process.exit(1); }
const root = path.resolve(target);
if (fs.existsSync(root)) { console.error("The folder already exists."); process.exit(1); }

const xml = (text) => text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
function docx(file, author, paragraphs, label = "") {
  const zip = new AdmZip(), id = "11111111-2222-3333-4444-555555555555";
  zip.addFile("[Content_Types].xml", Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/></Types>'));
  zip.addFile("_rels/.rels", Buffer.from('<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="r2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="r3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/></Relationships>'));
  zip.addFile("docProps/core.xml", Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>${xml(author)}</dc:creator></cp:coreProperties>`));
  const prop = (pid, name, value) => `<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="${pid}" name="${name}"><vt:lpwstr>${value}</vt:lpwstr></property>`;
  zip.addFile("docProps/custom.xml", Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">${label ? prop(2, `MSIP_Label_${id}_Enabled`, "true") + prop(3, `MSIP_Label_${id}_Name`, xml(label)) : ""}</Properties>`));
  zip.addFile("word/document.xml", Buffer.from(`<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((p) => `<w:p><w:r><w:t xml:space="preserve">${xml(p)}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`));
  fs.mkdirSync(path.dirname(file), { recursive: true });
  zip.writeZip(file);
}
const put = (name, text) => { const file = path.join(root, name); fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text); };
const doc = (name, ...rest) => docx(path.join(root, name), ...rest);

doc("HR/Salary list 2026.docx", "Erica Example", ["Salary list January 2026", "Max Sample, employee no. 1001, base salary 4,250 euros, IBAN DE02 1203 0000 0000 2020 51", "Petra Placeholder, employee no. 1002, base salary 4,900 euros"]);
doc("HR/Confidential appraisal.docx", "Erica Example", ["Appraisal of Max Sample", "The agreed targets were met. A meeting about longer periods of sick leave is planned."]);
doc("Management/Strategy 2027.docx", "Paul Example", ["Planned acquisition of Example Ltd", "The price range and the state of negotiations must be kept secret until signing."], "Strictly confidential");
doc("Marketing/Public press release.docx", "Mia Sample", ["New product presented", "Sample Inc. is showing its new coffee machine at the trade fair."]);
doc("IT/Non-public notes.docx", "Ole Placeholder", ["Notes for staff", "Maintenance takes place on the first Monday of each month."]);
put("IT/Network plan internal.txt", "Network plan, north site\nServer srv-01 in network 192.0.2.0/24, administration only through the maintenance network.\n");
put("IT/Access test system.txt", "Test system\nUser: demo\nPassword: example-password-123\n");
put("Sales/Internet invoice.csv", "Number,Amount\n4711,39.90\n4712,39.90\n");
put("Sales/Customer list.csv", "Name,Email,Revenue\nSample Inc.,purchasing@sample.example,120000\nPlaceholder Ltd,info@placeholder.example,80000\n");
put("General/Canteen.md", "# Menu\n\nMonday: vegetable stew\nTuesday: pasta\n");
put("General/Team meeting minutes.txt", "Attendees: Mia, Ole, Paul\nTopic: room planning for spring\n");
console.log(`Sample files created: ${root}`);
