"""Pack the generated art into the runtime files under public/. Needs numpy and Pillow.

python tools/pack_art.py
"""
from pathlib import Path
import numpy as np
from PIL import Image, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
ART, PUB = ROOT / "art", ROOT / "public"
for d in ("icons", "ui", "tex"):
    (PUB / d).mkdir(parents=True, exist_ok=True)

for f in sorted((ART / "icons").glob("*.webp")):
    im = Image.open(f).convert("RGB")
    s = min(im.size)
    im.crop(((im.width - s) // 2, (im.height - s) // 2, (im.width + s) // 2, (im.height + s) // 2)).resize((160, 160), Image.LANCZOS).save(PUB / "icons" / f.name, quality=86, method=6)


def trim(im):
    return im.crop(im.getchannel("A").getbbox())


for n, w in (("ui_orb", 420), ("ui_panel", 512), ("ui_slot", 192), ("ui_logo", 1100)):
    im = trim(Image.open(ART / f"ui/{n}.webp").convert("RGBA"))
    im.resize((w, round(w * im.height / im.width)), Image.LANCZOS).save(PUB / f"ui/{n}.webp", quality=90, method=6)
Image.open(ART / "ui/title.webp").convert("RGB").save(PUB / "ui/title.webp", quality=84, method=6)
# The home-screen icon. iOS wants an opaque PNG and rounds the corners itself.
for w in (180, 192, 512):
    Image.open(ART / "ui/app_icon.webp").convert("RGB").resize((w, w), Image.LANCZOS).save(PUB / f"ui/app-{w}.png", optimize=True)


def tileable(im, size=1024, band=0.16):
    """Cross-fade the image with a half-offset copy so opposite edges match; also flatten broad brightness drift."""
    a = np.asarray(im.convert("RGB").resize((size, size), Image.LANCZOS)).astype(np.float32)
    low = np.asarray(im.convert("RGB").resize((size, size)).filter(ImageFilter.GaussianBlur(size / 7))).astype(np.float32)
    a = a - low + low.mean((0, 1))
    b = np.roll(a, (size // 2, size // 2), (0, 1))
    r = np.linspace(-1, 1, size)
    e = np.clip((1 - np.abs(r)) / band, 0, 1)
    m = np.minimum(e[:, None], e[None, :])
    m = m * m * (3 - 2 * m)
    return np.clip(a * m[..., None] + b * (1 - m[..., None]), 0, 255)


for n in ("tx_mud", "tx_grass", "tx_stone"):
    a = tileable(Image.open(ART / f"textures/{n}.webp"))
    h = a @ np.float32((0.3, 0.59, 0.11))
    h = (h - h.min()) / (np.ptp(h) + 1e-6) * 255
    Image.fromarray(a.astype(np.uint8)).save(PUB / f"tex/{n}.webp", quality=82, method=6)
    # Second map: surface slope in R and G, height in B.
    s = np.asarray(Image.fromarray(h.astype(np.uint8)).resize((512, 512), Image.LANCZOS)).astype(np.float32)
    s = s * 0.45 + 0.55 * np.asarray(Image.fromarray(np.tile(s, (3, 3)).astype(np.uint8)).filter(ImageFilter.GaussianBlur(2)))[512:1024, 512:1024]
    gx, gy = np.roll(s, 1, 1) - np.roll(s, -1, 1), np.roll(s, 1, 0) - np.roll(s, -1, 0)
    Image.fromarray(np.stack([np.clip(128 + gx * 1.6, 0, 255), np.clip(128 + gy * 1.6, 0, 255), s], 2).astype(np.uint8)).save(PUB / f"tex/{n}_h.webp", quality=90, method=6)


def cell(name, size, invert=False, fade=0.08, floor=14):
    a = np.asarray(Image.open(ART / f"textures/{name}.webp").convert("L").resize((size, size), Image.LANCZOS)).astype(np.float32)
    a = 255 - a if invert else a
    a = np.clip((a - floor) * 255 / (249 - floor), 0, 255)
    r = np.linspace(-1, 1, size)
    e = np.clip((1 - np.abs(r)) / fade, 0, 1)
    return a * np.minimum(e[:, None], e[None, :])


FX = ["fx_smoke0", "fx_smoke1", "fx_smoke2", "fx_smoke3", "fx_flame0", "fx_flame1", "fx_flame2", "fx_flame3", "fx_spark0", "fx_spark1", "fx_spark2", "fx_spark3", "fx_shard0", "fx_shard1", "fx_blood0", "fx_ring0"]
atlas = np.zeros((1024, 1024), np.uint8)
for i, n in enumerate(FX):
    y, x = i // 4 * 256, i % 4 * 256
    atlas[y:y + 256, x:x + 256] = cell(n, 256)
Image.fromarray(atlas).save(PUB / "tex/vfx.webp", quality=88, method=6)

DC = ["dc_blood_0", "dc_blood_1", "dc_blood_2", "dc_blood_3", "dc_crack", "dc_rune", "dc_scorch", "dc_frost"]
dec = np.zeros((1024, 2048), np.uint8)
for i, n in enumerate(DC):
    y, x = i // 4 * 512, i % 4 * 512
    dec[y:y + 512, x:x + 512] = cell(n, 512, invert="blood" in n, floor=70 if n == "dc_crack" else 24)
Image.fromarray(dec).save(PUB / "tex/decals.webp", quality=86, method=6)
# Armour and jewellery lying on the ground: one 4x4 atlas, in the order the game expects.
LOOT = [f"gd_{s}_{m}" for m in ("plate", "cloth", "leather") for s in ("helmet", "body", "gloves", "boots")] + ["gd_amulet", "gd_ring"]
loot = Image.new("RGBA", (512, 512))
for i, n in enumerate(LOOT):
    im = trim(Image.open(ART / f"textures/{n}.webp").convert("RGBA"))
    k = 116 / max(im.size)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    loot.paste(im, (i % 4 * 128 + (128 - im.width) // 2, i // 4 * 128 + (128 - im.height) // 2))
loot.save(PUB / "tex/loot.webp", quality=90, method=6)
print("packed", sum(f.stat().st_size for d in ("icons", "ui", "tex") for f in (PUB / d).iterdir()) // 1024, "KB")
