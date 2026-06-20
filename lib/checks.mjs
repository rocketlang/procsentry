// procsentry/lib/checks.mjs — the supervisor sanity-check. Pure Linux (/proc + ss + systemd),
// zero dependencies, no domain coupling. Tells a zombie from a live process, catches crash-storms,
// duplicate supervision, and leaked unsupervised listeners — the things PM2/systemd can't see.
import { execSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';

const sh = (c) => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 8000 }); } catch { return ''; } };

// /proc/<pid>/stat state char (R/S/D/Z/X). comm can contain spaces/parens → slice after last ')'.
export function procState(pid) {
  try { const st = readFileSync(`/proc/${pid}/stat`, 'utf8'); return st.slice(st.lastIndexOf(')') + 2).trim()[0] || null; } catch { return null; }
}
// zombie-aware liveness: a defunct (Z) or dead (X/x) process is NOT alive, even if the pid exists.
export function isAlive(pid) { const s = procState(pid); return !!s && !'ZXx'.includes(s); }
export function ppidOf(pid) { try { const st = readFileSync(`/proc/${pid}/stat`, 'utf8'); return parseInt(st.slice(st.lastIndexOf(')') + 2).trim().split(/\s+/)[1], 10); } catch { return null; } }

// TCP listeners → [{port, pid, comm}]
export function listeners() {
  const out = [];
  for (const line of sh('ss -tlnpH').split('\n').filter(Boolean)) {
    const pm = line.match(/:(\d+)\s/), idm = line.match(/pid=(\d+)/), cm = line.match(/users:\(\("([^"]+)"/);
    if (pm && idm) out.push({ port: +pm[1], pid: +idm[1], comm: cm ? cm[1] : '' });
  }
  return out;
}
// the systemd .service unit supervising a pid (via cgroup), or null if none.
export function systemdUnit(pid) {
  const m = sh(`cat /proc/${pid}/cgroup`).match(/system\.slice\/([^/\s]+\.service)/);
  return m ? m[1] : null;
}

// Full host audit. Returns findings[]. Domain-agnostic.
export function auditHost(opts = {}) {
  const CRASH = opts.crashStorm || 50;
  const findings = [];

  // 1) zombies — a parent leaking defunct children
  let pids = []; try { pids = readdirSync('/proc').filter((d) => /^\d+$/.test(d)); } catch {}
  const zc = pids.filter((p) => procState(p) === 'Z').length;
  if (zc > 0) findings.push({ sev: 'MED', kind: 'zombies', count: zc, msg: `${zc} zombie (defunct) process(es) not reaped — a parent is leaking children.` });

  // 2) crash-storms — the 92,288× signature, invisible until journald dies
  const units = sh('systemctl list-units --type=service --all --no-legend').split('\n')
    .map((l) => l.replace(/^[●*\s]+/, '').split(/\s+/)[0]).filter((u) => u && u.endsWith('.service'));
  for (const u of units) {
    const nr = parseInt((sh(`systemctl show ${u} -p NRestarts --value`) || '').trim() || '0', 10) || 0;
    if (nr <= CRASH) continue;
    // NRestarts is CUMULATIVE since boot. A high count with the unit currently stable is HISTORY,
    // not an active storm — only flag HIGH when it's actually flapping right now (honest severity).
    const active = (sh(`systemctl show ${u} -p ActiveState --value`) || '').trim();
    const sub = (sh(`systemctl show ${u} -p SubState --value`) || '').trim();
    const flapping = active === 'failed' || active === 'activating' || sub === 'auto-restart' || sub === 'start';
    if (flapping) findings.push({ sev: 'HIGH', kind: 'crash-storm', unit: u, restarts: nr, msg: `${u} restarted ${nr}× and is currently ${active}/${sub} — an ACTIVE crash-loop.` });
    else findings.push({ sev: 'MED', kind: 'high-restart-history', unit: u, restarts: nr, msg: `${u} restarted ${nr}× (now ${active}/${sub}, stable) — was flapping; investigate the cause, not a live storm.` });
  }

  // 3) listeners: zombie-listener (looks up, isn't) + orphan-listener (leaked, unsupervised)
  const ls = listeners();
  for (const l of ls) {
    if (!isAlive(l.pid)) { findings.push({ sev: 'HIGH', kind: 'zombie-listener', port: l.port, pid: l.pid, msg: `port ${l.port} held by pid ${l.pid} which is defunct — looks up, isn't.` }); continue; }
    if (!systemdUnit(l.pid) && ppidOf(l.pid) === 1)
      findings.push({ sev: 'MED', kind: 'orphan-listener', port: l.port, pid: l.pid, comm: l.comm, msg: `port ${l.port} (${l.comm || 'pid ' + l.pid}) is reparented to init and under no supervisor — a leaked daemon nothing will restart or reap.` });
  }

  // 4) duplicate listeners on one port — possible duplicate supervision
  const byPort = {};
  for (const l of ls) (byPort[l.port] = byPort[l.port] || new Set()).add(l.pid);
  for (const [port, set] of Object.entries(byPort)) if (set.size > 1)
    findings.push({ sev: 'MED', kind: 'dup-listener', port: +port, pids: [...set], msg: `port ${port} has ${set.size} distinct listener pids — possible duplicate supervision.` });

  return findings;
}
