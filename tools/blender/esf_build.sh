#!/bin/sh
# Rebuilds the high-detail Esferair 312/67: textures, then the model, in two versions:
#   src/assets/esferair-312-67.glb        standalone (number 18, fixed needles, uncompressed so Blender imports it)
#   src/assets/esferair-312-67-game.glb   what the game loads (no number or needles, meshopt-compressed)
#   PY=python-with-bpy sh tools/blender/esf_build.sh
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
python3 tools/blender/esf_tex.py "$T/show" 18
"${PY:-python3}" tools/blender/esf_model.py -- "$T/show" "$PWD/src/assets/esferair-312-67.glb" "$PWD/tools/blender/esferair-312-67.blend"
python3 tools/blender/esf_tex.py "$T/game" ""
"${PY:-python3}" tools/blender/esf_model.py -- "$T/game" "$T/game.glb"
npx -y gltfpack -i "$T/game.glb" -o src/assets/esferair-312-67-game.glb -cc -kn -km -kv -vtf
rm -rf "$T"
