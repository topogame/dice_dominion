#!/bin/bash
# Makes every picture and model of the hex map's look into the folder given, a few at a time.
#   bash hepsi.sh <out folder> [names...]
cd "$(dirname "$0")"
B="${BLENDER:-C:/Program Files/Blender Foundation/Blender 5.2/blender.exe}"
O="$1"; shift; mkdir -p "$O"
JOBS="${*:-castle:blue castle:yellow castle:green castle:red props:bridge props:tower props:crystals props:ruin props:shrine rider: foliage: tiles:grass tiles:dirt tiles:rock rocks:boulder rocks:crag rocks:cliff}"
export B O
one() { s="${1%%:*}"; a="${1#*:}"; "$B" -b --factory-startup -P "$s.py" -- $a "$O" > "$O/$s-$a.log" 2>&1; grep -hE "Error|^done|triangles" "$O/$s-$a.log"; }
export -f one
printf '%s\n' $JOBS | xargs -P 3 -I{} bash -c 'one {}'
