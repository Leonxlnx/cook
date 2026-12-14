---
name: cook
description: >-
  Runs the Cook Loop for ambitious visual builds that must match reference images,
  screens, or videos through long autonomous iteration. Use it for 3D worlds in code
  (Three.js, WebGL, shaders), code-rendered films, launch and motion videos, games,
  and polished UI that must hold up next to references, especially multi-hour or
  overnight runs. Trigger when the user says "cook", "go cook", "let it cook",
  "iterate until it matches", "match the references", "99%", "99.9%", "9/10 minimum",
  "at least 8h", types /cook (Claude Code) or $cook (Codex), or attaches reference
  images and asks for a high-fidelity recreation in code. Runs one intake, then
  loops build, stills, fresh-context critics, and fixes against an anchored numeric
  bar, holding the final render until the user approves.
---

| Version | Summary |
| :--- | :--- |
| `20261214.02` | Add Round 0 greybox/pipeline calibration, opt-in spatial diff/SSIM for "recreate closely" runs, and pre-critic `--prev` regression gate. |
| `20261214.01` | Adapt for Antigravity + Gemini (dual-harness with Claude Code / Codex): native multimodal inspection, per-shot/crop/blind harness, evidence-first critics, and Antigravity orchestration. |

# Cook

Give your agent a target, a bar, and time, then let it cook.

This skill runs the Cook Loop: one intake, then a long autonomous loop of build, render, compare, critique, and fix until the work holds up next to the references. It supports both **Antigravity + Gemini** and **Claude Code / Codex**. The references carry the look; the brief sets the bar, the rules, and the time.

- **Running in Antigravity / on Gemini?** Read [references/antigravity-gemini.md](./references/antigravity-gemini.md) right after intake for native multimodal review (`read_file` on images/video/audio), `image-generator` reference creation, `cook-critic` subagents, Artifact galleries, `/goal`, and `/compact`.
- **Optional companions:** Antigravity `/goal` (autonomous overnight mode) and `/compact` (periodic visual context hygiene); or `/unlazy` / harness loop modes in Claude Code and Codex. Cook works without them.

## State files

All run state lives in `cook/` at the project root. These files are your memory across context resets and the handoff to any other agent.

| Path | Holds |
| :--- | :--- |
| `cook/BRIEF.md` | Target, bar, rules, time, deliverable, permissions. Written once after intake. |
| `cook/SHOTS.md` | One shot per reference: camera, framing, what to take from it. |
| `cook/ROUNDS.md` | The ledger. Copy `templates/ROUNDS.md` and add one entry per round. |
| `cook/refs/` | The references, numbered `R01`, `R02` for images and `V01`, `V02` for videos. |
| `cook/stills/rNN/` | Rendered stills of round `NN` (`S01.png`, ...; `r00` holds Round 0 calibration). |
| `cook/compare/rNN/` | Per-shot side-by-sides (`S01.jpg`), 1:1 crops (`crops/S01_crops.jpg`), spatial diff heatmaps (`diff/S01_diff.jpg`, "recreate closely" only), `color.json` baseline, and optional `overview.jpg`. |

## Start or resume

- `cook/BRIEF.md` exists and the run is not shipped: you are resuming. Read `BRIEF.md`, `SHOTS.md`, and the last two `ROUNDS.md` entries, then continue cleanly (if no rounds are logged yet, start at step 6 / Round 0; if `Round 00` is the latest entry, start at Round 1; otherwise continue with Round `N+1`). Do not re-ask, restart, or rebuild what works.
- After every context compaction (e.g., `/compact`), do the same before your next action.
- `cook/` holds a shipped run: move it to `cook-archive/<date>/` and start at step 1.
- No `cook/` folder: start at step 1.

## The Cook Loop

### 1. Intake (once)

Ask every open question in one message, each with a default, so the user can answer by number or reply "defaults". Skip what the prompt, attachments, or a filled [templates/brief.md](./templates/brief.md) already answer. If nothing is open, say so and start. Questions and defaults: [references/intake.md](./references/intake.md).

Collect: what to build, references, bar, time budget, hard rules, deliverable, hardware, pacing/quota limits, and what you may download or publish.

Then write `cook/BRIEF.md` and `cook/ROUNDS.md` and start. From now on, never ask a question. The user may be asleep. Decide, log the decision under Decisions in `ROUNDS.md`, and keep working.

### 2. Target

References are the minimum bar, not inspiration.
- Study every reference at full size before building anything.
- Write `cook/SHOTS.md`: one shot per reference image, with camera, framing, time of day, and what to take from it (light, color, composition, materials, timing).
- Motion references: on natively multimodal models (Gemini via `read_file`), watch the clip directly for motion, easing, rhythm, and sound *and* extract key frames/contact sheets via `ffmpeg` around cuts and transitions. Take from many; never copy one element 1:1.
- Full reference acquisition and analysis steps: [references/target-and-bar.md](./references/target-and-bar.md).

### 3. Bar

Write a number per dimension into `BRIEF.md`: composition, light, color, materials, detail density (near and far), motion.
- Use the **anchored 0–100 rubric** (default bar: **95/100** per dimension, **0 P0 defects**, and passing a **blind-pair test**) or a user-requested stretch target (such as `99.9%`). For video, references count as ~8.5/10 and the target is ≥ 9/10.
- Models rate themselves too high. When the user gives an estimate, log the gap as the calibration offset and apply it to every later score.
- Keep **measured** numbers (produced by a command) strictly separate from **eyeballed** numbers (critic scores).

### 4. Rules

Defaults unless `BRIEF.md` says otherwise. Full rules: [references/rules.md](./references/rules.md).
- Zero external assets by default when the point is the code-only flex.
- Sound: code-made only if it truly holds up; otherwise licensed free libraries, credited. Review by ear directly if the model supports audio (`read_file` in Antigravity/Gemini) plus objective loudness/clipping checks.
- Launch videos: real logos, product screens, and photos beat drawn SVG stand-ins.
- Slop ban list: eyebrow labels, monospace uppercase text, random serif fonts, purple gradients, beige, `01 / 02 / 03` counters, glowing orbs, shockwave rings popping out of things, decorative particles, em dashes.
- Color matches the references: never grey or washed out, never oversaturated.
- Realtime vs. offline rendering: keep realtime preview fast; whenever hardware cannot hold target quality in realtime, get final quality from deterministic offline frame-by-frame rendering (sub-frame accumulation for motion blur, soft shadows, DoF, anti-aliasing).

### 5. Time & Pacing

- Demos get a floor (default: at least 8h; finishing in 2h means the bar was read too low). Small jobs get a hard cap.
- Log start time and check the clock at every round boundary.
- Respect any user-specified quota window (e.g., Claude's 5h window) or cap parallel subagent concurrency and checkpoint every round so a stop never lands mid-edit.
- Depth over breadth: make one shot, scene, or component exceptional before expanding.

### 6. Loop

Before Round 1, run **Round 0 (Greybox & Pipeline Calibration)** (under 15 minutes; skip only for pure static UI with no 3D/camera/tone-mapping pipeline): lock fixed camera presets and FOV with rough massing, verify `sRGB` output color space, tone mapping, exposure, sun angle, and sky/fog base tint against `color-check.mjs`, confirm a deterministic frame-index clock, and verify the offline still + comparison harness end-to-end. Save `cook/compare/r00/color.json` and log `Round 00 (Calibration)` in `cook/ROUNDS.md`.

Bundled harness commands (Node 18+ and `ffmpeg`/`ffprobe` on PATH):
- Per-shot comparisons + 1:1 detail crops (preferred for Gemini & vision models to avoid downsampling fine detail); add `--diff cook/compare/rNN/diff` **only** when `BRIEF.md` says `"recreate closely"`:
  `node <skill>/scripts/side-by-side.mjs --per-shot cook/compare/rNN --crops cook/compare/rNN/crops [--diff cook/compare/rNN/diff] --out cook/compare/rNN/overview.jpg --aspect auto cook/refs/R01.png cook/stills/rNN/S01.png ...`
- Objective color/contrast check + **Pre-Critic Regression Gate** (add `--spatial` **only** when `BRIEF.md` says `"recreate closely"`; omit `--prev` on your first logged round if Round 0 was skipped):
  `node <skill>/scripts/color-check.mjs [--spatial] [--prev cook/compare/r(N-1)/color.json] --out-json cook/compare/rNN/color.json cook/refs/R01.png cook/stills/rNN/S01.png ...`
- Blind-pair check (keep `--key` out of critic prompts; never combine `--blind` with `--diff`):
  `node <skill>/scripts/side-by-side.mjs --per-shot cook/compare/rNN/blind --blind --key cook/compare/rNN/blind_key.json cook/refs/R01.png cook/stills/rNN/S01.png ...`

Each round:
1. **Focus:** open user feedback first, else the weakest dimension in the weakest shot. If 2 consecutive rounds stall (< 2-point gain or regression), pause knob-tweaking and fix the underlying pipeline/architecture root cause.
2. **Build:** fix in depth. Split independent modules across parallel subagents with strictly disjoint file ownership (Wave 1) and serialized integration (Wave 2). Keep the build runnable.
3. **Render:** stills from fixed shot presets matching reference aspect ratio; for motion, short clips + contact sheets.
4. **Compare:** generate per-shot side-by-side images and detail crops (plus `--diff` heatmaps only for `"recreate closely"` runs, and blind pairs at milestone rounds).
5. **Measure & Regression Gate:** run `scripts/color-check.mjs` with `--out-json` (plus `--prev` whenever a prior `color.json` baseline exists, omitting `--prev` only on Round 1 when Round 0 was skipped; add `--spatial` only for `"recreate closely"`), frame time, and seconds per rendered frame. If `REGRESSION GATE: FAILED`, fix or revert the regressed shot/pipeline before spending critic subagents (unless deliberately accepting a temporary shift during a structural rewrite, logged under Decisions).
6. **Critique:** launch at least 2 fresh-context critics (no history, no code, no brief, no self-score) using **evidence-first prompts** (list concrete defects before assigning scores). Pass per-shot images + crops (and `_diff` heatmaps on `"recreate closely"` runs), never only a giant stacked strip.
7. **Log:** append the round to `cook/ROUNDS.md` and commit locally if using git.
8. **Gate update:** deliver stills and progress note without blocking; keep going.
9. **Context hygiene & Stop check:** compact every 4–6 rounds if visual context grows heavy. Run the Stop check; if it fails, start the next round now.

Never stop when it first works. Never claim a check that was not run. Details, prompts, and pacing: [references/loop-and-critics.md](./references/loop-and-critics.md).

### 7. Gate

- After every round, share stills and a concise progress note (what changed, calibrated scores, measured deltas, next focus). Do not pause or wait for a reply.
  - **In Antigravity:** copy latest comparison images into the artifact directory, update a persistent review Artifact (e.g., `cook_gallery.md` using ````carousel```` slides), and update `update_focus` / `update_steps`. Queued user messages arrive automatically mid-run.
  - **In Claude Code / Codex:** send inline images or file paths in chat without ending the loop.
- User feedback beats critic priorities. Log exact words in `ROUNDS.md` and address them in the next round.
- Never start the final render (or any long, costly export) before the user approves the stills. While waiting, keep refining and verify the render pipeline on 3–5 second test clips.

### 8. Ship

After approval, render the final deliverable and verify the output file with `ffprobe` (and audio loudness check if it has sound). For video: impressive first frame (thumbnail), best scene first, new place every 6–7s, no text on screen, licensed music credited, 1080p 30fps unless brief asks for more. For a public repo: README, credits, cleaned real prompt, honest measured numbers, and a secret/path privacy scan. Push or publish only if `BRIEF.md` allows it. Details: [references/ship.md](./references/ship.md).

## Stop check

Stop only when all of these are true:
- Every dimension in every shot meets the bar (calibrated critic median) with **0 P0 defects**, and passes the blind-pair check when required by `BRIEF.md`.
- The time floor is reached (capped jobs have no floor).
- The user approved the stills, and the final deliverable is rendered and verified.

Finishing before the floor means the bar was read too loosely. Re-inspect references and 1:1 detail crops at full size, check far distance, color deltas, and the weakest shot, and run another round. If a hard cap or usage limit hits first, finish and log the round and report plainly what remains below the bar.

## Never

- Ask a question after intake.
- Start the final render before the user approves the stills.
- Feed a giant stacked strip alone to a vision critic when fine detail matters.
- Let a critic output scores before enumerating concrete defects, or let your own score decide a stop.
- Leak the `--blind` answer key into a critic prompt, or combine `--diff` with `--blind`.
- Enable `--diff` heatmaps or `--spatial` SSIM/PSNR on `"same quality, own style"` runs where layout differs intentionally.
- Copy one reference element 1:1, or name third-party reference clips in public files.
- Report a number you did not measure or a check you did not run.
- Put API keys, tokens, or personal paths in anything you publish.

## Files in this skill

| File | Read when |
| :--- | :--- |
| [references/antigravity-gemini.md](./references/antigravity-gemini.md) | Running in Antigravity or on Gemini models: tools, subagents, Artifacts, vision & scoring calibration. |
| [references/intake.md](./references/intake.md) | Step 1: questions, defaults, generating references, writing `BRIEF.md`. |
| [references/target-and-bar.md](./references/target-and-bar.md) | Steps 2–3: shot list, multimodal video/audio analysis, anchored rubric, calibration, color check. |
| [references/loop-and-critics.md](./references/loop-and-critics.md) | Steps 6–7: round loop, evidence-first critic prompts, parallel builders, stagnation rule, pacing. |
| [references/rules.md](./references/rules.md) | Step 4, and whenever adding visible or audible elements. |
| [references/ship.md](./references/ship.md) | Step 8: final render, `ffprobe`/loudness checks, public repo, expanded privacy scan. |
| [templates/brief.md](./templates/brief.md) | When the user wants to fill out the brief upfront. |
| [templates/ROUNDS.md](./templates/ROUNDS.md) | At run start: copy to `cook/ROUNDS.md`. |
| [scripts/side-by-side.mjs](./scripts/side-by-side.mjs) | Every round: `--per-shot`, `--crops`, `--diff` ("recreate closely" only), `--blind`, and `--out` comparisons. |
| [scripts/color-check.mjs](./scripts/color-check.mjs) | Every round: objective HSV/contrast/hue deltas, `--spatial` SSIM/PSNR ("recreate closely" only), and `--prev` regression gate. |
