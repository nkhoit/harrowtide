"""Synthesise every sound and music stem from scratch. Needs numpy, scipy and ffmpeg.

python tools/gen_audio.py            -> public/audio/*.ogg, public/audio/index.json
"""
import json, subprocess, sys
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfilt, fftconvolve

OUT = Path(__file__).resolve().parent.parent / "public/audio"
OUT.mkdir(parents=True, exist_ok=True)
SR = 44100
rng = np.random.default_rng(11)
only = set(sys.argv[1:])
names = []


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


def save(name, x, peak=0.89, fade=0.012, q=4):
    if only and name not in only:
        names.append(name); return
    x = np.asarray(x, float)
    if x.ndim == 1:
        x = hp(x, 28)
        n = int(fade * SR)
        x[-n:] *= np.linspace(1, 0, n)
        quiet = np.nonzero(np.abs(x) > 0.002 * np.abs(x).max())[0]
        x = x[: quiet[-1] + 1]
    x = x / (np.abs(x).max() + 1e-9) * peak
    ch = 1 if x.ndim == 1 else 2
    pcm = (x * 32767).astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(ch), "-i", "-", "-c:a", "libvorbis", "-q:a", str(q), str(OUT / f"{name}.ogg")], input=pcm, check=True)
    names.append(name)


# ---------------------------------------------------------------- impacts: a transient, a body, and debris
thump = lambda d=0.25, f0=170, f1=48, k=22, e=13: sat(sweep(d, f0, f1, k) * env(d, 0.001, e), 1.8)
click = lambda: bp(noise(0.02), 1500, 9000) * env(0.02, 0.0004, 190)


def squelch(d=0.2, lo=300, hi=1500, seed=0):
    g = np.random.default_rng(seed)
    o = np.zeros(int(d * SR))
    for _ in range(14):
        s, l = g.uniform(0, d * 0.6), g.uniform(0.012, 0.05)
        b = sweep(l, g.uniform(lo, hi), g.uniform(lo * 0.5, hi * 0.6), 40) * env(l, 0.002, 55)
        i = int(s * SR); b = b[: len(o) - i]; o[i:i + len(b)] += b * g.uniform(0.3, 1)
    return o


save("flesh", add((click(), 0.7, 0), (thump(0.2, 190, 62, 28, 20), 1.0, 0), (bp(noise(0.12), 250, 1600) * env(0.12, 0.001, 38), 1.5, 0), (squelch(0.16, 300, 1300, 1), 0.35, 0.01)))
save("bone", add((click(), 0.8, 0), (modal(0.13, [640, 1130, 1720, 2600], [45, 60, 70]), 0.7, 0), (modal(0.1, [820, 1490, 2210], [60, 70]), 0.5, 0.035), (thump(0.14, 220, 90, 30, 30), 0.7, 0), (bp(noise(0.09), 900, 5000) * env(0.09, 0.001, 50), 0.5, 0)))
save("clang", add((click(), 0.9, 0), (modal(0.55, [523, 1247, 1871, 2790, 3911, 5203], [9, 13, 16, 20, 25, 30], detune=0.004), 0.9, 0), (thump(0.18, 210, 75, 26, 22), 0.85, 0), (hp(noise(0.05), 3000) * env(0.05, 0.0005, 80), 0.5, 0)))
save("crit", add((hp(noise(0.05), 2500) * env(0.05, 0.0004, 70), 1.0, 0), (thump(0.3, 260, 44, 20, 10), 1.2, 0), (modal(0.35, [1480, 2217, 3320], [16, 20, 26]), 0.35, 0)))
save("die", add((thump(0.26, 150, 46, 18, 13), 0.9, 0), (squelch(0.26, 200, 1000, 3), 0.55, 0.01), (varying(noise(0.42), lambda t: 620 - 900 * t, 3) * np.sin(np.pi * np.minimum(1, T(0.42) / 0.42)) ** 0.7, 1.6, 0), (thump(0.16, 95, 42, 20, 24), 0.8, 0.27)))
save("gib", add((click(), 1, 0), (thump(0.34, 200, 38, 20, 9), 1.3, 0), (bp(noise(0.3), 160, 1400) * env(0.3, 0.001, 15), 1.5, 0), (squelch(0.38, 180, 1200, 5), 0.9, 0.015), (modal(0.12, [520, 990, 1510], [55, 70]), 0.45, 0.02), (squelch(0.3, 260, 900, 6), 0.4, 0.2)))
rattle = add(*[(modal(0.09, [rng.uniform(500, 900), rng.uniform(1100, 1900), rng.uniform(2100, 3000)], [60, 80]), rng.uniform(0.3, 1) * np.exp(-i * 0.13), 0.02 + i * 0.027 + rng.uniform(0, 0.02)) for i in range(15)])
save("crumble", add((thump(0.2, 180, 60, 24, 18), 0.8, 0), (bp(noise(0.16), 500, 4500) * env(0.16, 0.001, 28), 0.8, 0), (rattle, 0.6, 0)))
save("slam", verb(add((click(), 1, 0), (thump(0.7, 130, 30, 11, 5.5), 1.7, 0), (lp(noise(0.5), 420) * env(0.5, 0.001, 9), 1.5, 0), (bp(noise(0.24), 600, 3500) * env(0.24, 0.001, 19), 0.6, 0), (add(*[(bp(noise(0.05), 700, 5200) * env(0.05, 0.001, 70), rng.uniform(0.1, 0.4), 0.08 + i * 0.045 * rng.uniform(0.6, 1.3)) for i in range(11)]), 0.7, 0)), 0.9, 0.18))
save("boom", verb(add((hp(noise(0.03), 1500) * env(0.03, 0.0004, 100), 0.8, 0), (thump(0.8, 140, 28, 9, 4.6), 1.5, 0), (lp(noise(0.9), 900) * env(0.9, 0.003, 6), 1.9, 0), (varying(noise(0.8), lambda t: 1800 * np.exp(-4 * t) + 160, 0.8) * env(0.8, 0.002, 5.5), 1.2, 0)), 1.2, 0.2))
save("boom_s", add((click(), 0.7, 0), (thump(0.34, 170, 42, 16, 10), 1.2, 0), (varying(noise(0.4), lambda t: 1700 * np.exp(-9 * t) + 220, 0.8) * env(0.4, 0.001, 12), 2.2, 0)))
save("meteor", verb(add((thump(1.4, 110, 24, 6, 2.6), 1.9, 0), (lp(noise(1.6), 700) * env(1.6, 0.003, 3.4), 2.3, 0), (varying(noise(1.2), lambda t: 2600 * np.exp(-4 * t) + 130, 0.7) * env(1.2, 0.001, 4.2), 1.5, 0), (add(*[(bp(noise(0.06), 500, 3800) * env(0.06, 0.001, 60), rng.uniform(0.1, 0.5), 0.15 + i * 0.06) for i in range(16)]), 0.6, 0)), 1.8, 0.25))
save("thud", add((thump(0.12, 210, 90, 30, 32), 0.7, 0), (bp(noise(0.07), 700, 4200) * env(0.07, 0.001, 65), 0.8, 0)))
save("shatter", add((hp(noise(0.06), 2200) * env(0.06, 0.0005, 60), 0.9, 0), (thump(0.2, 220, 70, 24, 18), 0.6, 0), (add(*[(modal(0.3, [rng.uniform(2200, 6500)], [rng.uniform(16, 40)]), rng.uniform(0.2, 0.8) * np.exp(-i * 0.06), i * 0.013 + rng.uniform(0, 0.02)) for i in range(26)]), 0.55, 0)))
save("glass", add((hp(noise(0.05), 1800) * env(0.05, 0.0005, 70), 0.9, 0), (add(*[(modal(0.22, [rng.uniform(1700, 5200)], [rng.uniform(22, 50)]), rng.uniform(0.2, 0.8), i * 0.012) for i in range(16)]), 0.6, 0), (varying(noise(0.7), lambda t: 900 + 600 * t, 1) * env(0.7, 0.05, 5), 1.1, 0.04)))
save("splash", add((thump(0.3, 120, 50, 14, 12), 0.6, 0), (varying(noise(0.7), lambda t: 500 + 2400 * np.exp(-6 * t), 0.8) * env(0.7, 0.01, 6), 1.8, 0), (squelch(0.6, 500, 1900, 8), 0.3, 0.08)))

# ---------------------------------------------------------------- swings and casts
whoosh = lambda d, a, b, q=1.6, p=1.4: varying(noise(d), lambda t: a + (b - a) * np.sin(np.pi * min(1, t / d)) ** p, q) * np.sin(np.pi * np.minimum(1, T(d) / d)) ** 1.6
save("swing_l", whoosh(0.19, 500, 2700))
save("swing_h", add((whoosh(0.34, 170, 1250, 1.3), 1.0, 0), (whoosh(0.3, 80, 340, 1.2), 0.9, 0.02)))
save("knives", add(*[(whoosh(0.11, 1800, 5200, 2.5), 0.7, i * 0.022) for i in range(5)], *[(modal(0.12, [3300 + 240 * i, 5100], [38, 50]), 0.09, i * 0.024) for i in range(5)]))
save("throw_h", add((whoosh(0.3, 260, 1300, 1.4), 1.0, 0), (whoosh(0.16, 300, 1100, 1.4), 0.6, 0.17), (whoosh(0.16, 300, 1000, 1.4), 0.4, 0.3)))
save("punch", add((whoosh(0.07, 700, 2300), 0.5, 0), (thump(0.13, 230, 85, 30, 28), 1.0, 0.035), (bp(noise(0.05), 800, 4000) * env(0.05, 0.0006, 75), 0.9, 0.035)))
save("stab", add((whoosh(0.09, 1600, 5200, 2), 0.8, 0), (modal(0.24, [2350, 3710, 5480], [19, 26, 32]), 0.25, 0.02), (bp(noise(0.07), 400, 1900) * env(0.07, 0.001, 50), 1.0, 0.05), (thump(0.12, 200, 80, 30, 30), 0.7, 0.05)))
def pluck(f, d, damp=0.985):
    n = int(SR / f); b = rng.uniform(-1, 1, n); o = np.zeros(int(d * SR))
    for i in range(len(o)):
        o[i] = b[i % n]; b[i % n] = damp * 0.5 * (b[i % n] + b[(i + 1) % n])
    return o
save("bow", add((lp(pluck(118, 0.24, 0.972), 1600), 1.1, 0), (click(), 0.6, 0), (whoosh(0.2, 900, 3400, 2), 0.75, 0.012), (thump(0.1, 180, 90, 30, 35), 0.6, 0)))
save("fire", add((varying(noise(0.55), lambda t: 280 + 1500 * np.exp(-7 * t), 0.8) * env(0.55, 0.018, 7), 2.0, 0), (thump(0.26, 120, 52, 14, 13), 0.7, 0), (add(*[(click(), rng.uniform(0.1, 0.35), rng.uniform(0.03, 0.4)) for _ in range(14)]), 0.7, 0)))
save("ice", add((add(*[(modal(0.5, [f, f * 2.01], [9, 14]), 0.5, i * 0.02) for i, f in enumerate([1244, 1661, 1976, 2489, 3136])]), 0.5, 0), (varying(noise(0.6), lambda t: 4200 - 3000 * min(1, t * 2), 1.2) * env(0.6, 0.006, 7), 1.3, 0), (thump(0.24, 160, 60, 18, 14), 0.8, 0)))
save("freeze", add((modal(0.3, [1890, 2830, 4210], [15, 20, 28]), 0.7, 0), (hp(noise(0.16), 3500) * env(0.16, 0.004, 24), 0.5, 0)))
save("tick_ice", add((modal(0.12, [2100, 3350, 4700], [32, 42, 55]), 0.7, 0), (hp(noise(0.05), 3000) * env(0.05, 0.0008, 70), 0.6, 0)))
def zap(d, k):
    x = noise(d) * (rng.uniform(0, 1, int(d * SR)) > 0.55); g = np.repeat(rng.uniform(0, 1, int(d * 95) + 1) > 0.35, SR // 95 + 1)[: len(x)]
    return bp(sat(x * g * 3), 600, 7500) * env(d, 0.0008, k) + 0.35 * np.sign(np.sin(2 * np.pi * 96 * T(d))) * env(d, 0.001, k * 1.3) * g
save("zap", add((zap(0.3, 13), 1.0, 0), (thump(0.14, 260, 80, 28, 25), 0.7, 0)))
save("thunder", verb(add((zap(0.2, 18), 1.0, 0), (thump(0.8, 130, 30, 9, 4.5), 1.3, 0), (lp(noise(1.1), 650) * env(1.1, 0.002, 5) * (0.7 + 0.3 * np.repeat(rng.uniform(0, 1, 40), int(1.1 * SR) // 40 + 1)[: int(1.1 * SR)]), 2.0, 0)), 1.2, 0.2))
save("blink", add((sweep(0.24, 180, 1500, -5) * np.sin(np.pi * T(0.24) / 0.24) * 0.4, 0.8, 0), (whoosh(0.26, 3800, 500, 1.5), 1.1, 0), (thump(0.3, 200, 45, 15, 11), 1.0, 0.1), (modal(0.5, [660, 991, 1322], [8, 10, 12]), 0.2, 0.1)))
save("gale", add((whoosh(0.8, 220, 1050, 1.1, 1), 1.4, 0), (whoosh(0.7, 90, 330, 1.1, 1), 1.0, 0.03), (whoosh(0.5, 900, 2600, 2.5), 0.4, 0.15)))
save("smoke", add((varying(noise(0.9), lambda t: 1300 * np.exp(-3 * t) + 240, 0.8) * env(0.9, 0.012, 5), 1.8, 0), (thump(0.2, 130, 60, 20, 18), 0.6, 0)))
save("blood", add((squelch(0.5, 160, 900, 12), 0.9, 0), (thump(0.5, 120, 34, 12, 7), 1.4, 0), (varying(noise(0.6), lambda t: 900 * np.exp(-5 * t) + 170, 0.9) * env(0.6, 0.006, 8), 1.7, 0)))
save("chain", add(*[(modal(0.13, [rng.uniform(900, 1300), rng.uniform(2000, 3300), rng.uniform(3500, 5200)], [32, 44, 55]), rng.uniform(0.3, 0.7), i * 0.032) for i in range(12)], (whoosh(0.3, 400, 1900), 0.8, 0)))
save("trap", add((modal(0.35, [410, 930, 1610, 2740, 4100], [13, 18, 24, 30]), 0.9, 0), (click(), 1, 0), (thump(0.2, 200, 60, 24, 17), 1.1, 0), (modal(0.12, [1200, 2600], [40]), 0.5, 0.045)))
save("dodge", add((whoosh(0.26, 260, 1300, 1.3), 1.0, 0), (bp(noise(0.12), 200, 1200) * env(0.12, 0.004, 26), 0.45, 0.13)))
save("step", add((lp(noise(0.07), 700) * env(0.07, 0.002, 55), 1.0, 0), (squelch(0.07, 300, 900, 20), 0.2, 0.01)))
save("fuse", add((varying(noise(0.6), lambda t: 800 + 3200 * t, 2) * np.linspace(0.2, 1, int(0.6 * SR)), 0.8, 0), (squelch(0.6, 140, 420, 21), 0.6, 0)))
save("foebolt", add((sweep(0.4, 620, 190, 7) * env(0.4, 0.006, 9) * (0.6 + 0.4 * np.sin(2 * np.pi * 31 * T(0.4))), 0.7, 0), (whoosh(0.35, 400, 1400), 0.8, 0)))


# ---------------------------------------------------------------- voices, bells and spirits
def growl(d, f0, f1, rough=26, forms=((520, 90), (1050, 140), (2300, 220))):
    t = T(d)
    f = f0 + (f1 - f0) * np.sin(np.pi * t / d) + rng.normal(0, 1, len(t)).cumsum() * 0.0006
    ph = 2 * np.pi * np.cumsum(f) / SR
    src = sat((ph / np.pi % 2 - 1) * 1.4 + 0.5 * (ph * 0.503 / np.pi % 2 - 1), 1.5) * (0.65 + 0.35 * np.sin(2 * np.pi * rough * t)) + 0.35 * noise(d)
    o = sum(bp(src, c - w, c + w) for c, w in forms) + 0.5 * lp(src, 320)
    return o * np.minimum(1, t / 0.05) * np.minimum(1, (d - t) / (d * 0.45)) ** 1.3


save("roar", verb(growl(1.15, 82, 155), 1.4, 0.25))
save("howl", verb(add(*[(sweep(1.3, 300 * k, 560 * k, 3.2) * np.sin(np.pi * T(1.3) / 1.3) ** 0.7 * (1 + 0.02 * np.sin(2 * np.pi * 5.5 * T(1.3))), g, s) for k, g, s in ((1, 0.7, 0), (1.26, 0.5, 0.14), (0.8, 0.45, 0.26), (2, 0.12, 0))]), 1.8, 0.4))
save("hurt", add((thump(0.2, 180, 60, 20, 18), 1.0, 0), (growl(0.26, 125, 165, 40), 0.9, 0.01), (bp(noise(0.08), 400, 2200) * env(0.08, 0.001, 45), 0.8, 0)))
save("death", verb(add((growl(1.2, 150, 90, 22), 0.9, 0), (thump(1.6, 90, 26, 4, 2.4), 1.5, 0.1), (modal(3.0, [55, 110, 164.8, 233, 311], [1.3, 1.6, 1.9]), 0.8, 0.2)), 2.8, 0.4))
bell_ = lambda f, d, k=1.0: modal(d, [f * r for r in (0.5, 1, 1.19, 1.5, 2, 2.51, 2.66, 3.01, 4.1, 5.4)], [k * v for v in (0.8, 1.1, 1.5, 1.8, 2.3, 3, 3.4, 4, 5.5, 7)], [0.7, 1, 0.7, 0.4, 0.75, 0.35, 0.3, 0.3, 0.2, 0.12], 0.0015)
save("bell", add((click(), 0.5, 0), (bell_(196, 2.4, 1.5), 1.0, 0), (thump(0.4, 110, 48, 14, 9), 0.7, 0)))
save("serene", verb(add((bell_(523, 2.2, 1.4), 0.6, 0), (bell_(784, 2.0, 1.6), 0.4, 0.09), (modal(2, [261.6, 392, 523.3], [1.6]), 0.6, 0)), 2.2, 0.45))
save("spirit", verb(add(*[(modal(0.8, [f, f * 1.004, f * 2], [4.5, 4.5, 7]) * np.minimum(1, T(0.8) / 0.06), 0.5, i * 0.05) for i, f in enumerate([392, 466, 587, 698])], (whoosh(0.7, 500, 1900, 3), 0.5, 0)), 1.5, 0.4))
save("mark", add((bell_(311, 1.0, 3), 0.7, 0), (varying(noise(0.4), lambda t: 2600 * np.exp(-6 * t) + 300, 1.2) * env(0.4, 0.003, 9), 1.0, 0)))
save("shrine", verb(add((bell_(146.8, 3, 1), 0.9, 0), (bell_(220, 2.6, 1.2), 0.5, 0.12), (bell_(293.7, 2.4, 1.3), 0.45, 0.24), (thump(1.2, 90, 32, 6, 3.4), 1.1, 0)), 2.5, 0.4))

# ---------------------------------------------------------------- loot and interface
chime = lambda fs, gap, d=1.1, k=3.4: add(*[(modal(d, [f, f * 2.003, f * 3.01, f * 4.2], [k, k * 1.7, k * 2.4, k * 3.3], [1, 0.45, 0.2, 0.1]), 0.7, i * gap) for i, f in enumerate(fs)])
save("drop", add((modal(0.35, [1320, 2140, 3370], [14, 20, 26]), 0.6, 0), (modal(0.3, [990, 1710, 2900], [18, 24]), 0.5, 0.07), (thump(0.12, 170, 80, 25, 30), 0.6, 0)))
save("drop_rare", verb(add((modal(0.4, [1320, 2140, 3370], [14, 20, 26]), 0.5, 0), (chime([587.3, 880, 1174.7], 0.07), 0.7, 0.03), (thump(0.3, 140, 60, 16, 13), 0.7, 0)), 1.4, 0.3))
save("drop_legend", verb(add((thump(1.4, 120, 30, 6, 2.8), 1.5, 0), (bell_(110, 3.4, 0.9), 0.7, 0), (chime([440, 554.4, 659.3, 880, 1108.7, 1318.5], 0.075, 2.2, 1.9), 0.75, 0.06), (whoosh(0.7, 700, 5200, 1.4), 0.5, 0), (modal(2.6, [220, 277.2, 329.6, 440], [1.1]) * np.minimum(1, T(2.6) / 0.2), 0.6, 0.08)), 2.6, 0.38))
save("relic", verb(chime([659.3, 987.8, 1318.5, 1975.5], 0.055, 0.9, 4), 1.3, 0.3))
save("equip", add((modal(0.5, [740, 1610, 2480, 3820], [10, 14, 18, 24]), 0.7, 0.03), (whoosh(0.16, 1500, 4800, 2), 0.5, 0), (thump(0.2, 170, 70, 22, 17), 0.9, 0.02), (click(), 0.7, 0.03)))
save("chest", add((growl(0.4, 62, 95, 14, ((700, 260), (1700, 300))), 0.5, 0), *[(modal(0.1, [rng.uniform(700, 1500), rng.uniform(2000, 3000)], [45]), 0.4, i * 0.055) for i in range(7)]))
save("chest_open", verb(add((thump(0.4, 160, 45, 14, 9), 1.2, 0), (bp(noise(0.2), 300, 3000) * env(0.2, 0.001, 20), 1.0, 0), (chime([523.3, 784, 1046.5], 0.05, 0.9, 4), 0.6, 0.04)), 1.3, 0.25))
save("xp", modal(0.16, [1174.7, 2349, 3520], [24, 34, 46], [1, 0.4, 0.2]))
save("heal", add((modal(0.6, [392, 587.3, 784], [6, 7, 9]) * np.minimum(1, T(0.6) / 0.03), 0.8, 0), (squelch(0.2, 400, 1100, 30), 0.2, 0)))
save("tide", verb(add((whoosh(1.4, 180, 1600, 0.9, 1), 1.4, 0), (chime([293.7, 440, 587.3, 880], 0.1, 1.6, 2.4), 0.5, 0.1), (thump(1.0, 85, 34, 6, 4), 1.0, 0.25)), 2, 0.35))
save("level", verb(add((thump(0.8, 130, 40, 9, 5), 1.1, 0), (chime([293.7, 440, 587.3, 740, 880], 0.055, 1.7, 2.3), 0.7, 0), (bell_(146.8, 2, 1.5), 0.45, 0), (whoosh(0.5, 500, 3800, 1.4), 0.5, 0)), 2, 0.32))
save("pick", add((bell_(440, 0.7, 5), 0.6, 0), (thump(0.2, 150, 60, 20, 17), 0.9, 0), (click(), 0.4, 0)))
save("hover", add((modal(0.06, [1500, 2600], [75]), 0.5, 0), (click(), 0.25, 0)))
save("revive", verb(add((thump(1.6, 110, 28, 5, 2.4), 1.4, 0), (chime([220, 330, 440, 660, 880, 1320], 0.06, 2.4, 1.6), 0.8, 0), (whoosh(1.0, 400, 5000, 1.2), 0.7, 0)), 3, 0.42))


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
save("mus_ambient", stereo(L, wrap(np.concatenate([np.roll(L, int(0.017 * SR))]))), 0.7, q=3)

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
save("mus_drums", stereo(wrap(verb(bus(dr), 1.4, 0.2)), w=0.009), 0.8, q=3)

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
save("mus_dread", stereo(wrap(verb(bus(dd), 1.6, 0.22)), w=0.014), 0.72, q=3)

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
save("mus_boss", stereo(wrap(verb(bus(bs), 1.6, 0.22)), w=0.012), 0.8, q=3)

save("surge", verb(add((modal(3, [73.4, 110, 146.8, 155.6], [0.9, 1.1, 1.3]) * np.minimum(1, T(3) / 0.35), 1.2, 0), (growl(1.5, 73, 78, 11, ((300, 120), (700, 160))), 0.7, 0), (taiko(48, 1.4), 1.2, 0)), 2.6, 0.35))
save("boss", verb(add((taiko(40, 1.8), 1.6, 0), (taiko(40, 1.8), 1.3, 0.55), (sat(pad(73.4, 3.4, 1400, 0.012, 0.15) + pad(77.8, 3.4, 1400, 0.012, 0.15) + pad(110, 3.4, 1400, 0.012, 0.15), 2), 1.0, 0.55), (growl(1.9, 55, 88, 18), 1.1, 0.6)), 3, 0.35))
save("boss_die", verb(add((growl(2.2, 110, 48, 16), 1.2, 0), (thump(2.4, 100, 22, 3, 1.7), 1.8, 0), (lp(noise(2.4), 500) * env(2.4, 0.005, 2.2), 1.8, 0), (chime([293.7, 440, 587.3, 880], 0.14, 2.6, 1.4), 0.6, 0.9)), 3.2, 0.38))
save("victory", verb(add(*[(pad(f, 5, 1500, 0.006, 0.5), g, s) for f, g, s in ((146.8, 0.9, 0), (220, 0.7, 0), (293.7, 0.7, 0.5), (370, 0.6, 1.0), (440, 0.5, 1.5))], (chime([587.3, 740, 880, 1174.7], 0.25, 2.6, 1.3), 0.5, 1.0), (taiko(55, 1.5), 1.2, 0)), 3.5, 0.4))
save("defeat", verb(add(*[(pad(f, 5, 700, 0.008, 0.6), g, s) for f, g, s in ((73.4, 1, 0), (110, 0.6, 0), (155.6, 0.5, 0.8), (146.8, 0.6, 2.2))], (bell_(146.8, 4, 0.8), 0.6, 0.1), (bell_(138.6, 4, 0.8), 0.45, 2.0)), 3.5, 0.45))

(OUT / "index.json").write_text(json.dumps(sorted(set(names))))
print(len(names), "sounds", sum(f.stat().st_size for f in OUT.glob("*.ogg")) // 1024, "KB")
