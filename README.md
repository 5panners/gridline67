# Gridline

A browser F1 racing sim, starting with 1967: the Lotus 49 and Ferrari 312/67 at 1960s Silverstone.
Three.js rendering, a 1 kHz physics model with Magic Formula tyres, and Web Audio engine sound.

## Build

    npm install
    node tools/build.mjs

The build writes `dist/index.html`, a single self-contained game file, and `dist/viewer.html`.
Open `dist/index.html` directly or serve `dist/` (e.g. `python3 -m http.server`).

## Controls

Arrows/WASD to drive · R recover · N sound tuner · G car setup · Esc pause
