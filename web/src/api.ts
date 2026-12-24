export type Role = "reader" | "reviewer" | "admin";
export type State = { product: { name: string }; setupNeeded: boolean; user: { name: string; role: Role } | null; csrf: string; levels: string[]; categories: string[]; roots: string[]; azure: boolean; windows: boolean };
export type FileRow = {
  id: string; path: string; name: string; extension: string; category: string; size: number; modified_at: string; created_at: string; author: string; owner: string;
  broad: string; acl_state: string; label: string; label_id: string; classification: string; classification_source: string; risk_score: number; hash: string; present: number;
  [extra: string]: unknown;
};
export type EventRow = { id: number; path: string; event_type: string; field_name: string | null; old_value: string | null; new_value: string | null; actor: string; occurred_at: string };
export type Scan = { id: string; source: string; status: string; files_found: number; errors: number; message: string; started_at?: string; actor?: string };
export type Filters = Record<string, string>;
export type PageProps = { state: State; say: (text: string, bad?: boolean) => void; open: (file: FileRow) => void; go: (page: string, filters?: Filters) => void; stamp: number; reload: () => void };

export const NONE = "Not classified";
let csrf = "";
export const setCsrf = (value: string) => { csrf = value; };
export const apiUrl = (path: string) => new URL(`api/${path}`, document.baseURI).href;

export async function api<T = unknown>(path: string, method = "GET", body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(apiUrl(path), { method, headers: method === "GET" ? {} : { "Content-Type": "application/json", "X-CSRF": csrf }, body: method === "GET" ? undefined : JSON.stringify(body ?? {}) });
  } catch { throw new Error("The service cannot be reached."); }
  const data = await response.json().catch(() => ({}));
  if (response.status === 401 && !["login", "state"].includes(path)) window.dispatchEvent(new Event("signedout"));
  if (!response.ok) throw new Error(data.error || "The request failed.");
  return data as T;
}

export const message = (error: unknown) => (error instanceof Error ? error.message : "Unknown error");
export const number = (value = 0) => value.toLocaleString("en-GB");
export const date = (value?: string | null) => (value ? new Date(value).toLocaleString("en-GB", { dateStyle: "short", timeStyle: "short" }) : "—");
export function bytes(value = 0) {
  const units = ["B", "KB", "MB", "GB", "TB"], i = value ? Math.min(Math.floor(Math.log(value) / Math.log(1024)), 4) : 0;
  return `${(value / 1024 ** i).toLocaleString("en-GB", { maximumFractionDigits: 1 })} ${units[i]}`;
}
export const query = (filters: Filters) => new URLSearchParams(Object.entries(filters).filter(([, v]) => v && v !== "All")).toString();
export const tone = (level: string) => ({ "Strictly confidential": "critical", Confidential: "confidential", Internal: "internal", Public: "public" })[level] || "unclassified";
export const broad = (file: FileRow) => JSON.parse(file.broad || "[]") as { group: string; write: boolean }[];
