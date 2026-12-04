# `gomac-tourguide` — Puka Shell Tour Guide

Standalone Hub Phase A service for GOMAC: wraps `agy` (`stream-json`), injects live `gps/phone/*` MQTT context, runs `@@GOMAC` UI-bridge actions & `"mode":"inject"` spatial lookups, loads Markdown skills, and serves a phone-first continuous chat UI over `127.0.0.1:8092` (Tailscale Serve only).

---

## Development, Tests & UI Preview

```bash
cd src/tools/gomac-tourguide
npm ci
npm run typecheck
npm run build
npm test
npm run test:e2e
```

### UI Preview with Mock `agy`
To preview the live chat UI (including Markdown, Leaflet map pins, place cards, and thought/tool indicators) without live `agy` credentials:

```bash
cd src/tools/gomac-tourguide
npm run build
TOURGUIDE_WORKSPACE=/tmp/tourguide-preview AGY_BINARY=./scripts/mock-agy-demo.mjs node dist/index.js
```

## Environment Variables

| Variable | Default | Purpose |
|---|---|---|
| `TOURGUIDE_HOST` | `127.0.0.1` | Bind address (must remain loopback) |
| `TOURGUIDE_PORT` | `8092` | HTTP/SSE port |
| `TOURGUIDE_ORIGIN` | *(unset)* | Optional explicit origin allowlist behind `tailscale serve` |
| `TOURGUIDE_WORKSPACE` | `/var/lib/gomac-tourguide/workspace` | Workspace for `INSTRUCTIONS.md`, `notes/`, `skills/`, `sessions/` |
| `MQTT_URL` | `mqtt://127.0.0.1:1883` | Mosquitto broker URL |
| `MQTT_USER` | `gomac-tourguide` | Mosquitto username |
| `MQTT_PASS` | *(empty)* | Mosquitto password (never passed to `agy` child env) |
| `GPS_STALE_MS` | `300000` | Age threshold before GPS fix is treated as stale |
| `VEHICLE_NAME` | `Gomtuu` | Vehicle name in agent prompt (`sync:agent`) |
| `VEHICLE_DESC` | `configured camper van` | Vehicle description in agent prompt (`sync:agent`) |
| `AGY_BINARY` | *(auto-detect)* | Optional explicit path to `agy` |

---

## To Deploy a Merged Change (TheFlea)

Build in a separate worktree (do **not** build in `/home/scott/gomac-deploy` — the dashboard serves its `public/` from that checkout), install production dependencies as a non-root user with `--ignore-scripts`, copy runtime files to `/opt/gomac/tourguide`, sync the agent definition at deploy time, and restart:

```bash
git -C /home/scott/gomac-deploy fetch origin
git -C /home/scott/gomac-deploy worktree add --detach /home/scott/gomac-tourguide-build origin/main
cd /home/scott/gomac-tourguide-build/src/tools/gomac-tourguide
npm ci
npm run build
npm test

# Install production-only dependencies as non-root with --ignore-scripts before copying:
rm -rf /tmp/tourguide-prod-stage
mkdir -p /tmp/tourguide-prod-stage
cp package.json package-lock.json /tmp/tourguide-prod-stage/
npm --prefix /tmp/tourguide-prod-stage ci --omit=dev --ignore-scripts

sudo mkdir -p /opt/gomac/tourguide
sudo rsync -a --delete dist public skills scripts package.json package-lock.json /tmp/tourguide-prod-stage/node_modules /opt/gomac/tourguide/
sudo chown -R root:gomac-tourguide /opt/gomac/tourguide
sudo chmod -R a+rX /opt/gomac/tourguide
rm -rf /tmp/tourguide-prod-stage

# Deploy-time agent definition sync (service only reads it at runtime):
sudo -u gomac-tourguide AGY_AGENTS_DIR=/var/lib/gomac-tourguide/home/.gemini/config/agents \
  node /opt/gomac/tourguide/scripts/sync-agent.mjs

sudo systemctl restart gomac-tourguide
curl -s http://127.0.0.1:8092/api/status

# Clean up the temporary build worktree:
git -C /home/scott/gomac-deploy worktree remove /home/scott/gomac-tourguide-build
```

---

## TheFlea System-Level Handoff (TheFlea Session Only)

System-level configuration is owned by the TheFlea session (not GOMAC code PRs):

1. **System user & directories (must be pre-created):**
   - Create system user `gomac-tourguide` (no login shell).
   - Create `/opt/gomac/tourguide` (readable by `gomac-tourguide`) and any `sudo` rule for `scott` to sync runtime artifacts.
   - Pre-create `/var/lib/gomac-tourguide/home` (`HOME`, owned by `gomac-tourguide`), `/var/lib/gomac-tourguide/home/.gemini/config` (with `agents/gomac-tourguide.md`), `/var/lib/gomac-tourguide/workspace` (`TOURGUIDE_WORKSPACE`, owned by `gomac-tourguide`), and `/var/lib/gomac-tourguide/workspace/.gemini` (empty directory owned by `root:root`, mode `0555`, so `agy` cannot create project-level overrides there). Do **not** pre-create `settings.json` before sign-in; `agy` writes the trusted-workspace entry into it during sign-in.
2. **`agy` CLI auth & `settings.json` lockdown:** Install `agy`, authenticate once as `gomac-tourguide` with `HOME=/var/lib/gomac-tourguide/home` (accept the workspace trust prompt so `agy` writes `$HOME/.gemini/antigravity-cli/settings.json`), then lock down `settings.json` so the read-only mount applies:
   ```bash
   sudo chown root:gomac-tourguide /var/lib/gomac-tourguide/home/.gemini/antigravity-cli/settings.json
   sudo chmod 0640 /var/lib/gomac-tourguide/home/.gemini/antigravity-cli/settings.json
   ```
3. **Read-only `agy` permission/config paths (mount read-only in `systemd`):**
   Empirical inventory from `agy 1.5.18` (Windows) and `agy 1.5.20` (TheFlea):
   - `$HOME/.gemini/antigravity-cli/settings.json` — global `agy` settings (**Verified** present in `agy 1.5.18`; overrides `--mode` if set to `always-proceed`). Created by `agy` sign-in and locked down (`root:gomac-tourguide`, `0640`) so `ReadOnlyPaths` needs no `-` prefix.
   - `$HOME/.gemini/config/` — includes `agents/gomac-tourguide.md` (**Verified** `agy 1.5.18` resolves `--agent` from here), `config.json`, and `mcp_config.json`. Mounting `.gemini/config` read-only is **Verified** safe on `agy 1.5.20` (TheFlea).
   - `$TOURGUIDE_WORKSPACE/.gemini/` — **Verified** on `agy 1.5.18` (Windows) that `cwd/.gemini/config/agents/` is **not** loaded (`unknown agent "local-probe-agent"`). Whether `cwd/.gemini/settings.json` is honored is **Unverified** — pre-create it empty and mount read-only.
4. **Mosquitto ACL:** Create Mosquitto user `gomac-tourguide` with read-only access to `gps/phone/#` and each telemetry prefix the guide should see (for example `victron-ble/#`, `starlink/#`). The service subscribes to `#`, and the broker silently drops topics the ACL doesn't allow. Restart the service after changing the ACL so it receives retained values.
5. **Systemd unit (`/etc/systemd/system/gomac-tourguide.service`):**
   ```ini
   [Unit]
   Description=GOMAC Puka Shell Tour Guide
   After=network-online.target mosquitto.service

   [Service]
   User=gomac-tourguide
   Group=gomac-tourguide
   StateDirectory=gomac-tourguide
   Environment=HOME=/var/lib/gomac-tourguide/home
   Environment=TOURGUIDE_WORKSPACE=/var/lib/gomac-tourguide/workspace
   EnvironmentFile=-/etc/gomac/tourguide.env
   WorkingDirectory=/opt/gomac/tourguide
   ExecStart=/usr/bin/node /opt/gomac/tourguide/dist/index.js
   Restart=on-failure
   RestartSec=5
   ProtectSystem=strict
   ProtectHome=yes
   PrivateTmp=yes
   ReadWritePaths=/var/lib/gomac-tourguide
   ReadOnlyPaths=/var/lib/gomac-tourguide/home/.gemini/antigravity-cli/settings.json /var/lib/gomac-tourguide/home/.gemini/config /var/lib/gomac-tourguide/workspace/.gemini

   [Install]
   WantedBy=multi-user.target
   ```
6. **Tailscale Serve (never Funnel):**
   ```bash
   sudo tailscale serve --bg --https=8092 http://127.0.0.1:8092
   tailscale serve status
   tailscale funnel status   # confirm port 8092 is NOT on Funnel
   ```
7. **Post-Setup Isolation Verification (run inside the exact `systemd` sandbox from the unit file):**
   ```bash
   UNIT=/etc/systemd/system/gomac-tourguide.service
   prop() { grep -E "^$1=" "$UNIT" | head -n1 | cut -d= -f2-; }
   sudo systemd-run --wait --pipe \
     -p User="$(prop User)" -p Group="$(prop Group)" \
     -p ProtectSystem="$(prop ProtectSystem)" -p ProtectHome="$(prop ProtectHome)" \
     -p PrivateTmp="$(prop PrivateTmp)" \
     -p ReadWritePaths="$(prop ReadWritePaths)" -p ReadOnlyPaths="$(prop ReadOnlyPaths)" \
     -E HOME=/var/lib/gomac-tourguide/home \
     -E TOURGUIDE_WORKSPACE=/var/lib/gomac-tourguide/workspace \
     /usr/bin/node /opt/gomac/tourguide/scripts/verify-standard-isolation.mjs
   ```
