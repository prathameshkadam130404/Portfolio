# Prathamesh Kadam — portfolio

Live at **https://prathameshkadam130404.github.io/Portfolio/**

A dark, printed-comic portfolio. The home page is a contents page; each project opens into a
3D world of its own, built from what the system does, that you walk through by scrolling:

| Path | World |
|---|---|
| `/lab/acr/` | Agentic Corrective RAG — a reference library |
| `/lab/mlops/` | Predictive-maintenance MLOps pipeline — an engine, cut away |
| `/lab/governor/` | Governor — a signal line at night |
| `/lab/gateway/` | ML inference gateway — a night machine |
| `/lab/paper/` | ρ-exponent map — an engraved chart |
| `/lab/studio/` | AI-Calc, fake-news detection, DSA prep — the night studio |

Every world has a still, readable edition for reduced motion.

## Stack

- [Astro](https://astro.build) 7, static output, strict CSP (no inline scripts or styles), self-hosted fonts
- three.js for the worlds, with a hand-written finish pass (halftone light, misregistered plates, frames on twos)
- GSAP and Lenis for scroll
- Models made in Blender (`art/blender/`, with the scripts that build them), exported as quantized glTF
- All text comes from one file: `src/data/profile.json`

## Run it

Node 22.23.4 or later.

```sh
npm ci
npm run dev       # http://localhost:4321/Portfolio/
npm run build     # static site in dist/
npx astro check   # type check
```

Pushing to `main` builds and deploys to GitHub Pages (`.github/workflows/deploy.yml`).
