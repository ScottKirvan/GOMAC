# Puka Shell Tour Guide — Roadmap

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## Overview

Puka Shell Tour Guide is **Phase 1** of the GOMAC Hub. Each milestone below delivers a usable increment on TheFlea while keeping module boundaries clean so the harness core can later be shared with `BojuBot` and expanded into full vehicle/systems automation.

---

## Milestone 1: Harness Core & Local CLI Loop
- Implement Layer A modules in `src/tools/gomtuu-tourguide/`:
  - `agy` CLI wrapper (`stream-json` stdin/stdout, `--conversation` resume, `agy models`, error/denial classification).
  - Custom agent definition sync (`~/.gemini/config/agents/gomac-tourguide.md`).
  - `readonly` / `standard` / `full` permission-mode ladder (defaulting to `standard` scoped to `<TOURGUIDE_WORKSPACE>`).
  - File-backed `TranscriptStore` in `<TOURGUIDE_WORKSPACE>/sessions/`.
- Unit tests + mock `agy` subprocess integration tests pass.

## Milestone 2: MQTT Context & Spatial Lookups
- Implement `MqttContextProvider` subscribing directly to Mosquitto MQTT for live GPS, heading/speed, and availability.
- Automatic per-turn `[GOMAC LIVE CONTEXT]` injection (including explicit stale/missing GPS handling).
- Implement `@@GOMAC` `actionParser` and `TourGuideBridge` backend queries (`mqtt-snapshot`, `map-lookup`, `note-search`).

## Milestone 3: Skills System & Project Space
- Initialize `<TOURGUIDE_WORKSPACE>` layout (`INSTRUCTIONS.md`, `notes/`, `skills/`, `sessions/`).
- Implement `SkillLoader` (`*.md` and `<name>/SKILL.md` with YAML frontmatter).
- Seed reusable starter skills from `src/tools/gomtuu-tourguide/skills/` without overwriting local edits.

## Milestone 4: `BojuBot`-Style Web UI & Tailscale Serve
- Build static frontend (`public/`) with streaming chat, thought/tool-call indicators, `/` slash menu, permission/model selectors, session drawer, and offline banner.
- Render `@@GOMAC` browser actions (`show-map-pin`, `show-place-card`, `show-notice`, `speak`).
- Deploy `gomac-tourguide.service` on TheFlea bound to `127.0.0.1` and exposed privately via `tailscale serve`.

---

## Beyond Phase 1 (GOMAC Hub Evolution)

- **Shared Package Extraction:** Extract Layer A (`antigravity`, `SkillLoader`, `actionParser`, `TranscriptStore`) into a shared package reusable by both `GOMAC` and `BojuBot`.
- **Voice & PTT:** Add browser/ESP32 push-to-talk input and TTS output over MQTT/SSE.
- **Home Assistant & Automation Authoring:** Add HA REST/WebSocket tools and propose-then-confirm automation drafting (per `gomac-hub-spec.md`).
- **Systems & Maintenance Mode:** Graduate the `full` permission tier with explicit allowlists and confirm-first gates for real vehicle/compute-hub diagnostics and maintenance.
