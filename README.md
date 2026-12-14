# Prathamesh Kadam — portfolio

Live at **https://prathameshkadam130404.github.io/Portfolio/**

The home page is a 3D engineering workbench. Select a pinned sheet to enter its project or
scroll between the seven project prints and the notebook. The index provides direct links
to the projects and their positions on the board.

| Path | World |
|---|---|
| `/lab/acr/` | Agentic Corrective RAG — a reference library |
| `/lab/mlops/` | Predictive-maintenance MLOps pipeline — an engine, cut away |
| `/lab/governor/` | Governor — a signal line at night |
| `/lab/gateway/` | ML inference gateway — a night machine |
| `/lab/paper/` | ρ-exponent map — an engraved chart |
| `/lab/studio/` | AI-Calc, fake-news detection, DSA prep — the night studio |

Each world has a readable edition for reduced motion. The workbench also has a WebGL fallback
with desktop and portrait prints rendered from the same geometry. Direct links into the
studio use the fragments `#ai-calc`, `#fake-news` and `#dsa-prep`.

See [After Hours](art/blender/Workbench.md) for art direction, lighting, camera stops and instructions
for rebuilding the editable Blender scene and static renders.

## Stack

- [Astro](https://astro.build) 7, static output, strict CSP (no inline scripts or styles), self-hosted fonts
- three.js for the worlds, with a hand-written finish pass (halftone light, misregistered plates, frames on twos)
- GSAP and Lenis for scroll
- Blender project assets in `art/blender/` and quantized glTF for the individual worlds
- The home scene uses parametric meshes in `src/bench/` with a Blender export
- Profile data in `src/data/profile.json` and project previews in `src/data/workshop.ts`

## Run it

Node 22.23.4 or later.

```sh
npm ci
npm run dev -- --background       # http://localhost:4321/Portfolio/
npm run build     # static site in dist/
npx astro check   # type check
```

Pushing to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`).
