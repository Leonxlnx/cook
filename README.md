| Version | Summary |
| :--- | :--- |
| `20261214.04` | Credit Tom Sella (`@tsella`) for the Antigravity & Gemini adaptation in README. |
| `20261214.03` | Point README install URLs and license back to upstream `Leonxlnx/cook` for upstream PR. |
| `20261214.02` | Document Round 0 greybox/pipeline calibration, opt-in `--diff`/`--spatial` for "recreate closely" runs, and `--prev` pre-critic regression gate. |
| `20261214.01` | Dual-harness README covering Antigravity + Gemini alongside Claude Code and Codex, plus upgraded `side-by-side.mjs` and `color-check.mjs`. |

<div align="center">

# cook

**Give your agent a target, a bar and time, then let it cook.**

An agent skill for ambitious visual builds that have to hold up next to references: 3D worlds in code, films, launch videos, games and UI. It runs the Cook Loop (one intake, then a long autonomous loop of build, stills, fresh-context critics, and fixes until the work matches), adapted for **Antigravity + Gemini** while remaining compatible with **Claude Code** and **Codex CLI**.

[Install](#install) | [Quick start](#quick-start) | [The Cook Loop](#the-cook-loop) | [Antigravity & Gemini](#antigravity--gemini) | [Scripts](#scripts) | [Made with this](#made-with-this)

[![Sponsor Leon Lin on GitHub](.github/sponsor.svg)](https://github.com/sponsors/Leonxlnx)

</div>

## Install

### Antigravity (recommended)

Clone or copy into your global or workspace skills directory:

```bash
# Global (all workspaces)
git clone https://github.com/Leonxlnx/cook.git ~/.agents/skills/cook

# Or project-scoped
git clone https://github.com/Leonxlnx/cook.git .agents/skills/cook
```

Antigravity auto-discovers the skill from `SKILL.md`. Trigger it naturally ("go cook", "match these references", "iterate until it matches") and pair multi-hour or overnight runs with `/goal` and periodic `/compact`.

### Claude Code & Codex CLI

Use the [skills CLI](https://github.com/vercel-labs/skills) or copy manually:

```bash
npx skills add Leonxlnx/cook
```

Manual locations:

```text
Antigravity:  ~/.agents/skills/cook   (or .agents/skills/cook)
Claude Code:  ~/.claude/skills/cook   (invoke with /cook)
Codex CLI:    ~/.codex/skills/cook    (invoke with $cook)
```

Both helper scripts (`scripts/side-by-side.mjs` and `scripts/color-check.mjs`) require only **Node 18+** and **ffmpeg / ffprobe** on your `PATH`. Zero Python or npm dependencies. Everything else is plain Markdown.

## Quick start

Attach your reference images and send:

```text
Go cook: build this ancient Greek world in three.js, match the 9 attached references.
```

*(In Claude Code prefix with `/cook`; in Codex prefix with `$cook`; in Antigravity pair with `/goal` for overnight autonomy.)*

The agent asks every open question once, with defaults, then works on its own. You get stills after every round. The final video is only rendered after you approve them.

Want full control? Fill in [templates/brief.md](templates/brief.md) and send that instead.

## The Cook Loop

1. **Intake.** All questions up front, each with a default. After that the agent never asks again, so it can run unattended.
2. **Target.** References are the minimum bar, not inspiration. Every reference becomes a fixed-camera shot. Motion references are watched directly (on natively multimodal models) and analyzed frame by frame around cuts.
3. **Bar.** One score per dimension (composition, light, color, materials, detail near and far, motion) using an anchored 0–100 rubric (default `95/100`, `0 P0` defects, blind-pair pass; or a stretch bar like `99.9%` / `≥ 9/10` for video). User estimates calibrate every score.
4. **Rules.** Zero external assets by default for code-flex builds, honest sound/asset policy, slop ban list, faithful color pipeline, deterministic offline rendering whenever realtime hardware cannot hold target quality.
5. **Time & Pacing.** A floor for demos (at least 8h; finishing in 2h means the bar was read too loosely), a hard cap for small jobs, bounded parallel subagents, and per-round checkpointing.
6. **Loop.** Run a fast **Round 0** greybox & color-pipeline calibration first (locks FOV, `sRGB`/tone-mapping, and baseline `color.json` before hero sculpting). Each round: build in disjoint parallel waves, render fixed shot presets, generate per-shot comparisons + 1:1 detail crops (plus spatial diff heatmaps & SSIM on `"recreate closely"` runs only), pass the `--prev` pre-critic regression gate, score with zero-context evidence-first critics, fix the weakest gap (or pipeline root cause on stagnation), log in `cook/ROUNDS.md`, repeat.
7. **Gate.** Stills and progress notes go to you after every round without pausing. No costly final render before you explicitly approve.
8. **Ship.** First frame is the thumbnail, best scene first, no text on screen, licensed music credited, `ffprobe` + loudness verification, secret/path privacy scan, public repo only if `BRIEF.md` allows it.

All run state lives in a `cook/` folder in your project, so the agent can resume after `/compact`, a context reset, or a handoff to another model.

## Antigravity & Gemini

See [references/antigravity-gemini.md](references/antigravity-gemini.md) for the full runbook. Key adaptations:

- **Native multimodal video & audio:** Gemini inspects `.mp4` motion clips and `.wav`/`.mp3` soundtracks directly via `read_file`, paired with `ffmpeg` loudness/clipping checks (no external listening skill required).
- **Built-in reference generation:** Uses Antigravity's `image-generator` subagent (Nano Banana) during intake when the user has no references yet.
- **Sharp vision inputs:** Generates per-shot side-by-side images (`--per-shot`) and 3-band 1:1 detail crops (`--crops`: horizon, center, foreground) instead of relying on a single tall stacked strip that downsamples distant foliage and materials. For `"recreate closely"` runs with locked framing, also generates spatial diff heatmaps (`--diff`) and lossless RGB SSIM/PSNR (`--spatial`).
- **Pre-critic regression gate:** Persists `color.json` each round and checks `--prev` before launching critics so objective color, contrast, aspect, or SSIM regressions are caught before spending critic turns.
- **Evidence-first & blind-pair critics:** Fresh read-only `cook-critic` subagents enumerate region-specific `P0/P1/P2` defects *before* assigning scores, and validate milestones with true randomized `--blind` L/R pairs.
- **Non-blocking Artifact gallery:** Publishes round stills into a persistent Antigravity Artifact (`cook_gallery.md` with ````carousel```` slides) + `update_focus`, while mid-run queued user messages steer the next round automatically.
- **Long-context hygiene:** Compacts visual history every 4–6 rounds and triggers a root-cause pipeline review if 2 consecutive rounds stall.

## What's inside

```text
SKILL.md                         the Cook Loop (dual-harness entry point)
references/antigravity-gemini.md Antigravity tools, subagents, Artifacts, Gemini calibration
references/intake.md             questions, defaults, reference creation, BRIEF.md
references/target-and-bar.md     shot list, multimodal motion analysis, anchored rubric, color check
references/loop-and-critics.md   rounds, evidence-first & blind critic prompts, Wave 1/2 builders
references/rules.md              assets, sound, slop ban list, color pipeline, offline rendering
references/ship.md               final render, ffprobe/loudness checks, repo, expanded privacy scan
templates/brief.md               fill-in brief for Antigravity, Claude Code, and Codex
templates/ROUNDS.md              the round ledger
scripts/side-by-side.mjs         --per-shot, --crops, --diff, --blind, and --out (Node + ffmpeg)
scripts/color-check.mjs          HSV/contrast/hue deltas, --spatial SSIM/PSNR, --prev regression gate
```

## Scripts

Build per-shot comparisons, 3-band 1:1 detail crops, an overview sheet, and (for `"recreate closely"` runs only) spatial diff heatmaps in one command:

```bash
node scripts/side-by-side.mjs \
  --per-shot cook/compare/r01 \
  --crops cook/compare/r01/crops \
  --diff cook/compare/r01/diff \
  --out cook/compare/r01/overview.jpg \
  --aspect auto \
  ref1.png render1.png ref2.png render2.png
```

Generate randomized blind-pair images (keep `blind_key.json` out of critic prompts; never combine `--blind` with `--diff`):

```bash
node scripts/side-by-side.mjs \
  --per-shot cook/compare/r01/blind \
  --crops cook/compare/r01/blind_crops \
  --blind --key cook/compare/r01/blind_key.json \
  --aspect auto \
  ref1.png render1.png ref2.png render2.png
```

Run objective color, contrast, hue, optional `--spatial` SSIM/PSNR (`"recreate closely"` only), and `--prev` pre-critic regression gating (use `--fail-on-regression` for exit code `2` on regression):

```bash
# Baseline (Round 0)
node scripts/color-check.mjs --spatial --out-json cook/compare/r00/color.json ref1.png r00_1.png

# Round N regression gate against previous round
node scripts/color-check.mjs --spatial --prev cook/compare/r00/color.json --out-json cook/compare/r01/color.json --fail-on-regression ref1.png r01_1.png
```

## Made with this

Original Cook Loop demos by Leon Lin ([@LexnLin](https://x.com/LexnLin)):

**Athenaion**, an ancient Greek world built to match 9 AI-generated reference images with zero external assets (~45h, 55 subagents, ~45k lines of JS, 4K render on an integrated AMD Radeon 780M): [Post](https://x.com/LexnLin/status/2111582260818239777) | [Repo](https://github.com/Leonxlnx/athenaion)

More demos:
- Alpine lake: [post](https://x.com/LexnLin/status/2112560562609803311), [repo](https://github.com/Leonxlnx/procedural-alpine-lake)
- 10 Chinese landscapes: [post](https://x.com/LexnLin/status/2112264777309491443), [repo](https://github.com/Leonxlnx/shanshui)
- Golden temple: [post](https://x.com/LexnLin/status/2110657641831956870), [repo](https://github.com/Leonxlnx/golden-temple)
- Afterglow pianist film: [post](https://x.com/LexnLin/status/2114422260346110358), [repo](https://github.com/Leonxlnx/afterglow)

All upstream demos: [leonlin.de/demos](https://leonlin.de/demos)

## License

MIT. Made by Leon Lin ([@LexnLin](https://x.com/LexnLin)). Antigravity & Gemini adaptation by Tom Sella ([@tsella](https://x.com/tsella)).
