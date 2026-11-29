# Puka Shell Tour Guide — Roadmap

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## Overview

Puka Shell Tour Guide is **Phase 1** of the GOMAC Hub. Each milestone is broken into single-concern PRs (one concern per branch/PR per `CLAUDE.md`), keeping module boundaries clean so the harness core can later be shared with `BojuBot` and expanded into full vehicle/systems automation.

---

## Milestone 1: Harness Core & Local CLI Loop

- **PR 1.1 — Package scaffold & `agy` CLI wrapper:** Set up `src/tools/gomtuu-tourguide/` (`package.json`, `tsconfig.json`, `vitest.config.ts`) and implement `antigravity.ts` (`buildAgySpawnArgs`, `stream-json` parser, `--conversation` resume, `agy models`, error/denial classification) with unit tests.
- **PR 1.2 — Custom agent sync & permission ladder:** Implement `~/.gemini/config/agents/gomac-tourguide.md` definition sync and `readonly` / `standard` / `full` mode gating (defaulting to `standard` scoped to `<TOURGUIDE_WORKSPACE>`), with unit tests.
- **PR 1.3 — `TranscriptStore` & `SessionCoordinator`:** Implement file-backed session persistence (`<TOURGUIDE_WORKSPACE>/sessions/index.json` + transcripts) and wire the turn loop together, verified by a mock `agy` subprocess integration test.

---

## Milestone 2: MQTT Context & Spatial Lookups

- **PR 2.1 — `MqttContextProvider`:** Subscribe to Mosquitto MQTT for live GPS, heading/speed, and availability, and build the per-turn `[GOMAC LIVE CONTEXT]` header (including explicit stale/missing GPS handling) with unit tests.
- **PR 2.2 — `@@GOMAC` `actionParser`:** Implement stream-time extraction and stripping of `@@GOMAC {...}` lines from assistant output without splitting partial chunks, with unit tests.
- **PR 2.3 — `TourGuideBridge` backend queries:** Implement `mqtt-snapshot`, `map-lookup` (GPS-based geographic/river/landmark resolution), and `note-search` with permission-mode gating and integration tests.

---

## Milestone 3: Skills System & Project Space

- **PR 3.1 — Project space initializer:** Initialize `<TOURGUIDE_WORKSPACE>` directory layout (`INSTRUCTIONS.md`, `notes/`, `skills/`, `sessions/`) on startup without clobbering existing user files, with unit tests.
- **PR 3.2 — `SkillLoader` & starter skills:** Implement `SkillLoader` (`*.md` and `<name>/SKILL.md` with YAML frontmatter) and seed reusable starter skills from `src/tools/gomtuu-tourguide/skills/` with local-over-repo precedence, with unit tests.

---

## Milestone 4: `BojuBot`-Style Web UI & Tailscale Serve

- **PR 4.1 — HTTP + SSE backend (`HttpServer`):** Implement loopback `127.0.0.1` server endpoints (`/api/status`, `/api/skills`, `/api/models`, `/api/sessions`, `/api/stream`, abort, and `503` offline guard) with server tests.
- **PR 4.2 — `BojuBot`-style static chat frontend:** Build `public/` UI (streaming replies, thought/tool-call indicators, `/` slash menu, permission/model selectors, session drawer, offline banner).
- **PR 4.3 — Browser UI-bridge rendering:** Wire `@@GOMAC` browser actions (`show-map-pin`, `show-place-card`, `show-notice`, `speak`, `open-view`) over SSE into the frontend with integration/E2E tests.
- **PR 4.4 — TheFlea deployment & verification:** Add `systemd` (`gomac-tourguide.service`) and `tailscale serve` setup/docs and run the live TheFlea verification checklist.

---

## Beyond Phase 1 (GOMAC Hub Evolution)

- **Shared Package Extraction:** Extract Layer A (`antigravity`, `SkillLoader`, `actionParser`, `TranscriptStore`) into a shared package reusable by both `GOMAC` and `BojuBot`.
- **Voice & PTT:** Add browser/ESP32 push-to-talk input and TTS output over MQTT/SSE.
- **Home Assistant & Automation Authoring:** Add HA REST/WebSocket tools and propose-then-confirm automation drafting (per `gomac-hub-spec.md`).
- **Systems & Maintenance Mode:** Graduate the `full` permission tier with explicit allowlists and confirm-first gates for real vehicle/compute-hub diagnostics and maintenance.
