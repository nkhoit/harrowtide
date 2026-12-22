"""Contact-sheet preview of GLB files.

blender -b --python tools/blender/preview.py -- out.png file.glb [file.glb ...] [--grid] [--anim clip:t,clip:t] [--ortho]
Each file gets a row: front, three-quarter, back (or one column per --anim sample).
"""
import bpy, math, sys, os
from mathutils import Vector

args = sys.argv[sys.argv.index("--") + 1:]
out = args.pop(0)
grid = "--grid" in args
anim = next((args[i + 1] for i, a in enumerate(args) if a == "--anim"), None)
files = [a for a in args if a.endswith(".glb")]
tmp = os.path.join(os.path.dirname(os.path.abspath(out)), "_pv")
os.makedirs(tmp, exist_ok=True)
CELL = 420


def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = CELL
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.32, 0.34, 0.38, 1)
    for rot, e in (((0.9, 0.1, 0.6), 3.5), ((1.1, 0, -2.2), 1.6)):
        l = bpy.data.objects.new("l", bpy.data.lights.new("l", "SUN"))
        l.data.energy = e
        l.rotation_euler = rot
        sc.collection.objects.link(l)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    cam.data.type = "ORTHO"
    sc.collection.objects.link(cam)
    sc.camera = cam
    return sc, cam


rows = []
for f in files:
    sc, cam = setup()
    bpy.ops.import_scene.gltf(filepath=f)
    ms = [o for o in sc.objects if o.type == "MESH" and not o.name.startswith("Icosphere")]
    dg = bpy.context.evaluated_depsgraph_get()
    pts = [o.matrix_world @ Vector(c) for o in ms for c in o.bound_box]
    lo = Vector([min(p[i] for p in pts) for i in range(3)])
    hi = Vector([max(p[i] for p in pts) for i in range(3)])
    c, s = (lo + hi) / 2, max(hi - lo)
    tris = sum(len(p.vertices) - 2 for o in ms for p in o.data.polygons)
    print("PREVIEW", os.path.basename(f), "size", [round(v, 3) for v in hi - lo], "lo", [round(v, 3) for v in lo], "tris", tris)
    if grid:
        for i in range(11):
            for a in (0, 2):
                me = bpy.data.meshes.new("g")
                p0, p1 = Vector(lo), Vector(hi)
                p0.y = p1.y = lo.y - 0.1
                p0[a] = p1[a] = lo[a] + (hi[a] - lo[a]) * i / 10
                b = 2 - a
                p0[b], p1[b] = lo[b], hi[b]
                w = Vector((0, 0, 0)); w[a] = s * (0.0022 if i % 5 else 0.004)
                me.from_pydata([p0 - w, p0 + w, p1 + w, p1 - w], [], [(0, 1, 2, 3)])
                mt = bpy.data.materials.new("m"); mt.use_nodes = True
                n = mt.node_tree.nodes; n.clear()
                e = n.new("ShaderNodeEmission"); e.inputs[0].default_value = (1, 0.1 + 0.8 * (i % 5 == 0), 0, 1)
                o_ = n.new("ShaderNodeOutputMaterial"); mt.node_tree.links.new(e.outputs[0], o_.inputs[0])
                me.materials.append(mt)
                sc.collection.objects.link(bpy.data.objects.new("g", me))
    shots = []
    if anim:
        arm = next(o for o in sc.objects if o.type == "ARMATURE")
        for a in anim.split(","):
            clip, t = a.split(":")
            act = next((x for x in bpy.data.actions if x.name == clip or x.name.startswith(clip + "_")), None)
            shots.append((25, act, float(t)))
        s *= 1.35
    else:
        shots = [(0, None, 0), (90, None, 0), (180, None, 0), (35, None, 0)]
    row = []
    for k, (az, act, t) in enumerate(shots):
        if act:
            arm.animation_data_create()
            arm.animation_data.action = act
            if act.slots: arm.animation_data.action_slot = act.slots[0]
            r = act.frame_range
            fr = r[0] + (r[1] - r[0]) * t
            sc.frame_set(int(fr), subframe=fr % 1)
        el = math.radians(0 if az in (0, 90, 180) and not act else 22)
        a = math.radians(az)
        d = Vector((math.sin(a) * math.cos(el), -math.cos(a) * math.cos(el), math.sin(el)))
        cam.location = c + d * s * 4
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        cam.data.ortho_scale = s * 1.08
        cam.data.clip_end = s * 10
        p = os.path.join(tmp, f"{len(rows)}_{k}.png")
        sc.render.filepath = p
        bpy.ops.render.render(write_still=True)
        row.append(p)
    rows.append(row)

import numpy as np
W = max(len(r) for r in rows) * CELL
H = len(rows) * CELL
buf = np.zeros((H, W, 4), dtype=np.float32)
buf[..., 3] = 1
for y, r in enumerate(rows):
    for x, p in enumerate(r):
        im = bpy.data.images.load(p)
        a = np.array(im.pixels[:], dtype=np.float32).reshape(CELL, CELL, 4)
        yy = (len(rows) - 1 - y) * CELL
        buf[yy:yy + CELL, x * CELL:(x + 1) * CELL] = a
img = bpy.data.images.new("o", W, H)
img.pixels = buf.ravel()
img.filepath_raw = os.path.abspath(out)
img.file_format = "PNG"
img.save()
import shutil
shutil.rmtree(tmp, ignore_errors=True)
