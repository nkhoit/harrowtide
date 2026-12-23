"""Generate the game's sound effects with ElevenLabs, then trim, measure, pick, level and export them.

python tools/gen_sfx.py                                   request missing takes, measure, export
python tools/gen_sfx.py --only slam --redo slam:2         replace one take
python tools/gen_sfx.py --only slam --spare 3             also request three spare candidates to choose from
python tools/gen_sfx.py --pick "slam:1,4,5 crit:2,3"      keep these, in this order, and set the rest aside
python tools/gen_sfx.py --export                          only rebuild public/audio, spends nothing

art/sfx.json                  prompts, lengths, how many takes to keep, loudness at volume 1. A sound with a "mix" is layered from
                              other entries' takes, [take, LUFS, start in seconds, semitones] each; entries marked "part" are only used that way
art/sfx/raw/<name>_<n>.mp3    kept takes as delivered (committed); existing files are never requested again
art/sfx/{takes,rejected}      trimmed takes for listening, and discarded ones (ignored by git)
art/sfx/ledger.jsonl          credits charged per request; --budget caps what one run may spend
public/audio/sfx.ogg          every kept take back to back, so the game makes one request; index.json has [offset, bytes] per take

Needs numpy, ffmpeg and, to request anything, ELEVENLABS_API_KEY (environment, or the Windows user environment).
"""
import argparse, json, os, subprocess, sys, threading, time, urllib.error, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT, GAME = ROOT / "art/sfx", ROOT / "public/audio"
RAW, TAKES, REJECTED, LEDGER = OUT / "raw", OUT / "takes", OUT / "rejected", OUT / "ledger.jsonl"
URL = "https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_128"
SR = 44100
DOCUMENTED_RATE = 40  # credits per second, assumed until a request shows what is really charged


def api_key():
    k = os.environ.get("ELEVENLABS_API_KEY")
    if not k and sys.platform == "win32":
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, "Environment") as h:
                k = winreg.QueryValueEx(h, "ELEVENLABS_API_KEY")[0]
        except OSError:
            pass
    return k or sys.exit("ELEVENLABS_API_KEY is not set")


def ledger():
    return [json.loads(l) for l in LEDGER.read_text().splitlines()] if LEDGER.exists() else []


def request(key, model, name, take, s):
    # Several prompts take turns, so the takes differ in character and not only in detail.
    text = s["prompt"] if isinstance(s["prompt"], str) else s["prompt"][(take - 1) % len(s["prompt"])]
    body = {"text": text, "duration_seconds": s["seconds"], "prompt_influence": s["influence"], "model_id": model}
    r = urllib.request.Request(URL, json.dumps(body).encode(), {"xi-api-key": key, "Content-Type": "application/json"})
    for attempt in range(6):
        try:
            with urllib.request.urlopen(r, timeout=180) as resp:
                data, cost = resp.read(), resp.headers.get("character-cost")
            break
        except urllib.error.HTTPError as e:
            if e.code not in (429, 500, 502, 503) or attempt == 5:
                raise
            time.sleep(2 ** attempt)
    (RAW / f"{name}_{take}.mp3").write_bytes(data)
    # A missing header is charged at the documented rate so the cap still holds.
    row = {"name": name, "take": take, "prompt": text, "seconds": s["seconds"], "credits": int(cost) if cost else round(s["seconds"] * DOCUMENTED_RATE), "reported": bool(cost), "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    return row


# ---------------------------------------------------------------- audio
def decode(path):
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.float32).reshape(-1, 2).astype(np.float64)


def encode(path, x, codec=()):
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).round().astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(x.shape[1]), "-i", "-", *codec, str(path)], input=pcm, check=True)


def envelope(x, ms=5):
    """RMS level per sample in dB below the loudest moment."""
    n = int(SR * ms / 1000)
    p = np.convolve((x ** 2).mean(1), np.ones(n) / n, "same")
    return 10 * np.log10(p / (p.max() + 1e-20) + 1e-12)


def loudness(x):
    """Loudest 400 ms in LUFS (BS.1770 momentary). Short sounds are padded, so length counts as it does to the ear."""
    n = max(len(x), int(0.4 * SR)) + SR
    f = np.fft.rfftfreq(n, 1 / SR)
    z = np.exp(-2j * np.pi * f / SR)
    shelf = (1.53084123 - 2.65097830 * z + 1.16907559 * z ** 2) / (1 - 1.66365511 * z + 0.71259543 * z ** 2)
    high = (1 - 2 * z + z ** 2) / (1 - 1.98912696 * z + 0.98913700 * z ** 2)
    y = np.fft.irfft(np.fft.rfft(x, n, axis=0) * (shelf * high)[:, None], n, axis=0)
    w = int(0.4 * SR)
    c = np.concatenate([[0], np.cumsum((y ** 2).sum(1))])
    return float(-0.691 + 10 * np.log10((c[w:] - c[:-w]).max() / w + 1e-20))


def at_level(x, lufs, drive=4, ceiling=0.89):
    """Scale to a loudness, rounding off peaks that would pass the ceiling. More than `drive` dB of that would dull the hit, so it stays quieter instead."""
    peak = np.abs(x).max()
    gain = min(10 ** ((lufs - loudness(x)) / 20), ceiling / peak * 10 ** (drive / 20))
    y, knee = x * gain, 0.65 * ceiling
    if peak * gain > ceiling:
        m = np.abs(y)
        y = np.where(m > knee, np.sign(y) * (knee + (ceiling - knee) * np.tanh((m - knee) / (ceiling - knee))), y)
    return y


def trim(x, s):
    """Cut to the first real sound and to where it has died away."""
    e, hit = envelope(x), s["kind"] == "impact"
    # Impacts start on the blow itself: anything softer in front of it reads as lag.
    start = max(0, np.argmax(e > (-14 if hit else -34)) - int(SR * (0.002 if hit else 0.008)))
    end = min(len(x), np.nonzero(e > -46)[0][-1] + int(0.01 * SR), start + int(s["max"] * SR))
    y = x[start:end].copy()
    i, o = int(SR * 0.0015), min(len(y) // 2, int(SR * s.get("fade", 0.12)))
    y[:i] *= np.linspace(0, 1, i)[:, None]
    y[-o:] *= (np.cos(np.linspace(0, np.pi, o)) * 0.5 + 0.5)[:, None]
    return y / np.abs(y).max() * 10 ** (-1 / 20), start / SR


def measure(raw, y, cut, s):
    e, er = envelope(y), envelope(raw)
    last = np.nonzero(er > -46)[0][-1]
    mono = y.mean(1)
    P = np.abs(np.fft.rfft(mono)) ** 2
    f = np.fft.rfftfreq(len(mono), 1 / SR)
    # Separate hits: loud moments with a clear dip between them.
    hits, low, armed = 0, 0.0, True
    for v in e[::44]:
        low = min(low, v)
        if armed and v > -7:
            hits, armed, low = hits + 1, False, v
        elif not armed and v < -18:
            armed = True
    m = {
        "length": round(len(y) / SR, 3), "cut_ms": round(cut * 1000), "attack_ms": round(int(np.argmax(e > -3)) / SR * 1000, 1), "hits": hits,
        "raw_peak_db": round(20 * np.log10(np.abs(raw).max() + 1e-9), 1), "clipped": int((np.abs(raw) > 0.999).sum()),
        "lufs": round(loudness(y), 1), "centroid": round(float((P * f).sum() / P.sum())), "below_150": round(float(P[f < 150].sum() / P.sum()), 2), "above_4k": round(float(P[f > 4000].sum() / P.sum()), 2),
        "end_db": round(float(er[max(0, last - int(0.15 * SR)):max(1, last - int(0.05 * SR))].mean()), 1),
        "mono_loss_db": round(10 * np.log10((y ** 2).mean() / ((mono ** 2).mean() + 1e-12)), 1),
    }
    bad = []
    if m["attack_ms"] > s.get("attack", 45 if s["kind"] == "impact" else 400): bad.append("slow attack")
    if s["kind"] == "impact" and hits > s.get("hits", 1): bad.append(f"{hits} separate hits")
    if m["lufs"] < -20.5 and s["max"] > 0.32: bad.append("a click with little body")
    if m["end_db"] > -18 and s.get("fade", 0) < 0.5: bad.append("source stops abruptly")
    for k, (lo, hi) in s.get("expect", {}).items():
        if not lo <= m[k] <= hi: bad.append(f"{k} {m[k]} outside {lo}-{hi}")
    if m["clipped"] > 20: bad.append("clipped")
    if m["raw_peak_db"] < -24: bad.append("very quiet source")
    if m["length"] < 0.3 * s["max"]: bad.append("very short")
    if m["mono_loss_db"] > 4: bad.append("thins out in mono")
    return m, bad


def fetch(cfg, names, spare, budget):
    """Request what is missing, a few at a time, reserving credits before each call so the budget cannot be overrun."""
    key, lock, past = api_key(), threading.Lock(), ledger()
    rate = max((r["credits"] / r["seconds"] for r in past if r["reported"]), default=DOCUMENTED_RATE)
    state = {"spent": 0, "reserved": 0.0, "stop": None}
    jobs = [(n, t) for n in names if "mix" not in cfg["sounds"][n] for t in range(1, cfg["sounds"][n]["keep"] + spare + 1) if not (RAW / f"{n}_{t}.mp3").exists()]

    def job(j):
        name, take = j
        s = cfg["sounds"][name]
        cost = rate * s["seconds"] + 1
        with lock:
            if state["stop"] or state["spent"] + state["reserved"] + cost > budget:
                state["stop"] = state["stop"] or f"stopping before {name}_{take}: {state['spent']} credits spent, budget {budget}"
                return
            state["reserved"] += cost
        try:
            row = request(key, cfg["model"], name, take, s)
        except urllib.error.HTTPError as e:
            with lock:
                state["stop"] = f"{name}_{take}: HTTP {e.code} {e.read().decode(errors='replace')[:400]}"
            return
        with lock:
            state["reserved"] -= cost
            state["spent"] += row["credits"]
            with LEDGER.open("a") as f:
                f.write(json.dumps(row) + "\n")

    with ThreadPoolExecutor(3) as ex:
        list(ex.map(job, jobs))
    print(f"{len(jobs)} takes wanted, {state['spent']} credits spent, {state['spent'] + sum(r['credits'] for r in past)} in total")
    if state["stop"]:
        sys.exit(state["stop"])


def own_takes(name):
    # Compare the whole name: "boom_*" would also match boom_s_1.
    return sorted((f for f in RAW.glob("*.mp3") if f.stem.rsplit("_", 1)[0] == name), key=lambda f: int(f.stem.rsplit("_", 1)[1]))


def blend(cfg, layers):
    parts = []
    for take, lufs, at, semitones in layers:
        y, _ = trim(decode(RAW / f"{take}.mp3"), cfg["sounds"][take.rsplit("_", 1)[0]])
        to = np.arange(0, len(y) - 1, 2 ** (semitones / 12))
        y = np.stack([np.interp(to, np.arange(len(y)), c) for c in y.T], 1)
        parts.append((int(at * SR), y * 10 ** ((lufs - loudness(y)) / 20)))
    o = np.zeros((max(i + len(y) for i, y in parts), 2))
    for i, y in parts:
        o[i:i + len(y)] += y
    return o


def finished(cfg, name):
    """Every take of a sound as (name, source, trimmed audio, seconds cut from the front)."""
    s = cfg["sounds"][name]
    if "mix" in s:
        return [(f"{name}_{i}", x, *trim(x, s)) for i, m in enumerate(s["mix"], 1) for x in [blend(cfg, m)]]
    return [(f.stem, raw, *trim(raw, s)) for f in own_takes(name) for raw in [decode(f)]]


def process(cfg, names):
    path = OUT / "report.json"
    report = json.loads(path.read_text()) if path.exists() else {}
    for name in names:
        s = cfg["sounds"][name]
        for k in [k for k in report if k.rsplit("_", 1)[0] == name]:
            del report[k]
        for stem, raw, y, cut in finished(cfg, name):
            encode(TAKES / f"{stem}.flac", y)
            m, bad = measure(raw, y, cut, s)
            report[stem] = {**m, "flags": bad}
            print(f"{stem:14} {m['length']:.2f}s attack {m['attack_ms']:6.1f}ms hits {m['hits']} {m['lufs']:6.1f}LUFS centre {m['centroid']:5}Hz <150 {m['below_150']:.2f} >4k {m['above_4k']:.2f} mono {m['mono_loss_db']:.1f} end {m['end_db']:.0f}dB  {', '.join(bad)}")
    path.write_text(json.dumps(report, indent=1))


def set_aside(f):
    f.rename(REJECTED / f"{f.stem}_{time.time_ns()}.mp3")


def pick(cfg, spec):
    for part in spec.split():
        name, ids = part.split(":")
        chosen = [RAW / f"{name}_{i}.mp3" for i in ids.split(",")]
        assert name in cfg["sounds"] and all(f.exists() for f in chosen), part
        held = [f.rename(f.with_suffix(f".keep{i}")) for i, f in enumerate(chosen, 1)]
        for f in own_takes(name):
            set_aside(f)
        for i, f in enumerate(held, 1):
            f.rename(RAW / f"{name}_{i}.mp3")


def export(cfg):
    GAME.mkdir(parents=True, exist_ok=True)
    index, pack = {}, b""
    for name, s in cfg["sounds"].items():
        if s.get("part"):
            continue
        index[name] = []
        for stem, _, y, _ in finished(cfg, name):
            # Hits and casts are panned in the game, so only the big set pieces keep their own width.
            # A centred mono sound reaches each speaker 3 dB down, which the level has to make up for.
            y = at_level(y, s["level"], s.get("drive", 4)) if s.get("stereo") else at_level(np.repeat(y.mean(1, keepdims=True), 2, 1), s["level"] + 3, s.get("drive", 4))
            dst = TAKES / f"{stem}.ogg"
            encode(dst, y if s.get("stereo") else y[:, :1], ["-c:a", "libvorbis", "-q:a", "4", "-fflags", "+bitexact"])
            index[name].append([len(pack), dst.stat().st_size])
            pack += dst.read_bytes()
    (GAME / "sfx.ogg").write_bytes(pack)
    (GAME / "index.json").write_text(json.dumps(index, separators=(",", ":")))
    print(f"exported {sum(map(len, index.values()))} takes, {len(pack) // 1024} KB")


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--only"); a.add_argument("--redo", default=""); a.add_argument("--spare", type=int, default=0)
    a.add_argument("--budget", type=int, default=1000); a.add_argument("--pick"); a.add_argument("--export", action="store_true")
    a = a.parse_args()
    cfg = json.loads((ROOT / "art/sfx.json").read_text(encoding="utf8"))
    names = a.only.split(",") if a.only else list(cfg["sounds"])
    for d in (RAW, TAKES, REJECTED):
        d.mkdir(parents=True, exist_ok=True)
    if a.pick:
        pick(cfg, a.pick)
        names = [p.split(":")[0] for p in a.pick.split()]
    elif not a.export:
        for r in filter(None, a.redo.split(",")):
            if (RAW / f"{r.replace(':', '_')}.mp3").exists():
                set_aside(RAW / f"{r.replace(':', '_')}.mp3")
        fetch(cfg, names, a.spare, a.budget)
    if not a.export:
        process(cfg, names)
    if not a.spare:
        export(cfg)


if __name__ == "__main__":
    main()
