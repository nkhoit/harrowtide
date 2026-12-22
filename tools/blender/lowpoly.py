"""Retopologise dense sculpts into game meshes and bake colour, normals, occlusion and, where tools/repaint.py has been, materials.

blender -b --python tools/blender/lowpoly.py -- [--only id,id] [--force]
art/sculpts/<id>.solid.npz  ->  art/meshes/<id>.glb  (one mesh, one material: base colour, normal map, and
an occlusion/roughness/metalness map for repainted characters)
"""
import bpy, sys, time
import numpy as np
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = args[args.index("--only") + 1].split(",") if "--only" in args else None

# prefix: (triangles, texture size); first match wins.
BUDGET = [
    ("hero_", 22000, 2048), ("boss_", 16000, 2048), ("ally_", 4500, 1024), ("en_crawler", 3400, 1024),
    ("en_skeleton", 5200, 1024), ("en_", 4800, 1024), ("pr_crypt", 4500, 1024), ("pr_wall", 3600, 1024),
    ("pr_boat", 4500, 1024), ("pr_ribs", 4500, 1024), ("pr_tree", 3500, 1024), ("pr_arch", 3600, 1024),
    ("pr_statue", 3600, 1024), ("pr_gibbet", 4000, 1024), ("pr_", 2600, 512), ("wp_", 2200, 512),
]


def select(*obs):
    bpy.ops.object.select_all(action="DESELECT")
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[-1]


def tri_count(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)


def image(name, size, noncolor=False):
    im = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    if noncolor:
        im.colorspace_settings.name = "Non-Color"
    return im


def bake(low, node, img, **kw):
    node.image = img
    low.data.materials[0].node_tree.nodes.active = node
    bpy.ops.object.bake(margin=6, use_clear=True, **kw)


def build(id_, tris, size):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    z = np.load(ROOT / f"art/sculpts/{id_}.solid.npz")
    v, f = z["v"][:, [0, 2, 1]] * np.float32((1, -1, 1)), z["f"]
    me = bpy.data.meshes.new("high")
    me.vertices.add(len(v))
    me.vertices.foreach_set("co", v.ravel())
    me.loops.add(f.size)
    me.loops.foreach_set("vertex_index", f.ravel())
    me.polygons.add(len(f))
    me.polygons.foreach_set("loop_start", np.arange(0, f.size, 3, dtype=np.int32))
    me.update(calc_edges=True)
    me.shade_smooth()
    paint = ROOT / f"art/sculpts/{id_}.paint.npz"
    painted = np.load(paint) if paint.exists() else None
    col = np.ones((len(v), 4), np.float32)
    col[:, :3] = ((painted if painted else z)["c"] / 255.0) ** 2.2
    me.color_attributes.new("col", "FLOAT_COLOR", "POINT").data.foreach_set("color", col.ravel())
    if painted:
        orm = np.ones((len(v), 4), np.float32)
        orm[:, 1], orm[:, 2] = painted["rough"], painted["metal"]
        me.color_attributes.new("orm", "FLOAT_COLOR", "POINT").data.foreach_set("color", orm.ravel())
    high = bpy.data.objects.new("high", me)
    sc.collection.objects.link(high)
    longest = max(v.max(0) - v.min(0))
    low = bpy.data.objects.new(id_, me.copy())
    low.data.name = id_
    sc.collection.objects.link(low)
    while low.data.color_attributes:
        low.data.color_attributes.remove(low.data.color_attributes[0])
    select(low)
    s = low.modifiers.new("s", "SMOOTH")
    s.factor, s.iterations = 0.5, 3
    bpy.ops.object.modifier_apply(modifier="s")
    d = low.modifiers.new("d", "DECIMATE")
    d.ratio = min(1, tris / tri_count(low))
    bpy.ops.object.modifier_apply(modifier="d")
    bpy.ops.object.shade_smooth()

    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004, area_weight=0.2)
    bpy.ops.object.mode_set(mode="OBJECT")

    hm = bpy.data.materials.new("high")
    hm.use_nodes = True
    nt = hm.node_tree
    nt.nodes.clear()
    attr = nt.nodes.new("ShaderNodeVertexColor")
    attr.layer_name = "col"
    em = nt.nodes.new("ShaderNodeEmission")
    ou = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(attr.outputs[0], em.inputs[0])
    nt.links.new(em.outputs[0], ou.inputs[0])
    if painted:  # links, stitches and strands exist only in the paint: give them relief
        bsdf = nt.nodes.new("ShaderNodeBsdfDiffuse")
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.55
        bump.inputs["Distance"].default_value = longest * 0.004
        nt.links.new(attr.outputs[0], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], bsdf.inputs["Normal"])
    high.data.materials.clear()
    high.data.materials.append(hm)

    mat = bpy.data.materials.new(id_)
    mat.use_nodes = True
    low.data.materials.append(mat)
    nt = mat.node_tree
    tex = nt.nodes.new("ShaderNodeTexImage")

    sc.render.engine = "CYCLES"
    p = bpy.context.preferences.addons["cycles"].preferences
    p.compute_device_type = "OPTIX"
    p.get_devices()
    for dv in p.devices:
        dv.use = dv.type != "CPU"
    sc.cycles.device = "GPU"
    sc.cycles.samples = 1
    select(high, low)
    ray = dict(use_selected_to_active=True, cage_extrusion=longest * 0.012, max_ray_distance=longest * 0.04)
    col, nrm, occ = image("c", size), image("n", size, True), image("o", size, True)
    bake(low, tex, col, type="EMIT", **ray)
    if painted:
        attr.layer_name = "orm"
        mix = image("m", size, True)
        bake(low, tex, mix, type="EMIT", **ray)
        attr.layer_name = "col"
        nt_high = hm.node_tree
        nt_high.links.new(bsdf.outputs[0], ou.inputs[0])
    bake(low, tex, nrm, type="NORMAL", **ray)
    select(low)
    high.hide_render = True
    sc.cycles.samples = 48
    bake(low, tex, occ, type="AO")

    c = np.array(col.pixels[:], dtype=np.float32).reshape(-1, 4)
    o = np.array(occ.pixels[:], dtype=np.float32).reshape(-1, 4)[:, :1]
    o = np.clip(o * 1.15, 0, 1)
    if painted:  # the paint has its own shading and the renderer uses the occlusion map, so darken less
        m = np.array(mix.pixels[:], dtype=np.float32).reshape(-1, 4)
        m[:, 0] = o[:, 0]
        mix.pixels = m.ravel()
        mix.update()
        mix.scale(512, 512)
        if size > 1024:  # at the distances the game shows, only the colour needs the full size
            nrm.scale(1024, 1024)
    c[:, :3] *= (0.55 + 0.45 * o) if painted else (0.3 + 0.7 * o)
    c[:, 3] = 1
    col.pixels = c.ravel()
    col.update()

    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs[0], out.inputs[0])
    t1 = nt.nodes.new("ShaderNodeTexImage"); t1.image = col
    t2 = nt.nodes.new("ShaderNodeTexImage"); t2.image = nrm
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(t1.outputs[0], b.inputs["Base Color"])
    nt.links.new(t2.outputs[0], nm.inputs["Color"])
    nt.links.new(nm.outputs[0], b.inputs["Normal"])
    b.inputs["Roughness"].default_value = 0.75
    b.inputs["Metallic"].default_value = 0.0
    if painted:
        t3 = nt.nodes.new("ShaderNodeTexImage"); t3.image = mix
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(t3.outputs[0], sep.inputs[0])
        nt.links.new(sep.outputs["Green"], b.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], b.inputs["Metallic"])
    for im in (col, nrm, *((mix,) if painted else ())):
        im.pack()

    select(low)
    dst = ROOT / f"art/meshes/{id_}.glb"
    dst.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(dst), use_selection=True, export_format="GLB", export_image_format="WEBP",
                              export_image_quality=88, export_animations=False, export_yup=True)
    return tri_count(low), dst.stat().st_size


for f in sorted((ROOT / "art/sculpts").glob("*.solid.npz")):
    id_ = f.name.split(".")[0]
    if only and id_ not in only:
        continue
    dst = ROOT / f"art/meshes/{id_}.glb"
    if dst.exists() and "--force" not in args:
        continue
    t = time.time()
    b = next(b[1:] for b in BUDGET if id_.startswith(b[0]))
    n, sz = build(id_, *b)
    print(f"LOWPOLY {id_} {n} tris {sz // 1024}KB {time.time() - t:.0f}s", flush=True)
