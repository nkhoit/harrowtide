"""Normalise props and weapons: real-world scale, ground or grip at the origin, consistent axes.

blender -b --python tools/blender/props.py -- [--only id,id]
art/meshes/{pr_,wp_}*.glb -> public/models/<id>.glb and public/models/props.json (size and collision radius)

Weapons end up with the blade along +Y and the cutting edge (or the front of a bow) along +Z in glTF space.
"""
import bpy, json, math, sys
from pathlib import Path
import numpy as np
from mathutils import Matrix

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = args[args.index("--only") + 1].split(",") if "--only" in args else None

# id: (length in metres, grip height as a fraction of length, yaw)
WEAPONS = {
    "wp_sword": (1.2, 0.12, 90), "wp_axe": (1.45, 0.42, 90), "wp_hammer": (1.35, 0.40, 90), "wp_staff": (1.95, 0.48, 90), "wp_wand": (0.62, 0.16, 90),
    "wp_sceptre": (1.0, 0.16, 90), "wp_claw": (0.62, 0.16, 90), "wp_quarterstaff": (1.95, 0.52, 90), "wp_spear": (2.3, 0.42, 90), "wp_bow": (1.55, 0.5, 90),
    "wp_crossbow": (1.1, 0.28, 0), "wp_dagger": (0.6, 0.18, 90),
}
PROPS = {
    "pr_tree_a": 6.0, "pr_tree_b": 4.6, "pr_gibbet": 4.8, "pr_banner": 3.0, "pr_grave_a": 1.35, "pr_grave_b": 2.1, "pr_urn": 1.05, "pr_statue": 3.0, "pr_pillar": 4.0,
    "pr_arch": 5.4, "pr_wall": 4.2, "pr_crypt": 4.8, "pr_chest": 1.0, "pr_shrine": 3.4, "pr_brazier": 1.8, "pr_bell": 3.0, "pr_boat": 4.2, "pr_ribs": 3.4,
    "pr_rock_a": 2.0, "pr_spikes": 1.3, "pr_ballista": 1.6,
}
meta_path = ROOT / "public/models/props.json"
META = json.loads(meta_path.read_text()) if meta_path.exists() else {}

for id_ in [*WEAPONS, *PROPS]:
    src = ROOT / f"art/meshes/{id_}.glb"
    if (only and id_ not in only) or not src.exists():
        continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(src))
    o = next(x for x in bpy.context.scene.objects if x.type == "MESH")
    o.data.transform(o.matrix_world)
    o.parent = None
    o.matrix_world = Matrix.Identity(4)
    for x in list(bpy.context.scene.objects):
        if x is not o:
            bpy.data.objects.remove(x)

    def co():
        a = np.empty(len(o.data.vertices) * 3, np.float32)
        o.data.vertices.foreach_get("co", a)
        return a.reshape(-1, 3)

    v = co()
    size = v.max(0) - v.min(0)
    if id_ in WEAPONS:
        length, grip, yaw = WEAPONS[id_]
        # The sculptor may return the weapon turned: bring its wide side onto X first.
        if size[1] > size[0]:
            o.data.transform(Matrix.Rotation(math.radians(-90), 4, "Z"))
        o.data.transform(Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Scale(length / size[2], 4))
        v = co()
        z0 = v[:, 2].min() + grip * length
        near = v[np.abs(v[:, 2] - z0) < 0.05 * length]
        cx, cy = ((near[:, 0].min() + near[:, 0].max()) / 2, (near[:, 1].min() + near[:, 1].max()) / 2)
        if id_ == "wp_bow":  # hold the wooden riser, not the string
            front = near[:, 1].min()
            cy = front + 0.03
        o.data.transform(Matrix.Translation((-cx, -cy, -z0)))
        v = co()
        META[id_] = {"top": round(float(v[:, 2].max()), 3), "bottom": round(float(v[:, 2].min()), 3)}
    else:
        o.data.transform(Matrix.Scale(PROPS[id_] / size[2], 4))
        v = co()
        base = v[v[:, 2] < v[:, 2].min() + min(1.2, 0.5 * PROPS[id_])]
        cx, cy = (base[:, 0].min() + base[:, 0].max()) / 2, (base[:, 1].min() + base[:, 1].max()) / 2
        o.data.transform(Matrix.Translation((-cx, -cy, -v[:, 2].min() - 0.02 * PROPS[id_])))
        v = co()
        base = v[v[:, 2] < 1.2]
        hx, hy = np.percentile(np.abs(base[:, 0]), 95), np.percentile(np.abs(base[:, 1]), 95)
        META[id_] = {"height": PROPS[id_], "hx": round(float(hx), 3), "hz": round(float(hy), 3)}
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    o.name = o.data.name = id_
    out = ROOT / f"public/models/{id_}.glb"
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out), use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=86,
                              export_animations=False, export_yup=True)
    print("PROP", id_, META[id_], out.stat().st_size // 1024, "KB", [round(float(x), 2) for x in co().max(0) - co().min(0)], flush=True)
meta_path.write_text(json.dumps(META, indent=1))
