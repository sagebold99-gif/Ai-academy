"""Render one animated explainer video from a week script (see SPEC.md).

Usage: python3 -I render.py <script.json> <out.mp4> [--voices DIR]
Draws every frame with Pillow, voices the narration with Kokoro (offline), and muxes with ffmpeg.
"""
import json, math, os, re, subprocess, sys, tempfile, wave
import numpy as np
from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1280, 720, 30
FONT_DIR = "/usr/share/fonts/opentype/inter/"
BG = (11, 18, 32); PANEL = (20, 31, 52); PANEL2 = (27, 41, 66)
TEXT = (236, 242, 250); MUTED = (148, 163, 184); ACCENT = (56, 189, 248); ACCENT2 = (125, 211, 252)
GOOD = (74, 222, 128); WARN = (251, 146, 60)
PAD_AFTER = 0.55  # silence after each beat, seconds
GAP = 0.18        # silence between sentences


def font(weight, size, display=False):
    name = ("InterDisplay-" if display else "Inter-") + weight + ".otf"
    return ImageFont.truetype(os.path.join(FONT_DIR, name), size)


F = {
    "kicker": font("SemiBold", 26), "title": font("Bold", 64, True), "h": font("Bold", 46, True),
    "item": font("Medium", 34), "small": font("Medium", 22), "cap": font("Medium", 28),
    "num": font("Black", 150, True), "quote": font("SemiBold", 44, True), "box": font("SemiBold", 26),
    "label": font("Bold", 28),
}


def ease(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def wrap(text, fnt, width, draw):
    words, lines, cur = text.split(), [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if draw.textlength(test, font=fnt) <= width or not cur:
            cur = test
        else:
            lines.append(cur); cur = w
    if cur:
        lines.append(cur)
    return lines


def blend(c, a, bg=BG):
    return tuple(int(bg[i] + (c[i] - bg[i]) * a) for i in range(3))


# ---------------------------------------------------------------- audio
def sentences(text):
    parts = re.split(r"(?<=[.!?])\s+", text.strip())
    return [p for p in parts if p]


def tts_beats(beats, voice, voices_dir, tmp):
    from kokoro_onnx import Kokoro
    k = Kokoro(os.path.join(voices_dir, "kokoro-v1.0.onnx"), os.path.join(voices_dir, "voices-v1.0.bin"))
    sr = 24000
    out, timeline, t = [], [], 0.0
    for b in beats:
        start = t
        caps = []
        for s in sentences(b["narration"]):
            samples, sr = k.create(s, voice=voice, speed=1.0, lang="en-gb" if voice.startswith("b") else "en-us")
            dur = len(samples) / sr
            caps.append((t, t + dur, s))
            out.append(samples.astype(np.float32)); t += dur
            out.append(np.zeros(int(GAP * sr), np.float32)); t += GAP
        out.append(np.zeros(int(PAD_AFTER * sr), np.float32)); t += PAD_AFTER
        timeline.append({"start": start, "end": t, "caps": caps})
    audio = np.concatenate(out)
    peak = float(np.max(np.abs(audio))) or 1.0
    audio = (audio / peak * 0.89 * 32767).astype(np.int16)
    path = os.path.join(tmp, "voice.wav")
    with wave.open(path, "wb") as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(audio.tobytes())
    return path, timeline, t


# ---------------------------------------------------------------- drawing helpers
# Footer text; render() fills it from the script ("course", "unit"). Defaults keep old FDE scripts working.
FOOTER = {"course": "Forward Deployed AI Engineer", "unit": "Week"}


def background(d, t, week, total, now):
    # faint dot grid drifting slowly
    off = (now * 6) % 40
    for x in range(-40, W + 40, 40):
        for y in range(-40, H + 40, 40):
            d.point((x + off, y + off / 2), fill=(30, 44, 70))
    d.text((48, H - 46), f"Ship AI Academy  ·  {FOOTER['course']}  ·  {FOOTER['unit']} {week}", font=F["small"], fill=MUTED)
    d.rectangle((0, H - 6, W, H), fill=PANEL)
    d.rectangle((0, H - 6, int(W * now / total), H), fill=ACCENT)


def heading(d, text, a, y=70):
    d.text((80, y + (1 - a) * 20), text, font=F["h"], fill=blend(TEXT, a))
    d.rectangle((80, y + 66, 80 + int(90 * a), y + 71), fill=ACCENT)


def caption(img, d, caps, now):
    cur = next((c for c in caps if c[0] - 0.05 <= now <= c[1] + GAP), None)
    if not cur:
        return
    lines = wrap(cur[2], F["cap"], W - 260, d)[:3]
    lh = 38
    hgt = lh * len(lines) + 24
    y0 = H - 70 - hgt
    over = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    wmax = max(d.textlength(l, font=F["cap"]) for l in lines)
    x0 = (W - wmax) / 2 - 20
    od.rounded_rectangle((x0, y0, x0 + wmax + 40, y0 + hgt), 14, fill=(5, 10, 20, 200))
    img.alpha_composite(over)
    for i, l in enumerate(lines):
        lw = d.textlength(l, font=F["cap"])
        d.text(((W - lw) / 2, y0 + 12 + i * lh), l, font=F["cap"], fill=TEXT)


def reveal_times(n, dur, first=0.35, span=0.62):
    if n <= 1:
        return [first]
    return [first + i * (dur * span - first) / (n - 1) for i in range(n)]


def check_mark(d, x, y, s, a, col):
    if a <= 0:
        return
    p1, p2, p3 = (x, y + s * 0.55), (x + s * 0.38, y + s * 0.9), (x + s, y + s * 0.1)
    if a < 0.5:
        k = a / 0.5
        d.line([p1, (p1[0] + (p2[0] - p1[0]) * k, p1[1] + (p2[1] - p1[1]) * k)], fill=col, width=6)
    else:
        k = (a - 0.5) / 0.5
        d.line([p1, p2, (p2[0] + (p3[0] - p2[0]) * k, p2[1] + (p3[1] - p2[1]) * k)], fill=col, width=6, joint="curve")


# ---------------------------------------------------------------- beat renderers (lt = local time, dur = beat length)
def r_title(d, b, lt, dur):
    a = ease(lt / 0.7)
    d.text((80, 230 - (1 - a) * 30), b.get("kicker", ""), font=F["kicker"], fill=blend(ACCENT, a))
    y = 280
    for line in wrap(b["title"], F["title"], W - 200, d):
        d.text((80, y + (1 - a) * 40), line, font=F["title"], fill=blend(TEXT, a)); y += 78
    d.rectangle((80, y + 20, 80 + int(220 * ease((lt - 0.4) / 0.8)), y + 26), fill=ACCENT)


def r_bullets(d, b, lt, dur, ticks=False):
    heading(d, b["heading"], ease(lt / 0.5))
    items = b["items"]
    ts = reveal_times(len(items), dur)
    for i, (it, t0) in enumerate(zip(items, ts)):
        a = ease((lt - t0) / 0.45)
        if a <= 0:
            continue
        y = 176 + i * 80
        x = 80 + (1 - a) * 40
        d.rounded_rectangle((x, y, x + 900, y + 64), 16, fill=blend(PANEL, a))
        if ticks:
            d.rounded_rectangle((x + 20, y + 14, x + 56, y + 50), 8, outline=blend(MUTED, a), width=3)
            check_mark(d, x + 26, y + 18, 26, ease((lt - t0 - 0.35) / 0.4), GOOD)
        else:
            d.ellipse((x + 26, y + 24, x + 42, y + 40), fill=blend(ACCENT, a))
        d.text((x + 74, y + 12), it, font=F["item"], fill=blend(TEXT, a))


def r_flow(d, b, lt, dur):
    heading(d, b["heading"], ease(lt / 0.5))
    steps = b["steps"]
    n = len(steps)
    gap = 46
    bw = min(210, (W - 160 - gap * (n - 1)) // n)
    total = bw * n + gap * (n - 1)
    x0 = (W - total) // 2
    y = 250
    ts = reveal_times(n, dur)
    for i, (s, t0) in enumerate(zip(steps, ts)):
        a = ease((lt - t0) / 0.4)
        x = x0 + i * (bw + gap)
        if i > 0:
            la = ease((lt - t0 + 0.25) / 0.35)
            xs = x - gap + 6
            d.line((xs, y + 60, xs + (gap - 14) * la, y + 60), fill=ACCENT, width=4)
            if la > 0.9:
                d.polygon([(x - 6, y + 60), (x - 16, y + 52), (x - 16, y + 68)], fill=ACCENT)
        if a <= 0:
            continue
        sc = 0.85 + 0.15 * a
        cx, cy = x + bw / 2, y + 60
        hw, hh = bw / 2 * sc, 60 * sc
        d.rounded_rectangle((cx - hw, cy - hh, cx + hw, cy + hh), 18, fill=blend(PANEL2, a), outline=blend(ACCENT, a), width=3)
        d.text((cx, cy - 34), str(i + 1), font=F["small"], fill=blend(ACCENT2, a), anchor="mm")
        lines = wrap(s, F["box"], bw - 24, d)
        for j, l in enumerate(lines[:2]):
            d.text((cx, cy + 4 + j * 30 - (len(lines[:2]) - 1) * 15), l, font=F["box"], fill=blend(TEXT, a), anchor="mm")
    # a dot travelling along the flow once everything is shown
    done = ts[-1] + 0.5
    if lt > done and n > 1:
        p = ((lt - done) / 2.2) % 1.0
        xd = x0 + bw / 2 + p * (total - bw)
        d.ellipse((xd - 9, y + 151, xd + 9, y + 169), fill=ACCENT)


def r_compare(d, b, lt, dur):
    heading(d, b["heading"], ease(lt / 0.5))
    sides = [(b["left"], WARN, 80), (b["right"], GOOD, 660)]
    n = max(len(b["left"]["items"]), len(b["right"]["items"]))
    ts = reveal_times(2 * n + 2, dur)
    k = 0
    for side, col, x in sides:
        a = ease((lt - ts[k]) / 0.45); k += 1
        if a > 0:
            d.rounded_rectangle((x, 176 + (1 - a) * 30, x + 540, 496), 20, fill=blend(PANEL, a))
            d.rounded_rectangle((x + 24, 196, x + 24 + 14, 230), 4, fill=blend(col, a))
            d.text((x + 52, 194), side["label"], font=F["label"], fill=blend(col, a))
        for i, it in enumerate(side["items"]):
            ia = ease((lt - ts[k]) / 0.4); k += 1
            if ia > 0:
                for j, l in enumerate(wrap(it, F["item"], 470, d)[:2]):
                    d.text((x + 30 + (1 - ia) * 20, 252 + i * 76 + j * 36), l, font=F["item"], fill=blend(TEXT, ia))
        k = n + 1 if side is b["left"] else k


def r_number(d, b, lt, dur):
    a = ease(lt / 0.6)
    val = b["value"]
    m = re.search(r"[\d][\d,\.]*", val)
    shown = val
    if m:
        raw = m.group(0).replace(",", "")
        try:
            target = float(raw)
            p = ease((lt - 0.2) / 1.2)
            cur = target * p
            dec = len(raw.split(".")[1]) if "." in raw else 0
            txt = f"{cur:,.{dec}f}" if "," in m.group(0) else f"{cur:.{dec}f}"
            shown = val[:m.start()] + txt + val[m.end():]
        except ValueError:
            pass
    d.text((W / 2, 260 - (1 - a) * 20), shown, font=F["num"], fill=blend(ACCENT, a), anchor="mm")
    ca = ease((lt - 0.8) / 0.6)
    for i, l in enumerate(wrap(b.get("caption", ""), F["h"], W - 240, d)[:2]):
        d.text((W / 2, 390 + i * 56), l, font=F["h"], fill=blend(TEXT, ca), anchor="mm")


def r_quote(d, b, lt, dur):
    a = ease(lt / 0.6)
    d.text((110, 120), "\u201c", font=font("Black", 160, True), fill=blend(ACCENT, a))
    y = 220
    lines = wrap(b["text"], F["quote"], W - 300, d)
    for i, l in enumerate(lines):
        la = ease((lt - 0.2 - i * 0.25) / 0.5)
        d.text((150 + (1 - la) * 20, y + i * 60), l, font=F["quote"], fill=blend(TEXT, la))
    wa = ease((lt - 0.4 - len(lines) * 0.25) / 0.5)
    d.text((150, y + len(lines) * 60 + 24), "— " + b.get("who", ""), font=F["item"], fill=blend(MUTED, wa))


def r_end(d, b, lt, dur):
    a = ease(lt / 0.6)
    d.text((80, 230), b["title"], font=F["kicker"], fill=blend(ACCENT, a))
    y = 280
    for l in wrap(b.get("text", ""), F["title"], W - 200, d):
        d.text((80, y + (1 - a) * 30), l, font=F["title"], fill=blend(TEXT, a)); y += 78
    d.rectangle((80, y + 20, 80 + int(220 * ease((lt - 0.4) / 0.8)), y + 26), fill=ACCENT)


R = {"title": r_title, "bullets": r_bullets, "checklist": lambda d, b, lt, dur: r_bullets(d, b, lt, dur, True),
     "flow": r_flow, "compare": r_compare, "number": r_number, "quote": r_quote, "end": r_end}


def render(script_path, out_path, voices_dir):
    s = json.load(open(script_path, encoding="utf-8"))
    beats = s["beats"]
    FOOTER["course"] = s.get("course", FOOTER["course"])
    FOOTER["unit"] = s.get("unit", FOOTER["unit"])
    with tempfile.TemporaryDirectory() as tmp:
        wav, tl, total = tts_beats(beats, s.get("voice", "af_heart"), voices_dir, tmp)
        caps = [c for t in tl for c in t["caps"]]
        nframes = int(math.ceil(total * FPS))
        cmd = ["ffmpeg", "-y", "-loglevel", "error", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
               "-i", "-", "-i", wav, "-c:v", "libx264", "-preset", "medium", "-crf", "23", "-pix_fmt", "yuv420p",
               "-c:a", "aac", "-b:a", "96k", "-movflags", "+faststart", "-shortest", out_path]
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        bi = 0
        for f in range(nframes):
            now = f / FPS
            while bi < len(tl) - 1 and now >= tl[bi]["end"]:
                bi += 1
            b, seg = beats[bi], tl[bi]
            lt, dur = now - seg["start"], seg["end"] - seg["start"]
            img = Image.new("RGBA", (W, H), BG + (255,))
            d = ImageDraw.Draw(img)
            background(d, lt, s["week"], total, now)
            R[b["type"]](d, b, lt, dur)
            # fade between beats
            fade = min(ease(lt / 0.25), ease((dur - lt) / 0.25))
            if fade < 1:
                img = Image.blend(Image.new("RGBA", (W, H), BG + (255,)), img, fade)
                d = ImageDraw.Draw(img)
                background(d, lt, s["week"], total, now)
            caption(img, d, caps, now)
            p.stdin.write(img.convert("RGB").tobytes())
        p.stdin.close(); p.wait()
        if p.returncode:
            raise SystemExit("ffmpeg failed")
        # poster: the title beat, 1.5 s in
    return total


if __name__ == "__main__":
    args = sys.argv[1:]
    vd = "/home/claude/gen/voices"
    if "--voices" in args:
        i = args.index("--voices"); vd = args[i + 1]; del args[i:i + 2]
    t = render(args[0], args[1], vd)
    print(f"{args[1]} {t:.1f}s")
