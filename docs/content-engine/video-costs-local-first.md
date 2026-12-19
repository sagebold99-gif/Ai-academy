# Making channel and course videos on a budget: local models first

- Status: **estimate**, written 2026-12-19. Prices checked on the providers' own pages that day, US$1 = about ₹92
  (same rate as [launch-costs-and-storage.md](../launch-costs-and-storage.md)), before the 18% GST Indian buyers pay on
  foreign digital services.
- Asked for by Rishi on 2026-12-19: cost and setup for using small language models to make videos for channel
  branding and courses, subscription costs of professional course-video tools, and a forecast. Rishi then asked to
  focus on cost reduction and local model deployment.
- Goes with [social-channels-automation.md](social-channels-automation.md).

![Cost, setup and forecast](video-costs-forecast.png)

## 1. Monthly volume assumed

60 Shorts and Reels (about 45 s), 4 long YouTube videos (about 7 min), 1 course (about 5 hours of finished video).
That is about 6 hours of narration a month (45 + 28 + 300 minutes).

## 2. Free local model for every job

| Job | Local, free | Runs on | Paid tool it replaces (monthly) |
|---|---|---|---|
| Scripts, summaries, course outlines, quiz questions | Llama 3.2 3B or a 7B model through Ollama; a free API tier as backup | GitHub runner now, the server later, a PC | Not needed |
| Narration | Kokoro-82M (Apache-2.0); check its Hindi voices | Any CPU | ElevenLabs Creator $22 (~121 min) or Pro $99 (~600 min) |
| Subtitles and word captions | faster-whisper (MIT) | Any CPU | Descript Hobbyist $16 to $24 |
| Slides, thumbnails, carousels | Brand templates (Remotion, Pillow); FLUX.1 schnell for pictures | CPU; GPU for pictures | Canva Pro ₹500 |
| Background clips | Wan 2.2 TI2V-5B (Apache-2.0): a 5 s 720p clip in under 9 minutes on a 24 GB GPU; or free Pexels stock | Rented RTX 4090, $0.89 an hour | AI video credit plans |
| Presenter on screen | Rishi on camera with OBS; open lip-sync models are early, test first | PC and webcam | HeyGen Creator $29 or Pro $49; Synthesia Starter $19 (~12 min) or Pro $89 (~60 min) |
| Editing and final video | FFmpeg and Remotion templates (Remotion free up to 3 people); DaVinci Resolve free | CPU | Descript Creator $24 to $35 |

## 3. Three ways to run it

| Option | Monthly | Year one | What it is |
|---|---|---|---|
| **Local-first (recommended)** | about ₹819 | about ₹9,800 | All software free; about 10 rented GPU hours for clips and pictures; the server is already in the launch budget; Rishi narrates courses, Kokoro narrates the channels |
| Local + 1 paid voice | about ₹2,843 | about ₹34,100 | Local-first plus ElevenLabs Creator ($22) for channel narration |
| All paid tools | about ₹16,324 | about ₹1.96 lakh | ElevenLabs Pro $99, HeyGen Pro $49, Descript Creator $24 (yearly rate), Canva Pro ₹500. HeyGen doesn't publish minutes per credit, so 5 course hours may need a bigger plan |

If course output doubles, local-first adds about ₹330 a month (more GPU hours); the paid stack moves to ElevenLabs
Scale ($299), since narration passes 600 minutes.

## 4. Buy a GPU or rent one

- RTX 4060 Ti 16 GB: lowest Indian listing ₹41,499 on 2026-12-19 (out of stock). Runs a 7B model, FLUX pictures,
  Kokoro and whisper, but not Wan 2.2 at 720p, which needs 24 GB.
- Renting an RTX 4090 for 10 hours a month costs about ₹819, so buying pays back after about 4 years.
- Decision: rent by the hour and stop the machine after each batch; use a PC Rishi already owns if it has a GPU.

## 5. Setup, cheapest first

1. Now, ₹0: turn on the local Llama in the news worker (PR #6 setting `CONTENT_LLM_MODE=ollama`,
   `CONTENT_LLM_MODEL=llama3.2:3b`).
2. Optional: install Ollama and Kokoro on a PC for course scripts and narration batches.
3. At launch: the video worker moves to the MilesWeb server with the other services, no extra cost.
4. When videos start (stage C2): a RunPod account, Rishi's to open, topped up a little at a time.
5. Courses: record screen and camera with OBS, captions by faster-whisper, AI voice only for fixes.

## 6. Sources (checked 2026-12-19)

- [ElevenLabs pricing](https://elevenlabs.io/pricing), [HeyGen pricing](https://www.heygen.com/en-in/pricing),
  [Synthesia pricing](https://www.synthesia.io/pricing) (first-month holiday offers end 21 Dec),
  [Descript pricing](https://www.descript.com/pricing), [Canva India pricing](https://www.canva.com/en_in/pricing/),
  [RunPod pricing](https://www.runpod.io/pricing)
- Hugging Face model cards: [Wan2.2-TI2V-5B](https://huggingface.co/Wan-AI/Wan2.2-TI2V-5B),
  [Kokoro-82M](https://huggingface.co/hexgrad/Kokoro-82M)
- [gpuprix.com, RTX 4060 Ti 16 GB in India](https://gpuprix.com/india/gpus/geforce-rtx-4060-ti-16gb)
- Volumes and GPU hours are estimates; re-check prices before buying anything.
