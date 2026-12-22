"""Generate sound effects with ElevenLabs, several takes each, then trim, level and measure them.

python tools/gen_sfx.py [--only slam,gib] [--redo gib:2,slam:4] [--budget 1000] [--process-only]

art/sfx.json                     prompts, lengths and take counts
art/sfx/raw/<name>_<n>.mp3       as delivered; existing files are never requested again
art/sfx/takes/<name>_<n>.flac    silence trimmed, faded, peak at -1 dBFS
art/sfx/ledger.jsonl             credits charged per request; --budget caps the running total
art/sfx/report.json              measurements

Needs numpy, ffmpeg and ELEVENLABS_API_KEY (environment, or the Windows user environment).
--redo moves the old take to art/sfx/rejected before asking for a new one.
"""
import argparse, json, os, subprocess, sys, time, urllib.error, urllib.request
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "art/sfx"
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
    with urllib.request.urlopen(r, timeout=120) as resp:
        data, cost = resp.read(), resp.headers.get("character-cost")
    (RAW / f"{name}_{take}.mp3").write_bytes(data)
    # A missing header is charged at the documented rate so the cap still holds.
    row = {"name": name, "take": take, "prompt": text, "seconds": s["seconds"], "credits": int(cost) if cost else round(s["seconds"] * DOCUMENTED_RATE), "reported": bool(cost), "at": time.strftime("%Y-%m-%dT%H:%M:%S")}
    with LEDGER.open("a") as f:
        f.write(json.dumps(row) + "\n")
    return row["credits"]


# ---------------------------------------------------------------- audio
def decode(path):
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-f", "f32le", "-ac", "2", "-ar", str(SR), "-"], capture_output=True, check=True).stdout
    return np.frombuffer(pcm, np.float32).reshape(-1, 2).astype(np.float64)


def encode(path, x):
    path.parent.mkdir(parents=True, exist_ok=True)
    pcm = (np.clip(x, -1, 1) * 32767).round().astype("<i2").tobytes()
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "s16le", "-ar", str(SR), "-ac", str(x.shape[1]), "-i", "-", str(path)], input=pcm, check=True)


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
    if m["lufs"] < -20.5: bad.append("a click with little body")
    if m["end_db"] > -18 and s.get("fade", 0) < 0.5: bad.append("source stops abruptly")
    for k, (lo, hi) in s.get("expect", {}).items():
        if not lo <= m[k] <= hi: bad.append(f"{k} {m[k]} outside {lo}-{hi}")
    if m["clipped"] > 20: bad.append("clipped")
    if m["raw_peak_db"] < -24: bad.append("very quiet source")
    if m["length"] < 0.3 * s["max"]: bad.append("very short")
    if m["mono_loss_db"] > 4: bad.append("thins out in mono")
    return m, bad


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--only"); a.add_argument("--redo", default=""); a.add_argument("--takes", type=int)
    a.add_argument("--budget", type=int, default=1000); a.add_argument("--process-only", action="store_true")
    a = a.parse_args()
    cfg = json.loads((ROOT / "art/sfx.json").read_text(encoding="utf8"))
    names = a.only.split(",") if a.only else list(cfg["sounds"])
    for d in (RAW, TAKES, REJECTED):
        d.mkdir(parents=True, exist_ok=True)
    for r in filter(None, a.redo.split(",")):
        old = RAW / f"{r.replace(':', '_')}.mp3"
        if old.exists():
            old.rename(REJECTED / f"{old.stem}_{int(time.time())}.mp3")

    if not a.process_only:
        key = api_key()
        for name in names:
            s = cfg["sounds"][name]
            for t in range(1, (a.takes or s.get("takes", cfg["takes"])) + 1):
                if (RAW / f"{name}_{t}.mp3").exists():
                    continue
                past = ledger()
                spent = sum(r["credits"] for r in past)
                rate = max((r["credits"] / r["seconds"] for r in past if r["reported"]), default=DOCUMENTED_RATE)
                if spent + rate * s["seconds"] > a.budget:
                    sys.exit(f"stopping before {name}_{t}: {spent} credits spent, budget {a.budget}")
                try:
                    c = request(key, cfg["model"], name, t, s)
                except urllib.error.HTTPError as e:
                    sys.exit(f"{name}_{t}: HTTP {e.code} {e.read().decode(errors='replace')[:400]}")
                print(f"{name}_{t} {c} credits, {spent + c} total", flush=True)

    report = {}
    for f in sorted(RAW.glob("*.mp3")):
        name = f.stem.rsplit("_", 1)[0]
        if name not in cfg["sounds"]:
            continue
        s, raw = cfg["sounds"][name], decode(f)
        y, cut = trim(raw, s)
        encode(TAKES / f"{f.stem}.flac", y)
        m, bad = measure(raw, y, cut, s)
        report[f.stem] = {**m, "flags": bad}
        if name in names:
            print(f"{f.stem:14} {m['length']:.2f}s cut {m['cut_ms']:3}ms attack {m['attack_ms']:6.1f}ms hits {m['hits']} raw {m['raw_peak_db']:6.1f}dB {m['lufs']:6.1f}LUFS centre {m['centroid']:5}Hz <150 {m['below_150']:.2f} >4k {m['above_4k']:.2f} mono {m['mono_loss_db']:.1f} end {m['end_db']:.0f}dB  {', '.join(bad)}")
    (OUT / "report.json").write_text(json.dumps(report, indent=1))
    print("credits spent so far:", sum(r["credits"] for r in ledger()))


if __name__ == "__main__":
    main()
