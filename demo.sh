#!/usr/bin/env bash
# procsentry demo — fleet-safe, self-contained scenario for asciinema.
# Record with:  asciinema rec procsentry.cast -c "bash demo.sh"
# Shows the killer feature (zombie-aware liveness) + a real port/supervisor read,
# without exposing any real fleet. ~25s.
set -e
P() { printf '\n\033[1;32m$ %s\033[0m\n' "$*"; sleep 1.2; }
say() { printf '\033[0;36m# %s\033[0m\n' "$*"; sleep 1.0; }

clear
say "procsentry — the supervisor sanity-check. Runs alongside systemd/PM2."
sleep 1

say "Is THIS shell truly alive? (reads /proc state, not kill -0)"
P "procsentry live $$"
npx --yes procsentry live $$ || true
sleep 1

say "A dead pid can't fake 'alive' — zombie-aware:"
P "procsentry live 999999"
npx --yes procsentry live 999999 || true
sleep 1

say "Spin a throwaway server, then ask who holds the port + who supervises it:"
( python3 -m http.server 8799 >/dev/null 2>&1 & echo $! > /tmp/_psd.pid ); sleep 1
P "procsentry port 8799"
npx --yes procsentry port 8799 || true
sleep 1
kill "$(cat /tmp/_psd.pid)" 2>/dev/null || true; rm -f /tmp/_psd.pid

say "Audit a host in one command (exit non-zero on HIGH → drop in CI/cron):"
P "procsentry audit"
say "  …flags zombies, crash-storms, duplicate supervision, orphaned listeners."
sleep 1

printf '\n\033[1;32m  npx procsentry\033[0m  —  the status light can'\''t lie.\n\n'
sleep 1.5
