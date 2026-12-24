import { useEffect, useState } from "react";
import { CheckCircle2, CornerLeftUp, Folder, FolderSearch, Network, RefreshCw, Server, ShieldCheck, X } from "lucide-react";
import { type Scan, type State, api, message, number } from "./api";
import { ErrorLine } from "./parts";

type Listing = { path: string; parent: string | null; folders: { name: string; path: string }[] };

export function ScanDialog({ state, onClose, onDone }: { state: State; onClose: () => void; onDone: () => void }) {
  const [smb, setSmb] = useState(false);
  const [source, setSource] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [maxFiles, setMaxFiles] = useState("10000");
  const [hashFiles, setHashFiles] = useState(false);
  const [listing, setListing] = useState<Listing | null>(null);
  const [scan, setScan] = useState<Scan | null>(null);
  const [error, setError] = useState("");

  const browse = (path: string) => api<Listing>(`browse?path=${encodeURIComponent(path)}`).then((data) => { setListing(data); setError(""); if (data.path) setSource(data.path); }).catch((e) => setError(message(e)));
  useEffect(() => {
    browse("");
    api<Scan[]>("scans").then((list) => { if (list[0]?.status === "Running") setScan(list[0]); }).catch(() => undefined);
  }, []);
  useEffect(() => {
    if (scan?.status !== "Running") return;
    const timer = window.setTimeout(() => api<Scan>(`scans/${scan.id}`).then((next) => { setScan({ ...next }); if (next.status !== "Running") onDone(); }).catch((e) => { setError(message(e)); setScan({ ...scan }); }), 800);
    return () => window.clearTimeout(timer);
  }, [scan, onDone]);

  async function start() {
    setError("");
    try {
      setScan(await api<Scan>("scans", "POST", { source, username: smb ? username : "", password: smb ? password : "", maxFiles, hashFiles }));
      setPassword("");
    } catch (e) { setError(message(e)); }
  }
  const running = scan?.status === "Running";

  return <div className="modal-backdrop"><div className="modal" role="dialog" aria-modal="true" aria-labelledby="scan-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
    <div className="modal-head"><div><p className="eyebrow">SOURCE</p><h2 id="scan-title">Scan files</h2></div><button className="icon-button" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
    {scan ? <>
      <div className="scan-progress" aria-live="polite"><span className={`scan-spinner ${running ? "" : "done"}`}>{scan.status === "Completed" ? <CheckCircle2 /> : <RefreshCw />}</span><h3>{scan.status}</h3><strong>{number(scan.files_found)} files</strong><p>{scan.message}{scan.errors ? ` · ${scan.errors} not readable` : ""}</p></div>
      <div className="modal-actions">{running ? <><button className="secondary-button" onClick={() => api(`scans/${scan.id}`, "DELETE").catch((e) => setError(message(e)))}>Cancel scan</button><button className="primary-button" onClick={onClose}>Continue in background</button></> : <><button className="secondary-button" onClick={() => setScan(null)}>Another source</button><button className="primary-button" onClick={onClose}>Done</button></>}</div>
    </> : <>
      <div className="source-tabs">
        <button className={smb ? "" : "active"} onClick={() => setSmb(false)}><Server size={17} /> Local or cloud folder</button>
        {state.windows && <button className={smb ? "active" : ""} onClick={() => { setSmb(true); setSource("\\\\"); }}><Network size={17} /> Network share</button>}
      </div>
      <label>Path<span>{smb ? "for example \\\\server\\share\\folder" : "Folder or single file on the computer the service runs on"}</span><input autoFocus value={source} onChange={(e) => setSource(e.target.value)} /></label>
      {!smb && listing && <div className="folder-list" aria-label="Choose folder">
        {listing.parent !== null && <button onClick={() => browse(listing.parent || "")}><CornerLeftUp size={15} /> One level up</button>}
        {listing.folders.map((f) => <button key={f.path + f.name} onClick={() => browse(f.path)}><Folder size={15} /> {f.name}</button>)}
      </div>}
      {smb && <div className="form-row"><label>User name<span>Leave empty for the signed-in account</span><input value={username} autoComplete="off" onChange={(e) => setUsername(e.target.value)} placeholder="DOMAIN\user" /></label><label>Password<span>Is not stored</span><input type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} /></label></div>}
      <div className="form-row"><label>Maximum number of files<span>1 to 500,000</span><input type="number" min="1" max="500000" value={maxFiles} onChange={(e) => setMaxFiles(e.target.value)} /></label><label className="check-label"><input type="checkbox" checked={hashFiles} onChange={(e) => setHashFiles(e.target.checked)} /><span><strong>SHA-256 checksum</strong><small>Up to 50 MB per file, takes longer</small></span></label></div>
      <div className="scan-note"><ShieldCheck size={17} /><p>File data, Windows permissions, author and sensitivity label are recorded. File contents are not stored during the scan.</p></div>
      <ErrorLine text={error} />
      <div className="modal-actions"><button className="secondary-button" onClick={onClose}>Cancel</button><button className="primary-button" disabled={!source.trim()} onClick={start}><FolderSearch size={16} /> Start scan</button></div>
    </>}
  </div></div>;
}
