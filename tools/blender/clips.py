"""Every animation in the game, as functions of time. See character.py for the units.

Two kinds of source, freely blended:
  lib()  frames of the CC0 motion library in art/motion, retimed, with edits layered on top
  seq()  hand-keyed poses, for moves the library lacks
A clip is (seconds, sample, extra). extra may hold loop, travel (metres per cycle in the library), and the marks the game reads:
hit (the blow lands), swing (blade is cutting, start and end) and end (the next attack may begin; the rest is recovery).
"""
import math
from pathlib import Path
import numpy as np


FPS = 30


class Library:
    def __init__(self, path):
        z = np.load(path)
        self.names = [str(b) for b in z["bones"]]
        self.at = {b: i for i, b in enumerate(self.names)}
        self.bind = {b: v.astype(float) for b, v in zip(self.names, z["bind"])}
        self.clips = {k[:-2]: (z[k].astype(float), z[k[:-2] + ".p"].astype(float), z[k[:-2] + ".r"].astype(float)) for k in z.files if k.endswith(".q")}
        self.leg = sum(np.linalg.norm(self.bind[a] - self.bind[b]) for a, b in (("thigh_l", "calf_l"), ("calf_l", "foot_l")))
        self.thumb = {}
        for s, v in zip("lr", z["thumb"]):
            f = self.bind["hand_" + s] - self.bind["lowerarm_" + s]
            f /= np.linalg.norm(f)
            u = v - self.bind["hand_" + s]
            u -= f * u.dot(f)
            self.thumb[s] = tuple(u / np.linalg.norm(u))

    def frame(self, clip, f, mirror=False, travel=False, yaw=0.0):
        q, p, r = self.clips[clip]
        f = max(0.0, min(len(q) - 1, f))
        i, k = int(f), f - int(f)
        j = min(i + 1, len(q) - 1)
        b = np.where((q[i] * q[j]).sum(1, keepdims=True) < 0, -q[j], q[j])
        g = q[i] * (1 - k) + b * k
        g /= np.linalg.norm(g, axis=1, keepdims=True)
        pel = p[i] * (1 - k) + p[j] * k
        if not travel:
            pel = pel - (r[i] * (1 - k) + r[j] * k)
        rot = lambda b, v: self._rot(g[self.at[b]], v)
        ank, knee = {}, {}
        for s in "lr":
            th = pel + rot("pelvis", self.bind["thigh_" + s] - self.bind["pelvis"])
            kn = th + rot("thigh_" + s, self.bind["calf_" + s] - self.bind["thigh_" + s])
            an = kn + rot("calf_" + s, self.bind["foot_" + s] - self.bind["calf_" + s])
            ank[s] = (an - self.bind["foot_" + s]) / self.leg
            knee[s] = rot("thigh_" + s, np.array((0, -1.0, 0))) + rot("calf_" + s, np.array((0, -1.0, 0)))
        out = {"q": {b: g[k] for b, k in self.at.items()}, "hip": (pel - self.bind["pelvis"]) / self.leg, "ank": ank, "knee": knee}
        if mirror:
            fl, sw = np.array((1, -1, -1, 1.0)), lambda b: b[:-1] + ("r" if b[-1] == "l" else "l") if b[-2] == "_" else b
            m = np.array((-1, 1, 1.0))
            out = {"q": {sw(b): v * fl for b, v in out["q"].items()}, "hip": out["hip"] * m, "ank": {"lr"[s == "l"]: v * m for s, v in ank.items()}, "knee": {"lr"[s == "l"]: v * m for s, v in knee.items()}}
        if yaw:
            a = math.radians(yaw)
            z = np.array((0, 0, math.sin(a / 2), math.cos(a / 2)))
            turn = lambda v: self._rot(z, np.asarray(v))
            out = {"q": {b: self._mul(z, v) for b, v in out["q"].items()}, "hip": turn(out["hip"]), "ank": {s: turn(v) for s, v in out["ank"].items()}, "knee": {s: turn(v) for s, v in out["knee"].items()}}
        return out

    @staticmethod
    def _rot(q, v):
        t = 2 * np.cross(q[:3], v)
        return v + q[3] * t + np.cross(q[:3], t)

    @staticmethod
    def _mul(a, b):
        return np.concatenate([a[3] * b[:3] + b[3] * a[:3] + np.cross(a[:3], b[:3]), [a[3] * b[3] - a[:3].dot(b[:3])]])

    def travel(self, clip):
        r = self.clips[clip][2]
        return float(np.linalg.norm((r[-1] - r[0])[:2])) / self.leg


LIB = Library(Path(__file__).resolve().parents[2] / "art/motion/library.npz")

# ---------------------------------------------------------------- humanoid poses
BASE = dict(hip=(0, 0, -0.03), hr=(0, 0, 0), sp=(0, 0, 0), hd=(0, 0, 0), rh=(-0.42, 0.18, -0.85), lh=(0.42, 0.18, -0.85), rw=(0, 1, 0.1), lw=(0, 1, 0.1),
            grip=0, gripo=-0.38, elb=(0.45, -0.55, -0.7), rf=(0, 0, 0), lf=(0, 0, 0), rfp=0, lfp=0, legs=0, limp=0)


def P(base=BASE, **k):
    return {**base, **k}


ONE = P(hip=(0, 0, -0.06), hr=(-14, 5, 0), sp=(-8, 8, 0), hd=(18, -8, 0), rh=(-0.52, 0.42, -0.55), rw=(0.25, 0.75, 0.6), lh=(0.44, 0.38, -0.5), lw=(-0.25, 0.8, 0.45),
        rf=(-0.04, -0.14, 0), lf=(0.04, 0.16, 0))
TWO = P(ONE, rh=(-0.16, 0.5, -0.46), rw=(-0.3, 0.4, 0.86), grip=1)
BOW = P(ONE, hr=(-24, 3, 0), hd=(26, -4, 0), lh=(0.42, 0.55, -0.5), lw=(-0.3, 0.2, 0.93), rh=(-0.4, 0.32, -0.6), rw=(0, 1, 0))
STANCE = {"one": ONE, "two": TWO, "bow": BOW}
LIMP = dict(legs=1, limp=0.06)

EASE = {"lin": lambda x: x, "out": lambda x: 1 - (1 - x) ** 2.4, "in": lambda x: x ** 2.6, "io": lambda x: x * x * (3 - 2 * x)}


def mix(a, b, t):
    if isinstance(a, tuple):
        return tuple(x + (y - x) * t for x, y in zip(a, b))
    return a + (b - a) * t


def seq(base, *keys, loop_end=None):
    """keys: (time, ease, {changes}); each pose is base + its own changes only."""
    ks = [(0.0, "lin", base)] + [(t, e, {**base, **d}) for t, e, d in keys]

    def sample(t):
        for (t0, _, a), (t1, e, b) in zip(ks, ks[1:]):
            if t <= t1 + 1e-9:
                x = EASE[e]((t - t0) / max(1e-6, t1 - t0))
                return {k: mix(a[k], b[k], x) for k in a}
        return ks[-1][2]
    return sample


def track(keys):
    """keys: (seconds, value[, ease into it]) for one channel; holds before the first and after the last."""
    def at(t):
        if t <= keys[0][0]:
            return keys[0][1]
        for a, b in zip(keys, keys[1:]):
            if t <= b[0]:
                return mix(a[1], b[1], EASE[b[2] if len(b) > 2 else "io"]((t - a[0]) / max(1e-6, b[0] - a[0])))
        return keys[-1][1]
    return at


def warp(keys):
    """Monotone cubic through (seconds, source frame), so retiming never jerks."""
    x, y = np.array([k[0] for k in keys], float), np.array([k[1] for k in keys], float)
    d = np.diff(y) / np.diff(x)
    m = np.concatenate([[d[0]], [0 if a * b <= 0 else 2 * a * b / (a + b) for a, b in zip(d, d[1:])], [d[-1]]])

    def at(t):
        i = int(np.clip(np.searchsorted(x, t) - 1, 0, len(d) - 1))
        h = x[i + 1] - x[i]
        s = min(1, max(0, (t - x[i]) / h))
        return (1 + 2 * s) * (1 - s) ** 2 * y[i] + s * (1 - s) ** 2 * h * m[i] + s * s * (3 - 2 * s) * y[i + 1] + s * s * (s - 1) * h * m[i + 1]
    return at


def lib(clip, keys, yaw=0, mirror=False, travel=False, **ch):
    """Library frames against time. Every extra argument is an edit channel (see character.edit): a constant or a list of keys."""
    w, ch = warp(keys), {k: track(v) if isinstance(v, list) else (lambda t, v=v: v) for k, v in ch.items()}
    y = track(yaw) if isinstance(yaw, list) else lambda t: yaw

    def s(t):
        return {**LIB.frame(clip, w(t), mirror, travel, y(t)), "edit": {k: f(t) for k, f in ch.items()}}
    return s


def cross(a, b, t0, t1):
    """a until t0, b from t1, blended between."""
    return lambda t: a(t) if t <= t0 else b(t) if t >= t1 else {"mix": (a(t), b(t), EASE["io"]((t - t0) / (t1 - t0)))}


def clip(dur, s, hit=None, swing=None, end=None, **extra):
    """Times are in seconds; the game reads fractions."""
    for k, v in (("hit", hit), ("end", end)):
        if v is not None:
            extra[k] = round(v / dur, 4)
    if swing:
        extra["swing"] = [round(v / dur, 4) for v in swing]
    return dur, (lambda t: s(t * dur)), extra

def idle(g, dur=2.4, breath=1.0):
    def s(t):
        w = math.sin(2 * math.pi * t)
        return P(g, hip=(g["hip"][0], g["hip"][1], g["hip"][2] - 0.012 * breath * w), sp=(g["sp"][0], g["sp"][1] + 2.2 * w * breath, 0),
                 rh=(g["rh"][0], g["rh"][1], g["rh"][2] + 0.03 * w), lh=(g["lh"][0], g["lh"][1], g["lh"][2] + 0.03 * w))
    return dur, s, {"loop": True}


def gait(dur=0.6, stride=0.62, lift=0.42, crouch=0.08, lean=14, roll=3, yaw=9, bob=0.035, swing=0.45, g=None, reach=None, drag=0.0, width=0.0, head=0, sway=0.0):
    def s(t):
        a = 2 * math.pi * t
        c, sn = math.cos(a), math.sin(a)

        def foot(ph, k, d=0.0):
            v = -math.sin(ph)
            return (k * width, stride * (1 - d) * math.cos(ph), lift * (1 - d) * max(0, v) ** 0.9), 26 * math.cos(ph) - 50 * max(0, math.sin(ph + math.pi + 0.9)) * (1 - d)
        rf, rfp = foot(a, -1)
        lf, lfp = foot(a + math.pi, 1, drag)
        p = P(g or BASE, hip=(sway * sn, 0.02, -crouch + bob * math.cos(2 * a)), hr=(yaw * c, lean * 0.45, roll * sn), sp=(-1.9 * yaw * c, lean * 0.55, -1.4 * roll * sn),
              hd=(0.9 * yaw * c, -lean * 0.7 + head, 0), rf=rf, lf=lf, rfp=rfp, lfp=lfp)
        if reach:
            p["rh"] = tuple(v + d for v, d in zip(reach[0], (0.03 * sn, 0.05 * c, 0.05 * math.sin(a + 0.6))))
            p["lh"] = tuple(v + d for v, d in zip(reach[1], (0.03 * sn, -0.05 * c, 0.05 * math.sin(a + 2.4))))
            p["rw"], p["lw"] = (0, 1, -0.2), (0, 1, -0.2)
        elif g:
            p["rh"] = tuple(v + d for v, d in zip(g["rh"], (0.02 * sn, -0.10 * c * (swing > 0), 0.05 * math.cos(2 * a))))
            p["lh"] = tuple(v + d for v, d in zip(g["lh"], (0.02 * sn, (0.22 * c if not g["grip"] else 0), 0.04 * math.cos(2 * a))))
        else:
            bend = 0.12 + swing * 0.35
            p["rh"] = (-0.44, 0.12 - swing * c, -0.92 + bend * (1 - 0.5 * c))
            p["lh"] = (0.44, 0.12 + swing * c, -0.92 + bend * (1 + 0.5 * c))
        return p
    return dur, s, {"loop": True, "stride": 4 * stride * (1 - drag * 0.5) * 1.15}


def glide(dur=1.7):
    def s(t):
        w, w2 = math.sin(2 * math.pi * t), math.cos(2 * math.pi * t)
        return P(hip=(0.03 * w2, 0, 0.12 + 0.05 * w), hr=(4 * w2, 20, 0), sp=(-6 * w2, 10, 3 * w), hd=(0, -24, 0), rh=(-0.42, 0.62 + 0.08 * w, -0.3 + 0.1 * w2),
                 lh=(0.42, 0.62 - 0.08 * w, -0.3 - 0.1 * w2), rw=(0.1, 1, -0.3), lw=(-0.1, 1, -0.3), legs=1, limp=-0.45)
    return dur, s, {"loop": True, "stride": 3.2}


def attack(dur, hit, sample):
    return dur, sample, {"hit": hit}


def slash_a(dur=0.52, g=ONE):
    return attack(dur, 0.42, seq(g, (0.24, "out", dict(hr=(-32, 0, 0), sp=(-40, -2, -6), hd=(44, 0, 0), rh=(-0.95, -0.05, 0.12), rw=(-0.55, -0.65, 0.55), rf=(-0.06, -0.22, 0))),
                                 (0.42, "in", dict(hr=(8, 9, 0), sp=(12, 12, 0), hd=(-14, -8, 0), rh=(-0.15, 0.97, -0.12), rw=(-0.1, 1, -0.05), lf=(0.05, 0.34, 0), hip=(0, 0.1, -0.1))),
                                 (0.58, "out", dict(hr=(26, 9, 0), sp=(44, 12, 5), hd=(-40, -8, 0), rh=(0.42, 0.62, -0.3), rw=(0.95, 0.1, -0.15), lf=(0.05, 0.34, 0), hip=(0, 0.1, -0.1))),
                                 (1, "io", {})))


def slash_b(dur=0.52, g=ONE):
    return attack(dur, 0.42, seq(g, (0.24, "out", dict(hr=(24, 4, 0), sp=(46, 4, 5), hd=(-44, 0, 0), rh=(0.42, 0.45, 0.14), rw=(0.75, -0.45, 0.5))),
                                 (0.42, "in", dict(hr=(-2, 9, 0), sp=(0, 12, 0), hd=(4, -8, 0), rh=(-0.1, 0.98, -0.05), rw=(0.1, 1, 0), rf=(-0.05, 0.26, 0), lf=(0.04, -0.08, 0), hip=(0, 0.08, -0.1))),
                                 (0.58, "out", dict(hr=(-26, 7, 0), sp=(-46, 8, -4), hd=(44, -6, 0), rh=(-0.95, 0.35, -0.2), rw=(-0.95, -0.1, -0.1), rf=(-0.05, 0.26, 0), lf=(0.04, -0.08, 0), hip=(0, 0.08, -0.1))),
                                 (1, "io", {})))


def heavy_a(dur=0.8, g=TWO):
    return attack(dur, 0.46, seq(g, (0.30, "out", dict(hr=(-42, 2, 0), sp=(-50, -4, -8), hd=(56, 0, 0), rh=(-0.62, 0.15, 0.15), rw=(-0.6, -0.7, 0.45), hip=(0, -0.06, -0.08), rf=(-0.08, -0.3, 0))),
                                 (0.46, "in", dict(hr=(12, 12, 0), sp=(16, 18, 0), hd=(-20, -10, 0), rh=(-0.02, 0.78, -0.2), rw=(-0.2, 1, -0.05), hip=(0, 0.14, -0.15), lf=(0.05, 0.44, 0))),
                                 (0.64, "out", dict(hr=(38, 11, 0), sp=(54, 14, 6), hd=(-56, -8, 0), rh=(0.42, 0.5, -0.3), rw=(1, -0.15, -0.1), hip=(0, 0.14, -0.15), lf=(0.05, 0.44, 0))),
                                 (1, "io", {})))


def heavy_b(dur=0.8, g=TWO):
    return attack(dur, 0.46, seq(g, (0.30, "out", dict(hr=(36, 4, 0), sp=(52, 2, 6), hd=(-54, 0, 0), rh=(0.4, 0.45, 0.1), rw=(0.85, -0.5, 0.4), hip=(0, -0.05, -0.08))),
                                 (0.46, "in", dict(hr=(-8, 12, 0), sp=(-8, 18, 0), hd=(12, -10, 0), rh=(-0.05, 0.78, -0.2), rw=(0.15, 1, -0.05), hip=(0, 0.12, -0.15), rf=(-0.05, 0.4, 0), lf=(0.05, -0.12, 0))),
                                 (0.64, "out", dict(hr=(-34, 10, 0), sp=(-52, 12, -5), hd=(54, -8, 0), rh=(-0.68, 0.3, -0.25), rw=(-1, -0.2, -0.1), hip=(0, 0.12, -0.15), rf=(-0.05, 0.4, 0), lf=(0.05, -0.12, 0))),
                                 (1, "io", {})))


def slam(dur=0.85, g=TWO, one=False):
    grip = {} if not one else dict(grip=0)
    return attack(dur, 0.52, seq(g, (0.36, "out", dict(hr=(-8, -8, 0), sp=(-8, -26, 0), hd=(12, 18, 0), rh=(-0.08, 0.2, 0.74), rw=(0.05, -0.75, 0.65), lh=(0.3, 0.3, 0.6), hip=(0, -0.1, 0.0), **grip)),
                                 (0.52, "in", dict(hr=(4, 24, 0), sp=(2, 40, 0), hd=(-4, -28, 0), rh=(-0.05, 0.72, -0.62), rw=(0.03, 1, -0.45), lh=(0.35, 0.5, -0.6), hip=(0, 0.2, -0.26), lf=(0.05, 0.52, 0),
                                                   rf=(-0.05, -0.32, 0.03), rfp=-35, **grip)),
                                 (0.70, "out", dict(hr=(4, 25, 0), sp=(2, 42, 0), hd=(-4, -30, 0), rh=(-0.05, 0.70, -0.65), rw=(0.03, 1, -0.5), lh=(0.35, 0.5, -0.6), hip=(0, 0.2, -0.29), lf=(0.05, 0.52, 0),
                                                    rf=(-0.05, -0.32, 0.03), rfp=-35, **grip)),
                                 (1, "io", {})))


def thrust(dur=0.52, g=TWO):
    k = dict(gripo=0.42)
    return attack(dur, 0.42, seq(g, (0.26, "out", dict(hr=(-38, 2, 0), sp=(-34, 0, 0), hd=(56, 0, 0), rh=(-0.42, -0.1, -0.3), rw=(0.3, 1, 0.05), hip=(0, -0.1, -0.08), **k)),
                                 (0.42, "in", dict(hr=(10, 14, 0), sp=(22, 14, 0), hd=(-22, -10, 0), rh=(-0.12, 0.78, -0.12), rw=(0, 1, 0), hip=(0, 0.2, -0.18), lf=(0.05, 0.55, 0), rf=(-0.05, -0.3, 0.02), rfp=-30, **k)),
                                 (0.58, "lin", dict(hr=(10, 15, 0), sp=(24, 14, 0), hd=(-24, -10, 0), rh=(-0.12, 0.80, -0.12), rw=(0, 1, 0), hip=(0, 0.2, -0.19), lf=(0.05, 0.55, 0), rf=(-0.05, -0.3, 0.02), rfp=-30, **k)),
                                 (1, "io", {})))


def jab(side, dur=0.34, hook=0.0):
    r = side == "r"
    h, w, sg = ("rh", "rw", -1) if r else ("lh", "lw", 1)
    y = -1 if r else 1
    return attack(dur, 0.40, seq(ONE, (0.18, "out", {"hr": (y * 18, 4, 0), "sp": (y * 26, 6, 0), "hd": (-y * 34, 0, 0), h: (sg * (0.6 + hook * 0.4), 0.02, -0.15), w: (-sg * 0.1 + sg * hook, 1 - hook * 0.4, 0.15)}),
                                      (0.40, "in", {"hr": (-y * 14, 10, 0), "sp": (-y * 26, 12, 0), "hd": (y * 34, -8, 0), h: (sg * 0.04, 1.0, -0.05), w: (0, 1, 0), "hip": (0, 0.14, -0.11),
                                                    ("rf" if r else "lf"): (0, 0.24, 0), ("lf" if r else "rf"): (0, -0.1, 0)}),
                                      (0.58, "out", {"hr": (-y * 18, 10, 0), "sp": (-y * (28 + hook * 14), 12, 0), "hd": (y * 36, -8, 0), h: (-sg * hook * 0.4 + sg * 0.05, 0.9 - hook * 0.25, -0.12), w: (-sg * hook, 1, -0.1),
                                                     "hip": (0, 0.14, -0.11), ("rf" if r else "lf"): (0, 0.24, 0), ("lf" if r else "rf"): (0, -0.1, 0)}),
                                      (1, "io", {})))


def kick(dur=0.5):
    return attack(dur, 0.45, seq(ONE, (0.26, "out", dict(hr=(-10, -4, 0), sp=(0, 14, 0), rf=(0, 0.25, 0.62), rfp=-20, rh=(-0.5, 0.3, -0.3), lh=(0.4, 0.5, -0.2), hip=(0, 0.02, -0.05))),
                                      (0.45, "in", dict(hr=(28, -22, 0), sp=(-18, 4, 0), hd=(-8, 12, 0), rf=(0.02, 0.98, 0.78), rfp=50, rh=(-0.7, -0.1, -0.4), lh=(0.35, 0.6, -0.2), hip=(0, 0.14, 0.0), lfp=-20)),
                                      (0.60, "lin", dict(hr=(30, -22, 0), sp=(-20, 4, 0), hd=(-8, 12, 0), rf=(0.02, 0.96, 0.76), rfp=50, rh=(-0.7, -0.1, -0.4), lh=(0.35, 0.6, -0.2), hip=(0, 0.14, 0.0), lfp=-20)),
                                      (1, "io", {})))


def shoot(dur=0.55):
    aim = dict(hr=(-52, 0, 0), sp=(-24, 0, 0), hd=(74, 0, 0), lh=(1.3, 0.34, 0.0), lw=(0, 0, 1), rf=(-0.02, -0.24, 0), lf=(0.03, 0.24, 0), elb=(0.6, -0.4, 0.1))
    return attack(dur, 0.5, seq(BOW, (0.16, "out", dict(aim, rh=(0.85, 0.32, 0.0))), (0.46, "io", dict(aim, rh=(-0.28, 0.2, 0.06))), (0.52, "in", dict(aim, rh=(-0.62, 0.02, 0.1), sp=(-28, -4, 0))),
                                     (0.68, "out", dict(aim, rh=(-0.7, 0.0, 0.05), sp=(-28, -2, 0))), (1, "io", {})))


def xbow(dur=0.42):
    a = dict(hr=(-10, 4, 0), sp=(-4, 8, 0), hd=(12, -6, 0), gripo=0.4)
    return attack(dur, 0.2, seq(TWO, (0.18, "out", dict(a, rh=(-0.16, 0.42, -0.14), rw=(0.05, 1, 0.02))), (0.34, "out", dict(a, rh=(-0.18, 0.22, -0.06), rw=(0.03, 1, 0.3), sp=(-6, -8, 0), hip=(0, -0.06, -0.08))),
                                     (0.7, "io", dict(a, rh=(-0.16, 0.42, -0.2), rw=(0.05, 1, -0.02))), (1, "io", {})))


def cast_a(dur=0.46):
    return attack(dur, 0.45, seq(ONE, (0.24, "out", dict(hr=(-24, 0, 0), sp=(-28, -6, 0), hd=(46, 0, 0), rh=(-0.7, 0.0, -0.05), rw=(-0.1, 0.4, 0.9), lh=(0.4, 0.6, -0.2))),
                                      (0.45, "in", dict(hr=(10, 9, 0), sp=(16, 12, 0), hd=(-18, -8, 0), rh=(-0.2, 0.92, 0.06), rw=(0, 0.9, 0.42), lh=(0.55, -0.15, -0.45), lf=(0.04, 0.3, 0), hip=(0, 0.1, -0.1))),
                                      (0.62, "out", dict(hr=(12, 9, 0), sp=(18, 12, 0), hd=(-20, -8, 0), rh=(-0.2, 0.92, 0.0), rw=(0, 0.95, 0.35), lh=(0.55, -0.15, -0.45), lf=(0.04, 0.3, 0), hip=(0, 0.1, -0.1))),
                                      (1, "io", {})))


def cast_b(dur=0.72):
    return attack(dur, 0.56, seq(ONE, (0.38, "out", dict(hr=(0, -6, 0), sp=(0, -20, 0), hd=(0, -8, 0), rh=(-0.4, 0.25, 0.86), rw=(-0.1, 0.1, 1), lh=(0.42, 0.3, 0.86), hip=(0, 0, 0.0))),
                                      (0.56, "in", dict(hr=(0, 14, 0), sp=(0, 26, 0), hd=(0, -20, 0), rh=(-0.26, 0.82, -0.25), rw=(0, 0.45, 0.9), lh=(0.3, 0.82, -0.2), hip=(0, 0.06, -0.18))),
                                      (0.72, "out", dict(hr=(0, 14, 0), sp=(0, 26, 0), hd=(0, -20, 0), rh=(-0.26, 0.82, -0.28), rw=(0, 0.45, 0.9), lh=(0.3, 0.82, -0.23), hip=(0, 0.06, -0.2))),
                                      (1, "io", {})))


def throw(dur=0.42):
    return attack(dur, 0.48, seq(ONE, (0.28, "out", dict(hr=(-32, -2, 0), sp=(-38, -10, 0), hd=(62, 0, 0), rh=(-0.72, -0.15, 0.45), rw=(-0.2, -0.6, 0.8), lh=(0.35, 0.7, -0.1))),
                                      (0.48, "in", dict(hr=(16, 10, 0), sp=(28, 18, 0), hd=(-30, -10, 0), rh=(-0.05, 0.96, 0.1), rw=(0, 1, 0.1), lh=(0.6, -0.1, -0.4), lf=(0.04, 0.32, 0), hip=(0, 0.12, -0.1))),
                                      (0.64, "out", dict(hr=(22, 12, 0), sp=(38, 22, 0), hd=(-40, -12, 0), rh=(0.25, 0.65, -0.5), rw=(0.4, 0.7, -0.6), lh=(0.6, -0.1, -0.4), lf=(0.04, 0.32, 0), hip=(0, 0.12, -0.1))),
                                      (1, "io", {})))


def spin(dur=0.4):
    def s(t):
        a = 2 * math.pi * t
        return P(TWO, hip=(0, 0, -0.17), hr=(0, 9, 0), sp=(-26, 12, 0), hd=(20, -12, 0), rh=(-0.62, 0.55, -0.12), rw=(-1, 0.35, 0.02), gripo=-0.34,
                 rf=(-0.12, -0.12, 0.05 * max(0, math.sin(a))), lf=(0.12, 0.12, 0.05 * max(0, -math.sin(a))))
    return dur, s, {"loop": True}


def dodge(dur=0.46):
    t = dict(legs=1, grip=0, rh=(-0.3, 0.55, -0.35), lh=(0.3, 0.55, -0.35), rw=(0.2, 0.6, 0.8))
    return dur, seq(ONE, (0.14, "out", dict(hr=(0, 48, 0), sp=(0, 34, 0), hip=(0, 0.1, -0.3), rf=(0, 0.2, 0), lf=(0, -0.3, 0.1), grip=0)),
                    (0.36, "lin", dict(t, hr=(0, 165, 0), sp=(0, 62, 0), hd=(0, 30, 0), hip=(0, 0.1, -0.55), limp=0.75)),
                    (0.62, "lin", dict(t, hr=(0, 285, 0), sp=(0, 60, 0), hd=(0, 20, 0), hip=(0, 0, -0.55), limp=0.75)),
                    (0.82, "lin", dict(hr=(0, 366, 0), sp=(0, 30, 0), hd=(0, -10, 0), hip=(0, 0, -0.32), rf=(0, -0.2, 0), lf=(0, 0.3, 0), legs=0.15)),
                    (1, "out", dict(hr=(-14, 365, 0)))), {}


def leap(dur=0.75):
    air = dict(hr=(-6, 14, 0), sp=(-6, -14, 0), hd=(8, 12, 0), rh=(-0.08, 0.2, 0.74), rw=(0.05, -0.75, 0.65), hip=(0, 0, 0.0), rf=(-0.05, -0.3, 0.45), lf=(0.05, 0.25, 0.5), rfp=-40, lfp=-10)
    land = dict(hr=(4, 24, 0), sp=(2, 42, 0), hd=(-4, -28, 0), rh=(-0.05, 0.72, -0.64), rw=(0.03, 1, -0.45), hip=(0, 0.1, -0.36), lf=(0.05, 0.45, 0), rf=(-0.05, -0.4, 0.03), rfp=-35)
    return attack(dur, 0.72, seq(TWO, (0.12, "out", dict(hip=(0, 0, -0.3), sp=(0, 30, 0), rh=(-0.3, 0.1, -0.5))), (0.32, "out", air), (0.58, "lin", air), (0.72, "in", land), (0.84, "lin", land), (1, "io", {})))


def roar(dur=0.75):
    up = dict(hr=(0, -4, 0), sp=(0, -26, 0), hd=(0, -24, 0), rh=(-0.95, 0.2, 0.1), rw=(-0.6, 0.2, 0.8), lh=(0.95, 0.2, 0.1), lw=(0.6, 0.2, 0.8), hip=(0, 0, -0.1), rf=(-0.14, -0.06, 0), lf=(0.14, 0.06, 0), grip=0)
    return attack(dur, 0.42, seq(ONE, (0.26, "out", dict(sp=(0, 34, 0), hd=(0, 10, 0), rh=(-0.35, 0.55, -0.4), lh=(0.35, 0.55, -0.4), hip=(0, 0, -0.2))), (0.42, "in", up), (0.74, "lin", {**up, "sp": (0, -29, 0)}), (1, "io", {})))


def dash(dur=0.3):
    k = dict(hr=(-14, 30, 0), sp=(-10, 18, 0), hd=(22, -34, 0), rh=(-0.6, -0.35, -0.5), rw=(-0.2, -0.8, 0.3), lh=(0.12, 0.62, -0.25), hip=(0, 0.1, -0.2), rf=(0, -0.62, 0.3), rfp=-60, lf=(0, 0.42, 0.12), grip=0)
    return dur, seq(P(ONE, **k), (0.5, "io", {"rf": (0, 0.42, 0.12), "lf": (0, -0.62, 0.3), "lfp": -60, "rfp": 0}), (1, "io", {})), {"loop": True}


def channel(dur=1.0):
    def s(t):
        w = math.sin(2 * math.pi * t)
        return P(ONE, hr=(0, 6, 0), sp=(0, 6, 0), hd=(0, -6, 0), hip=(0, 0.03, -0.13), rh=(-0.2, 0.86, 0.03 * w), rw=(0, 0.75, 0.6), lh=(0.24, 0.84, -0.03 * w), rf=(-0.03, -0.3, 0), lf=(0.03, 0.3, 0))
    return dur, s, {"loop": True}


def meditate(dur=1.6):
    def s(t):
        w = math.sin(2 * math.pi * t)
        return P(BASE, hip=(0, 0, 0.06 + 0.03 * w), sp=(0, 4, 0), hd=(0, 8, 0), rh=(-0.05, 0.42, -0.35), lh=(0.05, 0.42, -0.35), rw=(0, 0.3, 1), lw=(0, 0.3, 1), elb=(1, -0.1, -0.5), rf=(0.35, 0.12, 0.5), lf=(-0.35, 0.2, 0.5), rfp=-40, lfp=-40)
    return dur, s, {"loop": True}


def death(dur=1.15, g=ONE, side=0.0, thick=0.0):
    lie = dict(LIMP, grip=0, hr=(12 + side * 30, -86, side * 20), sp=(8, -4, 6), hd=(20, 4, 10), hip=(0.05, -0.55, -0.93 + thick), rh=(-0.98, 0.0, -0.25), lh=(0.9, 0.05, 0.25), rw=(-0.8, 0.5, 0), limp=0.0)
    return dur, seq(g, (0.16, "out", dict(hr=(-10, -14, 0), sp=(-16, -26, 0), hd=(8, -22, 0), hip=(0, -0.12, -0.12), rh=(-0.8, 0.4, -0.1), lh=(0.8, 0.4, -0.1), rf=(0, -0.3, 0), grip=0)),
                    (0.42, "io", dict(hr=(0, -26, 0), sp=(-6, -8, 0), hd=(0, 20, 0), hip=(0, -0.3, -0.48), rh=(-0.75, 0.1, -0.6), lh=(0.75, 0.1, -0.6), rf=(-0.1, -0.05, 0), lf=(0.1, 0.1, 0), grip=0)),
                    (0.72, "in", lie), (0.80, "out", {**lie, "hip": (0.05, -0.55, -0.89 + thick), "hr": (14 + side * 30, -80, side * 20)}), (0.9, "in", lie), (1, "lin", lie)), {}


# Enemies only
def swipe(dur=0.85):  # two-clawed overhead rake
    return attack(dur, 0.5, seq(BASE, (0.34, "out", dict(hr=(-14, -6, 0), sp=(-16, -22, 0), hd=(20, 0, 0), rh=(-0.5, 0.25, 0.7), lh=(0.55, 0.4, 0.35), hip=(0, -0.08, -0.04), rw=(0, 0.5, 1), lw=(0, 0.5, 1))),
                                      (0.5, "in", dict(hr=(12, 18, 0), sp=(16, 30, 0), hd=(-14, -20, 0), rh=(-0.05, 0.85, -0.4), lh=(0.3, 0.75, -0.55), hip=(0, 0.2, -0.16), rf=(-0.02, 0.42, 0))),
                                      (0.66, "out", dict(hr=(16, 18, 0), sp=(22, 34, 0), hd=(-14, -20, 0), rh=(0.2, 0.6, -0.75), lh=(0.35, 0.6, -0.75), hip=(0, 0.2, -0.17), rf=(-0.02, 0.42, 0))), (1, "io", {})))


def pound(dur=1.25):  # both fists overhead into the ground
    d = dict(hr=(0, 30, 0), sp=(0, 44, 0), hd=(0, -34, 0), rh=(-0.16, 0.78, -0.62), lh=(0.16, 0.78, -0.62), hip=(0, 0.18, -0.3), lf=(0.06, 0.4, 0), rf=(-0.06, -0.22, 0))
    return attack(dur, 0.58, seq(BASE, (0.42, "out", dict(hr=(0, -10, 0), sp=(0, -32, 0), hd=(0, 10, 0), rh=(-0.2, 0.05, 0.95), lh=(0.2, 0.05, 0.95), hip=(0, -0.1, 0.0))), (0.5, "lin", dict(hr=(0, -11, 0), sp=(0, -34, 0), hd=(0, 10, 0),
                                       rh=(-0.2, 0.0, 0.96), lh=(0.2, 0.0, 0.96), hip=(0, -0.1, 0.0))), (0.58, "in", d), (0.76, "lin", d), (1, "io", {})))


def hex_(dur=1.05):
    return attack(dur, 0.6, seq(BASE, (0.44, "out", dict(sp=(0, -20, 0), hd=(0, -10, 0), rh=(-0.5, 0.3, 0.8), lh=(0.5, 0.3, 0.8), rw=(0, 0.2, 1), lw=(0, 0.2, 1))),
                                     (0.6, "in", dict(sp=(0, 24, 0), hr=(0, 10, 0), hd=(0, -16, 0), rh=(-0.2, 0.92, -0.05), lh=(0.2, 0.92, -0.05), hip=(0, 0.05, -0.12))), (0.76, "lin", dict(sp=(0, 24, 0), hr=(0, 10, 0), hd=(0, -16, 0),
                                       rh=(-0.2, 0.92, -0.08), lh=(0.2, 0.92, -0.08), hip=(0, 0.05, -0.12))), (1, "io", {})))


ARMED = P(BASE, rh=(-0.5, 0.35, -0.6), rw=(0.2, 0.5, 0.85), lh=(0.42, 0.3, -0.72))
HEAVY = P(BASE, hip=(0, 0, -0.08), rh=(-0.52, 0.3, -0.62), rw=(-0.1, 0.35, 0.9), lh=(0.52, 0.3, -0.72), rf=(-0.06, 0, 0), lf=(0.06, 0, 0))
REACH = ((-0.3, 0.75, -0.28), (0.36, 0.66, -0.45))
CLAWS = ((-0.6, 0.6, -0.55), (0.6, 0.6, -0.55))


def march(dur=0.95, stride=0.36, armed=True, heavy=False, **k):
    return gait(**{**dict(dur=dur, stride=stride, lift=0.2, crouch=0.05, lean=8, roll=3, yaw=7, bob=-0.02, swing=0.3, g=HEAVY if heavy else (ARMED if armed else None)), **k})


def shamble(dur=1.35):
    return gait(dur=dur, stride=0.2, lift=0.12, crouch=0.09, lean=20, roll=8, yaw=10, bob=-0.02, reach=REACH, drag=0.35, head=6, sway=0.03)


def prowl(dur=0.56):
    return gait(dur=dur, stride=0.55, lift=0.35, crouch=0.24, lean=46, roll=4, yaw=12, bob=0.05, reach=CLAWS, head=-4, width=0.06)


def waddle(dur=1.0):
    return gait(dur=dur, stride=0.24, lift=0.16, crouch=0.04, lean=-4, roll=11, yaw=10, bob=-0.02, swing=0.2, width=0.05, sway=0.07)


def stomp(dur=1.25, swing=0.32):
    return gait(dur=dur, stride=0.4, lift=0.26, crouch=0.1, lean=20, roll=6, yaw=13, bob=-0.035, swing=swing, width=0.04, sway=0.04)


def boss_idle(dur=2.6, g="heavy"):
    return idle(HEAVY if g == "heavy" else BASE, dur, 1.6)


HERO = {
    "idle_one": (idle, dict(g=ONE)), "idle_two": (idle, dict(g=TWO)), "idle_bow": (idle, dict(g=BOW)),
    "run_one": (gait, dict(g=ONE)), "run_two": (gait, dict(g=TWO)), "run_bow": (gait, dict(g=BOW)),
    "slash_a": (slash_a, {}), "slash_b": (slash_b, {}), "heavy_a": (heavy_a, {}), "heavy_b": (heavy_b, {}), "slam": (slam, {}), "thrust": (thrust, {}),
    "stab_a": (jab, dict(side="r")), "stab_b": (jab, dict(side="l")), "hook_a": (jab, dict(side="r", hook=0.6)), "hook_b": (jab, dict(side="l", hook=0.6)),
    "kick": (kick, {}), "shoot": (shoot, {}), "xbow": (xbow, {}), "cast_a": (cast_a, {}), "cast_b": (cast_b, {}), "throw": (throw, {}), "spin": (spin, {}), "dodge": (dodge, {}),
    "leap": (leap, {}), "roar": (roar, {}), "dash": (dash, {}), "channel": (channel, {}), "meditate": (meditate, {}), "death": (death, {}),
}

# ---------------------------------------------------------------- warrior
# Left foot leads. The feet stay planted through a chain of swings, so the hips turn and shift over them without sliding;
# only the lead foot lifts, and stamps down as the blade comes through.
FEET = dict(lf=(0.03, 0.27, 0), rf=(-0.07, -0.27, 0), lfy=8, rfy=-42, lfp=0, rfp=0, plant=1.0)


def sword_idle():
    return clip(56 / 30, lib("Sword_Idle", [(0, 0), (56 / 30, 50)], look=0.8, **FEET), loop=True)


def guard(t):
    return sword_idle()[1](0)


def run(clip_="Jog_Fwd_Loop", speed=5.9, **ch):
    """speed: how fast the planted foot travels in the library clip, in metres a second. The game matches it to the ground."""
    n = len(LIB.clips[clip_][0]) - 1
    return clip(n / FPS, lib(clip_, [(0, 0), (n / FPS, n)], **ch), loop=True, travel=speed * n / FPS / LIB.leg)


def warrior_run():  # blade carried low and behind
    return run(rh=[(0, (-0.56, -0.16, -0.70)), (14 / 30, (-0.52, 0.02, -0.72)), (28 / 30, (-0.56, -0.16, -0.70))], rhk=0.85, rw=(-0.42, -0.72, -0.12), rwk=0.95, spine=(0, 5, 0))


def onward(s, load, end=1.10):
    """Follow-through runs into the wind-up of the next cut in the chain; if none comes, it settles back to guard."""
    return cross(cross(s, load, 0.43, 0.74), guard, 0.62, end - 0.06)


def stamp(t0, t1, reach=0.40, back=0.27, lift=0.15):
    """Lead foot: lifts from t0, lands at t1 further forward, and is drawn back in recovery."""
    return [(0, (0.03, back, 0)), (t0, (0.03, back, 0)), ((t0 + t1) / 2, (0.03, (back + reach) / 2, lift), "out"), (t1, (0.03, reach, 0), "in"), (0.70, (0.03, reach, 0)), (0.82, (0.03, (back + reach) / 2, 0.07)), (0.94, (0.03, back, 0))]


def slash_a():  # high right to low left
    s = lib("Sword_Attack", [(0, 4.5), (0.15, 8.4), (0.225, 9.7), (0.35, 14.7), (0.42, 15.8), (0.62, 19), (1.10, 22)], look=0.85, **{
        **FEET, "lf": stamp(0.07, 0.285), "rfy": [(0, -42), (0.23, -42), (0.37, 6), (0.62, 0), (0.95, -42)], "rfp": [(0, 0), (0.23, 0), (0.37, -42), (0.62, -36), (0.95, 0)],
        "hip": [(0, (0, -0.02, 0)), (0.2, (-0.03, -0.13, 0.04)), (0.35, (0.02, 0.15, 0.02), "in"), (0.62, (0.02, 0.09, 0.03)), (0.98, (0, 0, 0))],
        "spine": [(0.34, (0, 0, 0)), (0.42, (10, 3, 0), "out"), (0.6, (0, 0, 0))]})
    return clip(1.10, onward(s, lambda t: slash_b()[1](0)), hit=0.30, swing=(0.215, 0.375), end=0.60)


def slash_b():  # low left to right, backhand
    s = lib("Sword_Regular_B", [(0, 3.2), (0.14, 5.6), (0.22, 6.5), (0.34, 9.7), (0.42, 11), (0.62, 15), (1.10, 16)], look=0.85, **{
        **FEET, "lf": [(0, (0.03, 0.40, 0)), (0.70, (0.03, 0.40, 0)), (0.82, (0.03, 0.33, 0.07)), (0.94, (0.03, 0.27, 0))], "lfy": [(0, 24), (0.22, 24), (0.38, -8), (0.7, -8), (0.95, 8)],
        "rfy": [(0, 0), (0.2, 0), (0.38, -50), (1, -42)], "rfp": [(0, -36), (0.2, -30), (0.36, 0)],
        "hip": [(0, (0.02, 0.05, 0.08)), (0.2, (0.04, -0.04, 0.05)), (0.34, (-0.02, 0.13, 0.05), "in"), (0.62, (-0.02, 0.07, 0.07)), (0.95, (0, 0, 0))],
        "spine": [(0.34, (0, 0, 0)), (0.43, (-14, 2, 0), "out"), (0.6, (4, 0, 0))], "armR": [(0.42, (0, 0, 0)), (0.62, (8, 0, -10))]})
    return clip(1.10, onward(s, lambda t: slash_c()[1](0)), hit=0.295, swing=(0.215, 0.375), end=0.60)


def slash_c():  # low right to high left, rising
    s = lib("Sword_Regular_A", [(0, 3.4), (0.15, 4.9), (0.23, 5.7), (0.36, 8.9), (0.45, 10), (0.62, 12.5), (1.10, 13)], look=0.85, **{
        **FEET, "lf": stamp(0.08, 0.30, 0.42), "rfy": [(0, -42), (0.23, -42), (0.4, 20), (0.62, 14), (0.95, -42)], "rfp": [(0, 0), (0.23, 0), (0.4, -48), (0.62, -40), (0.95, 0)],
        "hip": [(0, (0, -0.02, 0)), (0.2, (-0.04, -0.13, 0.02)), (0.36, (0.02, 0.16, 0.1), "in"), (0.62, (0.02, 0.10, 0.1)), (0.95, (0, 0, 0))],
        "spine": [(0.36, (0, 0, 0)), (0.45, (8, -6, 0), "out"), (0.62, (-6, 0, 0))]})
    # Unwind through the front: straight back to the first cut's wind-up would turn the chest the long way round.
    raised = lib("Sword_Attack", [(0, 26), (1, 30)], look=0.85, lf=(0.03, 0.42, 0), **{k: v for k, v in FEET.items() if k != "lf"})
    return clip(1.10, cross(cross(s, lambda t: raised(max(0, t - 0.42)), 0.42, 0.66), guard, 0.62, 1.04), hit=0.31, swing=(0.22, 0.385), end=0.60)


CLASS = {
    "warrior": {"idle_one": (sword_idle, {}), "run_one": (warrior_run, {}), "slash_a": (slash_a, {}), "slash_b": (slash_b, {}), "slash_c": (slash_c, {})},
}

# ---------------------------------------------------------------- beasts
QB = dict(hip=(0, 0, -0.02), hr=(0, 0, 0), sp=(0, 0, 0), hd=(0, 0, 0), tail=(0, 0, 0), fl=(0, 0, 0), fr=(0, 0, 0), bl=(0, 0, 0), br=(0, 0, 0), legs=0)


def gallop(dur=0.46, stride=0.5, lift=0.22):
    def s(t):
        a = 2 * math.pi * t
        f = lambda ph: (0, stride * math.cos(a + ph), lift * max(0, -math.sin(a + ph)))
        return {**QB, "hip": (0, 0, -0.05 + 0.06 * math.cos(a + 0.8)), "hr": (0, 9 * math.sin(a), 0), "sp": (0, -20 * math.sin(a), 0), "hd": (0, 10 * math.sin(a) + 6, 0),
                "tail": (10 * math.sin(a), -18 + 10 * math.cos(a), 0), "fl": f(0), "fr": f(0.7), "bl": f(math.pi), "br": f(math.pi + 0.7)}
    return dur, s, {"loop": True, "stride": 4 * stride * 1.3}


def bite(dur=0.7):
    return attack(dur, 0.46, seq(QB, (0.3, "out", dict(hip=(0, -0.2, -0.16), hr=(0, -10, 0), hd=(0, -20, 0), fl=(0, 0.1, 0), fr=(0, 0.1, 0))),
                                     (0.46, "in", dict(hip=(0, 0.42, 0.05), hr=(0, -14, 0), sp=(0, 10, 0), hd=(12, 14, 0), fl=(0, 0.6, 0.35), fr=(0, 0.55, 0.3), bl=(0, -0.1, 0), br=(0, -0.05, 0))),
                                     (0.62, "out", dict(hip=(0, 0.3, -0.1), hr=(0, 6, 0), hd=(-14, 16, 8), fl=(0, 0.45, 0), fr=(0, 0.4, 0))), (1, "io", {})))


def beast_death(dur=0.9):
    lie = dict(hip=(0.1, 0, -0.58), hr=(10, 0, 84), sp=(-6, 0, 6), hd=(-10, 12, 10), tail=(10, 20, 0), legs=1)
    return dur, seq(QB, (0.25, "out", dict(hip=(0, -0.1, -0.1), hr=(0, -12, 18), hd=(0, -24, 0))), (0.62, "in", lie), (0.72, "out", {**lie, "hip": (0.1, 0, -0.54)}), (0.84, "in", lie), (1, "lin", lie)), {}


CB = dict(hip=(0, 0, 0), hr=(0, 0, 0), lg=(0,) * 12)


def scuttle(dur=0.42):
    def s(t):
        a = 2 * math.pi * t
        lg = []
        for k in range(6):
            ph = a + (math.pi if (k % 2) ^ (k > 2) else 0)
            lg += [20 * math.cos(ph), 24 * max(0, -math.sin(ph))]
        return {**CB, "hip": (0, 0, 0.03 * math.cos(2 * a)), "hr": (3 * math.sin(a), 2, 3 * math.cos(a)), "lg": tuple(lg)}
    return dur, s, {"loop": True, "stride": 3.4}


def pinch(dur=0.7):
    return attack(dur, 0.48, seq(CB, (0.32, "out", dict(hip=(0, -0.25, 0.1), hr=(0, -20, 0), lg=(0, 30) + (0, 0) * 2 + (0, 30) + (0, 0) * 2)), (0.48, "in", dict(hip=(0, 0.55, 0.12), hr=(0, 14, 0), lg=(-20, 10) + (0, 0) * 2 + (-20, 10) + (0, 0) * 2)), (1, "io", {})))


def crab_death(dur=0.8):
    lie = dict(hip=(0, 0, 0.25), hr=(20, 0, 176), lg=(0, -62) * 6)
    return dur, seq(CB, (0.2, "out", dict(hip=(0, 0, 0.6), hr=(0, 0, 40), lg=(0, 40) * 6)), (0.6, "in", lie), (1, "io", {**lie, "lg": (0, -80) * 6})), {}


def names(id_, c):
    return list({**HERO, **CLASS.get(id_[5:], {})}) if c["clips"] == "hero" else list(c["clips"])


def resolve(id_, name, c):
    if c["clips"] == "hero":
        return {**HERO, **CLASS.get(id_[5:], {})}[name]
    fn, kw = c["clips"][name]
    kw = dict(kw)
    if kw.get("g") in ("armed", "heavy", "base") and fn != "boss_idle":
        kw["g"] = {"armed": ARMED, "heavy": HEAVY, "base": BASE}[kw["g"]]
    return globals()[fn], kw
