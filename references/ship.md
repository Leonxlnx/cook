| Version | Summary |
| :--- | :--- |
| `20261214.01` | Add `ffmpeg` audio loudness/clipping checks, native multimodal final-clip inspection, and expanded secret/path privacy scan. |

# Ship

## Before the final render

- **Hard gate:** the user explicitly approved the stills in chat. Never start without approval.
- Test the pipeline at final settings on a 3 to 5 second segment: verify frames, timing, audio sync, and playback.
- Measure seconds per frame and estimate total wall-clock render time. Include the estimate in your progress note (4K offline renders on laptop GPUs can take hours).
- **Resumable frame output:** write numbered frames to disk and skip already-rendered valid frames on restart so a crash or interruption never loses progress.
- Encode at the end and mux audio:
  ```bash
  ffmpeg -framerate 30 -i frames/%05d.png -i music.wav \
    -c:v libx264 -pix_fmt yuv420p -crf 16 \
    -c:a aac -b:a 320k -shortest -movflags +faststart final.mp4
  ```

## Video spec (X / social showcases)

- **First frame = thumbnail:** must look compelling on its own. Treat the first 1.5 seconds as the cover image.
- **Best scene first:** open strong, then reveal scale progressively (e.g., rising past foreground geometry into the vista).
- **Pacing:** a fresh angle or location every 6 to 7 seconds, mixing slow and brisk rhythms, with purposeful transitions.
- **Camera:** slow, cinematic motion (drone-like feel is fine, with zero drone HUD/UI and zero drone audio).
- **No text on screen** (unless `BRIEF.md` asks for a product launch video with titles).
- **Sound:** properly licensed free music, credited, plus natural ambience where it fits.
- **Length & format:** 30 to 60 seconds (~1 minute for world showcases). 1080p 30fps is plenty for X; render 4K or ultrawide only if `BRIEF.md` specifies it.

## Verify the final file

Measure, never assume:

1. **Stream & container metadata:**
   ```bash
   ffprobe -v error \
     -show_entries stream=codec_type,codec_name,width,height,r_frame_rate:format=duration \
     -of compact final.mp4
   ```
   Confirm resolution, fps, duration, and presence of the audio stream (when expected).

2. **Audio levels & clipping (when audio is present):**
   ```bash
   ffmpeg -hide_banner -i final.mp4 -af volumedetect -f null -
   ```
   Verify `max_volume` does not clip (ideally `<= -0.5 dB`) and `mean_volume` is audible and balanced.

3. **Visual & audible inspection:**
   - Export the first frame (`ffmpeg -y -i final.mp4 -frames:v 1 cook/first_frame.png`) and inspect it at full size.
   - Generate a contact sheet (`ffmpeg -y -i final.mp4 -vf "fps=1,scale=480:-1,tile=6x5" cook/final_sheet_%02d.png`).
   - **In Antigravity / Gemini:** also inspect `final.mp4` directly with `read_file` to verify real-time motion smoothness, cuts, and audio sync by eye and ear.
   - Deliver the contact sheet, first frame, verified `ffprobe` numbers, and file path to the user.

## Public repo

Only push or publish if `BRIEF.md` explicitly allows it. Otherwise prepare everything locally and report that it is ready to review.

- **README:** what it is, hero image or GIF, reference-vs-render comparison, how to run, and how to render.
- **`docs/PROMPT.md`:** the user's real prompt merged across their messages and lightly cleaned without rewriting intent. Record the model, harness, key settings, and number of references.
- **Credits:** music, SFX, any external assets, and libraries.
- **Honest numbers:** measured or derived from logs (explicitly marking any estimates): total hours, subagents (total + peak parallel), lines of code, token/cost estimates if readable, hardware, and final render time.
- **References:** publish only references the user created or owns (e.g., their own generated images). Never publish or name third-party clips or product screenshots.
- **`cook/` is working state:** keep it out of public repos unless the user explicitly asks to include it (and never include third-party references or blind keys).

Example of honest numbers (from the original Athenaion demo by Leon Lin):
- 9 AI-generated reference images
- ~45h total, 55 subagents (up to 12 parallel)
- ~45k lines of JS, ~11M output tokens (~$1.8k–$2.3k API-equivalent)
- 4K render on an integrated AMD Radeon 780M

## Privacy scan before anything goes public

Run an expanded scan across the entire repo, `docs/PROMPT.md`, and `README.md` before committing or pushing publicly:

```bash
git grep -nIE "(sk-[A-Za-z0-9_-]{16,}|AIza[0-9A-Za-z_-]{35}|gh[pousr]_[A-Za-z0-9_]{20,}|github_pat_[A-Za-z0-9_]+|AKIA[0-9A-Z]{16}|api[_-]?key|secret|token|BEGIN [A-Z ]*PRIVATE KEY|/Users/[^/]+/|/home/[^/]+/)"
```

- **Prompts are the riskiest file:** pasted logs or prompts often contain keys, local user home paths, or email addresses. Scrub them and tell the user to rotate any exposed credential.
- Verify `.gitignore` covers `.env*`, render frame caches, large output videos, and `cook/` (unless intentionally tracked).

## The post

Publishing is always the user's action. If asked, draft a concise post: what was built, whether it is 100% procedural code, the model and harness, honest time/numbers, and the repo link.
