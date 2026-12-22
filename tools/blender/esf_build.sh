#!/bin/sh
# Rebuilds the high-detail Esferair 312/67: textures, then the model.
#   PY=python-with-bpy sh tools/blender/esf_build.sh
set -e
cd "$(dirname "$0")/../.."
T=$(mktemp -d)
python3 tools/blender/esf_tex.py "$T"
"${PY:-python3}" tools/blender/esf_model.py -- "$T" "$PWD/src/assets/esferair-312-67.glb" "$PWD/tools/blender/esferair-312-67.blend"
rm -rf "$T"
