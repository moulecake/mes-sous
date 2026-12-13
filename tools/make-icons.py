"""Génère toutes les icônes PNG / ICO à partir de icons/icon.svg.

Utilise Microsoft Edge (mode invisible) pour dessiner le SVG, puis Pillow pour
les tailles et le favicon. Lancer depuis la racine du projet :
    python tools/make-icons.py
"""
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
ICONS = ROOT / "icons"
SRC = (ICONS / "icon.svg").read_text(encoding="utf-8")

EDGE_CANDIDATES = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
]


def find_edge():
    for c in EDGE_CANDIDATES:
        if Path(c).exists():
            return c
    found = shutil.which("msedge")
    if found:
        return found
    sys.exit("Microsoft Edge introuvable.")


EDGE = find_edge()


def render(svg_text: str, out_png: Path, background="00000000"):
    """Dessine un SVG 512x512 en PNG."""
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "i.svg").write_text(svg_text, encoding="utf-8")
        (tmp / "i.html").write_text(
            '<!doctype html><html><body style="margin:0;background:transparent">'
            '<img src="i.svg" width="512" height="512" style="display:block"></body></html>',
            encoding="utf-8",
        )
        shot = tmp / "shot.png"
        subprocess.run(
            [
                EDGE, "--headless=new", "--disable-gpu", "--hide-scrollbars",
                "--force-device-scale-factor=1", "--window-size=512,512",
                f"--default-background-color={background}",
                f"--user-data-dir={tmp / 'profile'}",
                f"--screenshot={shot}", (tmp / "i.html").as_uri(),
            ],
            check=True, capture_output=True, timeout=60,
        )
        img = Image.open(shot).convert("RGBA")
        if img.size != (512, 512):
            img = img.crop((0, 0, 512, 512))
        img.save(out_png)
    return Image.open(out_png).convert("RGBA")


def variant_maskable(svg: str) -> str:
    # Fond carré plein : Android découpe lui-même l'icône (cercle sur Pixel).
    return re.sub(r'(<rect id="background"[^>]*?) rx="\d+"', r"\1", svg)


def variant_monochrome(svg: str) -> str:
    # Silhouette blanche sur fond noir ; le noir devient transparent ensuite.
    s = variant_maskable(svg)
    s = s.replace('fill="url(#bg)"', 'fill="#000000"')
    for light in ["#FFF0F5", "#F8BBD0", "#FFC94D", "#FFFFFF"]:
        s = s.replace(f'"{light}"', '"#FFFFFF"')
    s = s.replace('"#F48FB1"', '"#FFFFFF"')
    s = s.replace('"#7A1047"', '"#000000"')
    return s


def main():
    any512 = render(SRC, ICONS / "icon-512.png")
    any512.resize((192, 192), Image.LANCZOS).save(ICONS / "icon-192.png")
    any512.resize((32, 32), Image.LANCZOS).save(ICONS / "favicon-32.png")
    any512.save(ICONS / "favicon.ico", sizes=[(16, 16), (32, 32), (48, 48)])

    mask512 = render(variant_maskable(SRC), ICONS / "icon-maskable-512.png", "FFFFFFFF")
    mask512.resize((192, 192), Image.LANCZOS).save(ICONS / "icon-maskable-192.png")
    mask512.convert("RGB").resize((180, 180), Image.LANCZOS).save(ICONS / "apple-touch-icon.png")

    mono = render(variant_monochrome(SRC), ICONS / "icon-monochrome-512.png", "000000FF")
    lum = mono.convert("L")
    white = Image.new("RGBA", mono.size, (255, 255, 255, 0))
    white.putalpha(lum)
    white.save(ICONS / "icon-monochrome-512.png")

    for p in sorted(ICONS.glob("*.png")) + [ICONS / "favicon.ico"]:
        print(p.name, Image.open(p).size)


if __name__ == "__main__":
    main()
