"""Fill hollow TRELLIS sculpts into watertight solids for retopology.

uv run --with numpy,scipy,scikit-image,trimesh,pillow python tools/solidify.py [--only id,id] [--force]
art/sculpts/<id>.glb -> art/sculpts/<id>.solid.npz (verts, faces, sRGB colours in glTF Y-up space)
"""
import argparse, json, struct, time
from pathlib import Path
import numpy as np
import trimesh
from scipy.spatial import cKDTree
from scipy import ndimage as nd
from PIL import Image
from skimage.measure import marching_cubes

DT = {5120: np.int8, 5121: np.uint8, 5122: np.int16, 5123: np.uint16, 5125: np.uint32, 5126: np.float32}


def read_glb(path):
    d = path.read_bytes()
    n = struct.unpack("<I", d[12:16])[0]
    j = json.loads(d[20:20 + n])
    b = 28 + n

    def acc(i):
        a = j["accessors"][i]
        bv = j["bufferViews"][a["bufferView"]]
        k = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
        x = np.frombuffer(d, DT[a["componentType"]], a["count"] * k, b + bv.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k)
        return x.astype(np.float32) / np.iinfo(x.dtype).max if a.get("normalized") else x

    pr = j["meshes"][0]["primitives"][0]
    return acc(pr["attributes"]["POSITION"]), acc(pr["indices"]).reshape(-1, 3).astype(np.int64), acc(pr["attributes"]["COLOR_0"])[:, :3]


def enclosed(occ, need=20):
    """Cells from which at least `need` of the 26 directions run into the shell. Finds the inside even when the shell has holes."""
    c = occ[: occ.shape[0] // 2 * 2, : occ.shape[1] // 2 * 2, : occ.shape[2] // 2 * 2]
    c = c.reshape(c.shape[0] // 2, 2, c.shape[1] // 2, 2, c.shape[2] // 2, 2).any((1, 3, 5))
    hits = np.zeros(c.shape, np.int8)
    for d in np.ndindex(3, 3, 3):
        d = np.array(d) - 1
        if not d.any():
            continue
        h, step = c.copy(), 1
        while step < max(c.shape):
            to = tuple(slice(max(0, k * step), n + min(0, k * step)) if abs(k * step) < n else slice(0, 0) for k, n in zip(d, c.shape))
            fr = tuple(slice(max(0, -k * step), n + min(0, -k * step)) if abs(k * step) < n else slice(0, 0) for k, n in zip(d, c.shape))
            g = h.copy()
            g[to] |= h[fr]
            h, step = g, step * 2
        hits += h
    inside = nd.binary_opening((hits >= need) & ~c, iterations=1) | c
    inside = nd.binary_opening(inside, iterations=1)
    out = np.zeros(occ.shape, bool)
    up = inside.repeat(2, 0).repeat(2, 1).repeat(2, 2)
    out[: up.shape[0], : up.shape[1], : up.shape[2]] = up
    return nd.binary_erosion(out, iterations=2)


ROOT = Path(__file__).resolve().parent.parent / "art/sculpts"
a = argparse.ArgumentParser()
a.add_argument("--only")
a.add_argument("--force", action="store_true")
a = a.parse_args()
N = 460
# Sculpts with large missing panels need a wider seal before the inside can be filled.
SEAL = {"pr_crypt": 26, "pr_grave_a": 30, "pr_pillar": 22, "pr_arch": 16, "pr_urn": 14, "pr_statue": 10, "en_bloater": 14, "boss_warden": 8}

for f in sorted(ROOT.glob("*.glb")):
    out = f.with_suffix(".solid.npz")
    if (a.only and f.stem not in a.only.split(",")) or (out.exists() and not a.force):
        continue
    t = time.time()
    v, fa, col = read_glb(f)
    lo = v.min(0)
    h = (v.max(0) - lo).max() / N
    # Surface samples dense enough to leave no voxel-sized gaps in large triangles.
    tri = v[fa]
    area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2
    n = np.ceil(area / h ** 2 * 10).astype(int)
    t3 = np.repeat(np.arange(len(fa)), n)
    r1, r2 = np.sqrt(np.random.default_rng(0).random(len(t3))), np.random.default_rng(1).random(len(t3))
    pts = tri[t3, 0] * (1 - r1)[:, None] + tri[t3, 1] * (r1 * (1 - r2))[:, None] + tri[t3, 2] * (r1 * r2)[:, None]
    pts = np.concatenate([v, pts])
    seal = SEAL.get(f.stem, 4)
    pad = seal + 3
    dims = np.ceil((v.max(0) - lo) / h).astype(int) + 2 * pad + 1
    occ = np.zeros(dims, bool)
    ix = np.round((pts - lo) / h).astype(int) + pad
    occ[ix[:, 0], ix[:, 1], ix[:, 2]] = True
    sealed = nd.binary_closing(occ, nd.generate_binary_structure(3, 2), iterations=seal)
    lab, _ = nd.label(~sealed)
    solid = lab != lab[0, 0, 0]
    # Fill what the seal encloses, then give back the crevices the closing bridged on the outside.
    inner = nd.binary_erosion(solid, iterations=3)
    solid = occ | inner
    if not f.stem.startswith(("pr_", "wp_")):
        for _ in range(2):
            solid = nd.binary_fill_holes(solid | enclosed(solid))
    solid = nd.binary_closing(solid, iterations=1)
    lab, n = nd.label(solid)
    size = np.bincount(lab.ravel())
    size[0] = 0
    solid = np.isin(lab, np.nonzero(size > 0.004 * size.max())[0])
    field = nd.gaussian_filter(solid.astype(np.float32), 1.0)
    vs, fs, _, _ = marching_cubes(field, 0.42)
    vs = (vs - pad) * h + lo
    # Colour from the nearest sculpt vertices that face the same way, so the inner shell never bleeds through.
    vn = np.asarray(trimesh.Trimesh(v, fa, process=False).vertex_normals)
    g = [nd.map_coordinates(d, (vs - lo).T / h + pad, order=1) for d in np.gradient(field)]
    sn = -np.stack(g, 1)
    sn /= np.linalg.norm(sn, axis=1, keepdims=True) + 1e-9
    dist, idx = cKDTree(v).query(vs, k=8, workers=-1)
    w = np.clip((vn[idx] * sn[:, None]).sum(2), 0.001, 1) ** 2 / (dist + h * 0.3)
    c = (col[idx] * w[..., None]).sum(1) / w.sum(1, keepdims=True)
    # Linear -> sRGB, then match the colour distribution to the concept art: raw sculpt albedo is flat and chalky.
    c = np.clip(c, 0, 1) ** (1 / 2.2)
    im = np.asarray(Image.open(ROOT.parent / f"concepts/{f.stem}.webp").convert("RGB")).astype(np.float32) / 255
    fg = im[np.abs(im - np.median(np.concatenate([im[0], im[-1], im[:, 0], im[:, -1]]), axis=0)).max(2) > 0.09]
    q = np.linspace(0, 1, 257)
    for k in range(3):
        c[:, k] = np.interp(c[:, k], np.maximum.accumulate(np.quantile(c[:, k], q) + q * 1e-5), np.quantile(fg[:, k], q))
    np.savez(out, v=vs.astype(np.float32), f=fs[:, ::-1].astype(np.int32), c=(c * 255).astype(np.uint8))
    print(f"{f.stem} fill {solid.sum() / max(1, occ.sum()):.2f} faces {len(fs)} {time.time() - t:.0f}s", flush=True)
