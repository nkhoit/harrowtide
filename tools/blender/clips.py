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


# How far each part runs ahead of the beat, in seconds: a blow starts in the hips and arrives at the weapon last.
LEAD = dict(hip=0.022, hr=0.022, rfp=0.022, lfp=0.022, rfy=0.022, lfy=0.022, sp=0.004, rh=-0.010, lh=-0.010, rw=-0.026, lw=-0.026)


def keys(base, *ks, lead=1.0):
    """Hand-keyed poses in seconds, joined by smooth curves that rest only where a value turns around."""
    rest = {k: (0,) * len(v) if isinstance(v, tuple) else 0 for _, d in ks for k, v in d.items()}
    ks = [(t, {**rest, **base, **d}) for t, d in ks]
    x = np.array([t for t, _ in ks], float)
    ch = {}
    for k in {k for _, p in ks for k in p}:
        y = np.array([np.atleast_1d(p[k]) for _, p in ks], float)
        d = np.diff(y, axis=0) / np.diff(x)[:, None]
        m = np.zeros_like(y)
        for i in range(1, len(x) - 1):
            a, b = d[i - 1], d[i]
            m[i] = np.where(a * b > 0, 2 * a * b / np.where(a * b > 0, a + b, 1), 0)
        ch[k] = (y, m, isinstance(ks[0][1][k], tuple))

    def s(t):
        out = {}
        for k, (y, m, tup) in ch.items():
            u = min(x[-1], max(x[0], t + LEAD.get(k, 0) * lead))
            i = int(np.clip(np.searchsorted(x, u) - 1, 0, len(x) - 2))
            h = x[i + 1] - x[i]
            q = (u - x[i]) / h
            v = (1 + 2 * q) * (1 - q) ** 2 * y[i] + q * (1 - q) ** 2 * h * m[i] + q * q * (3 - 2 * q) * y[i + 1] + q * q * (q - 1) * h * m[i + 1]
            out[k] = tuple(v) if tup else float(v[0])
        return out
    return s


def flip(d):
    """Mirror a key left to right, but leave the feet where they stand."""
    neg = lambda v: (-v[0], v[1], v[2])
    out = {}
    for k, v in d.items():
        k2 = {"rh": "lh", "lh": "rh", "rw": "lw", "lw": "rw"}.get(k, k)
        out[k2] = (-v[0], v[1], -v[2]) if k in ("hr", "sp", "hd") else neg(v) if k in ("hip", "rh", "lh", "rw", "lw") else v
    return out


def also(s, **ch):
    """Layer edit channels on any sampler."""
    ch = {k: track(v) if isinstance(v, list) else (lambda t, v=v: v) for k, v in ch.items()}
    return lambda t: {**(p := s(t)), "edit": {**p.get("edit", {}), **{k: f(t) for k, f in ch.items()}}}


def lib(source, at, yaw=0, mirror=False, travel=False, **ch):
    """Library frames against time. Every extra argument is an edit channel (see character.edit): a constant or a list of keys."""
    w, ch = warp(at), {k: track(v) if isinstance(v, list) else (lambda t, v=v: v) for k, v in ch.items()}
    y = track(yaw) if isinstance(yaw, list) else lambda t: yaw

    def s(t):
        return {**LIB.frame(source, w(t), mirror, travel, y(t)), "edit": {k: f(t) for k, f in ch.items()}}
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


# ---------------------------------------------------------------- shared by every hero
def roll():
    return clip(0.42, lib("Roll", [(0, 2), (0.42, 28)], fist=0))


def backflip():  # springs away from danger, still facing it
    up = dict(rh=(-0.25, 0.1, 0.95), lh=(0.25, 0.1, 0.95), legs=1, toes=0)
    return clip(0.46, keys(P(ONE, toes=0), (0, dict(hip=(0, 0, -0.3), sp=(0, 34, 0), rh=(-0.4, -0.4, -0.6), lh=(0.4, -0.4, -0.6))), (0.09, dict(up, hr=(0, -40, 0), sp=(0, -30, 0), hd=(0, -20, 0), hip=(0, 0, 0.35), limp=0.1)),
                           (0.20, dict(up, hr=(0, -165, 0), sp=(0, 20, 0), hip=(0, 0, 0.62), limp=0.75)), (0.31, dict(up, hr=(0, -285, 0), sp=(0, 40, 0), hip=(0, 0, 0.35), limp=0.6, rh=(-0.4, 0.6, 0.2), lh=(0.4, 0.6, 0.2))),
                           (0.39, dict(hr=(0, -356, 0), sp=(0, 30, 0), hip=(0, 0, -0.34), legs=0.0)), (0.46, dict(hr=(-14, -355, 0), hip=(0, 0, -0.16))), lead=0))


def breathe(g, dur=2.8, **ch):
    """A fighting stance that shifts its weight slowly from foot to foot."""
    def s(t):
        a = 2 * math.pi * t / dur
        w, v = math.sin(a), math.sin(2 * a)
        add = lambda k, d: tuple(x + y for x, y in zip(g[k], d))
        return {**g, "hip": add("hip", (0.022 * w, 0.012 * w, -0.012 * v)), "hr": add("hr", (1.5 * w, 0, 1.2 * w)), "sp": add("sp", (-2.5 * w, 1.6 * v, -1.5 * w)), "hd": add("hd", (1.5 * w, -1.2 * v, 0)),
                "rh": add("rh", (0.01 * w, 0.02 * v, 0.03 * v)), "lh": add("lh", (0.01 * w, -0.02 * v, 0.03 * v))}
    return clip(dur, also(s, **ch) if ch else s, loop=True)


# ---------------------------------------------------------------- wizard: the staff does the talking
WG = P(hip=(0, 0, -0.05), hr=(-18, 3, 0), sp=(-8, 6, 0), hd=(24, -6, 0), rh=(-0.60, 0.38, -0.38), rw=(-0.20, -0.06, 0.97), lh=(0.42, 0.34, -0.48), lw=(-0.2, 0.9, 0.3), lf=(0.03, 0.17, 0), rf=(-0.06, -0.19, 0), lfy=5, rfy=-34, toes=1)


def wizard_run():
    return run(rh=(-0.50, 0.20, -0.52), rhk=0.85, rw=(-0.18, 0.62, 0.76), rwk=0.9, spine=(0, 5, 0))


def staff_thrust():  # raised behind the shoulder, then driven at the target
    s = keys(WG, (0, {}), (0.13, dict(hr=(-34, -2, 0), sp=(-32, -10, -4), hd=(62, 4, 0), rh=(-0.74, 0.02, 0.0), rw=(-0.42, 0.30, 0.86), lh=(0.36, 0.72, -0.12), hip=(-0.02, -0.09, -0.02), rfy=-46)),
             (0.25, dict(hr=(10, 9, 0), sp=(18, 14, 0), hd=(-22, -10, 0), rh=(-0.26, 0.95, 0.04), rw=(-0.45, 0.82, 0.36), lh=(0.60, -0.18, -0.38), lf=(0.03, 0.32, 0), hip=(0.01, 0.14, -0.13), rfp=-34, rfy=-12)),
             (0.33, dict(hr=(13, 9, 0), sp=(22, 13, 0), hd=(-28, -10, 0), rh=(-0.25, 0.92, -0.02), rw=(-0.53, 0.78, 0.32), lh=(0.62, -0.20, -0.36), lf=(0.03, 0.32, 0), hip=(0.01, 0.15, -0.13), rfp=-36, rfy=-10)),
             (0.46, dict(hr=(4, 7, 0), sp=(8, 9, 0), hd=(-8, -8, 0), rh=(-0.32, 0.70, -0.16), rw=(0.02, 0.72, 0.68), lh=(0.52, 0.08, -0.42), lf=(0.03, 0.30, 0), hip=(0, 0.08, -0.09), rfp=-18, rfy=-22)), (0.66, {}))
    return clip(0.66, s, hit=0.235, end=0.46)


def staff_sweep():  # across the body from the left, for every second bolt
    s = keys(WG, (0, {}), (0.14, dict(hr=(20, 0, 0), sp=(36, -6, 6), hd=(-50, 2, 0), rh=(0.10, 0.56, 0.10), rw=(0.52, -0.12, 0.85), lh=(0.50, 0.30, -0.30), hip=(0.03, -0.06, -0.03))),
             (0.25, dict(hr=(-10, 9, 0), sp=(-4, 13, 0), hd=(12, -10, 0), rh=(-0.32, 0.93, 0.04), rw=(0.22, 0.90, 0.36), lh=(0.40, 0.10, -0.40), lf=(0.03, 0.30, 0), hip=(0, 0.13, -0.13), rfp=-22)),
             (0.33, dict(hr=(-18, 9, 0), sp=(-16, 12, 0), hd=(32, -10, 0), rh=(-0.42, 0.88, -0.02), rw=(0.30, 0.88, 0.32), lh=(0.42, 0.02, -0.40), lf=(0.03, 0.30, 0), hip=(-0.01, 0.13, -0.13), rfp=-20)),
             (0.46, dict(hr=(-17, 7, 0), sp=(-12, 9, 0), hd=(28, -8, 0), rh=(-0.48, 0.66, -0.18), rw=(-0.05, 0.70, 0.70), lf=(0.03, 0.26, 0), hip=(0, 0.06, -0.09), rfp=-8)), (0.66, {}))
    return clip(0.66, s, hit=0.235, end=0.46)


# ---------------------------------------------------------------- monk: four claws strikes that never stop turning
MG = P(hip=(0, 0, -0.15), hr=(-30, 8, 0), sp=(-14, 14, 0), hd=(42, -16, 0), rh=(-0.52, 0.30, -0.28), lh=(0.16, 0.76, -0.14), elb=(0.6, -0.35, -0.7), lf=(0.06, 0.32, 0), rf=(-0.10, -0.32, 0), lfy=4, rfy=-50, toes=1)


def monk_idle():
    return breathe(MG, 2.4, fist=1)


def monk_run():  # low, arms trailing
    return run(rh=(-0.62, -0.42, -0.46), rhk=0.9, lh=(0.62, -0.42, -0.46), lhk=0.9, elb=(0.5, -0.6, 0.3), fist=1, spine=(0, 15, 0), neck=(0, -12, 0), hip=(0, 0, -0.06))


HOOK = (dict(hr=(-48, 4, 0), sp=(-32, 2, -6), hd=(74, 0, 0), rh=(-0.98, 0.06, 0.10), lh=(0.24, 0.52, -0.22), hip=(-0.03, -0.08, -0.12), rfy=-56),
        dict(hr=(-6, 12, 0), sp=(2, 16, 0), hd=(4, -14, 0), rh=(-0.40, 0.98, 0.02), lh=(0.42, 0.26, -0.28), hip=(0, 0.12, -0.20), rfp=-30, rfy=-20),
        dict(hr=(24, 12, 0), sp=(48, 18, 6), hd=(-66, -14, 0), rh=(0.46, 0.74, -0.30), lh=(0.52, 0.02, -0.34), hip=(0.03, 0.13, -0.22), rfp=-42, rfy=6))


def rakes(w, m, e, dur=0.64, blade="R"):
    s = also(keys(MG, (0, {}), (0.095, w), (0.160, m), (0.215, e), (0.33, {k: v if k != "hip" else (v[0], v[1] - 0.03, v[2] + 0.02) for k, v in e.items()}), (dur, {})), fist=1)
    return clip(dur, s, hit=0.155, swing=(0.100, 0.222), end=0.33, blade=blade)


def claw_a():
    return rakes(*HOOK)


def claw_b():
    return rakes(*({**flip(k), "rfp": 0, "rfy": -50, "lfp": k.get("rfp", 0) * 0.6} for k in HOOK), blade="L")


def claw_c():  # rising rake that lifts him onto his toes
    return rakes(dict(hr=(-44, 16, 0), sp=(-28, 28, -8), hd=(66, -30, 0), rh=(-0.72, -0.28, -0.78), lh=(0.30, 0.62, -0.10), hip=(-0.02, -0.04, -0.27), rfy=-52),
                 dict(hr=(-4, 8, 0), sp=(4, 6, 0), hd=(0, -8, 0), rh=(-0.34, 0.92, -0.30), lh=(0.46, 0.22, -0.24), hip=(0, 0.12, -0.10), rfp=-34, rfy=-20),
                 dict(hr=(24, -4, 0), sp=(38, -18, 4), hd=(-56, 10, 0), rh=(0.02, 0.72, 0.72), lh=(0.56, -0.12, -0.40), hip=(0.02, 0.15, 0.03), rfp=-58, rfy=2, lfp=-18))


def claw_d():  # both claws, crossed down through whatever is left
    return rakes(dict(hr=(-8, -6, 0), sp=(-2, -26, 0), hd=(8, 14, 0), rh=(-0.80, 0.05, 0.62), lh=(0.80, 0.05, 0.62), hip=(0, -0.10, 0.02), rfp=-20),
                 dict(hr=(-4, 14, 0), sp=(0, 16, 0), hd=(4, -16, 0), rh=(-0.36, 0.95, 0.02), lh=(0.36, 0.95, 0.10), hip=(0, 0.14, -0.18), rfp=-34),
                 dict(hr=(0, 20, 0), sp=(0, 38, 0), hd=(0, -34, 0), rh=(0.34, 0.74, -0.62), lh=(-0.34, 0.80, -0.50), hip=(0, 0.18, -0.30), rfp=-44), blade="B")


# ---------------------------------------------------------------- thief: low, quick, two blades
TG = P(hip=(0, 0, -0.20), hr=(-26, 14, 0), sp=(-10, 20, 0), hd=(34, -26, 0), rh=(-0.40, 0.46, -0.40), rw=(0.35, 0.85, 0.40), lh=(0.40, 0.50, -0.30), lw=(-0.45, 0.80, 0.40), elb=(0.6, -0.4, -0.6), lf=(0.05, 0.34, 0), rf=(-0.10, -0.34, 0), lfy=6, rfy=-48, toes=1)


def thief_idle():
    return breathe(TG, 2.2)


def thief_run():
    return run(rh=(-0.60, -0.34, -0.50), rhk=0.9, rw=(-0.55, -0.80, 0.05), rwk=0.95, lh=(0.60, -0.34, -0.50), lhk=0.9, lw=(0.55, -0.80, 0.05), lwk=0.95, elb=(0.5, -0.6, 0.2), spine=(0, 17, 0), neck=(0, -14, 0), hip=(0, 0, -0.08))


CUT = (dict(hr=(-48, 8, 0), sp=(-30, 6, -8), hd=(72, -6, 0), rh=(-0.94, 0.02, 0.24), rw=(-0.50, -0.20, 0.85), lh=(0.24, 0.50, -0.30), hip=(-0.03, -0.08, -0.16), rfy=-56),
       dict(hr=(-4, 16, 0), sp=(4, 22, 0), hd=(0, -22, 0), rh=(-0.36, 0.98, -0.04), rw=(-0.10, 1, 0.05), lh=(0.44, 0.24, -0.34), hip=(0, 0.13, -0.25), rfp=-30, rfy=-20),
       dict(hr=(26, 16, 0), sp=(48, 24, 6), hd=(-68, -20, 0), rh=(0.48, 0.66, -0.42), rw=(0.95, 0.25, -0.20), lh=(0.54, 0.0, -0.40), hip=(0.03, 0.14, -0.27), rfp=-42, rfy=6))


def knifework(w, m, e, dur=0.66, blade="R", hold=0.0):
    s = keys(TG, (0, {}), (0.100, w), (0.165, m), (0.220, e), (0.35, {k: v if k != "hip" else (v[0], v[1] - 0.03, v[2] + 0.02) for k, v in e.items()}), (dur, {}))
    return clip(dur, s, hit=0.160, swing=(0.105, 0.226), end=0.355, blade=blade)


def stab_a():
    return knifework(*CUT)


def stab_b():
    return knifework(*({**flip(k), "rfp": 0, "rfy": -48, "lfp": k.get("rfp", 0) * 0.6} for k in CUT), blade="L")


def stab_c():  # lunge, whole body behind the point
    e = dict(hr=(30, 18, 0), sp=(42, 22, 0), hd=(-64, -20, 0), rh=(-0.16, 1.0, 0.0), rw=(-0.30, 0.95, 0.05), lh=(0.62, -0.30, -0.20), lw=(0.4, -0.7, 0.4), hip=(0, 0.26, -0.33), lf=(0.05, 0.50, 0), rfp=-48, rfy=0)
    return knifework(dict(hr=(-50, 6, 0), sp=(-28, 4, 0), hd=(72, -6, 0), rh=(-0.60, -0.22, -0.22), rw=(0.25, 1, 0.05), lh=(0.30, 0.74, -0.16), hip=(-0.02, -0.12, -0.18), lf=(0.05, 0.42, 0.10), rfy=-56),
                     {**e, "hr": (6, 16, 0), "sp": (14, 18, 0), "hd": (-14, -20, 0), "rh": (-0.28, 0.86, -0.06), "hip": (0, 0.16, -0.28), "lf": (0.05, 0.48, 0.02)}, e)


def stab_d():  # both blades out from a cross
    return knifework(dict(hr=(-6, 18, 0), sp=(-4, 30, 0), hd=(8, -34, 0), rh=(0.42, 0.52, -0.06), rw=(0.92, 0.10, 0.36), lh=(-0.42, 0.44, -0.18), lw=(-0.92, 0.10, 0.36), hip=(0, -0.08, -0.26)),
                     dict(hr=(-4, 12, 0), sp=(0, 14, 0), hd=(4, -18, 0), rh=(-0.10, 0.92, -0.02), rw=(0.30, 0.95, 0.10), lh=(0.10, 0.88, -0.08), lw=(-0.30, 0.95, 0.10), hip=(0, 0.12, -0.24), rfp=-26),
                     dict(hr=(-4, 6, 0), sp=(0, -4, 0), hd=(4, -8, 0), rh=(-0.96, 0.42, 0.06), rw=(-0.90, 0.10, 0.20), lh=(0.96, 0.42, 0.06), lw=(0.90, 0.10, 0.20), hip=(0, 0.16, -0.18), rfp=-34), blade="B")


# ---------------------------------------------------------------- hunter: the bow is canted so the draw reads from above
HG = P(BOW, hip=(0, 0, -0.08), hr=(-26, 4, 0), sp=(-8, 8, 0), hd=(30, -8, 0), lh=(0.40, 0.58, -0.44), lw=(-0.42, 0.10, 0.90), rh=(-0.44, 0.30, -0.56), lf=(0.03, 0.20, 0), rf=(-0.06, -0.22, 0), lfy=2, rfy=-52, toes=1)
AIM = dict(hr=(-54, 0, 0), sp=(-26, 2, 0), hd=(78, -2, 0), lh=(1.28, 0.32, 0.02), lw=(0.0, 0.58, 0.82), elb=(0.6, -0.4, 0.1), hip=(-0.01, -0.02, -0.10), lf=(0.03, 0.26, 0), rf=(-0.06, -0.26, 0), lfy=-14, rfy=-78)


def hunter_run():
    return run(lh=(0.50, 0.42, -0.50), lhk=0.85, lw=(-0.30, 0.80, 0.50), lwk=0.9, spine=(0, 7, 0))


def bow_shot():
    s = keys(HG, (0, {}), (0.10, dict(AIM, rh=(0.86, 0.36, 0.0), hr=(-46, 2, 0), sp=(-16, 8, 0))), (0.26, dict(AIM, rh=(-0.22, 0.22, 0.10), hip=(-0.02, -0.06, -0.10))), (0.30, dict(AIM, rh=(-0.27, 0.20, 0.11), hip=(-0.02, -0.07, -0.10))),
             (0.36, dict(AIM, rh=(-0.80, -0.04, 0.12), lh=(1.32, 0.26, 0.05), lw=(0.10, 0.85, 0.52), hr=(-58, -3, 0), sp=(-34, -5, 0), hd=(90, 4, 0), hip=(-0.02, -0.09, -0.08))),
             (0.46, dict(AIM, rh=(-0.66, -0.20, -0.18), lh=(1.24, 0.34, -0.06), hr=(-52, 0, 0), sp=(-26, 2, 0), hip=(-0.01, -0.04, -0.10))), (0.60, dict(AIM, rh=(0.10, 0.34, -0.36), lh=(1.0, 0.5, -0.20), lw=(-0.1, 0.5, 0.86), hr=(-46, 3, 0), sp=(-14, 9, 0), hd=(58, -10, 0))), (0.86, {}))
    return clip(0.86, s, hit=0.315, end=0.58, draw=[round(0.085 / 0.86, 4), round(0.315 / 0.86, 4)])


# ---------------------------------------------------------------- skills
def plant(**k):
    return {**FEET, **k}


def cleave():  # Reave: the whole body goes round behind the blade
    s = lib("Sword_Heavy_Combo", [(0, 5), (0.15, 9), (0.20, 10.8), (0.315, 16), (0.42, 18.5), (0.62, 22), (0.95, 23)], look=0.8, **plant(
        lf=stamp(0.05, 0.24, 0.46), rfy=[(0, -42), (0.2, -50), (0.34, 26), (0.6, 20), (0.86, -42)], rfp=[(0, 0), (0.2, 0), (0.34, -50), (0.6, -40), (0.86, 0)], hipz=0.8,
        hip=[(0, (0, 0, 0.05)), (0.18, (-0.04, -0.14, 0.02)), (0.32, (0.03, 0.18, 0), "in"), (0.6, (0.02, 0.12, 0.02)), (0.9, (0, 0, 0))]))
    return clip(0.95, cross(s, guard, 0.56, 0.90), hit=0.26, swing=(0.185, 0.335), end=0.50)


def scoop():  # Cinderfall: backhand that tears burning stone out of the ground
    s = lib("Sword_Heavy_Combo", [(0, 27), (0.17, 31.6), (0.215, 33), (0.31, 36), (0.42, 37.2), (0.95, 38)], look=0.8, **plant(
        lf=(0.03, 0.40, 0), lfy=[(0, 24), (0.2, 26), (0.35, -14), (0.7, -8), (0.9, 8)], rfy=[(0, -10), (0.2, 0), (0.35, -58), (0.9, -42)], rfp=[(0, -20), (0.2, -34), (0.36, 0)], hipz=0.8,
        hip=[(0, (0.02, 0, 0)), (0.2, (0.05, -0.06, -0.06)), (0.33, (-0.03, 0.13, 0.08), "in"), (0.6, (-0.02, 0.08, 0.06)), (0.9, (0, 0, 0))]))
    return clip(0.95, cross(s, guard, 0.54, 0.90), hit=0.255, swing=(0.205, 0.33), end=0.50)


def chop(dur=1.15):  # Quake, Standard: overhead, buried in the ground
    s = lib("Sword_Heavy_Combo", [(0, 68), (0.20, 73.5), (0.27, 76), (0.375, 79.2), (0.44, 80), (0.75, 86), (dur, 92)], look=0.6, **plant(
        lf=stamp(0.10, 0.33, 0.50, lift=0.24), rfy=[(0, -42), (0.3, -42), (0.40, -8), (0.8, -20), (1.05, -42)], rfp=[(0, 0), (0.22, -18), (0.3, 0), (0.40, -52), (0.75, -44), (1.05, 0)],
        hip=[(0, (0, 0, 0)), (0.2, (-0.02, -0.14, 0.04)), (0.375, (0.02, 0.20, -0.16), "in"), (0.75, (0.02, 0.18, -0.14)), (1.05, (0, 0, 0))],
        spine=[(0.3, (0, 0, 0)), (0.38, (-28, 14, 0)), (0.75, (-24, 12, 0)), (1.0, (0, 0, 0))]))
    return clip(dur, cross(s, guard, 0.76, 1.08), hit=0.37, end=0.62)


def whirl():  # Ironstorm: blade straight out, feet stepping round under him
    def s(t):
        a = 2 * math.pi * t / 0.36
        st = lambda ph: 0.10 * max(0, math.sin(a + ph))
        return P(TWO, hip=(0, 0, -0.15 + 0.02 * math.cos(2 * a)), hr=(0, 6, -7), sp=(26, 10, -5), hd=(-14, -10, 0), rh=(-0.80, 0.52, -0.10), rw=(-0.96, 0.25, 0.06), lh=(0.75, 0.10, -0.05), grip=0, elb=(0.5, -0.5, -0.4),
                 rf=(-0.12, -0.10, st(0)), lf=(0.12, 0.10, st(math.pi)), turn=360 * t / 0.36, toes=1)
    return clip(0.36, s, loop=True)


def skyfall():
    f = dict(grip=1, gripo=-0.30, legs=0)
    return clip(0.97, keys(P(ONE, grip=0, gripo=-0.30), (0, dict(hip=(0, 0, -0.34), sp=(0, 36, 0), rh=(-0.6, -0.4, -0.6), rw=(-0.4, -0.8, 0), lh=(0.6, -0.3, -0.6))),
        (0.12, dict(f, hr=(-10, 6, 0), sp=(-10, -8, 0), rh=(-0.40, 0.35, 0.5), rw=(-0.2, 0.2, 1), lh=(0.3, 0.6, 0.5), hip=(0, 0, 0.06), rf=(-0.05, -0.30, 0.10), lf=(0.05, 0.10, 0.42), rfp=-55)),
        (0.36, dict(f, hr=(-14, -10, 0), sp=(-10, -30, 0), hd=(20, 26, 0), rh=(-0.10, 0.02, 0.86), rw=(-0.10, -0.92, 0.35), hip=(0, 0, 0.10), rf=(-0.05, -0.42, 0.42), lf=(0.05, 0.18, 0.62), rfp=-60, lfp=-10)),
        (0.58, dict(f, hr=(-10, 4, 0), sp=(-6, -24, 0), hd=(14, 18, 0), rh=(-0.08, 0.12, 0.86), rw=(-0.05, -0.80, 0.55), hip=(0, 0, 0.10), rf=(-0.05, -0.34, 0.36), lf=(0.05, 0.34, 0.50), rfp=-45)),
        (0.725, dict(f, hr=(6, 26, 0), sp=(4, 44, 0), hd=(-6, -34, 0), rh=(-0.05, 0.74, -0.60), rw=(0.03, 0.80, -0.75), hip=(0, 0.14, -0.40), lf=(0.05, 0.46, 0), rf=(-0.06, -0.42, 0.0), rfp=-52)),
        (0.84, dict(f, hr=(6, 24, 0), sp=(4, 42, 0), hd=(-6, -32, 0), rh=(-0.05, 0.72, -0.62), rw=(0.03, 0.80, -0.78), hip=(0, 0.13, -0.38), lf=(0.05, 0.46, 0), rf=(-0.06, -0.42, 0.0), rfp=-50)), (0.97, dict(toes=1)), lead=0.5), hit=0.725)


def bellow(g=ONE, **ch):  # gathers, bursts open, shakes with it
    up = dict(hr=(0, -5, 0), sp=(0, -30, 0), hd=(0, -26, 0), rh=(-0.96, 0.06, 0.06), rw=(-0.75, 0.0, 0.65), lh=(0.96, 0.06, 0.06), lw=(0.75, 0.0, 0.65), hip=(0, -0.02, -0.12), rf=(-0.16, -0.12, 0), lf=(0.14, 0.12, 0))
    s = keys(P(g, grip=0, toes=1), (0, {}), (0.14, dict(hr=(0, 10, 0), sp=(0, 44, 0), hd=(0, 16, 0), rh=(-0.20, 0.56, -0.42), lh=(0.20, 0.56, -0.42), rw=(0.5, 0.6, 0.5), hip=(0, 0, -0.26))), (0.255, up), (0.32, {**up, "sp": (0, -35, 0)}), (0.52, {**up, "sp": (0, -31, 0)}), (0.82, {}))

    def shake(t):
        p, k = s(t), max(0.0, min(1, (t - 0.22) / 0.04)) * max(0.0, min(1, (0.56 - t) / 0.1))
        w = math.sin(t * 130) * k
        return {**p, "sp": (p["sp"][0] + 2.2 * w, p["sp"][1], p["sp"][2] + 1.5 * w), "hd": (p["hd"][0] - 3 * w, p["hd"][1] + 2 * w, 0)}
    return clip(0.82, also(shake, **ch) if ch else shake, hit=0.24, end=0.50)


def charge():  # Rush: shoulder first
    return clip(0.34, lib("Sprint_Loop", [(0, 0), (0.34, 20)], spine=(-34, 24, 0), neck=(26, -26, 0), rh=(-0.62, -0.40, -0.45), rhk=0.9, rw=(-0.4, -0.85, 0.0), rwk=0.95, lh=(0.20, 0.52, -0.16), lhk=0.9, hip=(0, 0.04, -0.12)), loop=True)


def skim():  # Glacial Step: low, claws streaming behind
    return clip(0.34, lib("Sprint_Loop", [(0, 0), (0.34, 20)], spine=(0, 34, 0), neck=(0, -30, 0), rh=(-0.55, -0.55, -0.20), rhk=0.95, lh=(0.55, -0.55, -0.20), lhk=0.95, elb=(0.5, -0.4, 0.5), fist=1, hip=(0, 0.04, -0.20)), loop=True)


def hurl(**ch):
    s = lib("OverhandThrow", [(0, 1), (0.10, 6), (0.17, 10.5), (0.245, 15), (0.36, 18), (0.72, 38)], look=0.8, **{**dict(lf=stamp(0.04, 0.17, 0.34), rf=FEET["rf"], lfy=8, rfy=[(0, -42), (0.14, -42), (0.25, -4), (0.4, -6), (0.66, -42)], rfp=[(0, 0), (0.14, 0), (0.25, -40), (0.4, -34), (0.66, 0)], lfp=0, plant=1), **ch})
    return clip(0.72, s, hit=0.20, end=0.38)


def toss(g, off={}):  # quick side-arm throw from the hip
    e = dict(hr=(20, 10, 0), sp=(34, 14, 0), hd=(-46, -12, 0), rh=(0.18, 0.86, -0.10), rw=(0.6, 0.8, -0.1), hip=(0.02, 0.16, -0.22), lf=(0.05, 0.40, 0), rfp=-40, rfy=-4, **off)
    s = keys(g, (0, {}), (0.12, dict(hr=(-44, 4, 0), sp=(-36, -4, -6), hd=(76, 0, 0), rh=(-0.92, -0.16, 0.10), rw=(-0.6, -0.5, 0.6), hip=(-0.03, -0.10, -0.12), rfy=-56, **off)), (0.19, {**e, "hr": (-2, 9, 0), "sp": (4, 12, 0), "hd": (-2, -10, 0), "rh": (-0.40, 0.95, 0.10), "rw": (-0.1, 1, 0.2)}),
             (0.25, e), (0.38, {**e, "hip": (0.02, 0.13, -0.20)}), (0.68, {}))
    return clip(0.68, s, hit=0.195, end=0.38)


def fall():
    return clip(1.3, lib("Death01", [(0, 2), (0.25, 13), (0.75, 40), (0.95, 50), (1.3, 66)]))


def staff_call():  # Falling Star, Hail, Winter: lifted to the sky, then the butt driven into the ground
    return clip(0.78, keys(P(WG, grip=0, gripo=-0.42), (0, {}), (0.19, dict(hr=(-6, -6, 0), sp=(-6, -24, 0), hd=(8, -8, 0), rh=(-0.18, 0.30, 0.84), rw=(0.0, 0.48, 0.88), hip=(0, -0.03, 0.03), rfp=-22, lfp=-16, grip=1)),
        (0.235, dict(hr=(-6, -6, 0), sp=(-6, -26, 0), hd=(8, -8, 0), rh=(-0.18, 0.28, 0.87), rw=(0.0, 0.52, 0.86), hip=(0, -0.03, 0.04), rfp=-26, lfp=-20, grip=1)),
        (0.31, dict(hr=(4, 14, 0), sp=(4, 26, 0), hd=(-6, -18, 0), rh=(-0.14, 0.70, -0.22), rw=(0, -0.60, 0.80), hip=(0, 0.06, -0.20), lf=(0.03, 0.27, 0), rfp=-18, grip=1)),
        (0.44, dict(hr=(4, 13, 0), sp=(4, 23, 0), hd=(-6, -18, 0), rh=(-0.14, 0.70, -0.22), rw=(0, -0.56, 0.83), hip=(0, 0.05, -0.18), lf=(0.03, 0.27, 0), rfp=-14, grip=1)), (0.78, {}), lead=0), hit=0.30, end=0.44)


def staff_beam():  # Unmaking: levelled in both hands, leaning into the recoil
    def s(t):
        a = 2 * math.pi * t
        w, v = math.sin(a), math.sin(9 * a)
        return P(WG, hr=(-12, 12, 0), sp=(-6, 14, 0), hd=(16, -18, 0), hip=(0, 0.10 + 0.012 * v, -0.17), rh=(0.16, 0.74 + 0.012 * v, -0.06 + 0.02 * w), rw=(0.31, 0.87, 0.38 + 0.02 * w), grip=1, gripo=-0.55, lf=(0.04, 0.40, 0), rf=(-0.08, -0.38, 0), rfp=-24, rfy=-40)
    return clip(1.0, s, loop=True)


def palm(g=MG):  # one open-handed strike with everything behind it
    e = dict(hr=(22, 14, 0), sp=(32, 16, 0), hd=(-48, -18, 0), rh=(-0.18, 1.0, 0.02), lh=(0.66, -0.30, -0.36), hip=(0, 0.24, -0.27), lf=(0.05, 0.48, 0), rfp=-46, rfy=-4)
    return clip(0.70, also(keys(g, (0, {}), (0.12, dict(hr=(-46, 4, 0), sp=(-34, 0, 0), hd=(76, -4, 0), rh=(-0.58, -0.24, -0.28), lh=(0.24, 0.78, -0.10), hip=(-0.02, -0.12, -0.16), lf=(0.05, 0.40, 0.10))), (0.19, e), (0.30, {**e, "hip": (0, 0.23, -0.26)}), (0.70, {})), fist=1), hit=0.18, end=0.34)


def sky_strike():  # Bell: reaches up and drags it down
    d = dict(hr=(0, 22, 0), sp=(0, 40, 0), hd=(0, -34, 0), rh=(-0.20, 0.74, -0.62), lh=(0.20, 0.74, -0.62), hip=(0, 0.14, -0.34), rfp=-40)
    return clip(0.78, also(keys(MG, (0, {}), (0.18, dict(hr=(0, -8, 0), sp=(0, -26, 0), hd=(0, -14, 0), rh=(-0.24, 0.12, 0.94), lh=(0.24, 0.12, 0.94), hip=(0, -0.06, 0.06), rfp=-34, lfp=-28)), (0.28, d), (0.42, d), (0.78, {})), fist=1), hit=0.27, end=0.42)


def wheel(g, dur=0.66, wind=0.0, hit=0.16, **ch):  # one full turn with both arms flung wide
    o = dict(hr=(0, 6, 0), sp=(10, 8, 0), hd=(0, -10, 0), rh=(-0.98, 0.22, -0.02), rw=(-0.9, 0.2, 0.1), lh=(0.98, 0.10, 0.06), lw=(0.9, 0.2, 0.1), hip=(0, 0, -0.10), rfp=-22, lfp=-22, lf=(0.12, 0.10, 0.03), rf=(-0.12, -0.10, 0.03))
    k = keys({**g, "turn": 0}, (0, {}), (0.08 + wind, dict(turn=-34, hip=(0, 0, -0.26), rh=(0.20, 0.50, -0.20), lh=(-0.20, 0.52, -0.30), rw=(0.8, 0.4, 0.2), lw=(-0.8, 0.4, 0.2), sp=(-16, 20, 0))), (0.17 + wind, {**o, "turn": 130}), (0.27 + wind, {**o, "turn": 318}), (0.38 + wind, dict(turn=368, hip=(0, 0, -0.24))), (dur, dict(turn=360)), lead=0)
    return clip(dur, also(k, **ch) if ch else k, hit=hit, end=0.33 + wind)


def fling(g, **ch):  # arms cross, then throw something unseen at the ground
    s = keys(g, (0, {}), (0.13, dict(sp=(0, -6, 0), hd=(0, -8, 0), rh=(0.24, 0.52, 0.06), lh=(-0.24, 0.48, 0.12), rw=(0.7, 0.2, 0.7), lw=(-0.7, 0.2, 0.7), hip=(0, -0.05, 0.0), hr=(-6, 0, 0))),
             (0.22, dict(sp=(0, 26, 0), hd=(0, -20, 0), hr=(-4, 14, 0), rh=(-0.80, 0.30, -0.52), lh=(0.80, 0.30, -0.52), rw=(-0.6, 0.4, -0.5), lw=(0.6, 0.4, -0.5), hip=(0, 0.08, -0.30), rfp=-22)), (0.34, dict(sp=(0, 24, 0), hd=(0, -20, 0), hr=(-4, 13, 0), rh=(-0.78, 0.28, -0.54), lh=(0.78, 0.28, -0.54), rw=(-0.6, 0.4, -0.5), lw=(0.6, 0.4, -0.5), hip=(0, 0.07, -0.28), rfp=-18)), (0.66, {}))
    return clip(0.66, also(s, **ch) if ch else s, hit=0.21, end=0.36)


def flying_kick():
    air = dict(hr=(34, -20, 0), sp=(-20, 8, 0), hd=(-12, 14, 0), rf=(0.04, 1.02, 0.66), rfp=62, lf=(0.04, 0.02, 0.52), lfp=-50, rh=(-0.72, -0.22, -0.20), lh=(0.40, 0.56, -0.16), hip=(0, 0.10, 0.20), toes=0)
    return clip(0.62, also(keys(P(MG, toes=0), (0, dict(hip=(0, 0, -0.22), sp=(0, 26, 0))), (0.13, {**air, "rf": (0, 0.42, 0.62), "rfp": -10, "hr": (6, -8, 0)}), (0.24, air), (0.36, {**air, "rf": (0.04, 1.0, 0.60)}), (0.47, dict(hr=(10, 14, 0), sp=(6, 24, 0), hip=(0, 0.10, -0.32), rf=(0, 0.44, 0), lf=(0.05, -0.30, 0.0), lfp=-40, rfp=0, rfy=-10)), (0.62, {})), fist=1), hit=0.26)


def throat_cut():  # Cutthroat: coiled low, one slash the full width of her reach
    w, m, e = CUT
    return knifework({**w, "hr": (-62, 10, 0), "sp": (-44, 12, -8), "hd": (98, -12, 0), "hip": (-0.03, -0.12, -0.26)}, {**m, "hip": (0, 0.18, -0.24)}, {**e, "hr": (36, 8, 0), "sp": (60, 6, 6), "hd": (-88, -6, 0), "rh": (0.62, 0.52, 0.10), "rw": (0.9, -0.3, 0.3), "hip": (0.03, 0.22, -0.18)}, dur=0.74)


def whistle():  # two fingers to the lips; the pack hears it
    s = keys(HG, (0, {}), (0.12, dict(rh=(0.02, 0.46, 0.14), sp=(-6, 2, 0), hd=(24, 4, 0), lh=(0.62, 0.10, -0.70), lw=(0.2, 0.75, 0.6))), (0.22, dict(rh=(0.06, 0.42, 0.24), sp=(-8, -16, 0), hd=(26, -20, 0), lh=(0.66, 0.0, -0.70), lw=(0.2, 0.75, 0.6), hip=(0, 0, 0.0))),
             (0.40, dict(rh=(0.06, 0.42, 0.24), sp=(-8, -18, 0), hd=(26, -22, 0), lh=(0.66, 0.0, -0.70), lw=(0.2, 0.75, 0.6), hip=(0, 0, 0.0))), (0.72, {}))
    return clip(0.72, s, hit=0.22, end=0.40)


CLASS = {
    "warrior": {"idle_one": (sword_idle, {}), "run_one": (warrior_run, {}), "slash_a": (slash_a, {}), "slash_b": (slash_b, {}), "slash_c": (slash_c, {}), "heavy_a": (cleave, {}), "heavy_b": (scoop, {}), "slam": (chop, {}), "spin": (whirl, {}),
                "leap": (skyfall, {}), "roar": (bellow, {}), "dash": (charge, {}), "throw": (hurl, {})},
    "wizard": {"idle_one": (breathe, dict(g=WG, dur=3.2)), "run_one": (wizard_run, {}), "cast_a": (staff_thrust, {}), "cast_c": (staff_sweep, {}), "cast_b": (staff_call, {}), "channel": (staff_beam, {})},
    "monk": {"idle_one": (monk_idle, {}), "run_one": (monk_run, {}), "hook_a": (claw_a, {}), "hook_b": (claw_b, {}), "hook_c": (claw_c, {}), "hook_d": (claw_d, {}), "cast_a": (palm, {}), "stab_a": (palm, {}), "slam": (sky_strike, {}),
             "spin": (wheel, dict(g=MG, dur=0.95, wind=0.26, hit=0.14, fist=1)), "cast_b": (fling, dict(g=MG, fist=1)), "kick": (flying_kick, {}), "dash": (skim, {})},
    "hunter": {"idle_bow": (breathe, dict(g=HG)), "run_bow": (hunter_run, {}), "shoot": (bow_shot, {}), "flip": (backflip, {}), "throw": (toss, dict(g=HG, off=dict(lh=(0.66, -0.06, -0.52), lw=(0.35, 0.45, 0.82)))), "roar": (whistle, {})},
    "thief": {"idle_one": (thief_idle, {}), "run_one": (thief_run, {}), "stab_a": (stab_a, {}), "stab_b": (stab_b, {}), "stab_c": (stab_c, {}), "stab_d": (stab_d, {}), "slash_a": (throat_cut, {}), "spin": (wheel, dict(g=TG, dur=0.60)),
              "cast_b": (fling, dict(g=TG)), "throw": (toss, dict(g=TG, off=dict(lh=(0.66, 0.0, -0.40), lw=(0.4, 0.6, 0.5))))},
}
HERO = {"dodge": (roll, {}), "death": (fall, {})}


# ---------------------------------------------------------------- the drowned
ARMED = P(BASE, rh=(-0.5, 0.35, -0.6), rw=(0.2, 0.5, 0.85), lh=(0.42, 0.3, -0.72))
HEAVY = P(BASE, hip=(0, 0, -0.08), rh=(-0.52, 0.3, -0.62), rw=(-0.1, 0.35, 0.9), lh=(0.52, 0.3, -0.72), rf=(-0.06, 0, 0), lf=(0.06, 0, 0))


def tread(dur=1.0, source="Walk_Loop", speed=0.98, **ch):
    """A library gait at a new tempo. speed: how fast its planted foot travels, in metres a second."""
    n = len(LIB.clips[source][0]) - 1
    return clip(dur, lib(source, [(0, 0), (dur, n)], **ch), loop=True, travel=speed * n / FPS / LIB.leg)


def shuffle(dur=1.33, **ch):  # dead weight, one foot dragging
    return tread(dur, "Zombie_Walk_Fwd_Loop", 0.98, **ch)


def lope(dur=0.62):  # Ghoul: bent double, claws ready
    a, b = (-0.62, 0.50, -0.42), (-0.62, 0.66, -0.30)
    m = lambda v: (-v[0], v[1], v[2])
    return tread(dur, "Sprint_Loop", 8.9, spine=(0, 34, 0), neck=(0, -34, 0), rh=[(0, a), (dur / 2, b), (dur, a)], rhk=0.8, lh=[(0, m(b)), (dur / 2, m(a)), (dur, m(b))], lhk=0.8, hip=(0, 0, -0.10))


def armed_walk(dur=0.85):  # Skeleton: a stiff jog, blade out to the side
    return tread(dur, "Jog_Fwd_Loop", 5.9, spine=(0, 6, 0), rh=(-0.66, 0.34, -0.40), rhk=0.8, rw=(-0.15, 0.70, 0.70), rwk=0.9)


def knight_walk(dur=1.15):
    return tread(dur, spine=(0, 9, 0), rh=(-0.60, 0.12, -0.50), rhk=0.85, rw=(-0.30, 0.10, 0.95), rwk=0.9, lh=(0.62, 0.16, -0.56), lhk=0.6)


def drift(dur=1.9):
    def s(t):
        a = 2 * math.pi * t / dur
        w, v = math.sin(a), math.cos(a)
        return P(hip=(0.04 * v, 0, 0.12 + 0.05 * w), hr=(5 * v, 22, 3 * w), sp=(-8 * v, 14, 4 * w), hd=(4 * v, -28, 0), rh=(-0.40, 0.72 + 0.12 * w, -0.22 + 0.12 * v), lh=(0.44, 0.66 - 0.12 * v, -0.26 - 0.12 * w),
                 rw=(0.1, 1, -0.3), lw=(-0.1, 1, -0.3), legs=1, limp=-0.5 - 0.06 * w)
    return clip(dur, s, loop=True, stride=3.2)


def claw_swing(dur=0.95):  # one long arm, thrown with the whole body
    k = dur / 0.95
    return clip(dur, lib("Zombie_Scratch", [(0, 5), (0.34 * k, 14), (0.41 * k, 16), (0.53 * k, 19.5), (0.66 * k, 30), (dur, 50)], look=0.7,
                         hip=[(0, (0, 0, 0)), (0.34 * k, (0, -0.10, 0)), (0.50 * k, (0, 0.24, 0), "in"), (0.68 * k, (0, 0.18, 0)), (dur, (0, 0, 0))]), hit=0.465 * k)


def pounce_rake(dur=0.70):  # Ghoul: both claws, from above
    d = dict(hr=(0, 30, 0), sp=(0, 44, 0), hd=(0, -40, 0), rh=(-0.10, 0.80, -0.56), lh=(0.16, 0.76, -0.60), hip=(0, 0.34, -0.34), rf=(-0.05, 0.40, 0), lf=(0.06, -0.24, 0), lfp=-30)
    b = P(hip=(0, 0, -0.24), hr=(0, 26, 0), sp=(0, 30, 0), hd=(0, -44, 0), rh=(-0.62, 0.55, -0.40), lh=(0.62, 0.55, -0.40), toes=1)
    return clip(dur, keys(b, (0, {}), (0.26, dict(hr=(-10, 4, 0), sp=(-10, -14, 0), hd=(14, -10, 0), rh=(-0.62, 0.05, 0.82), lh=(0.60, 0.15, 0.72), hip=(0, -0.14, -0.12), rf=(-0.05, 0.10, 0.14))), (0.36, d), (0.46, d), (dur, {})), hit=0.345)


def blade_swing(dur=0.95):  # Skeleton: over the shoulder and through
    s = lib("Sword_Attack", [(0, 0), (0.30, 8.6), (0.40, 10.4), (0.50, 14.6), (0.60, 16), (0.72, 22), (dur, 40)], **plant(
        lf=[(0, (0.03, 0.2, 0)), (0.32, (0.03, 0.2, 0)), (0.40, (0.03, 0.34, 0.14)), (0.48, (0.03, 0.44, 0)), (0.72, (0.03, 0.44, 0)), (0.9, (0.03, 0.2, 0))], rfp=[(0.4, 0), (0.5, -44), (0.7, -36), (0.9, 0)],
        hip=[(0, (0, 0, 0)), (0.32, (0, -0.14, 0.03)), (0.50, (0, 0.22, 0), "in"), (0.72, (0, 0.16, 0)), (0.9, (0, 0, 0))]))
    return clip(dur, s, hit=0.455)


def axe_swing(dur=1.15, g=HEAVY, k=1.0, back=False):  # Knight and bosses: a slow gather, a stride, everything released at once
    w = dict(hr=(-52, 2, 0), sp=(-48, -4, -10), hd=(80, 2, 0), rh=(-0.82, -0.10, 0.10), rw=(-0.45, -0.80, 0.40), lh=(-0.10, 0.62, -0.15), hip=(-0.03, -0.14, -0.10), rf=(-0.10, -0.24, 0), rfy=-50)
    m = dict(hr=(0, 14, 0), sp=(6, 18, 0), hd=(-6, -16, 0), rh=(-0.34, 0.92, -0.10), rw=(-0.15, 1, -0.02), lh=(0.50, 0.30, -0.30), hip=(0, 0.20, -0.20), lf=(0.06, 0.48, 0), rf=(-0.10, -0.24, 0), rfp=-30, rfy=-14)
    e = dict(hr=(36, 14, 0), sp=(56, 16, 6), hd=(-78, -14, 0), rh=(0.40, 0.66, -0.28), rw=(0.95, 0.20, -0.18), lh=(0.62, -0.20, -0.30), hip=(0.03, 0.22, -0.22), lf=(0.06, 0.48, 0), rf=(-0.10, -0.24, 0), rfp=-44, rfy=8)
    if back:
        w = {**e, "hip": (0.03, -0.12, -0.14), "rf": (-0.10, -0.16, 0), "rfp": 0, "lf": (0.06, 0.16, 0), "rh": (0.42, 0.44, 0.02), "rw": (0.75, -0.45, 0.45)}
        m, e = {**m, "hr": (-4, 14, 0)}, {**e, "hr": (-32, 12, 0), "sp": (-50, 14, -6), "hd": (70, -12, 0), "rh": (-0.92, 0.34, -0.12), "rw": (-0.95, 0.05, 0.0), "lh": (0.10, 0.62, -0.25), "hip": (-0.03, 0.20, -0.20), "rfp": -14, "rfy": -46}
    s = keys(P(g, toes=1), (0, {}), (0.34 * k, w), (0.42 * k, {**w, "hip": (w["hip"][0], w["hip"][1] - 0.03, w["hip"][2])}), (0.52 * k, m), (0.60 * k, e), (0.76 * k, e), (dur, {}))
    return clip(dur, s, hit=0.52 * k)


def hammer_slam(dur=1.5, g=HEAVY):
    k = dur / 1.5
    up = dict(hr=(-6, -10, 0), sp=(-6, -32, 0), hd=(10, 20, 0), rh=(-0.06, 0.10, 0.84), rw=(0.0, -0.75, 0.65), hip=(0, -0.12, 0.05), grip=1, rfp=-14)
    d = dict(hr=(4, 28, 0), sp=(2, 46, 0), hd=(-4, -36, 0), rh=(-0.05, 0.78, -0.60), rw=(0.03, 0.9, -0.55), hip=(0, 0.26, -0.34), lf=(0.06, 0.54, 0), rf=(-0.08, -0.32, 0), rfp=-44, grip=1)
    return clip(dur, keys(P(g, toes=1, gripo=-0.32), (0, {}), (0.50 * k, up), (0.64 * k, {**up, "sp": (-6, -37, 0), "rh": (-0.06, 0.04, 0.87)}), (0.78 * k, d), (1.06 * k, d), (dur, {})), hit=0.77 * k)


def both_fists(dur=1.25):  # Brute: the ground pays for it
    k = dur / 1.25
    up = dict(hr=(0, -12, 0), sp=(0, -36, 0), hd=(0, 16, 0), rh=(-0.20, 0.02, 0.95), lh=(0.20, 0.02, 0.95), hip=(0, -0.12, 0.05), rfp=-16, lfp=-12)
    d = dict(hr=(0, 34, 0), sp=(0, 48, 0), hd=(0, -40, 0), rh=(-0.18, 0.76, -0.66), lh=(0.18, 0.76, -0.66), hip=(0, 0.22, -0.36), lf=(0.08, 0.40, 0), rf=(-0.08, -0.26, 0), rfp=-30)
    return clip(dur, keys(P(BASE, toes=1, hr=(0, 12, 0), sp=(0, 16, 0), hd=(0, -20, 0)), (0, {}), (0.42 * k, up), (0.60 * k, {**up, "sp": (0, -42, 0)}), (0.72 * k, d), (0.95 * k, d), (dur, {})), hit=0.715 * k)


def heave(dur=1.1):  # Bloater: swells, then lets go
    return clip(dur, keys(P(BASE, toes=1), (0, {}), (0.35, dict(sp=(0, 18, 0), hd=(0, 10, 0), rh=(-0.40, 0.55, -0.50), lh=(0.40, 0.55, -0.50), hip=(0, 0, -0.12))),
                          (0.58, dict(sp=(0, -34, 0), hr=(0, -8, 0), hd=(0, -30, 0), rh=(-0.85, -0.10, 0.05), lh=(0.85, -0.10, 0.05), hip=(0, -0.04, 0.03), rfp=-10, lfp=-10)),
                          (0.80, dict(sp=(0, 30, 0), hd=(0, -20, 0), rh=(-0.5, 0.6, -0.5), lh=(0.5, 0.6, -0.5), hip=(0, 0.1, -0.2))), (dur, {})), hit=0.55)


def curse(dur=1.05):  # Cultist and Mother Brine: draws it up out of the ground, throws it
    k = dur / 1.05
    up = dict(sp=(0, -24, 0), hr=(0, -4, 0), hd=(0, -14, 0), rh=(-0.52, 0.28, 0.80), lh=(0.52, 0.28, 0.80), rw=(0, 0.2, 1), lw=(0, 0.2, 1), hip=(0, -0.05, 0.04), rfp=-20, lfp=-14)
    d = dict(sp=(4, 26, 0), hr=(0, 12, 0), hd=(0, -22, 0), rh=(-0.18, 0.94, -0.06), lh=(0.22, 0.90, 0.0), hip=(0, 0.14, -0.20), lf=(0.03, 0.32, 0), rfp=-30)
    return clip(dur, keys(P(BASE, toes=1), (0, {}), (0.18 * k, dict(sp=(0, 22, 0), rh=(-0.45, 0.45, -0.75), lh=(0.45, 0.45, -0.75), hip=(0, 0, -0.16))), (0.44 * k, up), (0.55 * k, {**up, "sp": (0, -28, 0)}), (0.65 * k, d), (0.80 * k, d), (dur, {})), hit=0.63 * k)


def boss_roar(dur=1.4, g=HEAVY):
    d, s, e = bellow(g)
    return clip(dur, lambda t: s(t / dur), hit=0.24 * dur / d)


def boss_idle(dur=2.8, g=HEAVY):
    return breathe(g, dur)


def flinch(g=BASE, dur=0.34, k=1.0):
    """Knocked back on the heels. The game leans the whole body along the blow; this is what the joints do about it."""
    e = dict(sp=(-16 * k, -20 * k, -8 * k), hd=(-22 * k, 26 * k, 10 * k), hr=(-8 * k, -10 * k, 0), rh=tuple(x + y * k for x, y in zip(g["rh"], (-0.22, 0.10, 0.34))), lh=tuple(x + y * k for x, y in zip(g["lh"], (0.26, 0.16, 0.30))),
             hip=(0, -0.12 * k, -0.08), rf=(-0.05, -0.18 * k, 0))
    return clip(dur, keys(P(g, toes=1), (0, e), (0.07, e), (dur, {}), lead=0))


def topple(dur=1.0, thick=0.0, **ch):
    """Off the feet and onto the back."""
    return clip(dur, lib("Hit_Knockback", [(0, 1.5), (dur * 0.30, 7.2), (dur * 0.62, 15), (dur, 24)], hip=[(0, (0, 0, 0)), (dur * 0.5, (0, 0, thick))], **ch))


def crumple(dur=1.1, thick=0.0, **ch):
    """Legs go first."""
    return clip(dur, lib("Death01", [(0, 4), (dur * 0.30, 16), (dur * 0.62, 38), (dur * 0.80, 48), (dur, 62)], hip=[(0, (0, 0, 0)), (dur * 0.6, (0, 0, thick))], **ch))


def unravel(dur=0.9):  # Wraith: folds in on itself
    return clip(dur, keys(P(hip=(0, 0, 0.12), legs=1, limp=-0.5), (0, {}), (0.18, dict(sp=(0, -34, 0), hd=(0, -30, 0), rh=(-0.9, 0.0, 0.5), lh=(0.9, 0.0, 0.5), hip=(0, 0, 0.26))),
                          (dur, dict(sp=(0, 70, 0), hr=(0, 40, 0), hd=(0, 50, 0), rh=(-0.2, 0.5, -0.8), lh=(0.2, 0.5, -0.8), hip=(0, 0, -0.55))), lead=0))


# ---------------------------------------------------------------- beasts
def attack(dur, hit, sample):
    return dur, sample, {"hit": hit}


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


def beast_flinch(dur=0.32):
    e = dict(hip=(0, -0.11, -0.11), hr=(8, -8, 12), sp=(-10, -8, 0), hd=(-28, -20, 14))
    return clip(dur, keys(QB, (0, e), (0.06, e), (dur, {}), lead=0))


def crab_flinch(dur=0.3):
    e = dict(hip=(0, -0.2, -0.24), hr=(0, -10, 8), lg=(0, 28) * 6)
    return clip(dur, keys(CB, (0, e), (0.06, e), (dur, {}), lead=0))


def crab_death(dur=0.8):
    lie = dict(hip=(0, 0, 0.25), hr=(20, 0, 176), lg=(0, -62) * 6)
    return dur, seq(CB, (0.2, "out", dict(hip=(0, 0, 0.6), hr=(0, 0, 40), lg=(0, 40) * 6)), (0.6, "in", lie), (1, "io", {**lie, "lg": (0, -80) * 6})), {}


def names(id_, c):
    return list({**HERO, **CLASS[id_[5:]]}) if c["clips"] == "hero" else list(c["clips"])


def resolve(id_, name, c):
    if c["clips"] == "hero":
        return {**HERO, **CLASS[id_[5:]]}[name]
    fn, kw = c["clips"][name]
    kw = dict(kw)
    if "g" in kw:
        kw["g"] = {"armed": ARMED, "heavy": HEAVY, "base": BASE}[kw["g"]]
    return globals()[fn], kw
