"""Turn concept images into dense vertex-painted sculpts with TRELLIS.2 running in ComfyUI.

usage: python tools/gen_meshes.py [--only a,b] [--force]

Needs a ComfyUI with >= 16 GB VRAM and the Comfy-Org TRELLIS.2 + BiRefNet weights (all MIT).
MESH_COMFYUI_ENDPOINT selects it (default http://127.0.0.1:8199). Output: art/sculpts/<id>.glb (large,
git-ignored); tools/blender/lowpoly.py turns those into the committed game-resolution meshes in art/meshes.
"""
import argparse, json, os, time, uuid, urllib.parse, urllib.request
from pathlib import Path

EP = os.environ.get("MESH_COMFYUI_ENDPOINT", "http://127.0.0.1:8199")
ROOT = Path(__file__).resolve().parent.parent
UNET = os.environ.get("TRELLIS_UNET", "trellis_2_bf16.safetensors")

def upload(path):
    b = uuid.uuid4().hex
    data = (f'--{b}\r\nContent-Disposition: form-data; name="image"; filename="{path.name}"\r\nContent-Type: image/webp\r\n\r\n').encode() \
        + path.read_bytes() + f'\r\n--{b}\r\nContent-Disposition: form-data; name="overwrite"\r\n\r\ntrue\r\n--{b}--\r\n'.encode()
    r = urllib.request.Request(EP + "/upload/image", data, {"Content-Type": f"multipart/form-data; boundary={b}"})
    return json.load(urllib.request.urlopen(r))["name"]

def graph(img, name, seed):
    n = lambda t, **i: {"class_type": t, "inputs": i}
    ks = lambda model, pos, neg, lat, s, steps, cfg, sch="normal": n("KSampler", model=[model, 0], positive=pos, negative=neg, latent_image=lat, seed=s,
        steps=steps, cfg=cfg, sampler_name="euler", scheduler=sch, denoise=1.0)
    return {
        "img": n("LoadImage", image=img),
        "bgm": n("LoadBackgroundRemovalModel", bg_removal_name="birefnet.safetensors"),
        "msk": n("RemoveBackground", bg_removal_model=["bgm", 0], image=["img", 0]),
        "crop": n("ImageCropToMask", images=["img", 0], masks=["msk", 0], width=1024, height=1024, pad_factor=1.1, grow_mask=0, background="#000000"),
        "cv": n("CLIPVisionLoader", clip_name="dino_v3_vit_l.safetensors"),
        "cond": n("Trellis2Conditioning", clip_vision_model=["cv", 0], image=["crop", 0]),
        "unet": n("UNETLoader", unet_name=UNET, weight_dtype="default"),
        "svae": n("VAELoader", vae_name="trellis_2_shape_vae_bf16.safetensors"),
        "tvae": n("VAELoader", vae_name="trellis_2_texture_vae_bf16.safetensors"),
        "m1a": n("CFGOverride", model=["unet", 0], cfg=1.0, start_percent=0.667, end_percent=1.0),
        "m1b": n("RescaleCFG", model=["m1a", 0], multiplier=0.7),
        "m1": n("ModelSamplingSD3", model=["m1b", 0], shift=5.0),
        "m2a": n("CFGOverride", model=["unet", 0], cfg=1.0, start_percent=0.769, end_percent=1.0),
        "m2": n("RescaleCFG", model=["m2a", 0], multiplier=0.5),
        "l0": n("EmptyTrellis2LatentStructure", batch_size=1),
        "k0": ks("m1", ["cond", 0], ["cond", 1], ["l0", 0], seed, 12, 7.5),
        "vox": n("VaeDecodeStructureTrellis2", samples=["k0", 0], vae=["svae", 0], resolution="32"),
        "s1": n("Trellis2ShapeStage", positive=["cond", 0], negative=["cond", 1], voxel=["vox", 0]),
        "k1": ks("m2", ["s1", 0], ["s1", 1], ["s1", 2], seed, 20, 7.5),
        "s2": n("Trellis2UpsampleStage", positive=["s1", 0], negative=["s1", 1], shape_latent=["k1", 0], vae=["svae", 0], target_resolution=1024),
        "k2": ks("m2", ["s2", 0], ["s2", 1], ["s2", 2], seed, 12, 7.5, "simple"),
        "shape": n("VaeDecodeShapeTrellis", samples=["k2", 0], vae=["svae", 0]),
        "s3": n("Trellis2TextureStage", positive=["s2", 0], negative=["s2", 1], shape_latent=["k2", 0]),
        "k3": ks("unet", ["s3", 0], ["s3", 1], ["s3", 2], seed, 12, 1.0),
        "vcol": n("VaeDecodeTextureTrellis", samples=["k3", 0], vae=["tvae", 0], shape_subdivides=["shape", 1]),
        "rem": n("RemeshMesh", **{"mesh": ["shape", 0], "resolution": 512, "sign_mode": "udf", "sign_mode.qef": False, "sign_mode.drop_inverted_components": True,
                 "sign_mode.drop_enclosed_components": True, "band": 1.0, "project_back": 0.9, "fix_poles": False, "smooth_iters": 2,
                 "drop_small_components": 0.01, "precluster_max_verts": 20000000}),
        "dec": n("DecimateMesh", mesh=["rem", 0], target_face_count=700000, placement_mode="midpoint"),
        "smo": n("MeshSmoothNormals", mesh=["dec", 0], crease_angle=180.0),
        "pnt": n("PaintMesh", mesh=["smo", 0], voxel_colors=["vcol", 0]),
        "save": n("SaveGLB", mesh=["pnt", 0], filename_prefix=f"harrowtide/{name}"),
    }

def main():
    a = argparse.ArgumentParser(); a.add_argument("--only"); a.add_argument("--force", action="store_true"); a.add_argument("--seed", type=int, default=42)
    a = a.parse_args()
    out = ROOT / "art/sculpts"; out.mkdir(parents=True, exist_ok=True)
    ids = a.only.split(",") if a.only else [p.stem for p in sorted((ROOT / "art/concepts").glob("*.webp"))]
    for id_ in ids:
        dst = out / f"{id_}.glb"
        if dst.exists() and not a.force: continue
        t = time.time()
        body = {"prompt": graph(upload(ROOT / f"art/concepts/{id_}.webp"), id_, a.seed)}
        try:
            r = urllib.request.Request(EP + "/prompt", json.dumps(body).encode(), {"Content-Type": "application/json"})
            pid = json.load(urllib.request.urlopen(r))["prompt_id"]
        except urllib.error.HTTPError as e:
            print("FAIL", id_, e.read().decode()[:3000], flush=True); return
        while True:
            time.sleep(1)
            h = json.load(urllib.request.urlopen(f"{EP}/history/{pid}")).get(pid)
            if h: break
        if h["status"].get("status_str") == "error":
            msg = [m for m in h["status"]["messages"] if m[0] == "execution_error"]
            print("FAIL", id_, json.dumps(msg)[:2500], flush=True); continue
        f = next(f for o in h["outputs"].values() for f in o.get("3d", []))
        q = urllib.parse.urlencode({"filename": f["filename"], "subfolder": f["subfolder"], "type": f["type"]})
        dst.write_bytes(urllib.request.urlopen(f"{EP}/view?{q}").read())
        print(f"{id_} {time.time()-t:.0f}s {dst.stat().st_size//1024}KB", flush=True)

main()
