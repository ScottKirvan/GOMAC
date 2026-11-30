# Puka Shell Tour Guide — Skills System & Workspace Spec

**Status:** Draft (Design Spec)

---

## 1. Local Workspace on TheFlea (`/var/lib/gomac-tourguide/workspace`)

`gomac-tourguide` runs under a dedicated user with `StateDirectory=gomac-tourguide` (`/var/lib/gomac-tourguide`). `HOME` is `/var/lib/gomac-tourguide/home` (`agy` auth, SQLite store, and agent definitions) and `TOURGUIDE_WORKSPACE` is `/var/lib/gomac-tourguide/workspace` (serving as `agy`'s `cwd`):

```text
/var/lib/gomac-tourguide/
├── home/                  # HOME: agy auth, SQLite store, .gemini/config/agents/
└── workspace/             # TOURGUIDE_WORKSPACE (agy cwd)
    ├── INSTRUCTIONS.md    # Tour-guide persona/preferences (injected on turn 1)
    ├── notes/             # Trip logs, saved places, field notes (*.md)
    ├── skills/            # Local & synced skills (*.md or <name>/SKILL.md) + .manifest.json
    └── sessions/          # Continuous transcript (current.json, transcript.jsonl, archived/)
```

- **`INSTRUCTIONS.md` Consumption:** Read by `SessionCoordinator` and injected into the orientation block on turn 1 of an `agy` conversation (matching `BojuBot`'s orientation model).
- **OS-Level Isolation:** `systemd` (`ProtectSystem=strict`, `ProtectHome=yes`, `ReadWritePaths=/var/lib/gomac-tourguide`) bounds all `agy` file operations to this directory while allowing the tour guide to create and edit skills and notes.

---

## 2. Skills Format (`BojuBot` Frontmatter)

Adapted from `BojuBot`'s `SkillLoader` ([SkillLoader.ts](https://github.com/ScottKirvan/BojuBot/blob/main/src/SkillLoader.ts)):

- **Discovery:** Scans `/var/lib/gomac-tourguide/skills/*.md` and `/var/lib/gomac-tourguide/skills/<skill-name>/SKILL.md`.
- **Frontmatter Schema:**
  ```yaml
  ---
  category: Exploration        # Grouping in the slash menu / quick-action chips
  description: Find nearby dive bars or local hangouts using current GPS
  autorun: false               # If true (and no required params), runs immediately on tap
  params:
    - id: vibe
      type: input
      label: Vibe or preference
      required: false
      placeholder: "e.g., cash-only, live music, patio"
  ---
  ```
  *(Note: This frontmatter intentionally extends the minimal Agent Skills `SKILL.md` `name`/`description` format with `BojuBot`'s `category`, `autorun`, and `params` fields.)*
- **`{{param}}` Substitution & Escaping:** Parameter values are substituted into `{{id}}` placeholders before sending. Any leading `@@GOMAC` directive prefix in user-supplied param values is stripped/escaped so parameter input cannot inject bridge commands.

---

## 3. Repo-Bundled vs. Local Skills (Hash-Manifest Sync)

Reusable skills live in `src/tools/gomac-tourguide/skills/` in the `GOMAC` repo and are synced into `/var/lib/gomac-tourguide/skills/` on startup using a SHA-256 manifest (`/var/lib/gomac-tourguide/skills/.manifest.json`):
- **New bundled skill:** Copied to `skills/` and its SHA-256 recorded in `.manifest.json`.
- **Updated bundled skill + unmodified local file** (local SHA-256 matches `.manifest.json`): Updated automatically to the new repo version and manifest updated.
- **Modified local skill** (local SHA-256 differs from `.manifest.json`): Left untouched so user or agent customizations are never overwritten.
- **Starter Skills:** `whats-around-me`, `dive-bar`, `local-flora`, `boondocking-check`.

---

## 4. Trigger Model in the Web UI

1. **Slash Menu:** Typing `/` in the composer opens a tap-friendly skill picker grouped by `category`.
2. **Quick-Action Chips:** `autorun: true` skills (with no `required: true` params) can be tapped for immediate one-tap execution without an extra confirmation prompt.
3. **Parameter Form:** Skills with `params` open a compact inline form before dispatching.
