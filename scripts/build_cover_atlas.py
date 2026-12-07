"""Build homepage artwork from the original PNGs (development only: pip install Pillow).

Usage: python scripts/build_cover_atlas.py [source frontend] [output frontend]
The generated filename includes its content hash. Update the preload in index.html
and the .album-cover background URL in styles.css when regenerating the atlas.
"""
from pathlib import Path
import hashlib
import io
import sys
from PIL import Image, ImageOps

FRONTEND = Path(__file__).resolve().parents[1] / 'frontend'
source = Path(sys.argv[1]) if len(sys.argv) > 1 else FRONTEND
target = Path(sys.argv[2]) if len(sys.argv) > 2 else FRONTEND
names = ['01-sos', '02-guitar', '03-black', '04-starboy', '05-twice',
         '06-ariana', '07-ditto', '08-darkside', '09-gemini', '10-bieber',
         '11-gen1', '12-gen2', '13-gen3']
# 126 CSS px, scaled 1.16 by the wall, at up to 3x device pixel ratio.
tile, columns, rows = 448, 4, 4
atlas = Image.new('RGB', (tile * columns, tile * rows), '#312659')
original_bytes = 0
for index, name in enumerate(names):
    path = source / 'images' / (name + '.png')
    original_bytes += path.stat().st_size
    with Image.open(path) as image:
        # Match the original object-fit:cover and centered crop.
        cover = ImageOps.fit(ImageOps.exif_transpose(image).convert('RGB'),
                             (tile, tile), method=Image.Resampling.LANCZOS)
        atlas.paste(cover, ((index % columns) * tile, (index // columns) * tile))
output = io.BytesIO()
atlas.save(output, format='WEBP', quality=82, method=6)
data = output.getvalue()
name = 'cover-wall.' + hashlib.sha256(data).hexdigest()[:12] + '.webp'
folder = target / 'images';folder.mkdir(parents=True, exist_ok=True)
(folder / name).write_bytes(data)
print(name)
print(f'{original_bytes:,} -> {len(data):,} bytes ({100 * (1 - len(data) / original_bytes):.2f}% smaller)')
