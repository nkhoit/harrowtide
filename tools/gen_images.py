"""Generate the game's 2D source art with the Codex CLI's built-in image tool, then slice sheets into cells.

usage: python tools/gen_images.py [--only id,id] [--force] [--jobs 3] [--slice-only]

Reads art/manifest.json. A sheet with "from" redraws an existing image: the views in "views" are made for each id it lists, and saved
beside the original as art/concepts/<id>_<view>.webp. Raw sheets go to art/sheets/<id>.webp (skipped when present), sliced cells to
art/<out>/<cell>.webp. Uses the ChatGPT login of the local `codex`; each sheet is one image generation.
"""
import argparse, json, shutil, subprocess, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
M = json.loads((ROOT / "art/manifest.json").read_text(encoding="utf8"))
CODEX = shutil.which("codex")
WRAP = ("Use your built-in image generation tool exactly once to create one image, then copy the resulting file to ./out.png in the "
        "current directory, preserving any alpha channel. Do not write code to draw it, do not open or re-inspect the result, and stop "
        "as soon as the file is copied. Reply with only: done.\n\nImage: ")


def prompt_for(s):
    if "ref" in s:
        return WRAP.replace("Image: ", "The attached image is the reference. ") + s["prompt"]
    st = M["styles"].get(s.get("style", ""), {"prefix": "", "suffix": ""})
    body = s.get("prompt", "")
    if "cells" in s:
        cols, rows = s["grid"]
        body += f" The image is a strict {cols} columns by {rows} rows grid of {cols * rows} equal cells with no text, numbers or labels. In reading order the cells contain: "
        body += "; ".join(f"({i + 1}) {d}" for i, d in enumerate(s["cells"].values())) + "."
    return WRAP + st["prefix"] + body + st["suffix"]


def clean_alpha(im):
    # The model leaves faint alpha noise (1-10) in empty areas.
    if im.mode == "RGBA":
        im.putalpha(im.getchannel("A").point(lambda v: 0 if v <= 12 else v))
    return im


def generate(id_, s):
    dst = ROOT / (f"art/concepts/{id_}.webp" if "ref" in s else f"art/sheets/{id_}.webp")
    t = time.time()
    for _ in range(2):
        # Not TemporaryDirectory: Python's owner-only ACL locks out Codex's sandbox user.
        d = Path(tempfile.gettempdir()) / f"harrow_{id_}_{int(time.time() * 1000)}"
        d.mkdir()
        try:
            ref = []
            if "ref" in s:
                Image.open(ROOT / s["ref"]).convert("RGB").save(d / "reference.png")
                ref = ["-i", str(d / "reference.png")]
            r = subprocess.run([CODEX, "exec", *ref, "--ephemeral", "-C", str(d), "-s", "workspace-write", "--skip-git-repo-check", "-"],
                               input=prompt_for(s), capture_output=True, text=True, encoding="utf8", errors="replace", timeout=600)
            f = d / "out.png"
            if f.exists():
                im = clean_alpha(Image.open(f))
                dst.parent.mkdir(parents=True, exist_ok=True)
                im.save(dst, quality=93, method=6)
                print(f"{id_} {im.size} {im.mode} {time.time() - t:.0f}s", flush=True)
                return
        finally:
            shutil.rmtree(d, ignore_errors=True)
    print("FAIL", id_, r.stdout[-600:], r.stderr[-600:], flush=True)


def cuts(im, n, axis, snap):
    """Cell edges along one axis. With `snap`, each moves to the darkest line nearby: the model's gutters are not always evenly spaced."""
    size = im.height if axis == 0 else im.width
    at = [size * i / n for i in range(n + 1)]
    if snap:
        line = np.asarray(im.convert("L")).astype(float).mean(1 - axis)
        for i in range(1, n):
            lo, hi = int(at[i] - size / n * 0.15), int(at[i] + size / n * 0.15)
            at[i] = lo + int(line[lo:hi].argmin())
    return at


def slice_(id_, s):
    src = ROOT / f"art/sheets/{id_}.webp"
    if not src.exists():
        return
    im = Image.open(src)
    out = ROOT / "art" / s["out"]
    out.mkdir(parents=True, exist_ok=True)
    if "cells" not in s:
        shutil.copy(src, out / f"{id_}.webp")
        return
    cols, rows = s["grid"]
    m, xs, ys = s.get("inset", 0), cuts(im, cols, 1, s.get("snap")), cuts(im, rows, 0, s.get("snap"))
    for i, c in enumerate(s["cells"]):
        if c.startswith("_"):  # in the sheet, but the game does not use it
            continue
        x, y = i % cols, i // cols
        w, h = xs[x + 1] - xs[x], ys[y + 1] - ys[y]
        box = (round(xs[x] + m * w), round(ys[y] + m * h), round(xs[x + 1] - m * w), round(ys[y + 1] - m * h))
        im.crop(box).save(out / f"{c}.webp", quality=93, method=6)


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--only")
    a.add_argument("--force", action="store_true")
    a.add_argument("--jobs", type=int, default=3)
    a.add_argument("--slice-only", action="store_true")
    a = a.parse_args()
    # Views of a character build on each other: the rear view comes first, then maps of both.
    views = {f"{i}_{v}": {"ref": f"art/concepts/{i}{x['of']}.webp", "prompt": x["prompt"]} for v, x in M["views"].items() for i in x["ids"]}
    ids = a.only.split(",") if a.only else [*M["sheets"], *views]

    def job(i):
        if i in views:
            if not a.slice_only and (a.force or not (ROOT / f"art/concepts/{i}.webp").exists()):
                generate(i, views[i])
            return
        s = M["sheets"][i]
        if not a.slice_only and (a.force or not (ROOT / f"art/sheets/{i}.webp").exists()):
            try:
                generate(i, s)
            except Exception as e:
                print("FAIL", i, repr(e)[:400], flush=True)
        slice_(i, s)

    for batch in ([i for i in ids if not i.endswith("_mat")], [i for i in ids if i.endswith("_mat")]):
        with ThreadPoolExecutor(a.jobs) as ex:
            list(ex.map(job, batch))


main()
