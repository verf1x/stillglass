"""Build the inline Tasks font with uv run tools/task_icons.py."""
# /// script
# requires-python = ">=3.10"
# dependencies = ["fonttools", "skia-pathops", "brotli"]
# ///
from base64 import b64encode
from io import BytesIO
from pathlib import Path

import pathops
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.svgLib.path import parse_path

# Original single-stroke outlines on a 24-unit grid. Text stays in the document.
circle = "M21 12 A9 9 0 1 1 3 12 A9 9 0 1 1 21 12Z"
icons = {
    "📅": "M5 5H19Q21 5 21 7V19Q21 21 19 21H5Q3 21 3 19V7Q3 5 5 5Z M3 10H21 M8 3V7 M16 3V7 M8 15H11",
    "➕": circle + " M7.5 12H16.5 M12 7.5V16.5",
    "✅": circle + " M7.5 12L10.5 15L16.5 9",
    "❌": circle + " M8.5 8.5L15.5 15.5 M15.5 8.5L8.5 15.5",
    "🛫": "M5 20V4 M5 5Q8 2 13 5Q17 7 20 4V14Q17 17 13 14Q8 11 5 14",
    "⏳": circle + " M12 6V12L16 14",
    "🔁": "M3 11V9Q3 6 6 6H20 M16 2L20 6L16 10 M21 13V15Q21 18 18 18H4 M8 14L4 18L8 22",
    "🔺": "M5 11L12 4L19 11 M5 18L12 11L19 18",
    "⏫": "M5 12L12 5L19 12 M12 5V20",
    "🔼": "M5 15L12 8L19 15",
    "🔽": "M5 9L12 16L19 9",
    "⏬": "M5 12L12 19L19 12 M12 4V19",
    "⛔": circle + " M6 18L18 6",
    "🆔": "M9 3L6 21 M18 3L15 21 M4 9H21 M3 15H20",
}

def glyph(svg):
    path = pathops.Path()
    parse_path(svg, path.getPen())
    path = path.transform(40, 0, 0, -40, 20, 850)
    path.stroke(74, pathops.LineCap.ROUND_CAP, pathops.LineJoin.ROUND_JOIN, 4)
    path.convertConicsToQuads(0.5)
    path.simplify(clockwise=True)
    path.convertConicsToQuads(0.5)
    pen = TTGlyphPen(None)
    path.draw(pen)
    return pen.glyph()

cmap = {ord(symbol): f"u{ord(symbol):X}" for symbol in icons}
glyphs = {".notdef": TTGlyphPen(None).glyph()}
glyphs.update({cmap[ord(k)]: glyph(v) for k, v in icons.items()})
font = FontBuilder(1000, isTTF=True)
font.setupGlyphOrder(list(glyphs))
font.setupCharacterMap(cmap)
font.setupGlyf(glyphs)
font.setupHorizontalMetrics({k: (1000, getattr(v, "xMin", 0)) for k, v in glyphs.items()})
font.setupHorizontalHeader(ascent=900, descent=-200)
font.setupNameTable({"familyName": "LD Task Symbols", "styleName": "Regular"})
font.setupOS2(sTypoAscender=900, sTypoDescender=-200, usWinAscent=900, usWinDescent=200)
font.setupPost()
font.font["head"].created = font.font["head"].modified = 3800000000
font.font.flavor = "woff2"
buf = BytesIO()
font.save(buf)
css = Path(__file__).resolve().parents[1] / "theme.css"
before, rest = css.read_text(encoding="utf-8").split("/* Task font */")
_, after = rest.split("/* End task font */")
ranges = ", ".join(f"U+{n:X}" for n in sorted(cmap))
data = b64encode(buf.getvalue()).decode("ascii")
block = f"""/* Task font */
@font-face {{
  font-family: "LD Task Symbols";
  src: url("data:font/woff2;base64,{data}") format("woff2");
  unicode-range: {ranges};
}}
/* End task font */"""
css.write_bytes((before + block + after).encode("utf-8"))
