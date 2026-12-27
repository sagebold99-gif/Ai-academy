# Course explainer videos

Makes a short animated explainer (about 2 minutes, 1280x720, H.264 + AAC, burned-in captions) from a script file.
Every frame is drawn in code with Pillow and the narration is a synthetic voice, so there are no actors, stock footage
or paid tools. First used for the Forward Deployed AI Engineer course (one video a week, 2026-12-25).

The scripts for paid courses are course content, so they are kept with the course's private files, not in this public
repo. Only the format ([SPEC.md](SPEC.md)) and the renderer live here.

## Run

1. Python 3.11+ with `pip install pillow numpy kokoro-onnx soundfile`, and `ffmpeg` on the path.
2. Download the voice model files `kokoro-v1.0.onnx` and `voices-v1.0.bin` from
   https://github.com/thewh1teagle/kokoro-onnx/releases (tag `model-files-v1.0`) into one folder.
3. `python3 -I render.py week.json week.mp4 --voices /path/to/that/folder`

A video takes about a minute on 4 cores. The Inter font is read from `/usr/share/fonts/opentype/inter/`.

## How a video is built

- Each sentence of narration is voiced separately, so captions and on-screen reveals follow the voice exactly.
- Beat types: title, bullets, checklist, flow, compare, number, quote, end (see SPEC.md).
- Colours follow the site's dark theme with the `sky` accent.
- The footer names the course and the unit ("Week" or "Module") from the script, see SPEC.md.
- Voices: each video can use a different Kokoro voice (`voice` in the script). Voices starting `bf_`/`bm_` are read
  with a British accent. The 2026-12-27 videos rotate eight voices so neighbouring modules sound different.

## Where the videos go

A lesson's video slot takes a YouTube id or an https URL (`lesson_content.video_provider`, `video_ref`), set in
Instructor > Courses > lesson. Paid-course videos should not go in `apps/web/public/`, which is public and
part of this repo.
