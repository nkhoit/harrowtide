"""Distil library animations into art/motion/library.npz, the rig-independent motion that tools/blender/character.py retargets.

python tools/motion.py <folder>        needs: numpy
<folder> holds UAL1_Standard_RM.glb and UAL2_Standard_RM.glb from the free "Standard" downloads of the Universal Animation
Library and Universal Animation Library 2 by Quaternius (CC0): https://quaternius.com/packs/universalanimationlibrary.html

Every frame stores, for each bone, its rotation away from the library's T-pose, in Blender axes (left +X, forward -Y, up +Z);
the pelvis position; and the root position, so a clip can be used with its travel or in place.
"""
import json, struct, sys
from pathlib import Path
import numpy as np

BONES = ["pelvis", "spine_01", "spine_02", "spine_03", "neck_01", "Head"] + [f"{b}_{s}" for s in "lr" for b in
         ("clavicle", "upperarm", "lowerarm", "hand", "thigh", "calf", "foot", "ball")]
FPS = 30
# Only what clips.py uses is kept in the repository.
KEEP = """Sword_Regular_A Sword_Regular_A_Rec Sword_Regular_B Sword_Regular_B_Rec Sword_Regular_C Sword_Heavy_Combo Sword_Dash Sword_Attack Sword_Idle
Sword_Block TreeChopping_Loop Punch_Jab Punch_Cross Melee_Hook Melee_Hook_Rec OverhandThrow Roll Jog_Fwd_Loop Sprint_Loop Walk_Loop Walk_Formal_Loop
Idle_Loop Idle_Torch_Loop Idle_Lantern_Loop Idle_Shield_Loop Idle_Shield_Break Shield_OneShot Shield_Dash Death01 Hit_Chest Hit_Head Hit_Knockback LayToIdle
Spell_Simple_Enter Spell_Simple_Idle_Loop Spell_Simple_Shoot Spell_Simple_Exit NinjaJump_Start NinjaJump_Idle_Loop NinjaJump_Land Jump_Start Jump_Land
Zombie_Idle_Loop Zombie_Scratch Zombie_Walk_Fwd_Loop Crouch_Fwd_Loop Slide_Start Pistol_Aim_Neutral Push_Loop Walk_Carry_Loop""".split()


def qmul(a, b):
    ax, ay, az, aw = np.moveaxis(a, -1, 0)
    bx, by, bz, bw = np.moveaxis(b, -1, 0)
    return np.stack([aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz], -1)


def qrot(q, v):
    u, w = q[..., :3], q[..., 3:]
    t = 2 * np.cross(u, v)
    return v + w * t + np.cross(u, t)


conj = lambda q: q * np.array([-1, -1, -1, 1], np.float32)
swap = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)  # glTF axes to Blender axes


def load(path):
    b = Path(path).read_bytes()
    n = struct.unpack("<I", b[12:16])[0]
    j, o = json.loads(b[20:20 + n]), 28 + n

    def acc(i):
        a = j["accessors"][i]
        v = j["bufferViews"][a["bufferView"]]
        k = {"SCALAR": 1, "VEC3": 3, "VEC4": 4}[a["type"]]
        return np.frombuffer(b, np.float32, a["count"] * k, o + v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, k)

    nodes = j["nodes"]
    parent = {c: i for i, x in enumerate(nodes) for c in x.get("children", [])}
    index = {x["name"]: i for i, x in enumerate(nodes)}

    def world(name, rot, pos):
        chain, i = [], index[name]
        while i is not None:
            chain.append(i)
            i = parent.get(i)
        q, p = np.array([[0, 0, 0, 1.0]]), np.zeros((1, 3))
        for i in reversed(chain):
            p = p + qrot(q, pos(i))
            q = qmul(q, rot(i))
        return q, p

    rest = (lambda i: np.array([nodes[i].get("rotation", [0, 0, 0, 1])], float), lambda i: np.array([nodes[i].get("translation", [0, 0, 0])], float))
    bind = {k: world(k, *rest) for k in BONES + ["thumb_01_r", "thumb_01_l"]}
    clips = {}
    for a in j["animations"]:
        tr = {(c["target"]["node"], c["target"]["path"]): a["samplers"][c["sampler"]] for c in a["channels"]}
        end = max(acc(s["input"])[-1, 0] for s in a["samplers"])
        t = np.arange(round(end * FPS) + 1) / FPS

        def track(i, path, base):
            s = tr.get((i, path))
            if s is None:
                return base(i)
            x, y = acc(s["input"])[:, 0], acc(s["output"]).astype(float)
            if path == "rotation":
                y = y * np.cumprod(np.concatenate([[1], np.where((y[1:] * y[:-1]).sum(1) < 0, -1, 1)]))[:, None]
            y = np.stack([np.interp(t, x, y[:, k]) for k in range(y.shape[1])], 1)
            return y / np.linalg.norm(y, axis=1, keepdims=True) if path == "rotation" else y

        rot, pos = (lambda i: track(i, "rotation", rest[0])), (lambda i: track(i, "translation", rest[1]))
        g = {k: world(k, rot, pos) for k in BONES}
        q = np.stack([np.broadcast_to(qmul(g[k][0], conj(bind[k][0])), (len(t), 4)) for k in BONES], 1)
        q = np.concatenate([swap(q[..., :3]), q[..., 3:]], -1)
        root = np.broadcast_to(world("root", rot, pos)[1], (len(t), 3))
        clips[a["name"]] = (q.astype(np.float32), swap(np.broadcast_to(g["pelvis"][1], (len(t), 3))).astype(np.float32), swap(root).astype(np.float32))
    return {k: swap(v[1][0]) for k, v in bind.items()}, clips


if __name__ == "__main__":
    out = {}
    for f in ("UAL1_Standard_RM.glb", "UAL2_Standard_RM.glb"):
        bind, clips = load(Path(sys.argv[1]) / f)
        for k, (q, p, r) in clips.items():
            if k in KEEP:
                out[k + ".q"], out[k + ".p"], out[k + ".r"] = q, p, r
    dst = Path(__file__).resolve().parents[1] / "art/motion/library.npz"
    dst.parent.mkdir(parents=True, exist_ok=True)
    np.savez_compressed(dst, bones=np.array(BONES), bind=np.stack([bind[k] for k in BONES]).astype(np.float32),
                        thumb=np.stack([bind["thumb_01_l"], bind["thumb_01_r"]]).astype(np.float32), **out)
    missing = [k for k in KEEP if k + ".q" not in out]
    print(f"{dst.name}: {len(out) // 3} clips, {dst.stat().st_size // 1024} KB", "missing: " + ", ".join(missing) if missing else "")
