"""Project the concept art back onto a sculpt, for colour as sharp as the painting and a material for every surface.

uv run --with numpy,scipy,opencv-python,pillow python tools/repaint.py [--only id,id]
art/sculpts/<id>.solid.npz + art/concepts/<id>[_back][_mat].webp -> art/sculpts/<id>.paint.npz (colour, roughness, metalness per vertex)

Each view is lined up with the sculpt by its outline, then by optical flow against the sculpt's own colours. Surfaces that no view
sees take the paint of the nearest surface that had the same colour in the sculpt.
"""
import argparse
import json
from pathlib import Path
import cv2
import numpy as np
from PIL import Image
from scipy.spatial import cKDTree

ROOT = Path(__file__).resolve().parent.parent / "art"
SIZE = 1254
CHARACTERS = json.loads((ROOT / "characters.json").read_text())
# Material map colour: roughness, metalness.
MATERIAL = {(255, 0, 0): (0.40, 0.90), (0, 255, 0): (0.58, 0.0), (0, 0, 255): (0.88, 0.0), (255, 255, 0): (0.52, 0.0), (255, 0, 255): (0.95, 0.0), (0, 255, 255): (0.50, 0.0)}


def load(path):
    return np.asarray(Image.open(path).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS))


def outline(im):
    edge = np.concatenate([im[:20].reshape(-1, 3), im[:, :20].reshape(-1, 3), im[:, -20:].reshape(-1, 3)]).astype(float)
    d = np.abs(im.astype(float) - np.median(edge, 0)).max(2)
    m = cv2.morphologyEx((d > 22).astype(np.uint8), cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    _, lab, st, _ = cv2.connectedComponentsWithStats(m)
    return lab == 1 + st[1:, cv2.CC_STAT_AREA].argmax(), d > 30


def normals(v, f):
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    out = np.zeros_like(v)
    for k in range(3):
        np.add.at(out, f[:, k], n)
    return out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-12)


def splat(x, y, z, val, size=SIZE):
    """Orthographic picture of the vertices, nearest last."""
    o = np.argsort(z)
    depth, img = np.full((size, size), -1e9, np.float32), np.zeros((size, size, val.shape[1]), np.float32)
    for dx in (0, 1):
        for dy in (0, 1):
            i, j = np.clip(np.floor(y).astype(int) + dy, 0, size - 1)[o], np.clip(np.floor(x).astype(int) + dx, 0, size - 1)[o]
            keep = z[o] >= depth[i, j]
            depth[i[keep], j[keep]] = z[o][keep]
            img[i[keep], j[keep]] = val[o][keep]
    return depth, img


def facing(v, c, art):
    """Quarter turns about the vertical that bring a beast, painted from the side, round to how it was painted."""
    fg, _ = outline(art)
    ys, xs = np.nonzero(fg)
    s = 160
    cut = cv2.resize(art[ys.min():ys.max() + 1, xs.min():xs.max() + 1], (s, s), interpolation=cv2.INTER_AREA).astype(np.float32)
    m = cv2.resize(fg[ys.min():ys.max() + 1, xs.min():xs.max() + 1].astype(np.uint8), (s, s)) > 0
    ratio, best = (xs.max() - xs.min()) / (ys.max() - ys.min()), []
    for k in (1, 3):
        r = turned(v, k)
        lo, hi = r.min(0), r.max(0)
        depth, pic = splat((r[:, 0] - lo[0]) / (hi[0] - lo[0]) * (s - 1), (hi[1] - r[:, 1]) / (hi[1] - lo[1]) * (s - 1), r[:, 2], c.astype(np.float32), s)
        q = depth > -1e8
        both = q & m
        same = np.corrcoef(cv2.GaussianBlur(pic, (0, 0), 2)[both].ravel(), cv2.GaussianBlur(cut, (0, 0), 2)[both].ravel())[0, 1]
        best.append((both.sum() / (q | m).sum() + same * 0.5 - abs(np.log((hi[0] - lo[0]) / (hi[1] - lo[1]) / ratio)), k))
    return max(best)[1]


def turned(v, k):
    for _ in range(k):
        v = np.stack([v[:, 2], v[:, 1], -v[:, 0]], 1)
    return v


def view(v, n, c, art, mat, side):
    """Paint seen from the front (side 1) or the back (-1): colour, material and how squarely each vertex faces the viewer."""
    fg, drawn = outline(art)
    ys, xs = np.nonzero(fg)
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    px, lo, hi = v[:, 0] * side, v.min(0), v.max(0)
    a, b = (lo[0], hi[0]) if side > 0 else (-hi[0], -lo[0])
    sx, sy = (px - a) / (b - a) * (x1 - x0) + x0, (hi[1] - v[:, 1]) / (hi[1] - lo[1]) * (y1 - y0) + y0
    z = v[:, 2] * side
    depth, pic = splat(sx, sy, z, c.astype(np.float32))
    seen = z > depth[np.clip(sy, 0, SIZE - 1).astype(int), np.clip(sx, 0, SIZE - 1).astype(int)] - 0.012 * (hi[1] - lo[1])
    solid = depth > -1e8
    grey = lambda im, m: cv2.GaussianBlur(np.where(m, np.clip(cv2.createCLAHE(3, (8, 8)).apply(cv2.cvtColor(im.astype(np.uint8), cv2.COLOR_RGB2GRAY)).astype(np.float32) * 0.6 + 90, 0, 255), 0).astype(np.uint8), (0, 0), 2)
    dis = cv2.DISOpticalFlow_create(cv2.DISOPTICAL_FLOW_PRESET_MEDIUM)
    dis.setFinestScale(2)
    dis.setVariationalRefinementAlpha(60)
    flow = cv2.GaussianBlur(dis.calc(grey(pic, solid), grey(art, fg), None), (0, 0), 7)
    print(f"   flow median {np.median(np.linalg.norm(flow[solid], axis=1)):.1f}px, 95% {np.percentile(np.linalg.norm(flow[solid], axis=1), 95):.1f}px, seen {seen.mean():.2f}")
    i, j = np.clip(sy, 0, SIZE - 1).astype(int), np.clip(sx, 0, SIZE - 1).astype(int)
    mx, my = (sx + flow[i, j, 0]).astype(np.float32), (sy + flow[i, j, 1]).astype(np.float32)
    # Pull the paint a little inwards, so neither the outline nor gaps between strands of hair pick up background.
    inside = cv2.distanceTransform((fg & drawn).astype(np.uint8), cv2.DIST_L2, 5)
    _, near = cv2.distanceTransformWithLabels((inside < 3).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    core = np.zeros((near.max() + 1, 2), int)
    q = np.nonzero(inside >= 3)
    core[near[q]] = np.stack(q, 1)
    src = core[near]
    art, mat = art[src[..., 0], src[..., 1]], mat[src[..., 0], src[..., 1]]
    chunks = lambda im, m: np.concatenate([cv2.remap(im.astype(np.float32), mx[k:k + 30000, None], my[k:k + 30000, None], m, borderMode=cv2.BORDER_REPLICATE).reshape(-1, im.shape[2]) for k in range(0, len(mx), 30000)])
    face = np.clip((n[:, 2] * side - 0.12) / 0.4, 0, 1)
    return chunks(art, cv2.INTER_CUBIC), chunks(mat, cv2.INTER_LINEAR), face * face * (3 - 2 * face) * seen


def material(im):
    keys = np.array(list(MATERIAL), float)
    flat = im.reshape(-1, 3).astype(float)
    d = ((flat[:, None] - keys[None]) ** 2).sum(2)
    lab = d.argmin(1)
    lab[flat.max(1) < 90] = 255
    lab = lab.reshape(im.shape[:2]).astype(np.uint8)
    # Outlines and background take the material next to them.
    _, near = cv2.distanceTransformWithLabels((lab == 255).astype(np.uint8), cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    table = np.zeros(near.max() + 1, np.uint8)
    ok = lab != 255
    table[near[ok]] = lab[ok]
    return cv2.GaussianBlur(np.array(list(MATERIAL.values()), np.float32)[table[near]], (0, 0), 0.8)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only")
    only = ap.parse_args().only
    for f in sorted((ROOT / "sculpts").glob("*.solid.npz")):
        id_ = f.name.split(".")[0]
        views = {s: [ROOT / f"concepts/{id_}{s}{m}.webp" for m in ("", "_mat")] for s in ("", "_back")}
        if (only and id_ not in only.split(",")) or not all(p.exists() for p in views[""]):
            continue
        print(id_)
        d = np.load(f)
        v, fa, c = d["v"], d["f"], d["c"]
        n = normals(v, fa)
        if n[v[:, 1] > np.percentile(v[:, 1], 99.5)][:, 1].mean() < 0:
            n = -n
        who = CHARACTERS[id_]
        turn = facing(v, c, load(views[""][0])) if who["kind"] == "quad" else who.get("yaw", 0) // 90 % 4
        v, n = turned(v, turn), turned(n, turn)
        print(f"   turned {turn * 90} degrees")
        col, mat, tot = np.zeros((len(v), 3), np.float32), np.zeros((len(v), 2), np.float32), np.zeros(len(v), np.float32)
        for s, side in (("", 1), ("_back", -1)):
            if not all(p.exists() for p in views[s]):
                continue
            a, m, w = view(v, n, c, load(views[s][0]), material(load(views[s][1])), side)
            col += a * w[:, None]
            mat += m * w[:, None]
            tot += w
        ok = tot > 0.25
        col[ok] /= tot[ok, None]
        mat[ok] /= tot[ok, None]
        # Everything else: blend the closest painted surface that looked alike before.
        h = v[:, 1].max() - v[:, 1].min()
        key = np.concatenate([v / h, c.astype(np.float32) / 255 * 0.05, n * 0.02], 1)
        idx = np.nonzero(ok)[0]
        dist, k = cKDTree(key[idx][::2]).query(key[~ok], k=4, workers=-1)
        w = 1 / (dist + 1e-3) ** 3
        w /= w.sum(1, keepdims=True)
        src = idx[::2][k]
        col[~ok] = (col[src] * w[..., None]).sum(1)
        mat[~ok] = (mat[src] * w[..., None]).sum(1)
        # Worn, bright metal is smoother; rust and grime are rougher and hardly metal at all.
        lum = col @ np.float32([0.3, 0.59, 0.11]) / 255
        rust = np.clip((col[:, 0] - col[:, 2]) / 60, 0, 1) * mat[:, 1]
        rough = np.clip(mat[:, 0] - (lum - 0.32) * 0.35 * mat[:, 1] + rust * 0.25, 0.22, 1)
        np.savez(ROOT / f"sculpts/{id_}.paint.npz", c=np.clip(col, 0, 255).astype(np.uint8), rough=rough.astype(np.float32), metal=np.clip(mat[:, 1] * (1 - rust * 0.6), 0, 1).astype(np.float32))
        print(f"   painted {ok.mean():.2f} of {len(v)} vertices, metal {mat[:, 1].mean():.2f}")


if __name__ == "__main__":
    main()
