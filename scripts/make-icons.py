#!/usr/bin/env python3
"""Erzeugt die App-Icons: Berg, vom Gipfel geht ein rotes Signal aus (Farben wie styles.css).
Aufruf: python3 scripts/make-icons.py (braucht Pillow)"""
import math
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ICONS = os.path.join(ROOT, "icons")

FIRN = (245, 247, 249, 255)       # #F5F7F9  (--firn)
SCHIEFER = (20, 32, 43, 255)      # #14202B  (--schiefer)
ROT = (196, 22, 28, 255)          # #C4161C  (--stufe-3)
GLATT = 4                         # in vierfacher Größe zeichnen und verkleinern: glatte Kanten

# Gezeichnet auf 512 x 512. Punkt: (x, y, Radius). Bögen: (x, y, Radius), je 38 Grad nach oben und unten.
BERG = [(104, 396), (228, 206), (304, 318), (334, 284), (412, 396)]
NORMAL = {"kante": 30, "punkt": (228, 142, 25), "boegen": [(228, 142, 80), (228, 142, 138)], "bogen": 26, "versatz": 16}
# Unter 64 px: ein Bogen statt zwei und alles kräftiger, sonst verschmelzen die Bögen
KLEIN = {"kante": 34, "punkt": (228, 126, 34), "boegen": [(228, 126, 112)], "bogen": 44, "versatz": 19}


def draw_icon(ziel, mass=1.0, randlos=False):
    """mass: Größe des Zeichens um die Mitte. randlos: Grund füllt das ganze Quadrat ohne runde Ecken
    (maskable schneidet Android selbst zu, beim Apple-Icon würde Durchsichtiges schwarz)."""
    form = KLEIN if ziel < 64 else NORMAL
    size = ziel * GLATT
    f = size / 512
    img = Image.new("RGBA", (size, size), FIRN if randlos else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if not randlos:
        d.rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * 0.22), fill=FIRN)

    def p(x, y):
        return ((256 + (x - 256) * mass) * f, (256 + (y + form["versatz"] - 256) * mass) * f)

    def kreis(x, y, r, farbe):
        cx, cy = p(x, y)
        r *= mass * f
        d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=farbe)

    def linie(punkte, breite, farbe):
        d.line([p(*q) for q in punkte], fill=farbe, width=round(breite * mass * f))
        for q in punkte:
            kreis(*q, breite / 2, farbe)

    d.polygon([p(*q) for q in BERG], fill=SCHIEFER)
    linie(BERG + BERG[:1], form["kante"], SCHIEFER)
    for x, y, r in form["boegen"]:
        linie([(x + r * math.cos(math.radians(w)), y + r * math.sin(math.radians(w))) for w in range(-38, 39)], form["bogen"], ROT)
    kreis(*form["punkt"], ROT)
    return img.resize((ziel, ziel), Image.LANCZOS)


def main():
    os.makedirs(ICONS, exist_ok=True)
    specs = [
        ("icon-192.png", 192, 1.0, False),
        ("icon-512.png", 512, 1.0, False),
        ("icon-maskable-512.png", 512, 0.80, True),  # ganz im sicheren Kreis (Radius 40 % der Breite)
        ("apple-touch-icon.png", 180, 0.96, True),
        ("favicon-32.png", 32, 1.0, False),
    ]
    for name, size, mass, randlos in specs:
        draw_icon(size, mass, randlos).save(os.path.join(ICONS, name))
        print("wrote", name, f"{size}x{size}")


if __name__ == "__main__":
    main()
