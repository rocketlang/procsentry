#!/usr/bin/env node
// procsentry — the supervisor sanity-check. Runs alongside systemd/PM2; tells the truth they can't.
// Usage: procsentry [audit] [--json] · procsentry live <pid> · procsentry port <port>
import { auditHost, isAlive, procState, listeners, systemdUnit, ppidOf } from '../lib/checks.mjs';

const args = process.argv.slice(2);
const cmd = (args[0] && !args[0].startsWith('--')) ? args[0] : 'audit';
const json = args.includes('--json');

if (cmd === 'live') {
  const pid = parseInt(args[1], 10);
  if (!pid) { console.error('usage: procsentry live <pid>'); process.exit(2); }
  const r = { pid, alive: isAlive(pid), state: procState(pid), supervisor: systemdUnit(pid) || null, ppid: ppidOf(pid) };
  console.log(json ? JSON.stringify(r) : `pid ${pid}: ${r.alive ? 'ALIVE' : 'NOT ALIVE'} (state ${r.state || '—'})${r.supervisor ? ' · supervised by ' + r.supervisor : r.ppid === 1 ? ' · orphan (ppid 1, no supervisor)' : ''}`);
  process.exit(r.alive ? 0 : 1);
}

if (cmd === 'port') {
  const p = parseInt(args[1], 10);
  if (!p) { console.error('usage: procsentry port <port>'); process.exit(2); }
  const l = listeners().find((x) => x.port === p);
  if (!l) { console.log(json ? '{}' : `no listener on port ${p}`); process.exit(0); }
  const r = { ...l, alive: isAlive(l.pid), supervisor: systemdUnit(l.pid) || '(none)' };
  console.log(json ? JSON.stringify(r, null, 2) : `port ${p}: pid ${l.pid} (${l.comm}) — ${r.alive ? 'alive' : 'DEFUNCT'} · supervisor ${r.supervisor}`);
  process.exit(r.alive ? 0 : 1);
}

// audit (default)
const f = auditHost();
const high = f.filter((x) => x.sev === 'HIGH').length;
if (json) { console.log(JSON.stringify({ findings: f, high, total: f.length }, null, 2)); process.exit(high ? 1 : 0); }
if (!f.length) { console.log('procsentry: ✓ no supervision drift — every listener truly alive, singly-supervised, no crash-storms.'); process.exit(0); }
console.log(`procsentry — ${f.length} finding(s), ${high} HIGH:\n`);
for (const x of f.sort((a, b) => (a.sev === 'HIGH' ? -1 : 1))) console.log(`  [${x.sev}] ${x.kind}: ${x.msg}`);
console.log(`\nprocsentry runs alongside your supervisor — it doesn't replace it, it tells you when it's lying.`);
process.exit(high ? 1 : 0);
