#!/bin/sh
# Rebuilds the high-detail Brabant BT24: textures, then the model, in two versions:
#   src/assets/brabant-bt24.glb        standalone (number 2, fixed needles, uncompressed so Blender imports it)
#   src/assets/brabant-bt24-game.glb   what the game loads (no number or needles, meshopt-compressed)
#   PY=python-with-bpy sh tools/blender/bt24_build.sh
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
python3 tools/blender/bt24_tex.py "$T/show" 2
"${PY:-python3}" tools/blender/bt24_model.py -- "$T/show" "$PWD/src/assets/brabant-bt24.glb" "$PWD/tools/blender/brabant-bt24.blend"
python3 tools/blender/bt24_tex.py "$T/game" ""
"${PY:-python3}" tools/blender/bt24_model.py -- "$T/game" "$T/game.glb"
npx -y gltfpack -i "$T/game.glb" -o src/assets/brabant-bt24-game.glb -cc -kn -km -kv -vtf
rm -rf "$T"
