# Compute Hub — Current State & Access

This doc bridges `gomac-project-overview.md`'s design ("what and why") and
`gomac-hub-spec.md`'s implementation spec ("how") with what's *actually
running* on the physical hardware right now. Design docs describe intent;
this one describes reality, and will drift out of date the moment
something changes — verify against the live machine before trusting a
claim here, don't just cite this file. Written 2026-08-29 for a new agent
being briefed onto this project, so it can go look at things itself
instead of taking this doc's word for it.

**TheFlea** is the name of the physical 8GB Raspberry Pi 5 that is this
project's compute hub — see System Architecture in
`gomac-project-overview.md`. It also carries its own IT/DevOps history
(security hardening, connectivity monitoring, etc.) predating this
project, tracked separately and not duplicated here.

## Domain separation — how this gets worked going forward

Scott deliberately keeps two separate working domains, each with its own
agent session and its own rules: **TheFlea** (an ongoing IT/DevOps
context — hardening, telemetry collectors, general machine upkeep) and
**GOMAC** (this repo — design/spec phase, its own `CLAUDE.md`: branches +
PRs, no AI attribution, tests once code exists). He's now actively
starting to enforce that separation in practice, having spent 2026-08-29
deliberately testing where the boundary breaks down.

**Why this is genuinely hard, not just a preference**: the two domains
are tightly coupled by necessity — GOMAC's actual deliverable has to run
*on* TheFlea, so testing/deploying it inherently touches TheFlea's live
system state (Mosquitto, Home Assistant, systemd). A GOMAC-focused
session that starts editing TheFlea's live config to test something
inherits TheFlea's IT-ops context it was never meant to carry, and the
reverse also happens: TheFlea-side work can end up building actual GOMAC
features informally, under the wrong rules, with no PR/review.

**Concrete example of exactly that happening**: earlier the same day this
doc was first written, a TheFlea-side session built a working custom
Home Assistant `media_player` integration
(`media_player.audio_feed_media_player`, device "Audio Feed") for
pianobar/Pandora control — real, deployed, working — entirely outside
this repo, under TheFlea's rules, not GOMAC's. That's now the same
problem `src/integrations/pianobar/notes/pandora-mqtt-spec.md`'s Pandora adapter is designing "for
real," in TypeScript, as part of `bridge-daemon-spec.md`'s daemon. These
two will need reconciling once the real adapter is built — most likely
retiring the ad hoc TheFlea-side integration in favor of the designed
one, not running both. **Don't assume the ad hoc integration is gone or
current** — check `/opt/homeassistant/config/custom_components/mediaplayer_mqtt/`
on TheFlea directly if this matters to what you're building.

**The working model going forward**: GOMAC code and design decisions
stay in this repo, built through GOMAC-focused sessions, following this
repo's own rules fully. The only thing that crosses into TheFlea's domain
is a narrow, explicit deployment step, not an agent freely making live
system changes on TheFlea mid-development the way the example above
happened.

**The deployment contract (decided 2026-10-17)** is split by ownership:

- **A GOMAC session running on TheFlea deploys GOMAC's own services**:
  the dashboard and the bridge daemons (`gomac-*` systemd units, run from
  the `/home/scott/gomac-deploy` checkout). That covers moving the
  checkout to a commit already on `main`, building, running the tests, and
  restarting those services. Those commands are pre-approved in
  TheFlea's local Claude Code settings, which aren't part of this repo.
- **The TheFlea session keeps everything system-level**: the Victron
  collector, Home Assistant, Mosquitto, Tailscale Serve/Funnel, the
  firewall, systemd unit and env files, and anything that isn't GOMAC
  code. GOMAC sessions hand those changes over rather than making them.
- **GOMAC sessions in the cloud** (Claude Code on the web) have no path to
  TheFlea at all, so their deploys still go through a person or the
  TheFlea session.


## Where the system-level truth lives

**[ScottKirvan/theFlea-infra](https://github.com/ScottKirvan/theFlea-infra)**
(private) is a snapshot of TheFlea's own files: collectors, systemd units,
firewall tables, the Wi-Fi access point, Mosquitto config and ACL, Home
Assistant config, Cockpit pages. Its `notes/dev/rebuild-runbook.md`,
`notes/dev/mqtt-contract.md` and `docs/guide/` describe how it all fits
together. Its `tools/check-drift.sh` compares the snapshot with the live
machine. This doc's sections below were brought in line with that repo on
2026-12-11 (its snapshot is dated 2026-11-28). Where the two disagree,
theFlea-infra wins, and the live machine wins over both.

## Hardware reality check

- **8GB Pi 5 = TheFlea = the compute hub.** Raspberry Pi OS Lite (Debian
  13 trixie), headless.
- **1GB Pi 5 = GOMAC's display node**, using the existing Pioneer head
  unit as its screen through an Android Auto bridge (decided 2026-12-11,
  see `proposed-headunit.md`). **Not yet provisioned at all**: no OS, no
  bridge software, just a bare board.
- **Wi-Fi radios**: the onboard radio (`brcmfmac`) carries both TheFlea's
  internet uplink (`wlan0`) and the local access point (`ap0`, see below).
  A second USB adapter (Edimax N150, `rtl8xxxu`) is plugged in, but under
  Linux it supports only managed and monitor modes, no AP mode (issue #99).
- **Bluetooth radios**: a USB Bluetooth dongle is used by the Victron
  collector for BLE scanning; the onboard radio is left for audio (the JBL
  GO 2 speaker).

## The local Wi-Fi network ("TheFlea")

- TheFlea always broadcasts **"TheFlea"** (`10.42.0.1/24`), a
  NetworkManager hotspot profile (`TheFlea-AP`, 5 GHz, channel 161
  configured) on a virtual `ap0` interface created by `wlan0-ap0.service`.
  `hostapd` is masked and not used.
- It's the van's network for onboard systems and the way in when TheFlea
  has no uplink: a landing page at `http://10.42.0.1/` (`flea-portal`),
  Cockpit at `https://10.42.0.1:9090` (with WiFi and Bluetooth pages), and
  Home Assistant.
- **Devices on it get no internet through TheFlea** (Docker's `FORWARD
  DROP`). Its DNS answers phones' captive-portal checks with the landing
  page, so phones show "Sign in to network".
- **It shares the onboard radio with the uplink**, so it moves to whatever
  channel the uplink joins and briefly drops its clients each time (issue
  #99, open).
- TheFlea's uplink is whichever network is picked in Cockpit's WiFi page:
  Starlink, campground Wi-Fi, a phone hotspot. `net-watchdog` reconnects
  after a long dropout.

## What's actually running on TheFlea right now

Per theFlea-infra (`docs/guide/whats-running.md`, `notes/dev/mqtt-contract.md`):

- **Mosquitto**: listener `127.0.0.1:1883` only, auth required, and an
  **ACL file is active** (`/etc/mosquitto/acl`). Existing service accounts
  (`victron`, `homeassistant`, `mediaplayer`, `pianobar`, `ping-monitor`,
  `gomac-dashboard`, `starlink`) have full access; `gomac-tourguide` is
  read-only on specific telemetry prefixes. Nothing off-box can reach the
  broker yet.
- **Victron BLE collector** (`victron-ble-monitor.service`, continuous):
  publishes `victron-ble/<mac>/<metric>` on change, about once a second
  per device, plus `availability`, `name` and `model`. Home Assistant gets
  its own per-minute copy on `victron-ble-ha/<mac>/<metric>`, with
  discovery under `homeassistant/sensor/victron_<mac>_<metric>/config`.
  It also writes a per-minute CSV used by the daily email.
- **Starlink collector** (`starlink-monitor.service`): publishes
  `starlink/<metric>` (power every second, status every 5 seconds) and
  `starlink/availability`, plus a per-minute `starlink-ha/` copy. It
  reports offline unless TheFlea is on the Starlink router's Wi-Fi, since
  the dish's API (`192.168.100.1:9200`) is only reachable there. **GPS is
  not obtainable from the dish**: Starlink removed exact GPS from its local
  API in May 2026.
- **Connectivity** (`ping-monitor.timer`, minutely): pings 8.8.8.8,
  1.1.1.1 and the gateway, and publishes `ping-monitor/<target>/rtt_ms` and
  `/success`.
- **Home Assistant** (Container, `homeassistant.service`, `--network=host`):
  reachable on port 8123 from LAN ranges and Tailscale only (nftables
  `fw_homeassistant`). Its automations include `publish_phone_gps_mqtt`,
  which publishes `gps/phone/*` (retained) from the Companion app's
  `device_tracker.pixel_6_pro`. That's the GPS source for the dashboard and
  the tour guide. HA's own Bluetooth integration is left disabled.
- **Audio**: Pandora via `gomac-pianobar.service` (GOMAC's daemon, user
  unit) plus `pianobar-mpris-bridge` and the older ad hoc
  `mediaplayer-mqtt-bridge`; Music Assistant (Docker) with
  `ma-local-audio`. Both play to the JBL GO 2 over Bluetooth, and
  `bt-autoconnect` reconnects it.
- **GOMAC services**: `gomac-dashboard.service` (ports 8090/8091, Funnel
  and Serve) and `gomac-tourguide.service` (port 8092, Serve only).
- **Tailscale** (`theflea.tail6388a4.ts.net`), Cockpit, fail2ban,
  per-port nftables tables, and unattended upgrades with a daily email and
  a separate firmware alert.

## What's explicitly NOT running yet

- ESP32 mesh nodes (none built, no firmware written)
- The core GOMAC hub (the Claude-Code-CLI-wrapped daemon in
  `gomac-hub-spec.md`). Only Hub Phase A, the tour guide, exists.
- Whisper / any voice pipeline
- Victron GX hardware or VenusOS (still not owned)
- Anything on the 1GB Pi
- Off-box access to Mosquitto (LAN or Tailscale)

## How to connect and see things yourself

- **Network**: over Tailscale TheFlea is `theflea` (Cockpit
  `https://theflea:9090`, Home Assistant `http://theflea:8123`). In the
  van, join the "TheFlea" Wi-Fi and use `10.42.0.1`. Ask Scott to add your
  machine to the tailnet if needed.
- **Home Assistant API**: needs a long-lived access token from the HA UI
  (Profile → Security → Long-Lived Access Tokens). None is recorded in
  this repo on purpose.
- **SSH to TheFlea**: ask Scott directly.
- **This repo's own conventions** are in the root `CLAUDE.md`.

## Open items worth knowing about before you go build something

- Issue #99: the local access point drops its clients on every uplink
  channel change, until it moves to an AP-capable USB adapter.
- The one-box-vs-two-box question (does TheFlea end up running
  everything, or does load force splitting roles across the two Pis)
  isn't settled by usage yet.
