# portfolio-v3

New portfolio for Prathamesh Kadam: a full redesign, unrelated to the old `D:\Portfolio` site except for its content.

Start every session by reading:
1. `docs/BUILD-PLAN.md`: which phase we're in and the subagent rules
2. `docs/DESIGN-BRIEF.md`: the "Print & Paint" direction
3. `docs/3D-JOURNEYS.md`: plan v3, the Lit Spiral. Look test (section 9) APPROVED by the owner 2026-12-11 at `/lab/spiral` (assets: `art/blender/scripts/look_acr.py` + `_paint.py`, runtime: `src/lab/spiral/`). It is the reference look for every journey; production may start, one project at a time, ACR first.
4. `docs/RESEARCH.md`: sources, reference repos, stack versions

Also see `AGENTS.md` (Astro dev-server notes from the scaffold).

## Rules
- All content comes from `src/data/profile.json`. Never invent metrics, claims or projects.
- The Arcane / Spider-Verse references are technique only: no characters, logos, names, assets, or fan-art motifs.
- No emojis in UI or copy.
- Strict CSP: self-hosted fonts, no inline scripts, no third-party runtime requests.
- Every motion feature needs a designed reduced-motion / no-WebGL "Print Edition" path.
- Node ≥ 22.23.4 is required by Astro 7.
