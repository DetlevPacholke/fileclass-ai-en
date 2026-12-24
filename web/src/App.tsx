import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, Database, FileText, Gauge, History, LockKeyhole, LogOut, Plus, RefreshCw, Search, Settings as Gear, ShieldCheck, SlidersHorizontal, Table2, Users, X } from "lucide-react";
import { type EventRow, type FileRow, type Filters, NONE, type PageProps, type Scan, type State, api, bytes, date, message, number, query, setCsrf, tone } from "./api";
import { Broad, Empty, ErrorLine, EventList, FileIcon, Heading, Metric, ReportLinks, Risk, Select, change } from "./parts";
import { Rules, Settings } from "./Settings";
import { ScanDialog } from "./ScanDialog";
import * as extension from "./extension";

const PAGES: extension.Page[] = [
  { id: "dashboard", label: "Overview", icon: <Gauge size={18} />, Page: Dashboard },
  { id: "inventory", label: "Inventory", icon: <Table2 size={18} />, Page: () => null },
  ...extension.pages,
  { id: "history", label: "History", icon: <History size={18} />, Page: Events },
  { id: "rules", label: "Rules", icon: <SlidersHorizontal size={18} />, Page: Rules },
  { id: "settings", label: "Settings", icon: <Gear size={18} />, Page: Settings },
];

export function App() {
  const [state, setState] = useState<State | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => api<State>("state").then((next) => { setCsrf(next.csrf); document.title = next.product.name; setState(next); setError(""); }).catch((e) => setError(message(e))), []);
  useEffect(() => { load(); window.addEventListener("signedout", load); return () => window.removeEventListener("signedout", load); }, [load]);
  if (error && !state) return <main className="login"><form><h1>No connection</h1><p>{error}</p><button type="button" className="primary-button" onClick={load}>Try again</button></form></main>;
  if (!state) return null;
  return state.user ? <Workspace state={state} onLogout={load} /> : <Login state={state} onDone={load} />;
}

function Login({ state, onDone }: { state: State; onDone: () => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true); setError("");
    const data = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (state.setupNeeded && data.password !== data.repeat) throw new Error("The two passwords are different.");
      await api(state.setupNeeded ? "setup" : "login", "POST", data);
      onDone();
    } catch (e) { setError(message(e)); } finally { setBusy(false); }
  }
  return <main className="login"><form onSubmit={submit}>
    <div className="brand"><div className="brand-mark"><ShieldCheck size={22} /></div><div><strong>{state.product.name}</strong><span>Classify existing files</span></div></div>
    <h1>{state.setupNeeded ? "Initial setup" : "Sign in"}</h1>
    {state.setupNeeded && <><p>The setup code is shown in the start window of the service and in the file “setup-code.txt” in the data folder.</p><label className="field">Setup code<input name="code" autoComplete="off" required autoFocus /></label></>}
    <label className="field">Name<input name="name" autoComplete="username" required autoFocus={!state.setupNeeded} /></label>
    <label className="field">Password{state.setupNeeded && <small>At least 12 characters</small>}<input type="password" name="password" autoComplete={state.setupNeeded ? "new-password" : "current-password"} minLength={state.setupNeeded ? 12 : undefined} required /></label>
    {state.setupNeeded && <label className="field">Repeat password<input type="password" name="repeat" autoComplete="new-password" required /></label>}
    <ErrorLine text={error} />
    <button className="primary-button" disabled={busy}>{state.setupNeeded ? "Create administrator" : "Sign in"}</button>
  </form></main>;
}

function Workspace({ state, onLogout }: { state: State; onLogout: () => void }) {
  const [active, setActive] = useState("dashboard");
  const [filters, setFilters] = useState<Filters>({});
  const [selected, setSelected] = useState<FileRow | null>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [stamp, setStamp] = useState(0);
  const [toast, setToast] = useState<{ text: string; bad?: boolean } | null>(null);
  const reload = useCallback(() => setStamp((n) => n + 1), []);
  const say = useCallback((text: string, bad = false) => setToast({ text, bad }), []);
  useEffect(() => { if (!toast) return; const timer = window.setTimeout(() => setToast(null), 5000); return () => window.clearTimeout(timer); }, [toast]);
  const user = state.user!, admin = user.role === "admin";
  const page = PAGES.find((p) => p.id === active)!;
  const props: PageProps = { state, say, open: setSelected, stamp, reload, go: (id, next) => { if (next) setFilters(next); setActive(id); } };
  const scanButton = admin && <button className="primary-button" onClick={() => setScanOpen(true)}><Plus size={17} /> Scan source</button>;

  return <div className="app-shell">
    <aside className="sidebar">
      <div className="brand"><div className="brand-mark"><ShieldCheck size={22} /></div><div><strong>{state.product.name}</strong><span>File inventory</span></div></div>
      <nav aria-label="Sections">{PAGES.map((p) => <button key={p.id} className={active === p.id ? "active" : ""} aria-current={active === p.id ? "page" : undefined} title={p.label} onClick={() => setActive(p.id)}>{p.icon}<span>{p.label}</span></button>)}</nav>
      <div className="sidebar-bottom"><div className="user-card"><div className="avatar">{user.name.slice(0, 2).toUpperCase()}</div><div><strong>{user.name}</strong><small>{{ reader: "Reader", reviewer: "Reviewer", admin: "Administrator" }[user.role]}</small></div></div></div>
    </aside>
    <main className="main-area">
      <header className="topbar"><div className="breadcrumb">{state.product.name} <span>/</span> {page.label}</div><div className="top-actions">
        <button className="icon-button" aria-label="Refresh" title="Refresh" onClick={reload}><RefreshCw size={17} /></button>
        <button className="icon-button" aria-label="Sign out" title="Sign out" onClick={() => api("logout", "POST").then(onLogout).catch((e) => say(message(e), true))}><LogOut size={17} /></button>{scanButton}</div></header>
      <div className="content">{active === "inventory" ? <Inventory {...props} filters={filters} setFilters={setFilters} scanButton={scanButton} /> : <page.Page {...props} />}</div>
    </main>
    {scanOpen && <ScanDialog state={state} onClose={() => { setScanOpen(false); reload(); }} onDone={reload} />}
    {selected && <Drawer {...props} key={selected.id} id={selected.id} onClose={() => setSelected(null)} />}
    {toast && <div className={`toast ${toast.bad ? "bad" : ""}`} role="status">{toast.bad ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />} {toast.text}</div>}
  </div>;
}

type Board = { stats: Record<"total" | "bytes" | "unclassified" | "high" | "broad" | "unreadable" | "labeled", number>; categories: { label: string; value: number }[]; classifications: { label: string; value: number }[]; events: EventRow[]; scans: Scan[] };

function Dashboard(props: PageProps) {
  const { state, say, go, stamp } = props;
  const [data, setData] = useState<Board | null>(null);
  useEffect(() => { api<Board>("dashboard").then(setData).catch((e) => say(message(e), true)); }, [stamp, say]);
  if (!data) return null;
  const { stats } = data, share = stats.total ? Math.round(((stats.total - stats.unclassified) / stats.total) * 100) : 0;
  const top = Math.max(1, ...data.categories.map((c) => c.value));
  return <>
    <Heading over="OVERVIEW" title="File inventory" text={data.scans[0] ? `Last scan: ${date(data.scans[0].started_at)} · ${data.scans[0].source}` : "No scan yet. Start with “Scan source”."} />
    <section className="metric-grid five">
      <Metric label="Files" value={number(stats.total)} detail={bytes(stats.bytes)} icon={<Database />} tone="green" />
      <Metric label="Not classified" value={number(stats.unclassified)} detail="Show" onClick={() => go("inventory", { classification: NONE })} icon={<FileText />} tone="amber" />
      <Metric label="High risk" value={number(stats.high)} detail="Show" onClick={() => go("inventory", { risk: "High" })} icon={<AlertTriangle />} tone="red" />
      <Metric label="Broad permissions" value={number(stats.broad)} detail="Show" onClick={() => go("inventory", { broad: "1" })} icon={<Users />} tone="amber" />
      <Metric label="With label" value={number(stats.labeled)} detail="from Office files" icon={<ShieldCheck />} tone="blue" />
    </section>
    {extension.Overview && <extension.Overview {...props} />}
    <section className="dashboard-grid">
      <div className="panel"><div className="panel-head"><div><h2>Classification</h2><p>Distribution by level</p></div></div><div className="posture-layout">
        <div className="donut" style={{ "--pct": `${share}%` } as React.CSSProperties}><div><strong>{share}%</strong><span>classified</span></div></div>
        <div className="legend-list">{[...state.levels].reverse().concat(NONE).map((level) => <div key={level}><span className={`legend-dot ${tone(level)}`} /><button className="link-button" onClick={() => go("inventory", { classification: level })}>{level}</button><strong>{number(data.classifications.find((c) => c.label === level)?.value)}</strong></div>)}</div></div></div>
      <div className="panel"><div className="panel-head"><div><h2>File types</h2><p>Number per group</p></div></div><div className="bar-list">{data.categories.slice(0, 7).map((c) => <div key={c.label}><div><span>{c.label}</span><strong>{number(c.value)}</strong></div><div className="bar-track"><span style={{ width: `${(c.value / top) * 100}%` }} /></div></div>)}{!data.categories.length && <div className="empty-compact">No data yet.</div>}</div></div>
    </section>
    <section className="dashboard-grid">
      <div className="panel"><div className="panel-head"><div><h2>Latest changes</h2><p>Since the first scan, 90 days at most</p></div><button className="text-button" onClick={() => go("history")}>Show all</button></div><EventList events={data.events} /></div>
      <div className="panel"><div className="panel-head"><div><h2>Latest scans</h2><p>{stats.unreadable ? `Permissions not readable for ${number(stats.unreadable)} files` : stats.total ? "Permissions read for all files" : "The five most recent"}</p></div></div><div className="event-list">{data.scans.map((s) => <div key={s.id}><span className="event-icon"><Database size={15} /></span><div><strong title={s.source}>{s.source}</strong><small>{s.status} · {number(s.files_found)} files{s.errors ? ` · ${s.errors} not readable` : ""}</small></div><time>{date(s.started_at)}</time></div>)}</div>{!data.scans.length && <div className="empty-compact">No scan yet.</div>}</div>
    </section>
  </>;
}

function Inventory({ state, say, open, stamp, filters, setFilters, scanButton }: PageProps & { filters: Filters; setFilters: (f: Filters) => void; scanButton: React.ReactNode }) {
  const [page, setPage] = useState(0);
  const [data, setData] = useState<{ total: number; size: number; files: FileRow[] } | null>(null);
  const search = query(filters);
  useEffect(() => { setPage(0); }, [search]);
  useEffect(() => {
    let stale = false;
    const timer = window.setTimeout(() => api<{ total: number; size: number; files: FileRow[] }>(`files?${search}&page=${page}`).then((next) => { if (!stale) setData(next); }).catch((e) => say(message(e), true)), 200);
    return () => { stale = true; window.clearTimeout(timer); };
  }, [search, page, stamp, say]);
  const set = (key: string) => (value: string) => setFilters({ ...filters, [key]: value });
  const pages = data ? Math.ceil(data.total / data.size) : 0;
  return <>
    <Heading over="INVENTORY" title="Files" text={data ? `${number(data.total)} results. Reports use the filters you set.` : "Loading"}><ReportLinks filters={filters} /></Heading>
    <div className="filter-bar">
      <label className="search-box"><Search size={17} /><input aria-label="search" value={filters.q || ""} onChange={(e) => set("q")(e.target.value)} placeholder="Path, author, owner or label" /></label>
      <Select label="Type" value={filters.category || "All"} onChange={set("category")} options={state.categories} />
      <Select label="Level" value={filters.classification || "All"} onChange={set("classification")} options={[...state.levels, NONE]} />
      <Select label="Risk" value={filters.risk || "All"} onChange={set("risk")} options={["High", "Medium", "Low"]} />
      <Select label="Permissions" value={filters.broad ? "Broad permissions" : "All"} onChange={(v) => set("broad")(v === "All" ? "" : "1")} options={["Broad permissions"]} />
      {extension.filters.map((f) => <Select key={f.key} label={f.label} value={filters[f.key] || "All"} onChange={set(f.key)} options={f.options} />)}
      <button className="icon-button filter-reset" aria-label="Reset filters" title="Reset filters" onClick={() => setFilters({})}><X size={16} /></button>
    </div>
    <div className="panel table-panel"><div className="table-wrap"><table><thead><tr><th>File</th><th>Classification</th>{extension.columns.map((c) => <th key={c.title}>{c.title}</th>)}<th>Broad permissions</th><th>Owner</th><th>Label</th><th>Risk</th><th>Modified</th></tr></thead><tbody>
      {data?.files.map((file) => <tr key={file.id}>
        <td><button className="file-cell" onClick={() => open(file)}><FileIcon category={file.category} /><span><strong>{file.name}</strong><small title={file.path}>{file.path} · {bytes(file.size)}</small></span></button></td>
        <td><span className={tone(file.classification)}><span className="class-dot" /></span> {file.classification}<div className="owner-cell"><small>{file.classification_source}</small></div></td>
        {extension.columns.map((c) => <td key={c.title}><c.Cell file={file} /></td>)}
        <td><Broad file={file} /></td><td><div className="owner-cell"><strong title={file.owner}>{file.owner || "—"}</strong></div></td>
        <td>{file.label || file.label_id ? <span className="aip-badge" title={file.label_id}>{file.label || "Label without a name"}</span> : <span className="muted-text">—</span>}</td>
        <td><Risk value={file.risk_score} /></td><td>{date(file.modified_at)}</td></tr>)}</tbody></table>
      {data && !data.files.length && <Empty title="No files found" text="Change the filters or scan a source." action={scanButton} />}</div>
      {pages > 1 && <div className="pager">Page {page + 1} of {number(pages)}<button className="secondary-button" disabled={!page} onClick={() => setPage(page - 1)}>Back</button><button className="secondary-button" disabled={page + 1 >= pages} onClick={() => setPage(page + 1)}>Next</button></div>}
    </div>
  </>;
}

function Events({ say, stamp }: PageProps) {
  const [data, setData] = useState<{ total: number; events: EventRow[] } | null>(null);
  useEffect(() => { api<{ total: number; events: EventRow[] }>("events").then(setData).catch((e) => say(message(e), true)); }, [stamp, say]);
  if (!data) return null;
  return <>
    <Heading over="HISTORY" title="Changes in the last 90 days" text={data.total > data.events.length ? `The latest ${data.events.length} of ${number(data.total)} events.` : `${number(data.total)} events.`} />
    <div className="panel timeline-panel">{data.events.map((e) => <div className="timeline-event" key={e.id}><span className="timeline-dot" /><div className="timeline-time">{date(e.occurred_at)}<small>{e.actor}</small></div><div className="timeline-content"><strong>{e.event_type}</strong><p>{e.path}</p>{change(e) && <span>{change(e)}</span>}</div></div>)}
      {!data.events.length && <Empty title="No history yet" text="Changes are recorded from the first scan on." />}</div>
  </>;
}

type Acl = { ok: boolean; owner?: string; entries?: { sid: string; name: string; rights: string; allow: boolean; inherited: boolean }[] };

function Drawer(props: PageProps & { id: string; onClose: () => void }) {
  const { state, say, id, onClose, reload } = props;
  const [file, setFile] = useState<FileRow | null>(null);
  const [events, setEvents] = useState<EventRow[]>([]);
  const [acl, setAcl] = useState<Acl | null>(null);
  const load = useCallback(() => api<{ file: FileRow; events: EventRow[] }>(`files/${id}`).then((d) => { setFile(d.file); setEvents(d.events); }).catch((e) => { say(message(e), true); onClose(); }), [id, say]); // eslint-disable-line
  useEffect(() => { load(); api<Acl>(`files/${id}/acl`).then(setAcl).catch(() => setAcl({ ok: false })); }, [id, load]);
  useEffect(() => { const key = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, [onClose]);
  if (!file) return null;
  const mayRate = state.user!.role !== "reader";
  const changed = () => { load(); reload(); };
  const rate = (classification?: string) => api(`files/${id}/classification`, "POST", { classification }).then(changed).catch((e) => say(message(e), true));
  const rows: [string, string][] = [["Type", `${file.category} · .${file.extension}`], ["Size", bytes(file.size)], ["Author", file.author || "—"], ["Created", date(file.created_at)], ["Modified", date(file.modified_at)], ["Label", file.label || file.label_id || "—"], ["SHA-256", file.hash || "not calculated"]];
  return <div className="drawer-backdrop" onMouseDown={onClose}><aside className="drawer" role="dialog" aria-modal="true" aria-label={file.name} onMouseDown={(e) => e.stopPropagation()}>
    <div className="drawer-head"><FileIcon category={file.category} /><div><h2 title={file.name}>{file.name}</h2><p title={file.path}>{file.path}</p></div><button className="icon-button" autoFocus onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    <div className="risk-banner"><div><span>Risk score from level and broad permissions</span><strong>{file.risk_score}/100</strong></div><div className="risk-track"><span style={{ width: `${file.risk_score}%` }} /></div></div>
    <section><p className="section-label">CLASSIFICATION</p><div className="four-levels">{state.levels.map((level) => <button key={level} disabled={!mayRate} aria-pressed={file.classification === level} className={`${tone(level)} ${file.classification === level ? "selected" : ""}`} onClick={() => rate(level)}><span className="class-dot" />{level}</button>)}</div>
      <small className="source-hint">Source: {file.classification_source}{mayRate && file.classification_source.startsWith("Manual") && <> · <button className="link-button" onClick={() => rate()}>classify automatically</button></>}</small></section>
    {extension.Details && <extension.Details {...props} file={file} changed={changed} />}
    <section><p className="section-label">FILE</p><dl className="detail-list">{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>
    <section><p className="section-label">WINDOWS PERMISSIONS</p>{!acl ? <div className="acl-loading"><RefreshCw className="spin" size={17} /> Reading</div> : !acl.ok ? <p className="note">The permissions cannot be read.</p> : <><div className="acl-owner"><LockKeyhole size={16} /><span>Owner</span><strong>{acl.owner}</strong></div><div className="acl-list">{acl.entries!.map((e, i) => <div key={i}><span className={`access-type ${e.allow ? "" : "deny"}`}>{e.allow ? "Allow" : "Deny"}</span><div><strong>{e.name}</strong><small>{e.rights} · {e.inherited ? "inherited" : "direct"}</small></div></div>)}</div></>}</section>
    <section><p className="section-label">HISTORY</p><EventList events={events} /></section>
  </aside></div>;
}
