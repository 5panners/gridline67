# Redline 67

A browser F1 racing sim set in the 1960s: the Linus 49, Esferair 312/67 and Brabant BT24 at Silverwood and on the 14 km Ardennes road circuit of Francorbois, 1967.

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

## Brabant BT24

`tools/blender/bt24_body.py` (body shape), `bt24_tex.py` (paint, tyres, dials) and `bt24_model.py` (geometry, ~28k
triangles) build `src/assets/brabant-bt24.glb` (standalone) and `brabant-bt24-game.glb` (what the game loads):

    PY=python-with-bpy sh tools/blender/bt24_build.sh

`tools/blender/carlib.py` holds what both built cars share. The game loads them through `src/render/builtcar.js`;
the car's physics is in `src/data/cars/bt24.js`.

## Francorbois (Ardennes, 1967)

The 14 km road circuit is traced from survey data: line, heights, woods and houses. How it was built, what it was
checked against and what is estimated: [tools/spa/README.md](tools/spa/README.md). Map data © OpenStreetMap
contributors (ODbL) via Overture Maps and the TUMFTM racetrack-database; heights EU-DEM and Copernicus GLO-30
© European Union / ESA. `src/data/tracks/spa1967.data.js` is offered under the ODbL.
