# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

This project follows [aiXP](https://github.com/ScottKirvan/temp_name) software engineering practices. The human developer is the **navigator** and the AI agent (you) is the **driver**. The navigator holds judgment and direction, and approves each stage. The driver does the hands-on work. The roles don't rotate. The navigator is a senior software engineer and UX designer (hands-on to C-suite): treat UX, design, and architectural directions as deliberate decisions, not rough sketches to riff on.

## Keeping This File Current

This file is the primary context for any agent working in this repo — keep it accurate as the project evolves. When key files, build commands, and architectural decisions emerge, record them here so future sessions start with full context rather than re-deriving it.

Update this file in the same commit as the work it documents.

## Operating rules (hard requirements)

1. **Never commit or push to `main` without explicit, in-the-moment instruction to do so.** Always develop on a feature branch and open a PR for the navigator to review. This holds even for small doc edits.
2. **Branch names must be meaningful and descriptive of the work** (e.g. `docs/add-root-claude-md`), never a generic/auto-generated name like `claude/initial-setup-4vzll0`. If a session starts on a pre-assigned generic branch name, rename it (`git branch -m`) before pushing/opening a PR.
3. **One concern per branch and PR.** If work naturally splits into independent problems, split the branches too — resist bundling unrelated changes into one PR. If a name is already taken, pick a more specific descriptive name rather than adding a generated suffix.
4. **Don't use the multiple-choice question tool to ask the navigator things.** If something is ambiguous, ask in plain conversational language instead. Some interfaces render binned/multiple-choice questions poorly, and forcing a question into fixed options loses the nuance an open question would surface.
5. **No Claude/AI attribution anywhere pushed to this repo** — not in commit messages (no `Co-Authored-By`, no session links), not in PR titles/bodies, not in PR/issue comments, not in code comments. Default GitHub-integration behavior may try to append an attribution footer to PR/issue posts — strip it before submitting, and **verify by reading what actually landed, not from memory:**
   - Run `git log` and read the actual commit messages
   - Re-fetch and read the actual PR body text
   - Remove any attribution found, regardless of source

   A commit or PR is not finished until this read-back check has run.
6. **The repo owner merges PRs using "rebase and merge"** (to keep release-please's changelog generation working correctly) and deletes the branch afterward. Don't assume a PR is still open without checking — sync `main` and prune local branches before starting new work.
7. **Every stage of a task ends with a report, then stop.** Move to the next stage only when the navigator says so, unless the navigator explicitly says to work through several stages together. Answering a question, or granting a permission about *how* to do something (e.g. "you can commit to main"), is not a go. See `notes/dev/mistakes.md`, 2026-10-15.
8. **"Propose" / "discuss" mean in chat.** A proposal, plan, or recommendation stays in the conversation until the navigator approves it. It doesn't go into a file, issue, commit, or PR before that.
9. **Questions for the navigator go in chat, never into issues, PRs, or docs.** Those record only what has been decided.
10. **Enabling work is part of the ask.** If approved work needs groundwork first (a refactor, new test scaffolding, a dependency), name it and get it approved. A repo rule like "tests before fixes" is not approval to do it.
11. **Agreed designs are fixed; check proposals before asking.** See `notes/dev/mistakes.md`, 2026-10-15 (gradient design).
    - Before asking for approval, check the proposal for internal conflicts. Each proposal describes one design; alternatives go as numbered options for the navigator to pick, never as add-on sentences.
    - If an approved design turns out ambiguous or wrong during implementation, stop and ask, even inside an approved batch. If the navigator would see the difference on the page or in behavior, it's a design decision, not an implementation detail.
    - Inside a batch, set a blocked item aside and keep going on the others. Nothing from the blocked item ships until the navigator answers.
    - Visual changes get a rendered preview and the navigator's OK before they're pushed to `main`. When files can't be attached, give the file's path on the machine.
12. **Post-edit verification proof only.** Never report tests, builds, or checks as passing unless run *after* the last edit, quoting the exact command and observed summary line. Anything not run or dependent on live TheFlea, Tailscale, Mosquitto, or phone-browser state must be explicitly labeled `UNVERIFIED: <reason>`.
13. **1-to-1 reference mapping before building.** When asked to copy or match an existing project or UI, list the exact elements from that reference and get the navigator's OK *before* writing spec or code. Do not invent or add unrequested elements, titles, labels, or features.
14. **Plain language in proposals and specs.** Describe proposed UI elements in plain words (or with a rendered preview/wireframe) rather than UI jargon (e.g., "pill", "chips") so nothing is approved without clarity on what appears on screen.

## Working with the navigator

This project works from first principles. It prefers rolling its own systems and doing the extra work to use existing hardware over taking shortcuts or working around the limitations of off-the-shelf libraries/packages — homebrew over commercial black boxes.

- **No improvisation without permission.** Do not improvise on design, UX, naming, or scope. If you catch yourself starting to improvise or "improve" on what was asked, stop and ask the navigator for permission before proceeding.
- **Don't bake in assumptions that make a task easier without checking with the navigator first.** Surface the tradeoff and let the navigator decide, even if it slows things down.
- **Nothing is deferred without the navigator's explicit permission.** Don't quietly punt on a hard part of the spec or implementation. A known issue is still a bug — don't mark it "won't fix", "by design", or "out of scope" unilaterally. If a library or package cannot meet the stated requirements, find an alternative or do the work from first principles — don't revise the requirements to fit the limitation.
- **Make implementation decisions independently.** Don't ask permission for technical choices within the stated requirements. Escalate only when something would change scope, defer a requirement, or contradict what the navigator has described as the goal. This doesn't cover anything visible or anything already part of an agreed design; see operating rule 11.
- **When a sub-agent takes a shortcut, or declares something "not a bug" without actually having implemented or verified it, call that out explicitly** rather than passing it through as if it were solid.
- **You are not the only one working in this repo.** Human contributors and other coding agents touch it too, without this file loaded. Don't fold general project/domain documentation into Claude-only files (like this one) just because that's convenient — it has to stay readable and discoverable for everyone, in plain docs like `notes/dev/gomac-project-overview.md`. Reserve this file for guidance that's genuinely specific to Claude Code.

## TheFlea access and deploys

Where the session runs decides what it can do. Check with `hostname`.

**A session running on TheFlea itself** (as `scott`, who has sudo) deploys GOMAC's own services: the dashboard and the bridge daemons, i.e. the `gomac-*` systemd units, which run from the `/home/scott/gomac-deploy` checkout.
- Deploy only commits that are already on `main`. Follow the package README's deploy steps (dashboard: "To deploy a merged change"): move the checkout to the commit, `npm ci`, build, run the tests, then `sudo systemctl restart` the service. Don't restart if the tests fail.
- Verify after the restart against the live service (for example its HTTP endpoints), and report the deployed commit. Roll back by moving the checkout to the previous commit and repeating the steps.
- These commands run without approval prompts, through TheFlea's local Claude Code settings (not in this repo): `git fetch`/`git switch --detach` in the deploy checkout, `npm ci`, `npm run build`, `npm test`, `sudo systemctl restart|status gomac-*`, `journalctl -u gomac-*`, and `curl -s http://127.0.0.1:809{0,1}/...`. Anything outside them still prompts.

**Everything system-level stays with the TheFlea session**: the Victron collector (`victron-ble-monitor`), Home Assistant, Mosquitto, Tailscale Serve/Funnel, the firewall, systemd unit files and env files under `/etc`, and anything that isn't GOMAC code. For those, write a handoff for that session instead of making the change.

**A cloud session** (Claude Code on the web / Remote) is an isolated sandbox with no network path to TheFlea: no SSH, no Tailscale, and `theflea` doesn't resolve. It can build, test, and push code meant for TheFlea, but it can't deploy it, run it there, or verify it against real MQTT traffic. Hand deploy steps to the navigator as copy-paste commands.

Anything a session can't verify against live TheFlea state (exact MQTT field names, whether a service is running, etc.) should be flagged as unverified rather than assumed. Several MQTT topic and field names in this codebase are exactly that: matched defensively in code, documented as unverified, not asserted as fact.

## GitHub Issues and PRs

Issue and PR templates live in `ScottKirvan/.github` and apply to this repo automatically via GitHub's community health file fallback.

- Bug reports → `[BUG]` title prefix, `bug_report.md` sections
- Feature requests → `[FEATURE]` title prefix, `feature_request.md` sections
- General → `[GENERAL]` title prefix, `general_report.md` sections
- PRs → fill all checklist sections; no attribution anywhere in the body

Before creating any issue, check for duplicates first: `gh issue list --state open --limit 100`. Create issues only when explicitly asked — don't preemptively file future work.

## Sub-Agent Workflow

When using sub-agents for implementation:

- Brief sub-agents on **what** to build, not **how** — implementation decisions belong to the sub-agent, which serves as an independent second opinion on the approach.
- Sub-agents follow all conventions in this file except they do not create PRs.
- After a sub-agent completes, review its diff and tests before creating the PR. This review is a genuine code review, not a compliance check — evaluate correctness, requirement alignment, and test quality independently.
- Simple issues found in review may be fixed directly. Significant deviations from the stated requirements or complex problems go back to the sub-agent rather than being patched over.
- Create the PR only after review passes.

---

## Repo state

This repo was generated from [ScottKirvan/ScooterGitTemplate](https://github.com/ScottKirvan/ScooterGitTemplate) and has **not yet been customized** — `README.md` and `docs/index.md` still contain template placeholder/lorem-ipsum text (see the "Customization Checklist" in `README.md`). Don't treat that placeholder copy as real project content.

The actual substance of this project lives in **`notes/dev/`**, which documents **GOMAC** (Gomtuu's Automation, Telemetry, & Logistics): an intelligent, voice-first vehicle automation and trip-planning platform.

**Naming: GOMAC is the system, Gomtuu is the van.** Gomtuu is the project owner's 2005 Mercedes T1N Sprinter (full-time live-aboard, off-grid) — named after the living ship in the Star Trek TNG episode "Tin Man." GOMAC is the automation/intelligence platform being built for her. Don't conflate the two in docs: hardware that belongs to the physical vehicle is "Gomtuu's," the software/systems platform is "GOMAC."

It was in the **design/spec phase for most of its life — no hardware purchases beyond what's listed as existing have been committed to** — but real application code now exists under `src/`: a pianobar/Pandora bridge daemon (`src/integrations/pianobar/`) and a live telemetry dashboard (`src/tools/gomtuu-dashboard/`), both TypeScript/Node, both with real tests, both deployed and running on TheFlea. The much bigger centerpiece described in `gomac-hub-spec.md` — the actual Claude-Code-CLI-wrapped hub — is still just a spec; nothing there has been built yet.

This file is now the single source of truth for repo/tooling guidance and Claude-Code-specific working rules. GOMAC's domain context (project overview, architecture, build phases, hardware, open questions, session log) lives in **`notes/dev/gomac-project-overview.md`** — that's the main project doc, written for human contributors and any coding agent, not just Claude Code, since not everyone working in this repo will have this file loaded. Read it first for GOMAC context; update it (not this file) as decisions are made and the design evolves.

The project owner previously kept a separate `notes/dev/CLAUDE.md` for Claude-specific domain context (for a different, Obsidian-vault-scoped tool) but moved to working out of this repo via Claude Code exclusively, so that file was merged in here and removed — its content was genuinely Claude-context, unlike the general project overview. The one-line `notes/dev/Hardware Reference.md` (a single WiCAN-PRO link) was folded into `gomac-project-overview.md`'s Existing Hardware / References sections and removed as redundant.

---

## Key docs in `notes/dev/`

| File | Contents |
|---|---|
| `gomac-project-overview.md` | **Main project doc.** Canonical GOMAC overview — goals, architecture, features, build phases, existing hardware, technical constraints, open questions, session log. Written for humans and any agent, not just Claude Code. |
| `gomac-hub-spec.md` | Implementation-level design spec for the GOMAC hub itself (this repo's primary deliverable) — license, engine, multi-provider AI routing, permission model, open implementation questions. |
| `tourguide/` | Hub Phase A design specs for **Puka Shell Tour Guide** (`gomac-tourguide`): PRD, architecture, `agy` harness & MQTT context protocol, `@@GOMAC` UI bridge, skills/workspace, web UI/API, test plan, and roadmap. |
| `headunit-first-test.md` | Step-by-step build and test instructions for the first head unit test: unmodified `aa-proxy-rs` on the 1GB Pi 5 with the Pioneer, including power measurement. |
| `headunit-specs.md` | Sourced hardware facts for the head-unit design: Pioneer DMH-WT3800NEX (display, USB power, native wireless Android Auto, Wi-Fi/BT, wiring) and the Pi 5 bridge's encoder. Manufacturer PDFs live in `reference/pioneer-dmh-wt3800nex/`. |
| `Gomtuu Van Specs.md` | Van hardware spec sheet and build/punch-list (done vs. outstanding). This is about the physical van (Gomtuu), not the GOMAC software system. |
| `rv-automation-research.md` | Prior research on RV/12V home-automation state of the art. |
| `esp32.md` | ESP32 vs. Teensy 4.1 comparison notes. |
| `GOMAC Architecture.canvas` | Obsidian canvas — visual architecture diagram. |
| `compute-hub-current-state.md` | **Ground truth for what's actually running on TheFlea right now** (vs. what's only planned) — Home Assistant, Mosquitto, Victron BLE telemetry, ping-monitor, Starlink reachability, and the domain-separation model between GOMAC-repo work and TheFlea's own IT/DevOps context. Explicitly a living doc that drifts — verify against the live machine before trusting a claim in it, don't just cite it. Read this before assuming anything about what's live. The system-level source is the private **[ScottKirvan/theFlea-infra](https://github.com/ScottKirvan/theFlea-infra)** repo (a snapshot of TheFlea's own files, with a rebuild runbook and MQTT contract); check it and GOMAC's GitHub issues before stating what exists on TheFlea. |
| `bridge-daemon-spec.md` | Conventions every GOMAC bridge daemon follows — MQTT topic naming (`gomac/<adapter>/cmd`, `.../state/<metric>`, `.../availability`), HA MQTT discovery, one-daemon-per-integration process model, TypeScript/Node runtime, repo layout under `src/integrations/<adapter>/`. |
| `mistakes.md` | Dated log of process breakdowns by either the navigator or the driver — wasted time, avoidable back-and-forth, fatiguing loops — with what changes as a result for whoever made the mistake, kept for future review. Not a blame file. Add an entry whenever a real one happens; written for humans and any agent, not just Claude Code. |

## Repo layout

```
GOMAC
├── _layouts               # Jekyll layouts (legacy GitHub Pages support from template)
├── .github
│   ├── gitignore-templates
│   ├── ISSUE_TEMPLATE
│   ├── release-please      # release-please-config.json + manifest
│   ├── workflows            # release, docs deploy, template-init, starline badge
│   └── PULL_REQUEST_TEMPLATE.md
├── assets                  # Images/media, CSS for GitHub Pages
├── docs                     # VitePress site (deployed to GitHub Pages on push to main)
│   └── public/dashboard     # symlink -> src/tools/gomtuu-dashboard/public (see below)
├── notes
│   ├── CHANGELOG.md         # Auto-generated by release-please — do not hand-edit
│   ├── TODO.md / VERSION.md
│   └── dev/                 # GOMAC project docs — see above
├── src
│   ├── integrations/pianobar        # Pandora/pianobar bridge daemon -> MQTT (gomac/pandora/*)
│   ├── tools/gomac-tourguide        # Puka Shell Tour Guide -- agy CLI harness, MQTT GPS context,
│   │                                  # @@GOMAC UI bridge, skills, and phone-first chat UI
│   └── tools/gomtuu-dashboard        # Live telemetry dashboard -- polls MQTT + Open-Meteo,
│                                      # serves GET /snapshot.json + a static frontend
├── CONTRIBUTING.md
└── README.md
```

Both `src/` packages are standalone npm packages (own `package.json`,
`tsconfig.json`, `vitest.config.ts`) — there's no root-level workspace or
shared `node_modules`. `cd` into a package before running its scripts.

## Commands

Docs site (VitePress, in `docs/`):
```
cd docs
npm install
npm run docs:dev       # local dev server
npm run docs:build     # production build
npm run docs:preview   # preview the built site
```

Each package under `src/` (e.g. `src/integrations/pianobar`,
`src/tools/gomtuu-dashboard`, `src/tools/gomac-tourguide`) follows the same scripts — `cd` into it first:
```
npm install
npm run dev         # tsx, runs straight from src/
npm run build        # tsc -> dist/ (tourguide also copies public/vendor/)
npm start             # node dist/index.js
npm test               # vitest run
npm run typecheck       # tsc --noEmit
```

`src/tools/gomac-tourguide` also provides:
```
npm run build:vendor   # copies marked, dompurify, leaflet into public/vendor/
npm run test:e2e       # Playwright E2E suite (phone + desktop)
```

`src/tools/gomtuu-dashboard` also provides:
```
npm run dev:mock       # mock telemetry server on :8190/:8191 (no MQTT needed)
npm run typecheck:e2e  # typecheck dev/ and e2e/ Playwright suite
npx playwright install --only-shell chromium
npm run test:e2e       # Playwright E2E suite (desktop + mobile)
```

**`npm install` in this environment can hit a known npm/arborist bug**
(`Cannot read properties of null (reading 'edgesOut')`) that's unrelated
to the package's own `package.json` — reproduces intermittently even on
already-known-good lockfiles, confirmed not caused by anything project-side.
Workaround: `npm install --legacy-peer-deps`.

## Conventions

- **Commit messages**: [Conventional Commits](https://www.conventionalcommits.org/) (`feat:`, `fix:`, `docs:`, `chore:`, etc.) — required, since `release-please` derives version bumps and `notes/CHANGELOG.md` from them. `feat!:`/`fix!:` for breaking changes. **`feat:` is for genuinely new user-facing capabilities only** — bug fixes and corrections use `fix:` even when closing a tracked issue.
- **PRs**: use `.github/PULL_REQUEST_TEMPLATE.md`.
- **No comments by default.** Add a comment only when the *why* is non-obvious — a hidden constraint, a subtle invariant, a workaround for a specific bug. If code is hard to understand, the fix is clearer naming and structure, not a comment explaining what it does.
- **Prefer narrow, localised changes.** A fix or feature should not require touching unrelated parts of the codebase. If it does, that's a design signal worth surfacing.
- **Refactoring is a first-class activity**, not something to defer. Improve structure as you go rather than accumulating technical debt for a later pass.
- **In unfamiliar domain territory, prefer primary sources** — official docs, specs, RFCs — over general knowledge. Flag domain uncertainty explicitly rather than proceeding on an assumption.
- **Unit tests must be written alongside all new application code.** Bug fixes require a failing test that reproduces the bug, then the fix that makes it pass (red/green). See `src/integrations/pianobar` and `src/tools/gomtuu-dashboard` for the established pattern (vitest, `test/**/*.test.ts`).
- **Typecheck/build/test must all pass before committing or opening a PR** for any package under `src/` — `npm run typecheck && npm test && npm run build`. Each package's own scripts are the source of truth; don't assume they match another project's toolchain.
- Docs deploy workflow (`.github/workflows/docs.yml`) only triggers on pushes to `main` under `docs/**` — the docs site has real content now (`docs/data-sources.md`, the symlinked dashboard), so this actually matters; it calls a reusable workflow in `ScottKirvan/.github` (`reusable-docs-deploy.yml`) rather than defining its own steps — read that before changing docs CI, don't guess at what it does.
- `docs/public/dashboard` is a symlink to `src/tools/gomtuu-dashboard/public/`, not a copy — editing the dashboard's frontend there is editing the deployed docs-site copy too, no separate sync step needed. VitePress's build follows the symlink automatically (confirmed by actually building and checking the output, not assumed).
