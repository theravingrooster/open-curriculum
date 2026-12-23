#!/usr/bin/env python3
"""Generate the 1200×630 Open Graph card at assets/og-card.png.

Matches Design & UX: obsidian canvas, inset archival frame, vermilion accent,
homepage headline, open-book mark, and nine track-cloth bars.

Usage: python3 scripts/og-card.py
Needs Pillow. Uses Archivo, IBM Plex Mono, and IBM Plex Sans when available
(downloads them into a local cache if missing); otherwise falls back to
DejaVu / Liberation.
"""
from __future__ import annotations

import urllib.request
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "assets" / "og-card.png"
FAVICON = ROOT / "public" / "favicon.svg"
FONT_CACHE = Path("/tmp/open-curriculum-og-fonts")

W, H = 1200, 630
CANVAS = "#060606"
FRAME = "#1f1f1f"
ACCENT = "#E63B2E"
INK = "#f4f4f2"
MUTED = "#9a9a95"
INSET = 36
ACCENT_W = 4
TRACK_CLOTH = [
    "#1f2f4d",
    "#1f3627",
    "#32223b",
    "#2b3620",
    "#1d363b",
    "#3f301c",
    "#422024",
    "#3d2820",
    "#252642",
]

FONT_URLS = {
    "Archivo-Variable.ttf": "https://github.com/google/fonts/raw/main/ofl/archivo/Archivo%5Bwdth%2Cwght%5D.ttf",
    "IBMPlexMono-Medium.ttf": "https://github.com/google/fonts/raw/main/ofl/ibmplexmono/IBMPlexMono-Medium.ttf",
    "IBMPlexSans-Variable.ttf": "https://github.com/google/fonts/raw/main/ofl/ibmplexsans/IBMPlexSans%5Bwdth%2Cwght%5D.ttf",
}

FALLBACKS = {
    "display": [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    ],
    "mono": [
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ],
    "sans": [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    ],
}


def ensure_font(name: str) -> Path | None:
    FONT_CACHE.mkdir(parents=True, exist_ok=True)
    dest = FONT_CACHE / name
    if dest.exists() and dest.stat().st_size > 1000:
        return dest
    url = FONT_URLS[name]
    try:
        urllib.request.urlretrieve(url, dest)
        if dest.exists() and dest.stat().st_size > 1000:
            return dest
    except OSError:
        if dest.exists():
            dest.unlink()
    return None


def load_font(kind: str, size: int, weight: int | None = None) -> ImageFont.FreeTypeFont:
    preferred = {
        "display": "Archivo-Variable.ttf",
        "mono": "IBMPlexMono-Medium.ttf",
        "sans": "IBMPlexSans-Variable.ttf",
    }[kind]
    path = ensure_font(preferred)
    if path is None:
        for candidate in FALLBACKS[kind]:
            if Path(candidate).exists():
                path = Path(candidate)
                break
    if path is None:
        return ImageFont.load_default()
    font = ImageFont.truetype(str(path), size)
    if weight is not None:
        try:
            axes = font.get_variation_axes()
            values = []
            for axis in axes:
                name = axis["name"].decode() if isinstance(axis["name"], bytes) else str(axis["name"])
                if name.lower() == "weight":
                    values.append(weight)
                else:
                    values.append(axis["default"])
            font.set_variation_by_axes(values)
        except OSError:
            pass
    return font


def draw_open_book_mark(img: Image.Image, x: int, y: int, size: int) -> None:
    """Rasterize the exact public/favicon.svg mark onto the card."""
    svg = FAVICON.read_text(encoding="utf-8")
    if 'viewBox="0 0 32 32"' not in svg or "#E63B2E" not in svg or "#f4f4f2" not in svg:
        raise SystemExit(f"{FAVICON} is not the locked open-book mark")

    scale = 8
    canvas = Image.new("RGBA", (size * scale, size * scale), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)
    unit = (size * scale) / 32

    def pt(px: float, py: float) -> tuple[float, float]:
        return (px * unit, py * unit)

    # Exact geometry from public/favicon.svg.
    draw.polygon([pt(2, 7), pt(14, 10), pt(14, 27), pt(2, 24)], fill="#f4f4f2")
    draw.polygon([pt(30, 7), pt(18, 10), pt(18, 27), pt(30, 24)], fill="#f4f4f2")
    draw.rectangle([14.5 * unit, 4 * unit, 17.5 * unit, 28 * unit], fill="#E63B2E")
    mark = canvas.resize((size, size), Image.Resampling.LANCZOS)
    img.paste(mark, (x, y), mark)


def wrap_text(draw: ImageDraw.ImageDraw, text: str, font: ImageFont.ImageFont, max_width: int) -> list[str]:
    words = text.split()
    lines: list[str] = []
    current = ""
    for word in words:
        trial = word if not current else f"{current} {word}"
        if draw.textlength(trial, font=font) <= max_width:
            current = trial
        else:
            if current:
                lines.append(current)
            current = word
    if current:
        lines.append(current)
    return lines


def draw_card() -> Image.Image:
    img = Image.new("RGB", (W, H), CANVAS)
    draw = ImageDraw.Draw(img)

    # 1px frame inset 36px from every edge.
    draw.rectangle([INSET, INSET, W - INSET - 1, H - INSET - 1], outline=FRAME, width=1)

    # 4px vermilion rule just inside the left frame edge.
    accent_x0 = INSET + 1
    accent_y0 = INSET + 1
    accent_y1 = H - INSET - 2
    draw.rectangle([accent_x0, accent_y0, accent_x0 + ACCENT_W - 1, accent_y1], fill=ACCENT)

    content_left = INSET + 1 + ACCENT_W + 40
    content_right = W - INSET - 40
    content_width = content_right - content_left

    mono = load_font("mono", 18, weight=500)
    display = load_font("display", 64, weight=700)
    sans = load_font("sans", 24, weight=400)

    eyebrow = "// THE OPEN CURRICULUM"
    headline = "No credentials. All knowledge."
    subhead = "102 primary books · free science resources · $0 tuition."

    y = INSET + 48
    mark_size = 32
    eyebrow_bbox = draw.textbbox((0, 0), eyebrow, font=mono)
    eyebrow_h = eyebrow_bbox[3] - eyebrow_bbox[1]
    mark_y = y + max(0, (eyebrow_h - mark_size) // 2) - 2
    draw_open_book_mark(img, content_left, mark_y, mark_size)
    draw.text((content_left + mark_size + 12, y), eyebrow, font=mono, fill=ACCENT)

    y = INSET + 108
    # Prefer a balanced two-line break over a greedy wrap that leaves a short last word.
    if draw.textlength(headline, font=display) <= content_width:
        headline_lines = [headline]
    else:
        words = headline.split()
        balanced = None
        for i in range(1, len(words)):
            left = " ".join(words[:i])
            right = " ".join(words[i:])
            if (
                draw.textlength(left, font=display) <= content_width
                and draw.textlength(right, font=display) <= content_width
            ):
                score = abs(
                    draw.textlength(left, font=display) - draw.textlength(right, font=display)
                )
                if balanced is None or score < balanced[0]:
                    balanced = (score, [left, right])
        headline_lines = balanced[1] if balanced else wrap_text(draw, headline, display, content_width)
    leading = 70
    for i, line in enumerate(headline_lines):
        draw.text((content_left, y + i * leading), line, font=display, fill=INK)
    y = y + len(headline_lines) * leading + 28

    sub_lines = wrap_text(draw, subhead, sans, content_width)
    sub_leading = 34
    for i, line in enumerate(sub_lines):
        draw.text((content_left, y + i * sub_leading), line, font=sans, fill=MUTED)

    # Nine sharp track-cloth bars along the bottom of the frame.
    bar_h = 56
    bar_gap = 8
    bar_bottom = H - INSET - 28
    bar_top = bar_bottom - bar_h
    bars_left = content_left
    bars_right = content_right
    usable = bars_right - bars_left
    bar_w = (usable - bar_gap * (len(TRACK_CLOTH) - 1)) / len(TRACK_CLOTH)
    for i, color in enumerate(TRACK_CLOTH):
        x0 = round(bars_left + i * (bar_w + bar_gap))
        x1 = round(bars_left + i * (bar_w + bar_gap) + bar_w) - 1
        draw.rectangle([x0, bar_top, x1, bar_bottom], fill=color)

    return img


def main() -> None:
    OUT.parent.mkdir(parents=True, exist_ok=True)
    img = draw_card()
    if img.size != (W, H):
        raise SystemExit(f"expected {W}×{H}, got {img.size}")
    img.save(OUT, format="PNG", optimize=True)
    print(f"Wrote {OUT.relative_to(ROOT)} ({img.size[0]}×{img.size[1]})")


if __name__ == "__main__":
    main()
