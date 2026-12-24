// Calls to Windows. Paths and credentials go through standard input, never through the command line.
import { spawn } from "node:child_process";
import path from "node:path";

const POWERSHELL = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
const READ = "$ErrorActionPreference='Stop';$in=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd().Trim()))|ConvertFrom-Json;";
const WRITE = "[Console]::Out.Write([Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $out -Depth 6 -Compress))))";

export function powershell(script, input, timeout = 60000) {
  return new Promise((resolve, reject) => {
    // Without PSModulePath from PowerShell 7, otherwise Windows PowerShell loads the wrong modules
    const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => key.toLowerCase() !== "psmodulepath"));
    const child = spawn(POWERSHELL, ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(READ + script + WRITE, "utf16le").toString("base64")],
      { windowsHide: true, env, stdio: ["pipe", "pipe", "ignore"] });
    const timer = setTimeout(() => child.kill(), timeout);
    const chunks = [];
    child.stdout.on("data", (chunk) => chunks.push(chunk));
    child.stdin.on("error", () => {});
    child.on("error", (error) => { clearTimeout(timer); reject(error); });
    child.on("close", (code) => {
      clearTimeout(timer);
      try {
        if (code !== 0) throw new Error("PowerShell call failed");
        resolve(JSON.parse(Buffer.from(Buffer.concat(chunks).toString("ascii"), "base64").toString("utf8")));
      } catch (error) { reject(error); }
    });
    child.stdin.end(Buffer.from(JSON.stringify(input), "utf8").toString("base64"));
  });
}

const WIDE = { "S-1-1-0": "Everyone", "S-1-5-11": "Authenticated users", "S-1-5-7": "Anonymous", "S-1-5-2": "Network users", "S-1-5-32-546": "Guests" };
const SMALL = { "S-1-5-32-545": "Users", "S-1-5-4": "Interactive users" };
const WRITE_BITS = 0x2 | 0x4 | 0x40 | 0x10000 | 0x40000 | 0x80000 | 0x10000000 | 0x40000000;
const READ_BITS = 0x1 | 0x10000000 | 0x80000000;

// Groups are recognized by their identifier (SID), so this does not depend on the Windows language
export function broadAccess(entries) {
  const denied = new Map(), found = new Map();
  for (const { sid, mask, allow } of entries) if (!allow) denied.set(sid, (denied.get(sid) || 0) | mask);
  for (const { sid, mask, allow } of entries) {
    const group = WIDE[sid] || SMALL[sid] || (/^S-1-5-21-.*-513$/.test(sid) ? "Domain users" : "");
    if (!allow || !group) continue;
    const rights = mask & ~(denied.get(sid) || 0);
    if (!(rights & (READ_BITS | WRITE_BITS))) continue;
    const old = found.get(group);
    found.set(group, { group, wide: !SMALL[sid], write: Boolean(old?.write || rights & WRITE_BITS) });
  }
  return [...found.values()];
}

const ACL = `$out=@(foreach($p in $in.paths){try{$q=$p;if($p.Length -gt 240){if($p.StartsWith('\\\\')){$q='\\\\?\\UNC\\'+$p.Substring(2)}else{$q='\\\\?\\'+$p}}
$a=[IO.File]::GetAccessControl($q);$e=@(foreach($r in $a.GetAccessRules($true,$true,[Security.Principal.SecurityIdentifier])){[pscustomobject]@{sid=$r.IdentityReference.Value;mask=[int]$r.FileSystemRights;allow=($r.AccessControlType -eq 'Allow');inherited=$r.IsInherited}})
$s=$a.GetOwner([Security.Principal.SecurityIdentifier]);$o=$s.Value;try{$o=$s.Translate([Security.Principal.NTAccount]).Value}catch{}
if($in.names){foreach($x in $e){$n=$x.sid;try{$n=(New-Object Security.Principal.SecurityIdentifier $x.sid).Translate([Security.Principal.NTAccount]).Value}catch{};$x|Add-Member name $n;$x|Add-Member rights ([string][Security.AccessControl.FileSystemRights]$x.mask)}}
[pscustomobject]@{ok=$true;owner=$o;entries=$e}}catch{[pscustomobject]@{ok=$false;owner='';entries=@()}}});`;

export async function readAcls(paths, names = false) {
  if (process.platform !== "win32") return paths.map(() => ({ ok: false, owner: "", entries: [] }));
  const result = await powershell(ACL, { paths, names }, 120000);
  return Array.isArray(result) ? result : [result];
}

export async function connectShare(source, username, password) {
  const share = source.match(/^\\\\[^\\]+\\[^\\]+/)?.[0];
  if (process.platform !== "win32" || !share) throw new Error("Signing in is only possible for Windows shares.");
  await powershell("New-SmbMapping -RemotePath $in.share -UserName $in.username -Password $in.password -Persistent $false|Out-Null;$out='ok';", { share, username, password }, 30000);
  return () => powershell("Remove-SmbMapping -RemotePath $in.share -Force -Confirm:$false|Out-Null;$out='ok';", { share }, 15000).catch(() => {});
}
