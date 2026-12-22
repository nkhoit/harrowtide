"""Rig, skin and animate the game-resolution meshes, then export runtime GLBs.

blender -b --python tools/blender/character.py -- [--only id,id] [--overlay out_dir]
art/meshes/<id>.glb + art/characters.json -> public/models/<id>.glb, public/models/clips.json
--overlay renders the fitted skeleton over the mesh instead of exporting, to check joint placement.

Poses are written in body-relative units, so every clip fits every humanoid:
  hands  (left+, forward+, up+) from the midpoint of the shoulders, in arm lengths, following the chest
  feet   (left+, forward+, up+) from the neutral stance, in leg lengths
  angles (yaw left+, pitch forward+, roll left+) in degrees
"""
import bpy, json, math, sys
from pathlib import Path
import numpy as np
from mathutils import Matrix, Vector, Quaternion

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
import clips as C

args = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
only = args[args.index("--only") + 1].split(",") if "--only" in args else None
overlay = args[args.index("--overlay") + 1] if "--overlay" in args else None
CFG = json.loads((ROOT / "art/characters.json").read_text())
FPS = 30
FWD, BACK, UP, DOWN = Vector((0, -1, 0)), Vector((0, 1, 0)), Vector((0, 0, 1)), Vector((0, 0, -1))


# ---------------------------------------------------------------- maths
def frame(p, s):
    x = p.normalized()
    y = s - x * s.dot(x)
    if y.length < 1e-4:
        y = x.orthogonal()
    y.normalize()
    return Matrix((x, y, x.cross(y))).transposed()


def turn(p1, s1, p0, s0):
    return frame(p1, s1) @ frame(p0, s0).transposed()


def euler(a, k=1.0):
    y, p, r = (math.radians(v * k) for v in a)
    return Matrix.Rotation(y, 3, "Z") @ Matrix.Rotation(p, 3, "X") @ Matrix.Rotation(r, 3, "Y")


def body(v):  # (left, forward, up) -> armature axes
    return Vector((v[0], -v[1], v[2]))


def two_bone(s, t, a, b, pole):
    d = t - s
    l = max(1e-4, min(d.length, (a + b) * 0.999))
    d.normalize()
    l = max(l, abs(a - b) * 1.05)
    ca = max(-1, min(1, (a * a + l * l - b * b) / (2 * a * l)))
    p = pole - d * pole.dot(d)
    p = p.normalized() if p.length > 1e-4 else d.orthogonal().normalized()
    mid = s + d * (a * ca) + p * (a * math.sqrt(max(0, 1 - ca * ca)))
    return mid, s + d * l


# ---------------------------------------------------------------- fitting
def load_mesh(id_, c):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / f"art/meshes/{id_}.glb"))
    o = next(x for x in bpy.context.scene.objects if x.type == "MESH")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    if o.parent:
        bpy.ops.object.parent_clear(type="CLEAR_KEEP_TRANSFORM")
    for x in list(bpy.context.scene.objects):
        if x is not o:
            bpy.data.objects.remove(x)
    o.rotation_mode = "XYZ"
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.transform(Matrix.Rotation(math.radians(c.get("yaw", 0)), 4, "Z"))
    v = coords(o)
    s = c["height"] / (v[:, 2].max() - v[:, 2].min())
    # Horizontal centre from the feet up to the hips so weapons and hair do not pull it.
    mid = v[v[:, 2] < v[:, 2].min() + (v[:, 2].max() - v[:, 2].min()) * 0.55] if c["kind"] == "humanoid" else v
    cx, cy = (mid[:, 0].min() + mid[:, 0].max()) / 2, (mid[:, 1].min() + mid[:, 1].max()) / 2
    o.data.transform(Matrix.Scale(s, 4) @ Matrix.Translation((-cx, -cy, -v[:, 2].min())))
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.shade_smooth()
    o.name = o.data.name = id_
    return o


def coords(o):
    a = np.empty(len(o.data.vertices) * 3, np.float32)
    o.data.vertices.foreach_get("co", a)
    return a.reshape(-1, 3)


def slab(v, p, d, half, rad):
    r = v - np.array(p)
    t = r @ np.array(d)
    q = np.linalg.norm(r - t[:, None] * np.array(d), axis=1)
    m = (np.abs(t) < half) & (q < rad)
    return Vector(v[m].mean(0)) if m.sum() > 3 else Vector(p)


def fit_humanoid(o, c):
    v = coords(o)
    H = c["height"]
    g = lambda k, d: c.get(k, d) * H
    J = {}
    torso = v[(np.abs(v[:, 0]) < 0.06 * H) & (v[:, 2] > 0.55 * H) & (v[:, 2] < 0.75 * H)][:, 1]
    cy = float((np.percentile(torso, 8) + np.percentile(torso, 92)) / 2 + (np.percentile(torso, 92) - np.percentile(torso, 8)) * 0.08)
    J["hips"] = Vector((0, cy, g("hipz", 0.53)))
    J["spine"] = Vector((0, cy, g("hipz", 0.53) + 0.07 * H))
    J["chest"] = Vector((0, cy, g("chestz", 0.69)))
    J["neck"] = Vector((0, cy, g("neckz", 0.83)))
    J["head"] = Vector((0, cy, g("headz", 0.87)))
    J["top"] = Vector((0, cy, H))
    for s, n in ((1, "L"), (-1, "R")):
        arm = v[v[:, 2] > g("handmin", 0.3)]
        tip = arm[np.argmax(arm[:, 0] * s)]
        hand = Vector(arm[np.linalg.norm(arm - tip, axis=1) < g("handr", 0.06)].mean(0))
        sh = Vector((s * g("sx", 0.115), cy, g("sz", 0.80)))
        sh.y = slab(v, sh, (1, 0, 0), 0.02 * H, 0.09 * H).y
        d = (hand - sh).normalized()
        hand = hand - d * g("handin", 0.015)
        wrist = sh.lerp(hand, 0.86)
        el = sh.lerp(hand, c.get("elbow", 0.47))
        sn = slab(v, el, d, 0.02 * H, g("armr", 0.09))
        el = el.lerp(sn, 0.7) + BACK * 0.004 * H
        J["ua" + n], J["fa" + n], J["ha" + n], J["we" + n] = sh, el, slab(v, wrist, d, 0.02 * H, 0.08 * H), hand
        foot = v[(v[:, 2] < 0.05 * H) & (v[:, 0] * s > 0)]
        if c.get("legless"):
            J["th" + n], J["sh" + n], J["fo" + n] = Vector((s * 0.05 * H, cy, 0.5 * H)), Vector((s * 0.05 * H, cy, 0.28 * H)), Vector((s * 0.05 * H, cy, 0.08 * H))
            J["to" + n] = J["fo" + n] + Vector((0, -0.05 * H, -0.02 * H))
        else:
            ank = Vector((float(foot[:, 0].mean()), float(np.percentile(foot[:, 1], 70)), 0.055 * H))
            hip = Vector((s * g("hipx", 0.055), cy, g("hipz", 0.53) - 0.02 * H))
            kn = hip.lerp(ank, 0.5)
            sk = slab(v, kn, (0, 0, 1), 0.02 * H, 0.09 * H)
            kn = Vector((sk.x * 0.7 + kn.x * 0.3, sk.y * 0.6 + kn.y * 0.4 - 0.006 * H, kn.z))
            J["th" + n], J["sh" + n], J["fo" + n] = hip, kn, ank
            J["to" + n] = Vector((ank.x, float(foot[:, 1].min()) * 0.75 + ank.y * 0.25, 0.02 * H))
    return J


HUMAN = [  # bone, parent, head joint, tail joint
    ("hips", None, "hips", "spine"), ("spine", "hips", "spine", "chest"), ("chest", "spine", "chest", "neck"),
    ("neck", "chest", "neck", "head"), ("head", "neck", "head", "top"),
] + [b for n in "LR" for b in (
    ("upperarm_" + n, "chest", "ua" + n, "fa" + n), ("forearm_" + n, "upperarm_" + n, "fa" + n, "ha" + n),
    ("hand_" + n, "forearm_" + n, "ha" + n, "we" + n), ("weapon_" + n, "hand_" + n, "we" + n, None),
    ("thigh_" + n, "hips", "th" + n, "sh" + n), ("shin_" + n, "thigh_" + n, "sh" + n, "fo" + n), ("foot_" + n, "shin_" + n, "fo" + n, "to" + n))]


def make_armature(o, bones, J, H):
    arm = bpy.data.objects.new(o.name + "_rig", bpy.data.armatures.new("rig"))
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for name, par, h, t in bones:
        b = arm.data.edit_bones.new(name)
        b.head = J[h]
        if t:
            b.tail = J[t]
        else:  # weapon socket: +Y runs up the blade, +Z is the cutting edge
            b.tail = J[h] + FWD * 0.12 * H
            n = name[-1]
            b.align_roll((J["we" + n] - J["fa" + n]).normalized())
            b.use_deform = False
        if par:
            b.parent = arm.data.edit_bones[par]
    bpy.ops.object.mode_set(mode="OBJECT")
    return arm


def skin(o, arm, bones, J, c):
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    v = coords(o)
    names = [b[0] for b in bones if b[3]]
    gi = {o.vertex_groups[n].index: k for k, n in enumerate(names) if n in o.vertex_groups}
    W = np.zeros((len(v), len(names)), np.float32)
    for i, vt in enumerate(o.data.vertices):
        for g in vt.groups:
            if g.group in gi:
                W[i, gi[g.group]] = g.weight
    seg = np.array([(J[b[2]][:], J[b[3]][:]) for b in bones if b[3]])
    bad = W.sum(1) < 0.05
    print("SKIN", o.name, "verts", len(v), "unweighted by heat:", int(bad.sum()))
    ab = seg[:, 1] - seg[:, 0]
    t = np.clip(((v[:, None] - seg[None, :, 0]) * ab[None]).sum(2) / (ab ** 2).sum(1)[None], 0, 1)
    dist = np.linalg.norm(v[:, None] - (seg[None, :, 0] + t[..., None] * ab[None]), axis=2)
    if bad.any():
        near = 1 / (dist[bad] + 1e-3) ** 6
        W[bad] = near / near.sum(1, keepdims=True)
    if c["kind"] == "humanoid":
        H = c["height"]
        idx = {n: k for k, n in enumerate(names)}
        # Cloth between the legs follows the hips more than either thigh, so skirts do not tear.
        cloth = np.clip(1 - np.abs(v[:, 0]) / (0.10 * H), 0, 1) * np.clip((v[:, 2] - 0.2 * H) / (0.12 * H), 0, 1) * (v[:, 2] < 0.52 * H) * c.get("cloth", 0.6)
        for n in ("thigh_L", "thigh_R", "shin_L", "shin_R"):
            mv = W[:, idx[n]] * cloth
            W[:, idx[n]] -= mv
            W[:, idx["hips"]] += mv
        # Mantles and pauldrons belong to the torso: upper arms only own what is close to the bone.
        for n in ("upperarm_L", "upperarm_R"):
            own = np.clip(1.9 - dist[:, idx[n]] / (c.get("armw", 0.055) * H), 0, 1)
            mv = W[:, idx[n]] * (1 - own)
            W[:, idx[n]] -= mv
            W[:, idx["chest"]] += mv
        # Legs must never pick up the hands and vice versa in the A-pose.
        for s, n in ((1, "L"), (-1, "R")):
            hand = (v[:, 0] * s > abs(J["fa" + n].x) * 0.9) & (v[:, 2] > 0.28 * H)
            for k in ("thigh_L", "thigh_R", "shin_L", "shin_R", "hips"):
                W[hand, idx[k]] = 0
    # Smooth over edges, keep four influences.
    e = np.empty(len(o.data.edges) * 2, np.int64)
    o.data.edges.foreach_get("vertices", e)
    e = e.reshape(-1, 2)
    deg = np.bincount(e.ravel(), minlength=len(v)).astype(np.float32)[:, None] + 1e-6
    for _ in range(5):
        acc = np.zeros_like(W)
        np.add.at(acc, e[:, 0], W[e[:, 1]])
        np.add.at(acc, e[:, 1], W[e[:, 0]])
        W = 0.5 * W + 0.5 * acc / deg
    kth = np.sort(W, 1)[:, -4][:, None]
    W[W < kth] = 0
    W /= W.sum(1, keepdims=True) + 1e-9
    for n in names:
        if n in o.vertex_groups:
            o.vertex_groups.remove(o.vertex_groups[n])
    for k, n in enumerate(names):
        g = o.vertex_groups.new(name=n)
        for i in np.nonzero(W[:, k] > 0.004)[0]:
            g.add([int(i)], float(W[i, k]), "REPLACE")


def attach_weapon(o, arm, w, J):
    """Join a weapon mesh rigidly to the right-hand socket (enemies carry theirs baked in)."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=str(ROOT / f"public/models/{w['id']}.glb"))
    new = [x for x in bpy.data.objects if x not in before]
    m = next(x for x in new if x.type == "MESH")
    m.data.transform(m.matrix_world)
    m.parent = None
    m.matrix_world = Matrix.Identity(4)
    for x in new:
        if x is not m:
            bpy.data.objects.remove(x)
    # The runtime weapon GLB has the blade on +Y and the edge on +Z in glTF space, which imports as +Z / -Y.
    fix = Matrix.Rotation(math.radians(-90), 4, "X")
    m.data.transform(arm.data.bones["weapon_R"].matrix_local @ Matrix.Scale(w["scale"], 4) @ fix)
    g = m.vertex_groups.new(name="weapon_R")
    g.add(list(range(len(m.data.vertices))), 1.0, "REPLACE")
    arm.data.bones["weapon_R"].use_deform = True
    bpy.ops.object.select_all(action="DESELECT")
    m.select_set(True)
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.join()


# ---------------------------------------------------------------- posing
def pose_humanoid(p, J, c):
    H = c["height"]
    D, P = {}, {}
    leg = (J["thL"] - J["shL"]).length + (J["shL"] - J["foL"]).length
    D["hips"] = euler(p["hr"])
    D["spine"] = D["hips"] @ euler(p["sp"], 0.5)
    D["chest"] = D["spine"] @ euler(p["sp"], 0.5)
    D["neck"] = D["chest"] @ euler(p["hd"], 0.4)
    D["head"] = D["neck"] @ euler(p["hd"], 0.6)
    off = body(p["hip"]) * leg
    P["hips"] = J["hips"] + off
    P["spine"] = P["hips"] + D["hips"] @ (J["spine"] - J["hips"])
    P["chest"] = P["spine"] + D["spine"] @ (J["chest"] - J["spine"])
    mid = (J["uaL"] + J["uaR"]) / 2
    al = lambda n: (J["ua" + n] - J["fa" + n]).length + (J["fa" + n] - J["we" + n]).length
    hands = {}
    for n, s in (("R", -1), ("L", 1)):
        A = al(n)
        t = Vector(p["rh" if n == "R" else "lh"])
        if n == "L" and p["grip"] > 0:
            off_hand = Vector(p["rh"]) + Vector(p["rw"]).normalized() * p["gripo"]
            t = t.lerp(off_hand, p["grip"])
        S = P["chest"] + D["chest"] @ (J["ua" + n] - J["chest"])
        T = P["chest"] + D["chest"] @ (mid - J["chest"] + body(t) * A)
        pole = D["chest"] @ body(Vector((s * p["elb"][0], p["elb"][1], p["elb"][2])))
        a, b = (J["ua" + n] - J["fa" + n]).length, (J["fa" + n] - J["we" + n]).length
        el, hd = two_bone(S, T, a, b, pole)
        rp = Vector((0, 1, -0.4))
        D["upperarm_" + n] = turn(el - S, pole, J["fa" + n] - J["ua" + n], rp)
        D["forearm_" + n] = turn(hd - el, pole, J["we" + n] - J["fa" + n], rp)
        w = D["chest"] @ body(Vector(p["rw" if n == "R" else "lw"]))
        Dw = turn(w, hd - el, FWD, J["we" + n] - J["fa" + n])
        D["weapon_" + n] = Dw
        D["hand_" + n] = D["forearm_" + n].to_quaternion().slerp(Dw.to_quaternion(), 0.55).to_matrix()
    for n, s in (("R", -1), ("L", 1)):
        ft = Vector(p["rf" if n == "R" else "lf"])
        S = P["hips"] + D["hips"] @ (J["th" + n] - J["hips"])
        base = J["fo" + n].copy()
        base.x *= c.get("stance", 0.7)
        T = base + body(ft) * leg
        pole = euler((p["hr"][0] * 0.6 + s * 8, 0, 0)) @ FWD
        a, b = (J["th" + n] - J["sh" + n]).length, (J["sh" + n] - J["fo" + n]).length
        if p["legs"] > 0:  # limp legs hang from the hips instead of reaching for foot targets
            T = T.lerp(S + D["hips"] @ (body(Vector((s * 0.12, p["limp"], -0.93))) * leg), p["legs"])
            pole = pole.lerp(D["hips"] @ FWD, p["legs"])
        kn, an = two_bone(S, T, a, b, pole)
        D["thigh_" + n] = turn(kn - S, pole, J["sh" + n] - J["th" + n], FWD)
        D["shin_" + n] = turn(an - kn, pole, J["fo" + n] - J["sh" + n], FWD)
        flat = euler((p["hr"][0] * 0.4, -p["rfp" if n == "R" else "lfp"], 0))
        D["foot_" + n] = flat.to_quaternion().slerp(D["shin_" + n].to_quaternion(), p["legs"]).to_matrix()
    return D, off


def fit_quad(o, c):
    v = coords(o)
    H = c["height"]
    J = {}
    ymin, ymax = v[:, 1].min(), v[:, 1].max()
    ft = v[v[:, 2] < 0.09 * H]
    split = (np.percentile(ft[:, 1], 5) + np.percentile(ft[:, 1], 95)) / 2
    for s, n in ((1, "L"), (-1, "R")):
        for q, e in (("F", ft[ft[:, 1] < split]), ("B", ft[ft[:, 1] >= split])):
            m = e[e[:, 0] * s > 0]
            f = Vector(m.mean(0)) if len(m) > 2 else Vector((s * 0.08 * H, e[:, 1].mean(), 0))
            f.z = 0.05 * H
            top = Vector((f.x * 0.75, f.y + (0.02 if q == "F" else -0.05) * H, 0.60 * H))
            mid = f.lerp(top, 0.5) + BACK * (0.03 if q == "F" else 0.07) * H
            J[q + "u" + n], J[q + "l" + n], J[q + "f" + n] = top, slab(v, mid, (0, 0, 1), 0.03 * H, 0.10 * H).lerp(mid, 0.4), f
    fy, by = J["FuL"].y, J["BuL"].y
    z = 0.74 * H
    J["hips"], J["spine"], J["chest"] = Vector((0, by, z)), Vector((0, (by * 0.5 + fy * 0.5), z)), Vector((0, fy + 0.05 * H, z))
    J["neck"] = Vector((0, fy - 0.06 * H, c.get("neckz", 0.80) * H))
    J["head"] = Vector((0, ymin + (fy - ymin) * 0.5, c.get("headz", 0.86) * H))
    J["snout"] = Vector((0, ymin, c.get("headz", 0.86) * H * 0.97))
    J["tail"] = Vector((0, by + 0.12 * H, z))
    J["tailend"] = Vector((0, ymax, c.get("tailz", 0.55) * H))
    return J


QUAD = [("hips", None, "hips", "spine"), ("spine", "hips", "spine", "chest"), ("chest", "spine", "chest", "neck"), ("neck", "chest", "neck", "head"),
        ("head", "neck", "head", "snout"), ("tail", "hips", "tail", "tailend")] + [b for n in "LR" for b in (
            ("fu_" + n, "chest", "Fu" + n, "Fl" + n), ("fl_" + n, "fu_" + n, "Fl" + n, "Ff" + n),
            ("bu_" + n, "hips", "Bu" + n, "Bl" + n), ("bl_" + n, "bu_" + n, "Bl" + n, "Bf" + n))]


def pose_quad(p, J, c):
    D = {}
    H = c["height"]
    D["hips"] = euler(p["hr"])
    D["spine"] = D["hips"] @ euler(p["sp"], 0.5)
    D["chest"] = D["spine"] @ euler(p["sp"], 0.5)
    D["neck"] = D["chest"] @ euler(p["hd"], 0.5)
    D["head"] = D["neck"] @ euler(p["hd"], 0.5)
    D["tail"] = D["hips"] @ euler(p["tail"])
    off = body(p["hip"]) * H
    P = J["hips"] + off
    Pc = P + D["hips"] @ (J["spine"] - J["hips"]) + D["spine"] @ (J["chest"] - J["spine"])
    for n in "LR":
        for q, base, root in (("F", Pc, "chest"), ("B", P, "hips")):
            S = base + D[root] @ (J[q + "u" + n] - J[root])
            T = J[q + "f" + n] + body(p[q.lower() + n.lower()]) * H
            T = T.lerp(S + D[root] @ (J[q + "f" + n] - J[q + "u" + n]) * 0.8, p["legs"])
            pole = D[root] @ BACK
            a, b = (J[q + "u" + n] - J[q + "l" + n]).length, (J[q + "l" + n] - J[q + "f" + n]).length
            kn, an = two_bone(S, T, a, b, pole)
            k = q.lower()
            D[k + "u_" + n] = turn(kn - S, pole, J[q + "l" + n] - J[q + "u" + n], BACK)
            D[k + "l_" + n] = turn(an - kn, pole, J[q + "f" + n] - J[q + "l" + n], BACK)
    return D, off


def fit_crab(o, c):
    v = coords(o)
    H, X = c["height"], np.abs(v[:, 0]).max()
    J = {"hips": Vector((0, 0, 0.6 * H)), "front": Vector((0, v[:, 1].min() * 0.6, 0.6 * H))}
    lo, hi = np.percentile(v[np.abs(v[:, 0]) > 0.6 * X][:, 1], [5, 95])
    for s, n in ((1, "L"), (-1, "R")):
        for k in range(3):
            y = lo + (hi - lo) * (k + 0.5) / 3
            J[f"r{k}{n}"], J[f"t{k}{n}"] = Vector((s * 0.42 * X, y * 0.7, 0.62 * H)), Vector((s * 0.95 * X, y, 0.1 * H))
    return J


CRAB = [("hips", None, "hips", "front")] + [(f"leg{k}_{n}", "hips", f"r{k}{n}", f"t{k}{n}") for n in "LR" for k in range(3)]


def skin_crab(o, arm, J, c):
    v = coords(o)
    X = np.abs(v[:, 0]).max()
    names = [b[0] for b in CRAB]
    W = np.zeros((len(v), 7), np.float32)
    leg = np.clip((np.abs(v[:, 0]) / X - 0.40) / 0.14, 0, 1)
    lo, hi = J["r0L"].y / 0.7, J["r2L"].y / 0.7
    for i, n in enumerate(names[1:], 1):
        k, s = int(n[3]), 1 if n[-1] == "L" else -1
        y = J[f"t{k}{n[-1]}"].y
        W[:, i] = leg * (v[:, 0] * s > 0) * np.exp(-((v[:, 1] - y) / ((hi - lo) * 0.28 + 1e-6)) ** 2)
    ssum = W[:, 1:].sum(1, keepdims=True)
    W[:, 1:] = np.where(ssum > 1e-5, W[:, 1:] / (ssum + 1e-9) * leg[:, None], 0)
    W[:, 0] = 1 - W[:, 1:].sum(1)
    for k, n in enumerate(names):
        g = o.vertex_groups.new(name=n)
        for i in np.nonzero(W[:, k] > 0.01)[0]:
            g.add([int(i)], float(W[i, k]), "REPLACE")
    o.parent = arm
    m = o.modifiers.new("a", "ARMATURE")
    m.object = arm


def pose_crab(p, J, c):
    D = {"hips": euler(p["hr"])}
    for n, s in (("L", 1), ("R", -1)):
        for k in range(3):
            sw, li = p["lg"][(k if n == "L" else k + 3) * 2: (k if n == "L" else k + 3) * 2 + 2]
            D[f"leg{k}_{n}"] = D["hips"] @ Matrix.Rotation(math.radians(sw) * s, 3, "Z") @ Matrix.Rotation(math.radians(-li) * s, 3, "Y")
    return D, body(p["hip"]) * c["height"]


KINDS = {"humanoid": (fit_humanoid, HUMAN, pose_humanoid), "quad": (fit_quad, QUAD, pose_quad), "crab": (fit_crab, CRAB, pose_crab)}


# ---------------------------------------------------------------- animation
def animate(arm, bones, J, c, pose, clip_names):
    arm.animation_data_create()
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
    rest = {b[0]: arm.data.bones[b[0]].matrix_local.to_3x3() for b in bones}
    inv = {k: m.transposed() for k, m in rest.items()}
    meta = {}
    for name in clip_names:
        fn, kw = C.resolve(name, c)
        dur, sample, extra = fn(**kw)
        n = max(2, round(dur * FPS))
        act = bpy.data.actions.new(name)
        arm.animation_data.action = act
        slot = act.slots.new("OBJECT", arm.name)
        arm.animation_data.action_slot = slot
        bag = act.layers.new("l").strips.new(type="KEYFRAME").channelbag(slot, ensure=True)
        data = {}
        prev = {}
        for f in range(n + 1):
            D, off = pose(sample(f / n), J, c)
            for b, par, *_ in bones:
                L = D[b] if par is None else D[par].transposed() @ D[b]
                q = (inv[b] @ L @ rest[b]).to_quaternion()
                if b in prev and prev[b].dot(q) < 0:
                    q.negate()
                prev[b] = q
                data.setdefault(b, []).append(q)
                if par is None:
                    data.setdefault("@loc", []).append(inv[b] @ off)
        root = bones[0][0]
        for b in [x[0] for x in bones] + ["@loc"]:
            path = f'pose.bones["{root}"].location' if b == "@loc" else f'pose.bones["{b}"].rotation_quaternion'
            arr = np.array([tuple(x) for x in data[b]], np.float32)
            for i in range(arr.shape[1]):
                fc = bag.fcurves.new(path, index=i)
                fc.keyframe_points.add(n + 1)
                fc.keyframe_points.foreach_set("co", np.stack([np.arange(n + 1, dtype=np.float32), arr[:, i]], 1).ravel())
                fc.update()
        meta[name] = {"dur": round(n / FPS, 4), **extra}
        if "stride" in extra:
            leg = c["height"] if c["kind"] != "humanoid" else (J["thL"] - J["shL"]).length + (J["shL"] - J["foL"]).length
            meta[name]["speed"] = round(extra.pop("stride") * leg / (n / FPS), 3)
            meta[name].pop("stride", None)
    return meta


def render_overlay(o, J, bones, path):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 560
    sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.5, 0.5, 0.5, 1)
    red = bpy.data.materials.new("r")
    red.use_nodes = True
    n = red.node_tree.nodes
    n.clear()
    e = n.new("ShaderNodeEmission")
    e.inputs[0].default_value = (1, 0.05, 0.0, 1)
    red.node_tree.links.new(e.outputs[0], n.new("ShaderNodeOutputMaterial").inputs[0])
    size = max(o.dimensions)
    for ax in (0, 1):
        push = Vector((0, -3, 0)) if ax == 0 else Vector((3, 0, 0))
        for b in bones:
            if not b[3]:
                continue
            a, t = J[b[2]] + push, J[b[3]] + push
            bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=size * 0.012, radius2=size * 0.002, depth=(t - a).length, location=(a + t) / 2,
                                            rotation=(t - a).to_track_quat("Z", "Y").to_euler())
            bpy.context.object.data.materials.append(red)
    cam = bpy.data.objects.new("c", bpy.data.cameras.new("c"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = size * 1.06
    sc.collection.objects.link(cam)
    sc.camera = cam
    mid = Vector((0, 0, o.dimensions.z / 2))
    for k, d in enumerate((FWD, Vector((1, 0, 0)))):
        cam.location = mid + d * 12
        cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
        sc.render.filepath = f"{path}_{k}.png"
        bpy.ops.render.render(write_still=True)


meta_path = ROOT / "public/models/clips.json"
META = json.loads(meta_path.read_text()) if meta_path.exists() else {}
for id_, c in CFG.items():
    if (only and id_ not in only) or not (ROOT / f"art/meshes/{id_}.glb").exists():
        continue
    fit, bones, pose = KINDS[c["kind"]]
    o = load_mesh(id_, c)
    J = fit(o, c)
    if overlay:
        render_overlay(o, J, bones, str(Path(overlay) / id_))
        continue
    arm = make_armature(o, bones, J, c["height"])
    if c["kind"] == "crab":
        skin_crab(o, arm, J, c)
    else:
        skin(o, arm, bones, J, c)
    if "weapon" in c:
        attach_weapon(o, arm, c["weapon"], J)
    names = C.HERO if c["clips"] == "hero" else list(c["clips"])
    META[id_] = {"height": c["height"], "clips": animate(arm, bones, J, c, pose, names)}
    arm.animation_data.action = None
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    bpy.context.scene.render.fps = FPS
    bpy.ops.object.select_all(action="SELECT")
    out = ROOT / f"public/models/{id_}.glb"
    out.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=str(out), use_selection=True, export_format="GLB", export_image_format="WEBP", export_image_quality=86,
                              export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True, export_frame_range=False,
                              export_optimize_animation_size=True, export_yup=True, export_def_bones=False, export_tangents=False)
    print(f"CHAR {id_} {out.stat().st_size // 1024}KB clips {len(names)}", flush=True)
    meta_path.write_text(json.dumps(META, indent=1))
