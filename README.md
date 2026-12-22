# Redline 67

A browser F1 racing sim set in the 1960s: the Linus 49 and Esferair 312/67 at Silverwood, 1967.

**Play:** https://5panners.github.io/gridline67/ (GitHub Pages; `docs/index.html` is the built game, written by `node tools/build.mjs`)
Three.js rendering, a 1 kHz physics model with Magic Formula tyres, and Web Audio engine sound.

## Build

    npm install
    node tools/build.mjs

The build writes `dist/index.html`, a single self-contained game file, and `dist/viewer.html`.
Open `dist/index.html` directly or serve `dist/` (e.g. `python3 -m http.server`).

## Controls

Arrows/WASD to drive · R recover · N sound tuner · G car setup · Esc pause

## High-detail Esferair 312/67

- `src/assets/esferair-312-67-game.glb`: what the game loads (no painted number or fixed needles).
- `src/assets/esferair-312-67.glb`: self-contained model with textures, under 30,000 triangles (no mesh compression, so Blender can import it).
- `tools/blender/esferair-312-67.blend`: editable copy.
- `dist/showroom.html` (also `docs/showroom.html`): orbit viewer.
- Rebuild: `PY=<python with bpy> sh tools/blender/esf_build.sh && node tools/build.mjs`.
