| Version | Summary |
| :--- | :--- |
| `20261214.02` | Document spatial diff heatmap inputs for "recreate closely" Gemini critics, Round 0 calibration, and pre-critic `--prev` regression gating. |
| `20261214.01` | Initial Antigravity + Gemini runbook covering native tools, subagents, Artifacts, and vision/scoring calibration. |

# Antigravity & Gemini Runbook

Read this when running the Cook Loop inside **Antigravity** or on **Gemini models**. It maps the abstract Cook Loop onto Antigravity's native tools and addresses Gemini-specific vision, scoring, and long-context behaviors.

## 1. Native Tool Mapping

| Cook step | Antigravity primitive | How to use it |
| :--- | :--- | :--- |
| Reference creation (no refs yet) | `image-generator` subagent (Nano Banana) | During intake, generate 6–12 target images via `invoke_subagent(TypeName="image-generator", ...)` and let the user pick or iterate before starting Round 1. |
| Image, video, & audio inspection | `read_file` | Antigravity's `read_file` natively reads **images, videos, and audio**. Pass `.png`/`.jpg` stills, `.mp4` motion references/renders, and `.wav`/`.mp3` soundtracks directly instead of relying on external listening skills. Still use `ffmpeg` for exact frame grabs at cuts and objective loudness checks. |
| Deterministic offline rendering | `run_command` (headless Playwright / Puppeteer / Three.js CLI / FFmpeg) | Prefer scripted headless captures for repeatable fixed-camera stills and sub-frame accumulation. |
| Interactive visual/UI debugging | `browser` subagent | Use for inspecting live client-rendered UI states, DOM layout bugs, or interactive animations in Chrome. Do not use `browser` for bulk offline frame dumps. |
| Fresh-context critics | `define_subagent` + `invoke_subagent` (or `run_workflow`) | Define a read-only `cook-critic` (`EnableWriteTools: false`) once, then spawn 2–3 fresh instances per round with only the current round's image paths and rubric. |
| Parallel builders | `invoke_subagent` (`Workspace: "share"` or `"branch"`) | Give each builder strictly disjoint file ownership (Wave 1). Integrate, resolve shared wiring, and verify the build serially in the coordinator (Wave 2). |
| Non-blocking round stills & progress | Persistent Artifact + `update_focus` / `update_steps` | Copy the latest round's comparison images into `<appDataDir>/brain/<conversation-id>/`, update a `cook_gallery.md` Artifact with ````carousel```` slides, and refresh `update_focus` each round. |
| Long autonomous / overnight runs | `/goal` (user-invoked) + `cook/` disk state | Recommend `/goal` to the user for multi-hour or overnight runs. Pair with periodic `/compact` every 4–6 rounds. |

## 2. Defining Fresh-Context Critics (`cook-critic`)

At the start of Round 1, define a dedicated read-only critic subagent so every critique runs in an isolated, uncontaminated context:

```text
define_subagent(
  Name: "cook-critic",
  Description: "Fresh-context visual and audio art director for Cook Loop scoring.",
  EnableWriteTools: false,
  SystemPrompt: "You are an uncompromising art director evaluating visual or motion builds against references. Inspect every image, crop, video, or audio file you are given with read_file. Always list concrete, region-specific defects BEFORE assigning any numeric score. Never inflate scores to be polite."
)
```

- **Model choice:** Invoke critics with `Model: "inherit"` or `Model: "pro"`. Never use `flash_lite` (and avoid `flash` as sole critic) for strict art-direction or material fidelity judgment.
- **Zero-context isolation:** Pass *only* the current round's per-shot comparison paths (`cook/compare/rNN/S01.jpg`, ...), detail crop paths (`cook/compare/rNN/crops/S01_crops.jpg`, ...), spatial diff heatmaps (`cook/compare/rNN/diff/S01_diff.jpg`, **only** on `"recreate closely"` runs), and the rubric prompt from [loop-and-critics.md](./loop-and-critics.md). Never pass source code, git diffs, prior scores, elapsed hours, or `--blind` answer keys (and never pass `_diff` images during `--blind` checks or `"same quality, own style"` runs).
- **Round 0 baseline first:** On 3D/shader/video runs, run the fast Round 0 greybox and color-pipeline calibration (`cook/compare/r00/color.json`) before spawning Round 1 critics so `cook-critic` reviews real scene work rather than broken camera FOV or `sRGB`/tone-mapping defaults.
- **Pre-critic regression gate:** Run `scripts/color-check.mjs --out-json cook/compare/rNN/color.json` with `--prev cook/compare/r(N-1)/color.json` (omitting `--prev` on Round 1 only if Round 0 was skipped; adding `--spatial` on `"recreate closely"` runs) *before* spawning `cook-critic` subagents. If the gate trips (`REGRESSION GATE: FAILED`), fix or revert the objective regression first instead of wasting critic turns on a worse render.
- **Deterministic fan-out:** For large builds (6+ shots × 3 critics), you can use `run_workflow` (read the `run-workflow` skill first) to fan out critics in parallel and compute exact medians + spread checks in Python.

## 3. Gemini Vision & Scoring Calibration

Gemini models have specific strengths and failure modes in visual loops. Follow these rules on every round:

1. **Never rely on a single tall stacked strip for critique.**
   - Stacking 9–12 shots into one `1920x6480` image downsamples fine textures, distant foliage, reflections, and UI typography.
   - Always run `side-by-side.mjs` with `--per-shot` and `--crops` so critics call `read_file` on individual shots (`S01.jpg`, `S02.jpg`, ...) and 3-band detail crops (`S01_crops.jpg`). On `"recreate closely"` runs with locked camera/viewport framing, also pass `--diff` so Gemini critics can inspect `S01_diff.jpg` to catch 15–30px layout, horizon, or shadow shifts that are easy to miss across a side-by-side gap. Use `--out overview.jpg` only for cross-shot palette consistency.
2. **Enforce evidence-first scoring.**
   - Gemini (and other reasoning models) anchor upward if asked for a numeric score before listing defects.
   - Always use the evidence-first critic prompt in [loop-and-critics.md](./loop-and-critics.md): enumerate `P0` / `P1` / `P2` defects with regions first, then deduce dimension scores strictly from the defect list.
3. **Prefer the anchored rubric + blind-pair gate over literal `99.9%`.**
   - Unreachable stretch numbers like `99.9%` can cause Gemini to either loop forever on invisible micro-tweaks or compress every score into a noisy `93–97` band.
   - Default to the anchored 0–100 rubric (bar: `95`, `0 P0 defects`, plus passing a `--blind` pair test). Honor `99.9%` if the user explicitly asks for it, but still enforce the P0-defect and blind-pair gates.
4. **Watch for long-context visual drift.**
   - Gemini's large context window makes it easy to accumulate 10+ rounds of images in one conversation, causing attention bleed between old and new renders.
   - In the orchestrator, read only the *current* round's comparisons (never re-read old rounds unless comparing a regression). Recommend `/compact` every 4–6 rounds and resume cleanly from `cook/BRIEF.md`, `cook/SHOTS.md`, and the last two entries of `cook/ROUNDS.md`.
5. **Break stagnation at the architecture level.**
   - If two consecutive rounds move the targeted dimension by less than 2 points (or regress), stop tweaking surface parameters (constants, hex tweaks, random offsets). Inspect the pipeline root cause (color management, tone mapping, lighting model, geometry LOD, shader architecture) and fix that instead.

## 4. Non-Blocking Stills Delivery via Artifacts

Antigravity renders rich Markdown Artifacts in the UI without requiring you to end your turn:

1. After each round's comparisons are built, copy the latest `overview.jpg` and key per-shot `SNN.jpg` files into `<appDataDir>/brain/<conversation-id>/cook/rNN/`.
2. Update `<appDataDir>/brain/<conversation-id>/cook_gallery.md` with `UserFacing: true, RequestFeedback: false` showing:
   - Round header, elapsed time, calibrated median scores table, and measured `color-check.mjs` deltas.
   - A ````carousel```` block embedding the copied round images with absolute paths.
   - Current focus and next round plan.
3. Call `update_focus` with the next round's focus (e.g., `"Round 4: Fixing S03 horizon trees and saturation"`) and continue working immediately.
4. Any user message queued while you work arrives automatically on the next turn boundary. Log it verbatim in `cook/ROUNDS.md` under `User feedback inbox` and prioritize it in the very next round.
5. When ready for the final render gate, update `cook_gallery.md` (or ask in chat) and hold the costly final export until the user explicitly approves.

## 5. Audio & Motion Review Without External Skills

Because Gemini processes video and audio natively through `read_file`:
- **Motion references (`cook/refs/V01.mp4`) and test clips:** call `read_file` on the video directly to analyze pacing, easing curves, camera inertia, and cut rhythm, then run `ffmpeg` frame extraction around complex transitions for exact frame-accurate timing.
- **Music & SFX:** call `read_file` directly on `.wav`/`.mp3`/`.mp4` tracks to judge mix balance, tone, cheap-synth tells, and sync with cuts, and pair it with `ffmpeg` objective checks (`volumedetect` / `ebur128`) so clipping and loudness are measured, not guessed.
