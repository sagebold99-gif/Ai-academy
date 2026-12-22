"""Voice-over and word timings for one video (track C, stage C2).

Reads a JSON file: {"segments": ["hook", "point 1", ...], "voice": "af_heart", "speed": 1.0, "lang": "en-us"}.
Writes a 24 kHz mono WAV and a JSON file with each segment's start and end, every spoken word's
start and end (for captions) and the loudness, so silent audio fails the quality check.

Free, local tools only: Kokoro-82M through kokoro-onnx (Apache-2.0 weights) and faster-whisper (MIT).
Usage: python narrate.py --in plan.json --model-dir models --out-wav voice.wav --out-json timing.json
"""

from __future__ import annotations

import argparse
import json
import math
import os
import sys
import wave

import numpy as np
from kokoro_onnx import Kokoro

GAP_SECONDS = 0.35  # a short pause between segments, so each card change lands between sentences
TAIL_SECONDS = 0.6


def to_int16(samples: np.ndarray) -> bytes:
    clipped = np.clip(samples, -1.0, 1.0)
    return (clipped * 32767.0).astype("<i2").tobytes()


def to_16k(samples: np.ndarray, rate: int) -> np.ndarray:
    if rate == 16000:
        return samples.astype(np.float32)
    n = int(round(len(samples) * 16000 / rate))
    src = np.arange(len(samples), dtype=np.float64) / rate
    dst = np.arange(n, dtype=np.float64) / 16000
    return np.interp(dst, src, samples).astype(np.float32)


def spread_words(segments: list[str], spans: list[dict]) -> list[dict]:
    """Rough word timings without a speech model: each segment's words share its audio by length."""
    words: list[dict] = []
    for text, span in zip(segments, spans):
        parts = text.split()
        weights = [len(p) + 2 for p in parts]
        total = float(sum(weights)) or 1.0
        t = span["start"]
        length = span["end"] - span["start"]
        for p, wgt in zip(parts, weights):
            d = length * wgt / total
            words.append({"start": round(t, 3), "end": round(t + d, 3), "word": p})
            t += d
    return words


def whisper_words(audio: np.ndarray, rate: int, model_name: str) -> list[dict]:
    """Word timings from the audio we just made (more exact than spreading words evenly). Whisper takes 16 kHz
    samples; handing it the array directly skips its file decoder (PyAV), whose API changes between versions."""
    from faster_whisper import WhisperModel

    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    found, _ = model.transcribe(to_16k(audio, rate), word_timestamps=True, language="en", vad_filter=False, beam_size=1)
    words = []
    for seg in found:
        for wd in seg.words or []:
            text = wd.word.strip()
            if text:
                words.append({"start": round(float(wd.start), 3), "end": round(float(wd.end), 3), "word": text})
    return words


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--in", dest="inp", required=True)
    ap.add_argument("--model-dir", required=True)
    ap.add_argument("--out-wav", required=True)
    ap.add_argument("--out-json", required=True)
    ap.add_argument("--whisper-model", default="base.en", help='"none" spreads each segment\'s words over its audio instead')
    args = ap.parse_args()

    with open(args.inp, encoding="utf-8") as f:
        plan = json.load(f)
    segments = [s.strip() for s in plan["segments"] if s and s.strip()]
    if not segments:
        print("no text to speak", file=sys.stderr)
        return 2

    kokoro = Kokoro(os.path.join(args.model_dir, "kokoro-v1.0.onnx"), os.path.join(args.model_dir, "voices-v1.0.bin"))
    voice = plan.get("voice") or "af_heart"
    speed = float(plan.get("speed") or 1.0)
    lang = plan.get("lang") or "en-us"

    pieces: list[np.ndarray] = []
    spans: list[dict] = []
    rate = 24000
    t = 0.0
    for text in segments:
        samples, rate = kokoro.create(text, voice=voice, speed=speed, lang=lang)
        samples = np.asarray(samples, dtype=np.float32)
        start = t
        t += len(samples) / rate
        spans.append({"start": round(start, 3), "end": round(t, 3)})
        pieces.append(samples)
        gap = np.zeros(int(rate * GAP_SECONDS), dtype=np.float32)
        pieces.append(gap)
        t += GAP_SECONDS
    pieces.append(np.zeros(int(rate * TAIL_SECONDS), dtype=np.float32))
    audio = np.concatenate(pieces)
    duration = len(audio) / rate

    with wave.open(args.out_wav, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(to_int16(audio))

    rms = float(np.sqrt(np.mean(np.square(audio)))) if len(audio) else 0.0
    rms_db = 20 * math.log10(rms) if rms > 0 else -120.0

    if args.whisper_model.lower() == "none":
        words = spread_words(segments, spans)
    else:
        words = whisper_words(audio, rate, args.whisper_model)

    with open(args.out_json, "w", encoding="utf-8") as f:
        json.dump({"duration": round(duration, 3), "rate": rate, "rms_db": round(rms_db, 1), "segments": spans, "words": words}, f)
    print(json.dumps({"duration": round(duration, 1), "segments": len(spans), "words": len(words)}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
