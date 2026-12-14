| Version | Summary |
| :--- | :--- |
| `20261214.02` | Add Round 0 greybox/pipeline calibration gate, pre-critic `--prev` regression gate, and `"recreate closely"` diff heatmap guidance for critics. |
| `20261214.01` | Add evidence-first critic prompts, per-shot/crop vision workflow, blind-pair prompt, Wave 1/2 parallel builder isolation, stagnation circuit breaker, and dual-harness pacing/reporting. |

# Loop and Critics

## The harness & Round 0: Greybox and Pipeline Calibration

Build the deterministic harness once before Round 1, then run a fast **Round 0 (< 15 minutes)** before sculpting hero geometry or materials. *(Skip Round 0 only on pure static UI builds with no 3D/camera/tone-mapping pipeline.)*

**Harness components:**
- A fixed camera preset per shot from `cook/SHOTS.md` (or fixed viewport + state script for UI).
- A still renderer writing `cook/stills/rNN/S01.png`, `S02.png`, ... using the offline/full-quality path and a deterministic frame-index clock (never wall-clock time).
- Comparison command via `scripts/side-by-side.mjs` (`--per-shot`, `--crops`, optional `--out overview.jpg`, plus `--diff` **only** for `"recreate closely"` runs).
- Objective measurement + regression check via `scripts/color-check.mjs` (`--out-json` + `--prev`, plus `--spatial` **only** for `"recreate closely"` runs).
- For video: a short clip renderer (3–5s at target fps) and contact sheet generator.

**Round 0 checklist (must pass before Round 1):**
1. **Camera & horizon lock:** render rough greybox massing (terrain silhouette, major volumes, horizon line) from every preset in `cook/SHOTS.md` and verify zero `ASPECT_MISMATCH` flags. On `"recreate closely"` runs, inspect `cook/compare/r00/diff/S01_diff.jpg` to fix FOV and horizon placement before building detailed assets.
2. **Color & lighting pipeline calibration:** verify output color space (`sRGB`), tone mapping (ACES/AgX) and exposure, primary light direction, and base sky/fog/haze colors against references using `scripts/color-check.mjs`. Fix global greyness or crushed exposure here rather than repainting dozens of materials in Round 4.
3. **End-to-end smoke proof:** confirm the offline renderer, `side-by-side.mjs`, and `color-check.mjs --out-json cook/compare/r00/color.json` all execute cleanly and measure seconds per frame.
4. **Baseline commit:** log `## Round 00 (Calibration)` in `cook/ROUNDS.md` and commit locally so Round 1 starts from a verified pipeline and baseline `color.json`.

## Pre-critic regression gate

Every round once a baseline `color.json` exists (Round 1+ after Round 0, or Round 2+ if Round 0 was skipped for pure static UI; on Round 1 without Round 0, omit `--prev` to write the initial baseline), run `scripts/color-check.mjs` against the previous accepted round's JSON **before** invoking critic subagents:

```bash
# Add --spatial ONLY for "recreate closely" runs
node <skill>/scripts/color-check.mjs \
  [--spatial] \
  --prev cook/compare/r(N-1)/color.json \
  --out-json cook/compare/rNN/color.json \
  [--fail-on-regression] \
  cook/refs/R01.png cook/stills/rNN/S01.png ...
```

- `--out-json` is always written before exiting (even if `--fail-on-regression` exits with code `2`), so measured numbers are never lost.
- **When `REGRESSION GATE: PASS`:** proceed immediately to fresh-context critics.
- **When `REGRESSION GATE: FAILED`:** stop before spawning critics. Read the regressed shot(s) and metric(s) (saturation/brightness/contrast worsening, localized worst-cell spike, new `ASPECT_MISMATCH`, or `--spatial` SSIM drop):
  1. Fix the regression or revert to `Best so far`, re-render, and re-run the gate until it passes.
  2. Only bypass the gate if an intentional architectural rewrite temporarily shifts baseline metrics while unlocking a major visual fix; log the exact reason under `Decisions` in `cook/ROUNDS.md` before running critics.

## Choosing the focus

Prioritize in this exact order:
1. Open items in the `User feedback inbox` in `cook/ROUNDS.md`.
2. Any `P0` defect or shot far below the bar.
3. The dimension with the largest total gap across shots (or objective `color-check.mjs` flags such as `TOO_GREY` / `LOW_CONTRAST`).
4. Far distance, horizon atmosphere, and detail density (the easiest things to miss at overview scale).

**Depth over breadth:** Make one shot, scene, or component genuinely match the reference before expanding. A small exceptional world beats a large mediocre one.

**Stagnation circuit breaker (root-cause over knob-tweaking):** If two consecutive rounds move the targeted dimension by `< 2` calibrated points (or regress), stop tweaking surface constants. Step back, inspect the pipeline architecture (color space, tone mapping, lighting model, material BRDF, LOD/geometry generation), and fix the root architectural cause.

A sensible round length is 30 to 90 minutes: substantial enough to visibly move scores, short enough that progress updates stay fresh.

## Parallel subagents (zero-collision waves)

Split independent work across parallel subagents (separate scenes, terrain, foliage, water, sky, shaders, UI views, or critics), but enforce strict write boundaries so parallel agents never clobber each other:
- **Wave 1 (parallel, disjoint):** Give each builder the brief, the shots it owns, the **exact files it may edit**, any frozen shared interfaces, and its done condition. In Antigravity, use `invoke_subagent` with `Workspace: "share"` or `"branch"` for independent builders.
- **Wave 2 (serial integration):** The coordinator integrates changes, wires shared files, verifies the build runs cleanly, and runs the render/comparison harness.
- **Never end a round on a broken build.** If a round regresses scores or breaks rendering, fix or revert to `Best so far` before moving on, and log why in `ROUNDS.md`.

## Critics

- **Fresh context:** A brand-new read-only subagent with zero prior history, no code, no brief, and no self-score. Do not tell it who built the render, how long it took, or what changed. (In Antigravity, define a read-only `cook-critic` via `define_subagent` and invoke fresh instances on `Model: "inherit"` or `"pro"`.)
- **Resolution hygiene (critical for Gemini & vision models):** Pass **per-shot** comparison images (`cook/compare/rNN/S01.jpg`, ...) and **1:1 detail crop sheets** (`cook/compare/rNN/crops/S01_crops.jpg`, ...). On `"recreate closely"` runs, also attach spatial diff heatmaps (`cook/compare/rNN/diff/S01_diff.jpg`) to expose subtle silhouette, horizon, or shadow misalignment; omit `_diff` on `"same quality, own style"` runs and never include `_diff` during `--blind` checks. Do **not** pass only a giant vertically stacked strip where fine detail gets downsampled away.
- **At least two critics per round** (three for large builds or milestone rounds; a second model family as one critic helps when available).
- **Aggregation:** Take the median per dimension. If critics diverge by `> 10` points (or `> 1.0` on a 10-point scale), add a third critic and note the spread.
- **Calibration:** Apply the user calibration offset from `BRIEF.md`. Log both raw and calibrated medians.
- **Fallback:** Without subagents, run a fresh session with only the images and rubric. If impossible, self-score and label it `"self-scored"` in `ROUNDS.md` (never let self-scores pass the Stop check).

### Evidence-first critic prompt (stills)

Always require concrete defects **before** scores to prevent upward anchoring:

```text
You are an uncompromising art director seeing this work for the first time.
Inspect every attached comparison image and its 3-band detail crop sheet (horizon, center, foreground).
Each pair shows the reference on the left and the render on the right.
[If "recreate closely" diff heatmaps are attached: also inspect each SNN_diff image, where bright red/yellow/white marks spatial or color mismatch over the dimmed reference.]

Use these anchored bands (0-100):
- <70: clearly synthetic, wrong light/mood, or missing major elements (multiple P0 defects)
- 70-84: recognizable layout, but immediately reads as code/WIP (1+ P0 or major P1 defects)
- 85-91: solid at overview scale, but side-by-side/crops show clear light, material, or far-detail gaps (0 P0, clear P1)
- 92-94: very close; only minor polish gaps on close crop inspection
- 95-97: holds up side-by-side at full size and 1:1 crops; passes blind test (bar: [95])
- 98-100: virtually indistinguishable

IMPORTANT: For each shot, list concrete visual defects FIRST, then derive scores strictly from those defects.

Format per shot:
S01 defects:
- [P0/P1/P2] [region: sky/horizon/center/foreground/left/right]: [what is wrong vs reference] -> [exact change needed]
(list at least 3 concrete gaps; if none are P0, state "P0: none")
S01 scores: composition NN, light NN, color NN, materials NN, detail NN

End with:
Weakest single area across all shots: [shot, region, dimension, why]
```

### Blind-pair critic prompt (milestone / pre-gate check)

Generate pairs with `scripts/side-by-side.mjs --blind --key cook/compare/rNN/blind_key.json`. Pass **only** the blind image paths and blind crop paths (never the key file):

```text
You are a strict visual forensics art director.
For each image pair (and its matching 3-band detail crop sheet), one side is the reference and the other was rendered in code. Left/right order is randomized per shot.

For each shot:
1. State which side (LEFT or RIGHT) was rendered in code, and your confidence (low / medium / high).
2. Cite the exact 2-3 visual tells (region + artifact: e.g., horizon foliage density, shadow softness, specular highlight, color cast, aliasing) that gave it away.
3. If you genuinely cannot tell, say "INDISTINGUISHABLE" and explain why.
```

Compare answers against `blind_key.json` afterward and log the fool rate in `ROUNDS.md`.

### Evidence-first critic prompt (video + audio)

On natively multimodal models (Gemini via `read_file`), pass the rendered clip directly *and* contact sheets. On image-only harnesses, pass contact sheets + frame grabs and mark audio `"not reviewed"`:

```text
You are a strict film editor and sound designer seeing this clip for the first time.
Strong reference films in this style rate ~[8.5]/10; the target is [9.0]/10.

IMPORTANT: List the 5 weakest moments FIRST (with exact timecodes, what fails visually or audibly, and what to change), then derive scores from your findings.

Format:
Weakest moments:
1) [MM:SS-MM:SS] [visual/motion/audio]: [what is wrong] -> [exact change]
...
Scores (1-10): first frame N.N, composition N.N, light N.N, color N.N, motion/transitions N.N, pacing N.N, sound [N.N or "not reviewed" if no audio input]
```

## User feedback

- Log the user's exact words in `User feedback inbox` in `cook/ROUNDS.md` and address them before critic items.
- Turn concrete feedback (color target, marked region, timecode, distance) into checklist items closed only with a still or clip proving the fix.
- If the user senses something is off without naming it, briefly explain in plain language how you built that part so they can point to what feels wrong.
- `"Too grey"` is the #1 3D failure. Run `scripts/color-check.mjs` every round so you catch it before the user does.
- Any user percentage estimate immediately updates the calibration offset.

## Progress note (non-blocking)

Send after every round without pausing:

```text
Round 7, 11.5h in (floor 8h).
Stills: cook/stills/r07/ | Compare: cook/compare/r07/ (per-shot + crops)
Changed: far forest rebuilt with three tree species and per-instance color variation.
Scores (critic median, calibrated): comp 91, light 88, color 84, materials 86, detail 79 | P0: 0 | blind: 1/3 fooled.
Measured: S03 sat delta -0.062 [TOO_GREY] worst at r1c3 (top-center); render 1.8s/frame.
Next: fix S03/S05 sky haze & saturation pipeline, then far-distance silhouette detail.
```

- **In Antigravity:** copy round images into `<appDataDir>/brain/<conversation-id>/cook/rNN/`, update `cook_gallery.md` (with ````carousel```` slides), refresh `update_focus`, and continue immediately.
- **In Claude Code / Codex:** send the note with inline images or file paths and continue in the same loop.

## Pacing & context hygiene

**Time:**
- Read the wall clock at the start and end of every round (`BRIEF.md` holds start time).
- With a floor: if the bar looks met early, scrutinize 1:1 detail crops, far distance, color deltas, and a blind-pair test before accepting it.
- With a cap: schedule the final round to finish cleanly before the cap with time for ledger logging and summary.

**Quota / concurrency pacing:**
- **Antigravity / Gemini (or uncapped plans):** Keep parallel subagents bounded (typically 2–4 parallel builders, 2–3 critics) so each round stays coherent and reviewable; commit and update `ROUNDS.md` every round.
- **Windowed plans (e.g., Claude Max 5h window):** If quota telemetry is available, check at every round boundary; pace at ~20%/hr (~99% per window, never 100%). Ahead of pace → fewer parallel subagents, deeper critique; near window end → finish current step and flush ledger cleanly.

**Long runs & context hygiene:**
- `cook/BRIEF.md`, `cook/SHOTS.md`, and `cook/ROUNDS.md` are the single source of truth across compactions and model switches.
- **Prevent visual attention drift:** Do not re-read old round images in the orchestrator thread. Every 4–6 rounds (especially on long Gemini runs), compact context (`/compact`) and reload only `BRIEF.md`, `SHOTS.md`, and the last two `ROUNDS.md` entries.
- If using git, commit locally at the end of every round and update `Best so far` in `ROUNDS.md`.
- If the user says `"continue"`, immediately run the next round instead of replying with a recap.
