# BojuBot Alignment Notes (`gomac-tourguide`)

**Date:** 2026-12-01  
**Purpose:** Track remaining differences between `src/tools/gomac-tourguide/` and `BojuBot` to guide future UI polish and extraction of a shared Layer A core package.

---

## 1. Shared Core (`Layer A`) Extraction Readiness

Modules already clean of GOMAC-specific HTTP/MQTT/bridge imports:
- `src/backends/antigravity.ts`, `src/backends/types.ts`
- `src/skills/SkillLoader.ts` (parameterized `directiveTag`)
- `src/bridge/actionParser.ts` (parameterized `prefix`)
- `src/sessions/TranscriptStore.ts`
- `src/sessions/SessionCoordinator.ts` (injects `bridge`, `getLiveContextHeader`, and `emit` callbacks)

Remaining coupling to clean up when extracting:
- **`backends/agyAgents.ts`:** Currently owns GOMAC-specific `gomac-tourguide` agent instructions inside `backends/`. For a shared core, `antigravity` / `agyAgents` should accept an agent definition/prompt config rather than hardcoding Puka Shell's prompt.
- **`SessionCoordinator.ts`:** Turn-1 orientation wording (`INSTRUCTIONS.md`) is still GOMAC-shaped.
- **Package split:** Layer A and Layer B still live together in `src/tools/gomac-tourguide/` (intentional for Hub Phase A per [prd.md](prd.md)).

---

## 2. `agy` CLI Parity

- **Effort levels (`--effort`):** `BojuBot` collapses effort variants in `agy models` (`collapseEffortVariants` / `splitEffortVariant`), probes supported `--effort` levels, and passes `--effort <level>` on spawn. `gomac-tourguide` leaves model variants flat in the Model selector and stubs `Switch effort`.
- **`Restricted` (`Chat only`) mode:** Deliberately omitted in `gomac-tourguide` per [harness-protocol.md](harness-protocol.md) because Puka Shell always operates with its local workspace.

---

## 3. UI Look & Feel (`public/` vs `BojuBot`)

- **`Help` presentation:** `BojuBot` opens a persistent `AboutModal` (version, docs, report-a-problem link). `gomac-tourguide` currently shows `Help` as a 6-second auto-dismissing toast.
- **Permission Mode control:** `BojuBot` uses a color-coded icon + popover (green eye `readonly`, yellow shield `standard`, red triangle `full`). `gomac-tourguide` uses a plain `<select>` dropdown.
- **Slash menu placement:** `BojuBot` floats `.bojubot-slash-menu` (`position: absolute`) above the composer. `gomac-tourguide` places `#slash-menu` inline inside `.composer-wrap` (phone-friendly, visually different).

---

## 4. Functional Stubs

- **`Attach file`:** Currently stubbed. Unlike Obsidian-specific stubs (`Show sessions`, `Open context file`, `Refresh context`, `Open settings`), mobile photo/file attachment would be genuinely useful once `POST /api/chat/message` supports attachments.
