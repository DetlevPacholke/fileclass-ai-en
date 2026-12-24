// User interface of the AI assessment. Everything that comes from the AI is marked in violet.
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Bot, KeyRound, Play, Square } from "lucide-react";
import { type FileRow, NONE, type PageProps, api, date, message, number, tone } from "./api";
import { ErrorLine, Heading, Metric } from "./parts";

export type Page = { id: string; label: string; icon: ReactNode; Page: (props: PageProps) => ReactNode };
type Config = { provider: "anthropic" | "openai"; baseUrl: string; model: string; effort: string; mask: boolean; allowStrict: boolean; maxChars: number; perRun: number; parallel: number; consent: { target: string; by: string; at: string } | null; local: boolean; keySource: string; canStoreKey: boolean; ready: boolean; missing: string };
type Run = { status: string; total: number; left: number; done: number; rated: number; unchanged: number; skipped: number; empty: number; errors: number; tokensIn: number; tokensOut: number; lastError: string; model: string; startedAt: string };
type Stats = Record<"total" | "normal" | "high" | "very_high" | "different" | "higher" | "stale", number>;
type Info = { config: Config; run: Run | null; stats: Stats };
type Plan = { open: number; now: number; reasons: Record<string, number>; target: string; model: string };
type AiRow = FileRow & { ai_status: string | null; ai_need: string; ai_level: string; ai_confidence: string; ai_reason: string; ai_data_types: string; ai_notes: string; ai_model: string; ai_error: string; ai_analyzed_at: string; ai_stale: number };

export const filters = [{ key: "ai", label: "AI", options: ["Protection need very high", "Protection need high", "Protection need normal", "Differs", "AI higher than classification", "With note", "Not assessed", "Error"] }];
const Need = ({ value }: { value: string }) => <span className={`ai-need ${value.replace(" ", "-")}`}><Bot size={13} /> {value}</span>;

export const columns = [{
  title: "AI assessment",
  Cell: ({ file }: { file: FileRow }) => {
    const row = file as AiRow;
    if (!row.ai_need) return <span className="muted-text" title={row.ai_error || ""}>{row.ai_status || "—"}</span>;
    return <><Need value={row.ai_need} /><div className="owner-cell"><small>{row.ai_level}{row.ai_level !== row.classification && row.classification !== NONE ? " · differs" : ""}{row.ai_stale ? " · outdated" : ""}</small></div></>;
  },
}];

export function Overview({ stamp, go }: PageProps) {
  const [stats, setStats] = useState<Stats | null>(null);
  useEffect(() => { api<Info>("ai").then((info) => setStats(info.stats)).catch(() => undefined); }, [stamp]);
  if (!stats) return null;
  const show = (ai: string) => () => go("inventory", { ai });
  const rated = stats.normal + stats.high + stats.very_high;
  return <section className="ai-panel"><div className="ai-head"><Bot size={18} /><strong>AI assessment of protection need</strong><span>Suggestion by an AI, please review</span></div>
    <div className="metric-grid">
      <Metric label="Very high" value={number(stats.very_high)} detail="Show" onClick={show("Protection need very high")} icon={<Bot />} tone="ai" />
      <Metric label="High" value={number(stats.high)} detail="Show" onClick={show("Protection need high")} icon={<Bot />} tone="ai" />
      <Metric label="Normal" value={number(stats.normal)} detail="Show" onClick={show("Protection need normal")} icon={<Bot />} tone="ai" />
      <Metric label="Higher than classified" value={number(stats.higher)} detail="Show" onClick={show("AI higher than classification")} icon={<AlertTriangle />} tone="ai" />
    </div><p className="note">{number(rated)} of {number(stats.total)} files rated. <button className="link-button" onClick={() => go("ai")}>Open AI review</button></p></section>;
}

export function Details({ file, state, say, changed }: PageProps & { file: FileRow; changed: () => void }) {
  const row = file as AiRow, [busy, setBusy] = useState(false);
  const act = async (work: () => Promise<unknown>, done: string) => { setBusy(true); try { await work(); say(done); changed(); } catch (e) { say(message(e), true); } finally { setBusy(false); } };
  const check = () => act(async () => {
    await api("ai/run", "POST", { ids: [file.id], force: true });
    let run: Run;
    do { await new Promise((r) => setTimeout(r, 700)); run = (await api<Info>("ai")).run!; } while (run.status === "Running");
    if (run.errors) throw new Error(run.lastError);
    if (run.skipped) throw new Error("The file was not transferred because of the settings.");
  }, "AI review finished");
  const notes = JSON.parse(row.ai_notes || "[]") as string[], types = JSON.parse(row.ai_data_types || "[]") as string[];
  return <section className="ai-section"><p className="section-label"><Bot size={14} /> AI ASSESSMENT</p>
    {row.ai_need ? <>
      <div className="ai-result"><div><small>Protection need</small><Need value={row.ai_need} /></div><div><small>Suggested level</small><span className={tone(row.ai_level)}><span className="class-dot" /></span> <strong>{row.ai_level}</strong></div><div><small>Confidence of the AI</small><strong>{row.ai_confidence}</strong></div></div>
      <p>{row.ai_reason}</p>
      {types.length > 0 && <div>{types.map((t) => <span className="ai-chip" key={t}>{t}</span>)}</div>}
      {[...notes, ...(row.ai_stale ? ["The file has changed since this assessment"] : [])].map((n) => <div className="ai-note" key={n}><AlertTriangle size={14} /> {n}</div>)}
      <small className="source-hint">{row.ai_model} · {date(row.ai_analyzed_at)} · Suggestion, not a review result</small>
    </> : <p className="note">{row.ai_status ? `${row.ai_status}${row.ai_error ? `: ${row.ai_error}` : ""}` : "Not reviewed yet."}</p>}
    <div className="actions">
      {state.user!.role !== "reader" && row.ai_need && row.ai_level !== row.classification && !row.ai_stale && <button className="secondary-button" disabled={busy} onClick={() => act(() => api(`ai/files/${file.id}/adopt`, "POST"), "Suggestion adopted")}>Adopt “{row.ai_level}”</button>}
      {state.user!.role === "admin" && <button className="secondary-button" disabled={busy} onClick={check}>{busy ? "Running" : "Review with AI"}</button>}
    </div></section>;
}

const PRESETS: Record<string, { provider: "anthropic" | "openai"; baseUrl: string; model: string }> = {
  "Anthropic (Claude)": { provider: "anthropic", baseUrl: "https://api.anthropic.com", model: "claude-opus-5-6" },
  OpenAI: { provider: "openai", baseUrl: "https://api.openai.com/v1", model: "" },
  Mistral: { provider: "openai", baseUrl: "https://api.mistral.ai/v1", model: "" },
  OpenRouter: { provider: "openai", baseUrl: "https://openrouter.ai/api/v1", model: "" },
  "Ollama (this computer)": { provider: "openai", baseUrl: "http://localhost:11434/v1", model: "" },
  "LM Studio (this computer)": { provider: "openai", baseUrl: "http://localhost:1234/v1", model: "" },
};

function AiPage({ state, say, go, stamp, reload }: PageProps) {
  const admin = state.user!.role === "admin";
  const [info, setInfo] = useState<Info | null>(null);
  const [form, setForm] = useState<Config | null>(null);
  const [consent, setConsent] = useState(false);
  const [key, setKey] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [force, setForce] = useState(false);
  const load = useCallback(() => api<Info>("ai").then((next) => { setInfo(next); return next; }).catch((e) => { setError(message(e)); return null; }), []);
  useEffect(() => { load().then((next) => { if (next) { setForm((old) => old || next.config); setConsent((old) => old || Boolean(next.config.consent && next.config.consent.target === next.config.baseUrl)); } }); }, [load, stamp]);
  const running = info?.run?.status === "Running";
  useEffect(() => { if (!running) return; const timer = window.setInterval(() => load().then((next) => { if (next && next.run?.status !== "Running") reload(); }), 1000); return () => window.clearInterval(timer); }, [running, load, reload]);
  const ready = info?.config.ready;
  useEffect(() => { if (admin && ready && !running) api<Plan>("ai/plan", "POST", { force }).then(setPlan).catch(() => setPlan(null)); else setPlan(null); }, [admin, ready, running, force, stamp, info?.config]);
  if (!info || !form) return <ErrorLine text={error} />;

  const { config, run, stats } = info, set = (change: Partial<Config>) => setForm({ ...form, ...change });
  const work = async (name: string, task: () => Promise<void>) => { setBusy(name); setError(""); try { await task(); } catch (e) { setError(message(e)); } finally { setBusy(""); } };
  const save = (removeKey = false) => work("save", async () => {
    const saved = await api<Config>("ai/config", "PUT", { ...form, consent, key: key || undefined, removeKey });
    setForm(saved); setKey(""); setConsent(Boolean(saved.consent)); await load(); say("AI settings saved");
  });
  const test = () => work("test", async () => { const r = await api<{ model: string; need: string; level: string; tokens: number }>("ai/test", "POST"); say(`Connection works: ${r.model} rates the test text as “${r.level}”`); });
  const start = () => work("run", async () => { await api("ai/run", "POST", { force }); await load(); });
  const moved = form.baseUrl !== config.baseUrl;

  return <>
    <Heading over="AI REVIEW" title="Have the protection need assessed" text="An AI of your choice reads the file contents and makes a separately marked suggestion." />
    <section className="panel form-card ai-section"><h2>Review</h2>
      {run && <><p><strong>{run.status}</strong> · {number(run.done)} of {number(run.total)} files · started {date(run.startedAt)}</p><div className="bar-track ai-bar"><span style={{ width: `${run.total ? (run.done / run.total) * 100 : 0}%` }} /></div>
        <p>{number(run.rated)} rated · {number(run.unchanged)} unchanged · {number(run.empty)} without text · {number(run.skipped)} not transferred · {number(run.errors)} errors · {number(run.tokensIn)} tokens sent, {number(run.tokensOut)} received</p>{run.lastError && <ErrorLine text={`Last error: ${run.lastError}`} />}</>}
      {!ready && <p>{config.missing}{!admin && " An administrator takes care of this."}</p>}
      {plan && <><p>{plan.open ? <>Pending: <strong>{number(plan.open)}</strong> files, this run covers <strong>{number(plan.now)}</strong>. Target: <strong>{plan.target}</strong>, model <strong>{plan.model}</strong>.</> : "No files are pending."}</p>
        {Object.entries(plan.reasons).map(([k, n]) => <span className="ai-chip" key={k}>{number(n)} × {k}</span>)}</>}
      {admin && ready && <div className="actions">{running ? <button className="secondary-button" onClick={() => work("stop", async () => { await api("ai/run", "DELETE"); })}><Square size={15} /> Stop</button> : <><button className="primary-button" disabled={!plan?.open || Boolean(busy)} onClick={start}><Play size={15} /> Start review</button><label className="inline-check"><input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} /> Review already rated files again</label></>}</div>}
      <p className="note">{number(stats.different)} rated files are classified differently or not at all. <button className="link-button" onClick={() => go("inventory", { ai: "Differs" })}>Show</button>{stats.stale > 0 && ` ${number(stats.stale)} are outdated because the file has changed.`}</p>
    </section>
    {admin && <div className="settings-grid ai-settings">
      <div className="panel form-card"><h2>Provider</h2>
        <label className="field">Template<select value="" onChange={(e) => { const p = PRESETS[e.target.value]; if (p) { set(p); setConsent(false); } }}><option value="">Choose template</option>{Object.keys(PRESETS).map((p) => <option key={p}>{p}</option>)}</select></label>
        <label className="field">Interface<select value={form.provider} onChange={(e) => set({ provider: e.target.value as Config["provider"] })}><option value="anthropic">Anthropic</option><option value="openai">OpenAI-compatible</option></select></label>
        <label className="field">Address<input value={form.baseUrl} onChange={(e) => { set({ baseUrl: e.target.value }); setConsent(false); }} /></label>
        <label className="field">Model<small>Name used by the provider</small><input value={form.model} onChange={(e) => set({ model: e.target.value })} /></label>
        {form.provider === "anthropic" && <label className="field">Thinking effort<select value={form.effort} onChange={(e) => set({ effort: e.target.value })}><option value="low">low</option><option value="medium">medium</option><option value="high">high</option></select></label>}</div>
      <div className="panel form-card"><h2><KeyRound size={16} /> API key</h2>
        <p>{config.keySource && !moved ? `On file (${config.keySource}). It is never displayed.` : moved ? "Please enter the key again for a new address." : config.local ? "Usually not needed for an AI on this computer." : "Not on file yet."}</p>
        {config.canStoreKey ? <label className="field">{config.keySource ? "Replace key" : "Key"}<small>Is stored encrypted with the Windows account of the service</small><input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} /></label> : <p>On this system please use the environment variable FILECLASS_AI_KEY.</p>}
        {config.keySource === "stored" && <div className="actions"><button className="secondary-button" onClick={() => save(true)}>Delete key</button></div>}
        <h2 className="spaced">Scope and cost</h2>
        <div className="form-row"><label className="field">Files per run<input type="number" value={form.perRun} onChange={(e) => set({ perRun: Number(e.target.value) })} /></label><label className="field">Characters per file<input type="number" value={form.maxChars} onChange={(e) => set({ maxChars: Number(e.target.value) })} /></label></div>
        <label className="field">Parallel requests<input type="number" value={form.parallel} onChange={(e) => set({ parallel: Number(e.target.value) })} /></label></div>
      <div className="panel form-card wide"><h2>Privacy</h2>
        <label className="inline-check"><input type="checkbox" checked={form.mask} onChange={(e) => set({ mask: e.target.checked })} /><span><strong>Replace IBANs, email addresses, card numbers and credentials before the transfer</strong> Names, postal addresses and free text are not recognized and remain in the text.</span></label>
        <label className="inline-check"><input type="checkbox" checked={form.allowStrict} onChange={(e) => set({ allowStrict: e.target.checked })} /><span><strong>Also send files classified as “Strictly confidential” to external providers</strong> Without this they only go to an AI on this computer.</span></label>
        <label className="inline-check consent"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span><strong>File contents may be sent to {form.baseUrl || "this address"} for assessment</strong> A review can only start once this is checked. For personal data, clarify the legal basis and a data processing agreement first.{config.consent && !moved && ` Approved by ${config.consent.by} on ${date(config.consent.at)}.`}</span></label>
        <ErrorLine text={error} /><div className="actions"><button className="primary-button" disabled={Boolean(busy) || running} onClick={() => save()}>Save</button><button className="secondary-button" disabled={Boolean(busy) || (!config.keySource && !config.local)} onClick={test}>{busy === "test" ? "Testing" : "Test saved connection"}</button><span className="muted-text">The test only sends a made-up canteen menu.</span></div></div>
    </div>}
  </>;
}
export const pages: Page[] = [{ id: "ai", label: "AI review", icon: <Bot size={18} />, Page: AiPage }];
