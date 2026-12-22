"""Synthesise the four music stems from scratch. Needs numpy, scipy and ffmpeg. Sound effects come from gen_sfx.py.

python tools/gen_audio.py [mus_drums ...]     -> public/audio/mus_*.ogg

Seeded, so reruns match each other, but the committed stems were rendered with a different random state.
"""
import subprocess, sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

OUT = Path(__file__).resolve().parent.parent / "public/audio"
OUT.mkdir(parents=True, exist_ok=True)
SR = 44100
rng = np.random.default_rng(11)
only = set(sys.argv[1:])


def T(d): return np.arange(int(d * SR)) / SR
def noise(d): return rng.uniform(-1, 1, int(d * SR))
def env(d, a=0.002, k=8.0): t = T(d); return np.minimum(1, t / a) * np.exp(-k * t)
def bp(x, lo, hi, o=2): return sosfilt(butter(o, [lo, min(hi, SR / 2.1)], "band", fs=SR, output="sos"), x)
def lp(x, f, o=2): return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)
def hp(x, f, o=2): return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)
def sat(x, g=2.0): return np.tanh(x * g) / np.tanh(g)


def sweep(d, f0, f1, k=6.0, shape=np.sin):
    t = T(d)
    f = f1 + (f0 - f1) * np.exp(-k * t)
    return shape(2 * np.pi * np.cumsum(f) / SR)


def add(*parts):
    """parts: (signal, gain, start seconds)"""
    n = max(int(s * SR) + len(x) for x, _, s in parts)
    o = np.zeros(n)
    for x, g, s in parts:
        i = int(s * SR)
        o[i:i + len(x)] += x * g
    return o


def modal(d, freqs, decays, amps=None, detune=0.0):
    t = T(d)
    o = np.zeros(len(t))
    for i, f in enumerate(freqs):
        a = 1 / (i + 1) ** 0.6 if amps is None else amps[i]
        o += a * np.sin(2 * np.pi * f * (1 + rng.uniform(-detune, detune)) * t + rng.uniform(0, 6)) * np.exp(-decays[i % len(decays)] * t)
    return o / len(freqs) ** 0.5


def varying(x, f, q=1.2, step=256):
    """Band-pass whose centre follows f(t)."""
    o = np.zeros(len(x))
    st = None
    for i in range(0, len(x), step):
        c = float(np.clip(f(i / SR), 40, SR / 2.6))
        sos = butter(2, [c / (1 + 0.5 / q), c * (1 + 0.5 / q)], "band", fs=SR, output="sos")
        if st is None:
            st = np.zeros((sos.shape[0], 2))
        o[i:i + step], st = sosfilt(sos, x[i:i + step], zi=st)
    return o


def verb(x, d=1.6, mix=0.25, dark=3500, pre=0.012):
    ir = noise(d) * np.exp(-T(d) * 6.5 / d)
    ir = lp(ir, dark)
    ir[: int(pre * SR)] = 0
    ir /= np.sqrt((ir ** 2).sum())
    w = fftconvolve(x, ir)
    return np.concatenate([x, np.zeros(len(w) - len(x))]) * (1 - mix) + w * mix


def save(name, x, peak, q=3):
    if only and name not in only:
        return
    pcm = (x / np.abs(x).max() * peak * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", "2", "-i", "-", "-c:a", "libvorbis", "-q:a", str(q), str(OUT / f"{name}.ogg")], input=pcm, check=True)


# ---------------------------------------------------------------- music: D phrygian, 80 bpm, 16 bars, loops exactly
BPM, BARS = 80, 16
BEAT = 60 / BPM
LEN = int(BARS * 4 * BEAT * SR)


def wrap(x):
    """Fold tails back to the start so the loop is seamless."""
    o = np.zeros(LEN)
    for i in range(0, len(x), LEN):
        c = x[i:i + LEN]; o[: len(c)] += c
    return o


def bus(parts): return wrap(add((np.zeros(LEN), 0, 0), *parts))
def stereo(l, r=None, w=0.012):
    r = np.roll(l, int(w * SR)) if r is None else r
    return np.stack([l, r], 1)


bell_ = lambda f, d, k=1.0: modal(d, [f * r for r in (0.5, 1, 1.19, 1.5, 2, 2.51, 2.66, 3.01, 4.1, 5.4)], [k * v for v in (0.8, 1.1, 1.5, 1.8, 2.3, 3, 3.4, 4, 5.5, 7)], [0.7, 1, 0.7, 0.4, 0.75, 0.35, 0.3, 0.3, 0.2, 0.12], 0.0015)


def pad(f, d, bright=700, det=0.006, a=1.4):
    t = T(d); o = np.zeros(len(t))
    for k in range(5):
        ff = f * (1 + det * (k - 2) / 2) * (1 + 0.0012 * np.sin(2 * np.pi * rng.uniform(0.1, 0.4) * t + k))
        o += (2 * np.pi * np.cumsum(ff) / SR / np.pi % 2 - 1)
    return lp(o / 5, bright) * np.minimum(1, t / a) * np.minimum(1, (d - t) / a)


def choir(f, d):
    x = pad(f, d, 5000, 0.009, 1.8) + 0.05 * noise(d)
    return sum(bp(x, c - w, c + w) * g for c, w, g in ((420, 70, 1), (820, 90, 0.7), (2500, 200, 0.18)))


def taiko(f=62, d=0.9, hard=1.0): return add((sat(sweep(d, f * 2.4, f, 22) * env(d, 0.001, 5.5), 1.7), 1.0, 0), (bp(noise(0.06), 180, 1600) * env(0.06, 0.001, 48), 0.8 * hard, 0))
def tick(d=0.09): return modal(d, [rng.uniform(1500, 2100), rng.uniform(2700, 3900)], [48, 65]) + 0.5 * hp(noise(d), 4000) * env(d, 0.0006, 60)


D2, Eb2, F2, G2, A2, Bb2, C3 = 73.42, 77.78, 87.31, 98.0, 110.0, 116.54, 130.81
prog = [D2, D2, Eb2, D2, Bb2 / 2, C3 / 2, Eb2, D2]  # two bars each
two = 8 * BEAT

wind = varying(noise(LEN / SR + 2), lambda t: 420 + 260 * np.sin(2 * np.pi * t / (LEN / SR) * 3) + 120 * np.sin(2 * np.pi * t / (LEN / SR) * 7), 1.0)
amb = [(wind[: LEN], 0.55, 0)]
for i, f in enumerate(prog):
    s = i * two
    amb += [(pad(f, two + 2.2, 420), 0.75, s), (pad(f * 2 * (1.5 if i not in (4, 6) else 1.26), two + 2.2, 620), 0.32, s), (np.sin(2 * np.pi * f / 2 * T(two + 1)) * np.minimum(1, T(two + 1)) * np.minimum(1, (two + 1 - T(two + 1))), 0.5, s)]
for b, f in ((3, 293.7), (6, 349.2), (11, 311.1), (14, 293.7), (15, 220)):
    amb.append((verb(bell_(f, 4, 0.9), 3.5, 0.6), 0.16, b * 4 * BEAT))
for b, f in ((1, D2 * 4), (4, Eb2 * 4), (8, Bb2 * 2), (12, F2 * 4)):
    amb.append((choir(f, 6), 0.5, b * 4 * BEAT))
L = bus(amb)
save("mus_ambient", stereo(L, wrap(np.concatenate([np.roll(L, int(0.017 * SR))]))), 0.7)

dr = []
for b in range(BARS):
    t = b * 4 * BEAT
    for bt, g, f in ((0, 1.0, 58), (1.5, 0.6, 66), (2, 0.85, 58), (3.25, 0.45, 74), (3.5, 0.65, 66)):
        dr.append((taiko(f), g, t + bt * BEAT))
    for k in range(8):
        dr.append((tick(), (0.16, 0.07, 0.12, 0.07)[k % 4], t + k * BEAT / 2))
    if b % 4 == 3:
        for k in range(6):
            dr.append((taiko(88 - k * 4, 0.5), 0.35 + k * 0.09, t + (2.5 + k * 0.25) * BEAT))
save("mus_drums", stereo(wrap(verb(bus(dr), 1.4, 0.2)), w=0.009), 0.8)

dd = []
ost = [0, 0, 1, 0, 0, 3, 1, 0]
scale = [1, 1.0595, 1.1892, 1.3348, 1.4983, 1.5874]
for b in range(BARS):
    root = prog[b // 2]
    root = root * 2 if root < 70 else root
    for k in range(8):
        n = root * scale[ost[k]]
        x = lp(pad(n, 0.36, 5200, 0.008, 0.01), 1500 + 500 * (k % 2 == 0)) * env(0.36, 0.004, 7)
        dd.append((x, 1.5 if k % 4 == 0 else 1.0, b * 4 * BEAT + k * BEAT / 2))
    if b % 2 == 0:
        dd.append((pad(root * 4 * 1.0595, two, 1500, 0.016, 2.0), 0.18, b * 4 * BEAT))
save("mus_dread", stereo(wrap(verb(bus(dd), 1.6, 0.22)), w=0.014), 0.72)

bs = []
for i, f in enumerate(prog):
    s = i * two
    f = f * 2 if f < 70 else f
    for m, g in ((1, 0.8), (1.5, 0.5), (2, 0.55), (2.378, 0.3)):
        bs.append((sat(pad(f * m, two + 0.4, 1300, 0.01, 0.12), 1.7), g * 0.5, s))
    for k, m in enumerate((4, 4.238, 4, 3.564)):
        bs.append((choir(f * m, 2 * BEAT + 0.8), 1.4, s + k * 2 * BEAT))
for b in range(BARS):
    t = b * 4 * BEAT
    for k in range(16):
        if k % 4 != 1:
            bs.append((taiko(50 if k % 4 == 0 else 80, 0.45, 1.4), (0.85 if k % 8 == 0 else 0.55 if k % 4 == 0 else 0.26), t + k * BEAT / 4))
    bs.append((modal(1.6, [311, 742, 1203, 1822], [4, 6, 8]), 0.28, t))
save("mus_boss", stereo(wrap(verb(bus(bs), 1.6, 0.22)), w=0.012), 0.8)
