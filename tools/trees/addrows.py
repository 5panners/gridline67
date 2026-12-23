# Append the rendered spruces (two rows of twelve pictures) to src/assets/trees.webp and src/render/treeAtlas.js
import json, sys, re
from PIL import Image
d = sys.argv[1]; K = json.load(open(d + '/kinds.json')); T = 256
js = open('src/render/treeAtlas.js').read(); A = json.loads(re.search(r'TREE_ATLAS = (\{.*\});', js).group(1))
A['trees'] = [t for t in A['trees'] if not t['kind'].startswith('spruce')]; r0 = 5
im = Image.open('src/assets/trees.webp').convert('RGBA'); o = Image.new('RGBA', (12 * T, (r0 + 2) * T)); o.paste(im.crop((0, 0, 12 * T, r0 * T)))
for i, (kind, size) in enumerate(K):
    tiles = []
    for k in range(3): c, r = (i % 4) * 3 + k, r0 + i // 4; o.paste(Image.open(f'{d}/{i}_{k}.png').convert('RGBA'), (c * T, r * T)); tiles.append([c, r])
    A['trees'].append({'kind': kind, 'name': 'Norway spruce', 'size': round(size, 2), 'tiles': tiles})
A['rows'] = r0 + 2; o.save('src/assets/trees.webp', quality=82, method=6, exact=False)
open('src/render/treeAtlas.js', 'w').write(re.sub(r'TREE_ATLAS = \{.*\};', lambda m: 'TREE_ATLAS = ' + json.dumps(A, separators=(',', ':')) + ';', js)); print(o.size)
