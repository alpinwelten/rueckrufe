#!/usr/bin/env python3
"""Erzeugt die App-Icons: weißes Schild mit rotem Ausrufezeichen auf Schiefer (Farben wie styles.css).
Aufruf: python3 scripts/make-icons.py (braucht Pillow)"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "icons")
os.makedirs(ICONS, exist_ok=True)

SCHIEFER = (20, 32, 43, 255)      # #14202B  (--schiefer)
ROT = (196, 22, 28, 255)          # #C4161C  (--stufe-3)
WHITE = (255, 255, 255, 255)
GLATT = 4                         # in vierfacher Größe zeichnen und verkleinern: glatte Kanten


def rounded(draw, box, r, fill):
    draw.rounded_rectangle(box, radius=r, fill=fill)


def draw_icon(ziel, pad_ratio=0.0, randlos=False):
    """pad_ratio: Abstand des Zeichens zum Rand. randlos: Grund füllt das ganze Quadrat ohne runde Ecken
    (maskable schneidet Android selbst zu, beim Apple-Icon würde Durchsichtiges schwarz)."""
    size = ziel * GLATT
    img = Image.new("RGBA", (size, size), SCHIEFER if randlos else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = int(size * pad_ratio)
    inner = size - 2 * pad
    if not randlos:
        rounded(d, [pad, pad, pad + inner, pad + inner], int(inner * 0.22), SCHIEFER)

    # Schild (Wappen) zentriert
    cx = size / 2
    top = pad + inner * 0.16
    bot = pad + inner * 0.86
    w = inner * 0.52
    shoulder = top + (bot - top) * 0.30
    pts = [
        (cx, top),
        (cx + w / 2, shoulder - (bot - top) * 0.12),
        (cx + w / 2, shoulder + (bot - top) * 0.18),
        (cx, bot),
        (cx - w / 2, shoulder + (bot - top) * 0.18),
        (cx - w / 2, shoulder - (bot - top) * 0.12),
    ]
    d.polygon(pts, fill=WHITE)

    # Ausrufezeichen (rot) im Schild
    # Unter 64 px kräftiger und mit größerer Lücke, sonst verschmelzen Strich und Punkt
    klein = ziel < 64
    bar_w = inner * (0.11 if klein else 0.075)
    bar_top = top + (bot - top) * (0.22 if klein else 0.26)
    bar_bot = top + (bot - top) * (0.52 if klein else 0.60)
    rounded(d, [cx - bar_w / 2, bar_top, cx + bar_w / 2, bar_bot], int(bar_w / 2), ROT)
    dot_r = bar_w * (0.62 if klein else 0.72)
    dot_cy = top + (bot - top) * (0.71 if klein else 0.70)
    d.ellipse([cx - dot_r, dot_cy - dot_r, cx + dot_r, dot_cy + dot_r], fill=ROT)
    return img.resize((ziel, ziel), Image.LANCZOS)


def main():
    specs = [
        ("icon-192.png", 192, 0.0, False),
        ("icon-512.png", 512, 0.0, False),
        ("icon-maskable-512.png", 512, 0.14, True),  # Zeichen in der sicheren Mitte, Grund bis zum Rand
        ("apple-touch-icon.png", 180, 0.04, True),
        ("favicon-32.png", 32, 0.0, False),
    ]
    for name, size, pad, randlos in specs:
        img = draw_icon(size, pad, randlos)
        img.save(os.path.join(ICONS, name))
        print("wrote", name, f"{size}x{size}")


if __name__ == "__main__":
    main()
