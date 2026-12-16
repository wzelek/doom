#!/bin/bash
# Regenerates the Android launcher icons from the 16x16 pixel-art pistol.
# Outputs legacy square + round mipmaps and adaptive-icon foreground layers
# for every density. Usage: cd web && bash scripts/make-icons.sh
set -e
cd "$(dirname "$0")/.."
RES=android/app/src/main/res
TMP=$(mktemp -d)
trap 'rm -rf "$TMP"' EXIT

python3 - "$TMP" <<'PYEOF'
import sys
tmp = sys.argv[1]
# 16x16 pixel map: . background / B bg alt / L slide light / M slide mid /
# D frame dark / T trigger / G grip / g grip base / F muzzle flash
MAP = [
    '................',
    '................',
    '................',
    '................',
    '.....D......D...',
    '....LLLLLLLL....',
    '...MMMMMMMMMMFF.',
    '...MMMMMMMMMMFF.',
    '....DDDDD.......',
    '....GGG.T.......',
    '....GGG.........',
    '....GGG.........',
    '...gggg.........',
    '................',
    '................',
    '................',
]
COL = {
    '.': (30, 38, 52),   # background slate
    'L': (199, 206, 216),
    'M': (142, 153, 168),
    'D': (91, 100, 114),
    'T': (58, 65, 76),
    'G': (122, 78, 45),
    'g': (92, 58, 33),
    'F': (255, 211, 78),
}
def ppm(path, transparent):
    with open(path, 'w') as f:
        f.write('P3\n16 16\n255\n')
        for row in MAP:
            vals = []
            for ch in row:
                if transparent and ch == '.':
                    # PPM has no alpha channel: paint the background as a
                    # magenta key colour and -transparent it in convert()
                    vals += ['255', '0', '255']
                else:
                    r, g, b = COL[ch]
                    vals += [str(r), str(g), str(b)]
            f.write(' '.join(vals) + '\n')
ppm(tmp + '/icon.ppm', False)
ppm(tmp + '/fg.ppm', True)
PYEOF

# legacy square + round icons per density
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  name=${d%%:*}; px=${d##*:}
  convert "$TMP/icon.ppm" -filter point -resize "${px}x${px}" "$TMP/sq.png"
  cp "$TMP/sq.png" "$RES/mipmap-$name/ic_launcher.png"
  # round: copy the circle mask's alpha onto the square art (CopyOpacity
  # keeps the base colours; DstIn drops alpha when the base has none)
  convert "$TMP/sq.png" \( -size "${px}x${px}" xc:none -fill '#fff' \
    -draw "circle $((px/2)),$((px/2)) 0,$((px/2))" \) \
    -compose CopyOpacity -composite "$RES/mipmap-$name/ic_launcher_round.png"
done

# adaptive foreground: art centred in the 66% safe zone per density
for d in mdpi:108 hdpi:162 xhdpi:216 xxhdpi:324 xxxhdpi:432; do
  name=${d%%:*}; px=${d##*:}
  art=$((px * 66 / 100))
  convert "$TMP/fg.ppm" -filter point -resize "${art}x${art}" \
    -transparent '#FF00FF' -background none -gravity center \
    -extent "${px}x${px}" "$RES/mipmap-$name/ic_launcher_foreground.png"
done

echo "icons regenerated in $RES"