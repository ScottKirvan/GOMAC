# Puka Shell Tour Guide — Skills System & Project Space Spec

**Status:** Draft (Design Spec)  
**Target Directory:** `notes/dev/tourguide/`

---

## 1. Local Project Space on TheFlea

Puka Shell maintains a dedicated working directory on TheFlea (configured via `TOURGUIDE_WORKSPACE`, e.g., `/var/lib/gomac/tourguide` or `/home/scott/gomac-tourguide-space`), serving as `agy`'s `cwd` and persistent memory:

```text
<TOURGUIDE_WORKSPACE>/
├── INSTRUCTIONS.md        # Local tour-guide persona/preferences (user-editable)
├── notes/                 # Trip logs, saved places, field notes written by user or agent
├── skills/                # Local & synced skills (*.md or <name>/SKILL.md)
└── sessions/              # Session index.json and per-session transcript files
```

- **Isolation:** In Phase 1 (`readonly` / `standard`), `agy`'s file operations are scoped to `<TOURGUIDE_WORKSPACE>`. It does not modify the `GOMAC` deployment checkout or system files under `/etc`.
- **Offline Value:** Everything under `notes/` and `skills/` is plain Markdown, remaining readable and searchable locally even when Starlink is offline.

---

## 2. Skills Format (`SKILL.md` & YAML Frontmatter)

Adapted directly from `BojuBot`'s `SkillLoader` ([SkillLoader.ts](file:///e:/1/GitRepos/ScottKirvan/BananaPants/07_GitRepos/BojuBot/src/SkillLoader.ts)):

- **Discovery:** Scans both:
  1. `<TOURGUIDE_WORKSPACE>/skills/*.md`
  2. `<TOURGUIDE_WORKSPACE>/skills/<skill-name>/SKILL.md`
- **Frontmatter Schema:**
  ```yaml
  ---
  category: Exploration        # Grouping in the slash menu / quick-action bar
  description: Find nearby dive bars or local hangouts using current GPS
  autorun: false               # If true (and no required params), runs immediately on click
  params:                      # Optional parameter prompts before sending
    - id: vibe
      type: input
      label: Vibe or preference
      placeholder: "e.g., cash-only, live music, patio"
  ---
  ```
- **Body:** Markdown prompt instructions injected when the skill is invoked (with `{{param}}` substitution if `params` are present).

---

## 3. Repo-Bundled vs. Local Skills

Because GOMAC is an open-source public project, reusable tour-guide skills live in the `GOMAC` repo (e.g., `src/tools/gomtuu-tourguide/skills/`) and are mirrored into `<TOURGUIDE_WORKSPACE>/skills/`:

- **First-Run / Sync:** On startup, bundled repo skills are copied into `<TOURGUIDE_WORKSPACE>/skills/` if not already present (never overwriting user-modified local skills unless explicitly reset).
- **Local Precedence:** If a skill exists in `<TOURGUIDE_WORKSPACE>/skills/`, the local version wins, allowing Scott to customize prompts or add private/trip-specific skills on TheFlea without dirtying the repo.
- **Starter Reusable Skills (Examples):**
  - `whats-around-me`: Identify nearby rivers, landmarks, towns, and terrain from current GPS.
  - `dive-bar`: Find unpretentious local bars/hangouts nearby.
  - `local-flora`: Identify likely tree/plant species for the current region and season.
  - `boondocking-check`: Summarize nearby public land / overnight parking considerations and local weather.

---

## 4. Trigger Model in the Web UI

1. **Slash Menu:** Typing `/` in the chat composer opens a filterable `BojuBot`-style slash menu grouped by `category`.
2. **Quick-Action Chips:** `autorun: true` skills (or pinned favorites) can also appear as tap-able chips for one-tap mobile use while parked.
3. **Parameter Modal:** Skills defining `params` open a lightweight form before dispatching the prompt.
