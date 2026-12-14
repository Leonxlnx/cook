| Version | Summary |
| :--- | :--- |
| `20261214.02` | Add `--spatial` SSIM/PSNR and `--diff` spatial heatmaps strictly for "recreate closely" runs, plus `--prev` / `--out-json` regression tracking. |
| `20261214.01` | Add anchored 0-100 rubric, native multimodal video/audio analysis, runnable `scripts/color-check.mjs`, and automated `--blind` pair testing. |

# Target and Bar

## References are the minimum bar

Every reference is the floor the work must reach, not loose inspiration. If a frame does not hold up side by side against the reference, it is not done. Study every reference at full size before writing code, and turn them into the shot list.

One image carries light, color, composition, materials, and mood at once. Words cannot carry that as well, which is why the brief stays short.

## Kinds of references

- **3D worlds and environments:** 6 to 12 target images generated with an image model (in Antigravity, use the `image-generator` subagent / Nano Banana; elsewhere, Imagen, GPT Image, etc.). Large builds often use 9 to 12 references.
- **Same quality, own style:** when the brief asks for the mood and craft of the references in an original art style, match light, color harmony, material richness, and detail density rather than exact layout.
- **UI:** real product screens (e.g., from Mobbin or live apps) setting the bar for layout, typography, spacing, hierarchy, and density.
- **Motion and launch videos:** reference videos analyzed holistically and frame by frame (below).

Store references in `cook/refs/` with stable names: `R01`, `R02` for images; `V01`, `V02` for videos.

## The shot list

`cook/SHOTS.md` has one row per reference image:

| Shot | Ref | Shows | Camera | Take from it | Watch for |
| :--- | :--- | :--- | :--- | :--- | :--- |
| S01 | R01 | [temple on a cliff at dusk] | [low, 28mm, looking west, sun behind] | [warm rim light, haze layers, marble tone] | [far olive trees need detail] |

- Give every shot a fixed camera preset in code (position, target, FOV, time of day) so every round renders the exact same framing.
- Render comparison stills at the aspect ratio of each reference (use `--aspect auto` in `scripts/side-by-side.mjs` when shots vary, e.g., desktop + mobile UI).
- Note explicitly what to take from each reference (one reference can lead on lighting while another leads on layout).
- For UI, a shot is one screen state at a fixed viewport size and DPI scale.

## Motion references: native watch + frame-by-frame

"All the text moves like this" captures ~1% of what a reference video actually does. Extract the full craft:

1. **Watch directly when natively multimodal (Gemini via `read_file`):** inspect `cook/refs/V01.mp4` directly first to feel the pacing, easing curves, camera inertia, sound sync, and emotional beats.
2. **Extract exact frames around cuts and complex motion:**
   ```bash
   ffmpeg -i cook/refs/V01.mp4 -vf fps=10 cook/refs/V01/f_%04d.png
   ```
   Around cuts and transitions, extract every frame in that window with `-ss <start> -to <end>` and drop the `fps` filter.
3. **Make contact sheets for rhythm:**
   ```bash
   ffmpeg -i cook/refs/V01.mp4 -vf "fps=2,scale=480:-1,tile=6x5" cook/refs/V01_sheet_%02d.png
   ```
4. **Write `cook/MOTION.md`** with one row per effect: reference, timecode, what moves, how (easing, duration, direction, overlap), and why it works.
5. **Select deliberately:** build a core of ~15–20 strong signature moves plus ~40–80 micro-details without cluttering the piece. Synthesize across references; never copy one element 1:1.
6. Never name third-party source clips in public files.

## The rubric

Score every shot on every dimension separately so the weakest dimension cannot hide behind an average. Stills use `0–100`; video/motion uses `1–10`.

| Dimension | Checks | Typical failure |
| :--- | :--- | :--- |
| Composition | framing, scale, horizon, focal point, layout | subject too small, empty foreground, wrong lens |
| Light | direction, softness, shadows, atmosphere, time of day | flat light, missing haze, harsh CG shadows |
| Color | hue, saturation, brightness, contrast per region | grey/washed out, or oversaturated |
| Materials | how water, stone, foliage, metal, glass, skin take light | plastic sheen, flat water, tiled textures |
| Detail density | near and far, variety, zero visible repetition | bare distant trees, copy-pasted rocks, dead background |
| Motion | timing, easing, transitions, camera moves | linear moves, cheap pops, frame jitter |

For UI, map dimensions explicitly in `BRIEF.md`: Composition → layout & spacing; Materials → typography, surfaces & component fidelity; Motion → interaction states & transitions.

### Anchored 0–100 bands (recommended for Gemini & dual-harness)

Models drift upward without concrete behavioral anchors. Every critic must tie scores to these bands:

| Score | Behavioral meaning | Defect gate |
| :--- | :--- | :--- |
| `< 70` | Clearly synthetic, wrong mood/lighting, major missing elements, or wrong framing. | Multiple P0 defects |
| `70–84` | Recognizable match in layout/subject, but immediately identifiable as code/WIP (flat color, grey haze, sparse far detail, plastic materials). | 1+ P0 defects or major P1 defects |
| `85–91` | Strong visual quality; holds together at thumbnail scale, but side-by-side or 1:1 crops reveal clear gaps in light, foliage/materials, or far detail. | 0 P0 defects; clear P1 defects remain |
| `92–94` | Very close match; only minor polish gaps visible on careful crop inspection. | 0 P0 defects; only minor P1/P2 defects |
| `95–97` | **Default bar.** Holds up directly beside the reference at full size and in 1:1 detail crops; passes blind-pair testing. | 0 P0, 0 major P1 defects |
| `98–100` | Virtually indistinguishable even on close inspection (reserve 100 for exact match). | None |

- **Stretch targets (`99.9%`):** If the user asks for `99.9%`, honor it in `BRIEF.md` as a stretch ceiling to prevent early stopping, while still applying the anchored defect gates (`0 P0`, blind-pair pass) so critics do not collapse into an uninformative `94–96` band.
- **Video targets:** Anchor the references at `~8.5/10` and target `≥ 9.0/10`.

## Calibration & blind-pair testing

- **User estimate is ground truth.** If critics say `90` and the user says `60–70%`, log a calibration offset of `-25` in `BRIEF.md` and `ROUNDS.md` and subtract it from critic medians until the user provides a new estimate. Always report calibrated medians alongside raw medians.
- **Blind reference check (video):** Let one critic score a reference clip blind on the same `1–10` scale. If your render scores above the reference while looking worse, critics are inflated; tighten the rubric or raise the target.
- **Automated blind-pair test (stills):** Generate randomly swapped pairs with `scripts/side-by-side.mjs --blind`:
  ```bash
  node <skill>/scripts/side-by-side.mjs \
    --per-shot cook/compare/rNN/blind \
    --crops cook/compare/rNN/blind_crops \
    --blind --key cook/compare/rNN/blind_key.json \
    --aspect auto \
    cook/refs/R01.png cook/stills/rNN/S01.png ...
  ```
  Send *only* the image paths (never `blind_key.json`!) to a fresh critic and ask which side was generated in code and why. A confident, correct pick immediately pinpoints your highest-leverage defect.

## Measured vs. eyeballed

- **Measured:** produced by a command executed in this round.
- **Eyeballed:** judged by a critic or human.

Label every number in `ROUNDS.md` as one or the other. Never report a critic similarity score as measured.

### Objective color, contrast & regression check (`scripts/color-check.mjs`)

Run the bundled aspect-preserving color check every round (requires only Node 18+ and `ffmpeg`/`ffprobe`, zero Python dependencies) and persist `--out-json` so the next round can run the pre-critic regression gate via `--prev`:

```bash
# Round 0 baseline (add --spatial ONLY for "recreate closely" runs)
node <skill>/scripts/color-check.mjs \
  --out-json cook/compare/r00/color.json \
  cook/refs/R01.png cook/stills/r00/S01.png \
  cook/refs/R02.png cook/stills/r00/S02.png

# Round N with pre-critic regression gate (add --fail-on-regression for exit code 2 on failure)
node <skill>/scripts/color-check.mjs \
  --prev cook/compare/r00/color.json \
  --out-json cook/compare/r01/color.json \
  cook/refs/R01.png cook/stills/r01/S01.png \
  cook/refs/R02.png cook/stills/r01/S02.png
```

Use `--json` for structured stdout or `--grid 6` for finer regional granularity. It measures per-cell HSV saturation delta, brightness delta, luma contrast delta, and saturation-weighted hue shift, flagging `ASPECT_MISMATCH`, `TOO_GREY`, `OVERSATURATED`, `TOO_DARK`, `TOO_BRIGHT`, and `LOW_CONTRAST` along with the exact worst grid cell (e.g., `r1c2 (top-center)`). A negative saturation delta means the render is greyer than the reference.

### Spatial alignment & SSIM convergence (`"recreate closely"` only)

> **Scope guard:** Use `--diff` and `--spatial` **only** when `BRIEF.md` specifies `"recreate closely"` with locked camera presets or fixed UI viewports. **Do not** enable them on `"same quality, own style"` runs, where layout and silhouettes differ intentionally and pixel-aligned metrics would produce false alarms.

- **Spatial diff heatmaps (`scripts/side-by-side.mjs --diff`):** overlays an equal-RGB-weighted difference heatmap (red -> orange -> yellow -> white-hot) on a 35%-dimmed monochrome reference landmark guide (`S01_diff.jpg`). Immediately exposes horizon/FOV drift, misaligned UI spacing, or missing shadows across a side-by-side gap. Never combine `--diff` with `--blind`.
  ```bash
  node <skill>/scripts/side-by-side.mjs \
    --per-shot cook/compare/rNN \
    --crops cook/compare/rNN/crops \
    --diff cook/compare/rNN/diff \
    --aspect auto \
    cook/refs/R01.png cook/stills/rNN/S01.png ...
  ```
- **SSIM & PSNR convergence (`scripts/color-check.mjs --spatial`):** computes `ffmpeg` lossless planar-RGB SSIM (`-1.0000` to `1.0000`) and PSNR (`dB`, or `identical: true` when `inf`) per shot, tracking an objective spatial convergence curve across rounds and tripping the `--prev` regression gate if SSIM drops by `>= 0.015` (configurable via `--reg-ssim`).

Also measure every round where applicable:
- Realtime frame time (ms / FPS) and memory.
- Offline seconds per frame at target resolution and sub-frame count.
- Final file stream/duration/loudness verification (see [references/ship.md](./ship.md)).
