| Version | Summary |
| :--- | :--- |
| `20261214.01` | Add native multimodal audio review (Gemini `read_file`) + `ffmpeg` loudness checks, and generalize hardware/offline rendering beyond Radeon 780M. |

# Rules

Defaults for every Cook run. `cook/BRIEF.md` can override any of them, and the user's own bans add to this list.

## Assets

- **Zero external assets by default:** every mesh, texture, shader, and effect is generated in code, with no downloaded models, textures, HDRIs, or image files.
- **Why:** when the point is the code-only flex (3D worlds, procedural films), building everything in code forces real craft instead of pasting stock assets.
- `BRIEF.md` can relax this rule (e.g., product launch videos or client UI builds).
- Whenever any external asset is used, credit it explicitly in the README and credits section. Never hide it.

## Sound

- **Code-made music and SFX** are allowed only if they genuinely hold up. Procedural synthesis often sounds thin or cheap, especially in launch videos.
- Otherwise use free, properly licensed sound libraries and music. Verify the license permits the intended use and credit artist and source in the README and post.
- **Reviewing sound:**
  - **On natively multimodal models (Antigravity / Gemini):** listen to rendered `.wav`, `.mp3`, or `.mp4` audio directly via `read_file` to judge mix balance, tone quality, cheap-synth tells, and cut sync.
  - **On text/image-only harnesses:** use an audio review tool if installed (e.g., `earshot`), or state plainly `"not reviewed by ear"` in `ROUNDS.md`.
  - **Always run objective audio measurements** via `ffmpeg` (`volumedetect` / `ebur128`) to verify no clipping (`max_volume < -0.5 dB`), sensible loudness (`-14` to `-18 LUFS` for web/X), and proper duration/sync.

## Launch and product videos

- The zero-asset rule usually flips here: real logos, real product screens, and real photography beat drawn SVG people and SVG mockups.
- Use the real product UI as reference and directly in the video where `BRIEF.md` permits.

## Slop ban list

Never use these unless the user explicitly asks for them:
- eyebrow labels
- monospace uppercase text
- random serif fonts
- purple gradients, and purple as a default accent
- beige backgrounds
- `01 / 02 / 03` decorative counters
- glowing orbs
- shockwave rings or circles popping out of elements
- decorative floating particles
- long thin decorative divider lines
- em dashes in on-screen or UI copy
- in motion: unmotivated generic moves (e.g., an icon floating up for no reason)
- in sound: rising-pitch whips and cheap synth bells

Films and world showcases usually have **no text on screen at all**.

## Color

- Color is the single most common failure mode. Run `scripts/color-check.mjs` against the references every round.
- Cinematic and faithful to the references: never grey or washed out, never oversaturated. Light direction, atmosphere, and shadow tint must match too.
- Check per region (sky, water, foliage, ground, stone, skin) using both `color-check.mjs` worst-cell output and 1:1 detail crops.
- **Fix the pipeline before repainting materials:** if everything reads grey or flat, check output color space (`sRGB`), tone mapping (ACES/AgX exposure), sky/ambient light color, and fog/haze density before tuning individual material colors.

## Detail

- Every hero building, tree, rock, and waterfall gets deliberate structure. Nothing may look copy-pasted: vary silhouette, scale, rotation, and tint per instance.
- **Far distance matters:** render to the horizon and keep distant silhouettes and foliage detailed, especially in half-wide shots and horizon crops (`SNN_crops.jpg`). Never truncate draw distance in final renders.
- Water and waterfalls must read convincingly in color, motion, foam, and reflections.

## Realtime vs. offline rendering

Hardware limits (integrated GPUs, laptop thermals, Apple Silicon unified memory, or software WebGL) are never a reason to lower final visual quality. Keep realtime preview nimble and get final quality from offline rendering:
- **Realtime preview:** lower resolution and fewer samples, strictly for interactive checks.
- **Stills and final video:** render frame by frame offline at full quality, however many seconds each frame takes.
- **Sub-frame accumulation:** render multiple sub-frames per output frame and average them. Jitter shutter time (motion blur), light position (soft shadows), lens aperture (depth of field), and sub-pixel offset (anti-aliasing).
- **Deterministic clock:** drive all animation from the frame index, never wall-clock time (`Date.now()` / `performance.now()`), so every render is bit-for-bit repeatable and resumable.
- Measure seconds per frame on a short 3–5 second test before starting any long render.

## Workspace

- Work strictly inside the project folder (plus Antigravity's artifact directory when updating the visual review gallery).
- Keep the build runnable at the end of every round. A broken build is a failed round.
