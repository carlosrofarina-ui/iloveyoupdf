"""Generates test photos of a paper document shot at an angle (run: python3 scripts/make-scan-fixtures.py)."""
import os
import random
from PIL import Image, ImageDraw, ImageFilter

OUT = os.path.join(os.path.dirname(__file__), "..", "e2e", "fixtures")
os.makedirs(OUT, exist_ok=True)


def solve(pa, pb):
    # 8x8 linear solve without numpy
    A, B = [], []
    for (x, y), (u, v) in zip(pa, pb):
        A.append([x, y, 1, 0, 0, 0, -u * x, -u * y]); B.append(u)
        A.append([0, 0, 0, x, y, 1, -v * x, -v * y]); B.append(v)
    n = 8
    M = [A[i] + [B[i]] for i in range(n)]
    for c in range(n):
        p = max(range(c, n), key=lambda r: abs(M[r][c]))
        M[c], M[p] = M[p], M[c]
        for r in range(n):
            if r != c:
                f = M[r][c] / M[c][c]
                M[r] = [a - f * b for a, b in zip(M[r], M[c])]
    return [M[i][n] / M[i][i] for i in range(n)]


def page(n, w=850, h=1100):
    im = Image.new("RGB", (w, h), (250, 248, 242))
    d = ImageDraw.Draw(im)
    d.rectangle([70, 70, w - 70, 150], fill=(255, 45, 70))
    d.text((90, 95), f"RECIBO / DOCUMENTO {n}", fill=(255, 255, 255))
    rnd = random.Random(n)
    y = 200
    while y < h - 120:
        d.rectangle([90, y, 90 + rnd.randint(300, w - 200), y + 12], fill=(40, 45, 60))
        y += 34
    return im


def photo(n, corners, size=(1200, 1600)):
    doc = page(n)
    bg = Image.new("RGB", size, (92, 70, 52))
    d = ImageDraw.Draw(bg)
    rnd = random.Random(100 + n)
    for _ in range(60):  # wood grain
        y = rnd.randint(0, size[1])
        d.line([(0, y), (size[0], y + rnd.randint(-40, 40))], fill=(80 + rnd.randint(0, 20), 60, 45), width=3)
    w, h = doc.size
    c = solve(corners, [(0, 0), (w, 0), (w, h), (0, h)])
    warped = doc.transform(size, Image.PERSPECTIVE, c, Image.BICUBIC, fillcolor=None)
    mask = Image.new("L", doc.size, 255).transform(size, Image.PERSPECTIVE, c, Image.BICUBIC)
    shade = Image.new("RGB", size, (0, 0, 0))
    bg.paste(shade, (14, 18), mask.filter(ImageFilter.GaussianBlur(10)).point(lambda v: v // 3))
    bg.paste(warped, (0, 0), mask)
    return bg.filter(ImageFilter.GaussianBlur(0.6))


photo(1, [(230, 170), (1010, 260), (950, 1420), (140, 1300)]).save(os.path.join(OUT, "doc-angle-1.jpg"), quality=88)
photo(2, [(160, 240), (930, 150), (1060, 1350), (250, 1460)]).save(os.path.join(OUT, "doc-angle-2.jpg"), quality=88)
print("ok")
