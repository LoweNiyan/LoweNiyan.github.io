"""Build the two retro pages' local font subsets. See public/fonts/crt/NOTICE.txt."""
from pathlib import Path
import sys
from PIL import Image, ImageDraw, ImageFont
from fontTools import subset
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

src = Path(sys.argv[1])
root = Path(__file__).resolve().parents[1]
out = root / 'public/fonts/crt'
masters = root / 'src/assets/fonts/crt'
masters.mkdir(exist_ok=True)
ascii_codes = set(range(32, 127))
symbols = {
    '▶': (0b10000, 0b11000, 0b11100, 0b11110, 0b11111, 0b11110, 0b11100, 0b11000, 0b10000),
    '✿': (0x038, 0x038, 0x1ff, 0x1ef, 0x0c6, 0x0ee, 0x0fe, 0x0ee, 0x044),
    '✉': (0x7ff, 0x603, 0x505, 0x489, 0x471, 0x401, 0x401, 0x7ff),
}


def save(font, name, directory=out):
    font.flavor = 'woff' if directory == masters else 'woff2'
    font.save(directory / (name + '.' + font.flavor))


def subset_font(filename, codes):
    font = TTFont(src / filename)
    sub = subset.Subsetter()
    sub.populate(unicodes=codes)
    sub.subset(font)
    return font


def song(size):
    font = TTFont(src / f'{size}.ttf')
    # Original contours use 100 design units per cell, with extra EM padding.
    font['head'].unitsPerEm = size * 100
    asc, desc = (size - 2) * 100, -200
    h, os = font['hhea'], font['OS/2']
    h.ascent = os.sTypoAscender = os.usWinAscent = asc
    h.descent = os.sTypoDescender = desc
    os.usWinDescent = -desc
    h.lineGap = os.sTypoLineGap = 0
    save(font, f'song-{size}', masters)


def latin(size):
    # Preserve proportional advances, but snap both advances and ink to cells.
    face = ImageFont.truetype(str(src / 'Arimo.ttf'), size)
    fb = FontBuilder(size * 100, isTTF=True)
    cmap = {n: f'uni{n:04X}' for n in sorted(ascii_codes | set(map(ord, symbols)))}
    fb.setupGlyphOrder(['.notdef', *cmap.values()])
    fb.setupCharacterMap(cmap)
    glyphs = {'.notdef': TTGlyphPen(None).glyph()}
    metrics = {'.notdef': (size * 100, 0)}
    for code, name in cmap.items():
        ch = chr(code)
        mask = Image.new('1', (size * 2, size * 2))
        if ch in symbols:
            rows = symbols[ch]
            width = max(rows).bit_length()
            for y, bits in enumerate(rows):
                for x in range(width):
                    if bits & (1 << x):
                        mask.putpixel((2 + (size-width)//2 + width-1-x, size-len(rows)+y), 1)
            advance = size
        else:
            ImageDraw.Draw(mask).text((2, size), ch, 1, font=face, anchor='ls')
            advance = round(face.getlength(ch))
        pen = TTGlyphPen(None)
        for row in range(mask.height):
            start = None
            for col in range(mask.width):
                if mask.getpixel((col, row)):
                    if start is None:
                        start = col
                elif start is not None:
                    x, end, y = (start - 2)*100, (col - 2)*100, (size - row)*100
                    pen.moveTo((x, y))
                    pen.lineTo((end, y))
                    pen.lineTo((end, y - 100))
                    pen.lineTo((x, y - 100))
                    pen.closePath()
                    start = None
        glyphs[name] = pen.glyph()
        bbox = mask.getbbox()
        metrics[name] = (advance*100, (bbox[0]-2)*100 if bbox else 0)
    fb.setupGlyf(glyphs)
    fb.setupHorizontalMetrics(metrics)
    asc = (size - 2)*100
    fb.setupHorizontalHeader(ascent=asc, descent=-200)
    fb.setupOS2(sTypoAscender=asc, sTypoDescender=-200, usWinAscent=asc, usWinDescent=200)
    fb.setupNameTable(dict(familyName=f'Nyan Grid {size}', styleName='Regular',
                           copyright=(src / 'Arimo.txt').read_text('utf8').splitlines()[0],
                           licenseDescription='SIL Open Font License 1.1'))
    fb.setupPost()
    save(fb.font, f'latin-{size}')


for px in (12, 13, 14, 16):
    song(px)
    latin(px)
serif = TTFont(src / 'Serif.ttf')
instantiateVariableFont(serif, {'wght': 600}, inplace=True)
save(serif, 'title', masters)
save(subset_font('Kai.ttf', set(map(ord, '尼亚沃克'))), 'kai')
