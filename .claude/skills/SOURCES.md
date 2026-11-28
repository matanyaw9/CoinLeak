# Third-party skills: where they came from

These Claude Code skills were copied from public repositories on 2026-11-28
after a prompt-injection and safety review. Every file was read in full,
except the UI/UX Pro Max data tables, which were scanned for hidden
characters, hidden comments, encoded blobs and AI-directed instructions.
The files are unchanged from upstream (some contain em dashes; they are
left as published so they can be compared with upstream).

Before updating any of them, review the new version the same way. Never
copy a new version in without reading what changed.

| Skill folders | Upstream | Commit | License |
|---|---|---|---|
| `frontend-design` | github.com/anthropics/skills (`skills/frontend-design`) | `e4bb5d9` (2026-11-16) | Apache-2.0 |
| `ux-heuristics` | github.com/wondelai/skills (`ux-heuristics`) | `c376781` (2026-11-21) | MIT |
| `emil-design-eng`, `animate`, `improve-animations`, `find-animation-opportunities`, `review-animations`, `choreograph`, `break-ui`, `ask-sonner` | github.com/emilkowalski/skills (`skills/`) | `64eb3de` (2026-11-15) | MIT |
| `web-design-guidelines` | github.com/vercel-labs/agent-skills (`skills/web-design-guidelines`) | `5a37a63` (2026-11-20) | MIT (per README) |
| `ui-ux-pro-max` | github.com/nextlevelbuilder/ui-ux-pro-max-skill (`.claude/skills/ui-ux-pro-max`) | `11ca2b3` (2026-11-27) | MIT |

## What was left out, and why

- **Emil Kowalski:** 11 of 19 skills skipped (Swift, React Native, mobile,
  touch gestures, Apple design, library picker, prototype picker, taste
  learner that edits CLAUDE.md, router, glossary, remove-animations).
  Not relevant to a desktop app, or they edit instruction files.
- **UI/UX Pro Max:** kept only the runtime scripts and the data they load.
  Left out `scripts/tests/`, `scripts/validate_data.py` (maintainer tool),
  and four unused catalogs (`phosphor-icons-upstream.json`,
  `google-font-licenses.json`, `data-provenance.json`,
  `catalog-summary.json`). Its Python uses the standard library only, makes
  no network calls, and runs no other programs.
- **Impeccable (pbakaus/impeccable, `2fc5e14`): rejected.** Every session
  starts by running a precompiled program it downloads from GitHub, which
  cannot be reviewed by reading. Its hooks run that program after every
  edit, it sends telemetry, and its live mode turns off permission checks.

## Notes for use in CoinLeak

- Project rules in `AGENTS.md` win over any skill: no new dependencies
  without a spec, no CDNs or remote fonts, keyboard first.
- `ui-ux-pro-max --preview` writes an HTML page that loads Google Fonts.
  Do not open it; use the text output. Its `--design-system` mode leans
  toward marketing sites, so treat it as ideas, not a decision.
- `improve-animations` writes plans to `plans/`; `ui-ux-pro-max --persist`
  writes to `design-system/`; `break-ui` adds a dev-only worst-case toggle
  with synthetic data. Run these on a feature branch, not on `dev`.
