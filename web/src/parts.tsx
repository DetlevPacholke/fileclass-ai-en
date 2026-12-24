import type { ReactNode } from "react";
import { AlertTriangle, ChevronDown, Download, File, FileArchive, FileCode2, FileSpreadsheet, FileText, History, Image } from "lucide-react";
import { type EventRow, type FileRow, apiUrl, broad, date, query, type Filters } from "./api";

export const Metric = ({ label, value, detail, icon, tone, onClick }: { label: string; value: string; detail: string; icon: ReactNode; tone: string; onClick?: () => void }) =>
  <div className="metric-card"><div className={`metric-icon ${tone}`}>{icon}</div><div><span>{label}</span><strong>{value}</strong><small>{onClick ? <button className="link-button" onClick={onClick}>{detail}</button> : detail}</small></div></div>;

export const Select = ({ value, onChange, options, label }: { value: string; onChange: (value: string) => void; options: string[]; label: string }) =>
  <label className="select-wrap"><span className="sr-only">{label}</span><select value={value} onChange={(e) => onChange(e.target.value)}><option value="All">{label}: All</option>{options.map((o) => <option key={o}>{o}</option>)}</select><ChevronDown size={14} /></label>;

export const Empty = ({ title, text, action }: { title: string; text: string; action?: ReactNode }) => <div className="empty-state"><span><File /></span><h3>{title}</h3><p>{text}</p>{action}</div>;
export const ErrorLine = ({ text }: { text: string }) => (text ? <div className="inline-error" role="alert"><AlertTriangle size={16} /> {text}</div> : null);
export const Heading = ({ over, title, text, children }: { over: string; title: string; text: string; children?: ReactNode }) =>
  <div className="page-heading compact"><div><p className="eyebrow">{over}</p><h1>{title}</h1><p>{text}</p></div>{children}</div>;
export const Risk = ({ value }: { value: number }) => <span className={`risk-score ${value >= 70 ? "high" : value >= 40 ? "medium" : "low"}`}>{value}</span>;

export function FileIcon({ category }: { category: string }) {
  const Icon = { Spreadsheet: FileSpreadsheet, Image: Image, Code: FileCode2, Archive: FileArchive }[category] || FileText;
  return <span className={`file-icon ${category.toLowerCase()}`}><Icon size={17} /></span>;
}
export function Broad({ file }: { file: FileRow }) {
  if (file.acl_state !== "read") return <span className="muted-text">not readable</span>;
  const list = broad(file);
  return list.length ? <>{list.map((b) => <div key={b.group}><span className={`broad ${b.write ? "write" : ""}`}>{b.group}: {b.write ? "write" : "read"}</span></div>)}</> : <span className="muted-text">none</span>;
}
const FIELDS: Record<string, string> = { classification: "Level", owner: "Owner", modified_at: "Modification time", size: "Size", broad: "Broad permissions", label: "Label" };
const show = (field: string | null, value: string | null) => {
  if (!value) return "—";
  if (field === "modified_at") return date(value);
  if (field === "broad") return (JSON.parse(value) as { group: string; write: boolean }[]).map((b) => `${b.group} (${b.write ? "write" : "read"})`).join(", ") || "none";
  return value;
};
export const change = (e: EventRow) => (e.field_name ? `${FIELDS[e.field_name] || e.field_name}: ${show(e.field_name, e.old_value)} → ${show(e.field_name, e.new_value)}` : e.new_value || "");
export const EventList = ({ events }: { events: EventRow[] }) => events.length
  ? <div className="event-list">{events.map((e) => <div key={e.id}><span className="event-icon"><History size={15} /></span><div><strong>{e.event_type}: {e.path.split(/[\\/]/).pop()}</strong><small title={change(e)}>{change(e)}</small></div><time>{date(e.occurred_at)}</time></div>)}</div>
  : <div className="empty-compact">No changes recorded yet.</div>;
export const ReportLinks = ({ filters }: { filters: Filters }) => <div className="report-buttons">{["html", "pdf", "csv"].map((kind) => <a key={kind} href={apiUrl(`reports/${kind}?${query(filters)}`)} download><Download size={16} /> {kind.toUpperCase()}</a>)}</div>;
