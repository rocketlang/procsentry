// procsentry self-test (no synthetic zombies needed — exercises the truth functions on this host).
import { isAlive, procState, ppidOf, listeners, auditHost } from './lib/checks.mjs';
import assert from 'node:assert';

let n = 0; const ok = (c, m) => { assert.ok(c, m); console.log(`  ✓ ${m}`); n++; };

ok(isAlive(process.pid) === true, 'this process is alive');
ok('RSD'.includes(procState(process.pid)), `this process state is runnable/sleeping (${procState(process.pid)})`);
ok(isAlive(1) === true, 'pid 1 (init) is alive');
ok(isAlive(2 ** 30) === false, 'a non-existent pid is not alive (zombie-aware: no false RUNNING)');
ok(ppidOf(process.pid) > 0, 'ppid resolves');
const ls = listeners(); ok(Array.isArray(ls), `listeners() returns an array (${ls.length} listening ports)`);
const f = auditHost(); ok(Array.isArray(f), `auditHost() returns findings (${f.length})`);
ok(f.every((x) => x.sev && x.kind && x.msg), 'every finding has sev/kind/msg');

console.log(`\nprocsentry: ${n}/${n} tests pass.`);
