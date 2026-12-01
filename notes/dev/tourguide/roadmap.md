# Puka Shell Tour Guide — Roadmap

**Status:** Draft (Design Spec)

---

## Overview

Puka Shell Tour Guide (`gomac-tourguide`) is **Hub Phase A** of the GOMAC Hub. Each milestone is scoped into single-concern PRs (per `CLAUDE.md` rule 3, avoiding over-fragmentation), with TheFlea system-level setup separated into its own handoff.

---

## Milestone 1: Harness Core & Local CLI Loop

- **PR 1.1 — Package scaffold, `agy` CLI wrapper & permissions:** Set up `src/tools/gomac-tourguide/` (`package.json`, `tsconfig.json`, `vitest.config.ts`) and implement `antigravity.ts` (`buildAgySpawnArgs`, `stream-json` parser, `--conversation` resume, `agy models`, error/denial classification) + `~/.gemini/config/agents/gomac-tourguide.md` sync and `readonly`/`standard`/`full` mode gating, with unit tests.
- **PR 1.2 — `TranscriptStore` & `SessionCoordinator`:** Implement continuous file-backed transcript persistence (`/var/lib/gomac-tourguide/sessions/`), per-turn lock, timeout/abort partial-reply saving, and mock `agy` subprocess integration tests.

---

## Milestone 2: MQTT Context & UI Bridge

- **PR 2.1 — `MqttContextProvider`:** Subscribe to Mosquitto (`gps/phone/*`, `gomac-tourguide` account), derive local timezone/season, and build per-turn `[GOMAC LIVE CONTEXT]` (with stale/missing GPS fallback), with unit tests.
- **PR 2.2 — `@@GOMAC` `actionParser` & `TourGuideBridge`:** Implement stream-time `@@GOMAC` extraction/stripping, browser action dispatch, backend queries (`map-lookup`, `mqtt-snapshot`, `note-search`), and the `"mode":"inject"` follow-up turn loop (3-round cap), with unit & integration tests.

---

## Milestone 3: Workspace & Skills System

- **PR 3.1 — Workspace initializer & `SkillLoader`:** Initialize `/var/lib/gomac-tourguide` (`INSTRUCTIONS.md`, `notes/`, `skills/`, `sessions/`), implement `SkillLoader` (`*.md` / `SKILL.md` frontmatter, `required` params, `{{param}}` escaping), and seed starter skills with `.manifest.json` SHA-256 sync, with unit tests.

---

## Milestone 4: Phone-First Web UI & Deployment

- **PR 4.1 — HTTP + SSE backend (`HttpServer`):** Implement `127.0.0.1:8092` server (`/api/status`, `/api/chat`, `/api/chat/message`, `/api/chat/abort`, `/api/chat/reset`, `/api/chat/settings`, `/api/skills`, `/api/models`, `/api/stream`) and offline probe + `503` guard, with loopback-binding & permission tests.
- **PR 4.2 — Phone-first chat frontend & `@@GOMAC` rendering:** Build `public/` UI (after navigator mockup approval) with locally bundled `marked` + `DOMPurify`, `leaflet` map pins, place cards, `/` slash menu, mode/model selectors, offline banner, and Playwright E2E tests.
- **PR 4.3 — Deploy docs & TheFlea handoff:** Document `gomac-tourguide.service` (`systemd` sandbox), `tailscale serve` (port `8092`, no Funnel), Mosquitto ACL, and `agy` auth setup for the TheFlea session to execute, then run live verification.
- **PR 4.4 — GitHub Pages client (same model as the dashboard):** Add `public/config.js` (`GOMAC_TOURGUIDE_API_BASE`), route all API calls through it, add the **Disconnected** state, CORS + preflight for the trusted origin, a `docs/public/tourguide` symlink, and docs-workflow publishing including the bundled libraries, so the client runs from `https://www.scottkirvan.com/GOMAC/tourguide/`. Added 2026-12-01: this requirement came out of the spec interview but was missed in the first version of the spec.

---

## Beyond Hub Phase A (GOMAC Hub Evolution)

- **Shared Package Extraction:** Extract Layer A (`antigravity`, `SkillLoader`, `actionParser`, `TranscriptStore`) into a shared package reusable by `GOMAC` and `BojuBot`.
- **Voice & PTT:** Add browser/ESP32 push-to-talk input and TTS output over MQTT/SSE.
- **Home Assistant & Automation Authoring:** Add HA REST/WebSocket tools and propose-then-confirm automation drafting (per `gomac-hub-spec.md`).
- **Systems & Maintenance Mode:** Expand `systemd` `ReadWritePaths` and `full`-tier allowlists for vehicle/compute-hub diagnostics and maintenance.
