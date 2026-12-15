#!/usr/bin/env python3
"""Play Store graphics from the Roborazzi screenshots + brand.

Writes, for each store locale, into android/fastlane/metadata/android/<locale>/images/:
  phoneScreenshots/NN_<name>.png  1080x1920, caption on the brand gradient over the app screen
  featureGraphic.png              1024x500

Usage (Pillow only; no Android build needed):
  python3 android/scripts/store_graphics.py <dir with Roborazzi PNGs>
The PNGs come from the CI "reports" artifact (android/docs/screenshots) or a local
`./gradlew :app:testDebugUnitTest`.
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFont, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
ANDROID = os.path.join(ROOT, "android")
META = os.path.join(ANDROID, "fastlane", "metadata", "android")
FONT_BOLD = os.path.join(ANDROID, "app", "src", "main", "res", "font", "carlito_bold.ttf")
FONT_REG = os.path.join(ANDROID, "app", "src", "main", "res", "font", "carlito_regular.ttf")
SYMBOL = os.path.join(ROOT, "web", "public", "brand-symbol.png")

CORAL = (0xFF, 0x6B, 0x5B)
RED = (0xFF, 0x2D, 0x46)
NAVY = (0x1B, 0x25, 0x39)
PINK = (0xFF, 0xE3, 0xE7)
WHITE = (255, 255, 255)

# (screenshot, {locale: caption}); order = store order. Short: one or two lines.
SHOTS = [
    ("home_light", {
        "pt-BR": "Todas as ferramentas de PDF\nem um só app",
        "en-US": "Every PDF tool\nin one app",
        "es-ES": "Todas las herramientas PDF\nen una sola app",
    }),
    ("scanner_crop_corners_light", {
        "pt-BR": "Escaneie documentos\ncom recorte automático",
        "en-US": "Scan documents\nwith auto crop",
        "es-ES": "Escanea documentos\ncon recorte automático",
    }),
    ("sign_placing_light", {
        "pt-BR": "Assine PDFs\nno próprio celular",
        "en-US": "Sign PDFs\nright on your phone",
        "es-ES": "Firma PDFs\ndesde tu móvil",
    }),
    ("tool_ocr_done_light", {
        "pt-BR": "OCR: transforme fotos\nem texto pesquisável",
        "en-US": "OCR: turn scans\ninto searchable text",
        "es-ES": "OCR: convierte escaneos\nen texto buscable",
    }),
    ("share_pdf_light", {
        "pt-BR": "Junte, comprima e converta\ndireto do compartilhar",
        "en-US": "Merge, compress, convert\nstraight from Share",
        "es-ES": "Une, comprime y convierte\ndesde Compartir",
    }),
    ("flows_list_dark", {
        "pt-BR": "Fluxos: várias ferramentas\nem sequência",
        "en-US": "Flows: chain tools\ninto one tap",
        "es-ES": "Flujos: varias herramientas\nen secuencia",
    }),
    ("history_list_light", {
        "pt-BR": "Histórico e favoritos\nsempre à mão",
        "en-US": "History and favorites\nalways at hand",
        "es-ES": "Historial y favoritos\nsiempre a mano",
    }),
]

FEATURE = {
    "pt-BR": ("Edite, junte e assine PDFs", "Escanear · Comprimir · OCR · Converter"),
    "en-US": ("Edit, merge and sign PDFs", "Scan · Compress · OCR · Convert"),
    "es-ES": ("Edita, une y firma PDFs", "Escanear · Comprimir · OCR · Convertir"),
}


def gradient(w, h, a=CORAL, b=RED):
    """Diagonal coral → red, the brand gradient."""
    img = Image.new("RGB", (w, h))
    px = img.load()
    for y in range(h):
        for x in range(w):
            t = (x / w * 0.4 + y / h * 0.6)
            px[x, y] = tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
    return img


def rounded(img, r):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.size[0] - 1, img.size[1] - 1), r, fill=255)
    out = Image.new("RGBA", img.size)
    out.paste(img, (0, 0), mask)
    return out


def phone_shot(src, caption, out):
    W, H = 1080, 1920
    canvas = gradient(W, H).convert("RGBA")
    d = ImageDraw.Draw(canvas)
    font = ImageFont.truetype(FONT_BOLD, 74)
    y = 110
    for line in caption.split("\n"):
        tw = d.textlength(line, font=font)
        d.text(((W - tw) / 2, y), line, font=font, fill=WHITE)
        y += 92
    shot = Image.open(src).convert("RGB")
    sw = 760
    sh = int(shot.height * sw / shot.width)
    shot = rounded(shot.resize((sw, sh), Image.LANCZOS), 44)
    top = y + 60
    # soft shadow, then a white bezel, then the screen (bottom bleeds off the canvas)
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle(((W - sw) / 2 - 14, top - 6, (W + sw) / 2 + 14, top + sh + 40), 60, fill=(27, 37, 57, 110))
    canvas = Image.alpha_composite(canvas, shadow.filter(ImageFilter.GaussianBlur(28)))
    d = ImageDraw.Draw(canvas)
    d.rounded_rectangle(((W - sw) / 2 - 16, top - 16, (W + sw) / 2 + 16, top + sh + 16), 58, fill=WHITE)
    canvas.paste(shot, ((W - sw) // 2, top), shot)
    canvas.convert("RGB").save(out, optimize=True)


def feature_graphic(title, subtitle, out):
    W, H = 1024, 500
    canvas = gradient(W, H).convert("RGBA")
    d = ImageDraw.Draw(canvas)
    # rosa disc behind the symbol
    cx, cy, r = 820, 250, 170
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=PINK)
    sym = Image.open(SYMBOL).convert("RGBA")
    s = 230
    sym = sym.resize((s, int(sym.height * s / sym.width)), Image.LANCZOS)
    canvas.paste(sym, (cx - sym.width // 2, cy - sym.height // 2), sym)
    d.text((64, 120), "iloveyoupdf", font=ImageFont.truetype(FONT_BOLD, 84), fill=WHITE)
    d.text((66, 232), title, font=ImageFont.truetype(FONT_BOLD, 46), fill=WHITE)
    d.rounded_rectangle((64, 320, 64 + d.textlength(subtitle, font=ImageFont.truetype(FONT_REG, 30)) + 40, 372), 26, fill=NAVY)
    d.text((84, 326), subtitle, font=ImageFont.truetype(FONT_REG, 30), fill=WHITE)
    canvas.convert("RGB").save(out, optimize=True)


def main(src_dir):
    found = {}
    for base, _, files in os.walk(src_dir):
        if "pr-e" in base:
            continue
        for f in files:
            found.setdefault(f[:-4], os.path.join(base, f))
    for loc in FEATURE:
        img_dir = os.path.join(META, loc, "images")
        ph = os.path.join(img_dir, "phoneScreenshots")
        os.makedirs(ph, exist_ok=True)
        for i, (name, caps) in enumerate(SHOTS, 1):
            if name not in found:
                sys.exit(f"missing screenshot {name}.png in {src_dir}")
            phone_shot(found[name], caps[loc], os.path.join(ph, f"{i:02d}_{name}.png"))
        feature_graphic(*FEATURE[loc], os.path.join(img_dir, "featureGraphic.png"))
        print("ok", loc)


if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else os.path.join(ANDROID, "docs", "screenshots"))
