import { useEffect, useState, type FormEvent } from "react";
import { type PageProps, type Role, api, date, message } from "./api";
import { ErrorLine, Heading } from "./parts";

const ROLES: Record<Role, string> = { reader: "Reader", reviewer: "Reviewer", admin: "Administrator" };
type User = { id: number; name: string; role: Role; active: number };
type Rules = { terms: Record<string, string[]>; labels: Record<string, string>; changed?: number };
type Audit = { id: number; occurred_at: string; actor: string; action: string; detail: string };

export function Rules({ state, say, reload }: PageProps) {
  const admin = state.user?.role === "admin";
  const [terms, setTerms] = useState<Record<string, string>>({});
  const [labels, setLabels] = useState("");
  const [name, setName] = useState("");
  const [result, setResult] = useState<{ level: string; source: string } | null>(null);
  const [error, setError] = useState("");
  const fill = (r: Rules) => { setTerms(Object.fromEntries(Object.entries(r.terms).map(([k, v]) => [k, v.join("\n")]))); setLabels(Object.entries(r.labels).map(([k, v]) => `${k} = ${v}`).join("\n")); };
  useEffect(() => { api<Rules>("rules").then(fill).catch((e) => setError(message(e))); }, []);

  async function save() {
    setError("");
    try {
      const map: Record<string, string> = {};
      for (const line of labels.split("\n").filter((l) => l.trim())) {
        const at = line.lastIndexOf("=");
        if (at < 1) throw new Error(`Line “${line}”: Please write “Label = Level”.`);
        map[line.slice(0, at).trim()] = line.slice(at + 1).trim();
      }
      const saved = await api<Rules>("rules", "PUT", { terms: Object.fromEntries(state.levels.map((l) => [l, (terms[l] || "").split("\n").map((t) => t.trim()).filter(Boolean)])), labels: map });
      fill(saved); reload();
      say(`Rules saved, ${saved.changed} files reclassified`);
    } catch (e) { setError(message(e)); }
  }
  return <>
    <Heading over="RULES" title="Classification" text="Terms are searched for as whole words in file and folder names." />
    <div className="settings-grid">
      {[...state.levels].reverse().map((level) => <div className="panel form-card" key={level}><h2>{level}</h2><label className="field">Terms, one per line<textarea rows={6} readOnly={!admin} value={terms[level] || ""} onChange={(e) => setTerms({ ...terms, [level]: e.target.value })} /></label></div>)}
      <div className="panel form-card"><h2>Assign sensitivity labels</h2><p>For labels whose name does not state the level. Name or identifier, for example “C3 = Confidential”.</p><label className="field">Assignments, one per line<textarea rows={4} readOnly={!admin} value={labels} onChange={(e) => setLabels(e.target.value)} /></label></div>
      <div className="panel form-card"><h2>Try the saved rules</h2><p>Order: label, then file name, then the nearest folder. Manual classifications are kept.</p>
        <label className="field">File with folder<input value={name} placeholder="HR\Confidential list.xlsx" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && test()} /></label>
        <div className="actions"><button className="secondary-button" disabled={!name} onClick={test}>Test</button>{result && <strong>{result.level}</strong>}{result && <span className="muted-text">{result.source}</span>}</div></div>
      <div className="form-card wide">{admin ? <button className="primary-button" onClick={save}>Save and apply rules</button> : <p>Only administrators can make changes.</p>}<ErrorLine text={error} /></div>
    </div>
  </>;
  function test() { api<{ level: string; source: string }>("rules/test", "POST", { name }).then(setResult).catch((e) => setError(message(e))); }
}

export function Settings({ state, say }: PageProps) {
  const admin = state.user?.role === "admin";
  const [users, setUsers] = useState<User[]>([]);
  const [audit, setAudit] = useState<Audit[]>([]);
  const [errors, setErrors] = useState({ own: "", users: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (admin) { api<User[]>("users").then(setUsers).catch(() => undefined); api<Audit[]>("audit").then(setAudit).catch(() => undefined); } }, [admin]);

  const submit = (key: "own" | "users", work: (data: Record<string, string>) => Promise<void>) => async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    try { await work(Object.fromEntries(new FormData(form)) as Record<string, string>); form.reset(); setErrors({ ...errors, [key]: "" }); } catch (e) { setErrors({ ...errors, [key]: message(e) }); }
  };
  const update = (user: User, change: object) => api<User[]>(`users/${user.id}`, "PATCH", change).then((list) => { setUsers(list); setErrors({ ...errors, users: "" }); }).catch((e) => setErrors({ ...errors, users: message(e) }));
  async function sync() {
    setBusy(true);
    try { say(`${(await api<{ synced: number }>("cloud-search/sync", "POST")).synced} records synchronized`); } catch (e) { say(message(e), true); } finally { setBusy(false); }
  }

  return <>
    <Heading over="ADMINISTRATION" title="Settings" text="Account, users and log." />
    <div className="settings-grid">
      <form className="panel form-card" onSubmit={submit("own", async (d) => { await api("password", "POST", d); say("Password changed"); })}><h2>Your password</h2>
        <label className="field">Current password<input type="password" name="current" autoComplete="current-password" required /></label>
        <label className="field">New password<small>At least 12 characters</small><input type="password" name="next" autoComplete="new-password" minLength={12} required /></label>
        <ErrorLine text={errors.own} /><div className="actions"><button className="primary-button">Change</button></div></form>
      {admin && <form className="panel form-card" onSubmit={submit("users", async (d) => { setUsers(await api<User[]>("users", "POST", d)); say("User created"); })}><h2>Create user</h2>
        <label className="field">Name<input name="name" autoComplete="off" required /></label>
        <label className="field">Initial password<small>At least 12 characters</small><input type="password" name="password" autoComplete="new-password" minLength={12} required /></label>
        <label className="field">Role<select name="newRole">{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <ErrorLine text={errors.users} /><div className="actions"><button className="primary-button">Create</button></div></form>}
      {admin && <div className="panel form-card wide"><h2>Users</h2><p>Readers see the inventory and reports. Reviewers can also classify. Administrators scan and manage.</p><table className="list-table"><thead><tr><th>Name</th><th>Role</th><th>Status</th></tr></thead><tbody>
        {users.map((u) => <tr key={u.id}><td>{u.name}</td><td><select aria-label={`Role of ${u.name}`} value={u.role} onChange={(e) => update(u, { newRole: e.target.value })}>{Object.entries(ROLES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></td><td>{u.active ? "active" : "blocked"} · <button className="link-button" onClick={() => update(u, { enabled: !u.active })}>{u.active ? "block" : "unblock"}</button></td></tr>)}</tbody></table></div>}
      {admin && <div className="panel form-card wide"><h2>Azure AI Search</h2><p>Optional: sends names, paths, authors and classifications to the configured search service, no contents. Set it up with the environment variables AZURE_SEARCH_ENDPOINT, AZURE_SEARCH_KEY and AZURE_SEARCH_INDEX.</p><div className="actions"><button className="secondary-button" disabled={!state.azure || busy} onClick={sync}>{state.azure ? "Send metadata now" : "Not set up"}</button></div></div>}
      {admin && <div className="panel form-card wide"><h2>Log</h2><div className="table-wrap"><table className="list-table"><thead><tr><th>Time</th><th>Who</th><th>Action</th><th>Details</th></tr></thead><tbody>{audit.slice(0, 60).map((a) => <tr key={a.id}><td>{date(a.occurred_at)}</td><td>{a.actor}</td><td>{a.action}</td><td>{a.detail}</td></tr>)}</tbody></table></div></div>}
    </div>
  </>;
}
