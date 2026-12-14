| Version | Summary |
| :--- | :--- |
| `20261214.02` | Add Round 0 pipeline calibration, pre-critic regression gate, and "recreate closely" diff/SSIM note. |
| `20261214.01` | Dual-harness brief template for Antigravity/Gemini, Claude Code, and Codex with anchored rubric, blind-pair check, and generic hardware/pacing defaults. |

# Cook brief

Copy the block below, fill in the brackets, delete any lines that do not apply, attach your references, and send it.
- **Antigravity:** send as-is (optional: pair with `/goal` for multi-hour or overnight runs).
- **Claude Code:** prefix with `/cook`.
- **Codex CLI:** prefix with `$cook`.

Keep it short. The references carry the look. The text only sets the bar, the rules, and the time. Every line steers the agent, so delete anything you do not mean.

```text
Go cook (use the cook skill).

Build [what, in one sentence] in [three.js / WebGL / Remotion / your stack], based on the [N] reference [images / screens / videos] I attached.

Bar
- The references are the minimum bar. Match them to at least [95/100 anchored (0 P0 defects + blind-pair pass) / 99.9% stretch] in composition, light, color, materials, and detail near and far.
- [For video: the references are ~8.5/10. Yours needs at least 9/10.]
- Colors: faithful to the references, not grey, not washed out, not oversaturated.
- Models rate themselves too high. When I give you my estimate, use mine as the calibration offset.

Rules
- Zero external assets. Every mesh, texture, shader, and effect is generated in code.
- Sound: [code-made only if it truly holds up, otherwise free licensed music and SFX with credits].
- Do not use: eyebrow labels, monospace uppercase text, random serif fonts, purple gradients, beige, 01/02/03 counters, glowing orbs, shockwave rings, decorative particles, em dashes, [your own bans].
- Hardware: [auto-detect local GPU / specify GPU]. Keep realtime efficient and get final quality from deterministic offline rendering when needed.
- Work only inside this project folder.

Time & Pacing
- This takes at least [8h]. If you think you are done after [2h], look harder at 1:1 crops and far distance. [Small job instead: hard cap of 1.5h.]
- Pacing: [keep parallel subagents bounded and checkpoint every round / or: I have a 5h limit window, use ~99% never 100%].
- Depth over breadth: make one shot or scene exceptional before expanding.

Process
- Start with a fast Round 0 greybox and color-pipeline calibration before sculpting hero detail (lock camera FOV, sRGB/tone-mapping, and baseline color.json).
- Work in rounds: render stills at fixed reference camera presets, build per-shot comparisons + 1:1 detail crops (plus spatial diff heatmaps and SSIM if recreating closely), run scripts/color-check.mjs --prev as a pre-critic regression gate, let fresh zero-context critics list defects BEFORE scoring, fix the weakest part (or root pipeline cause if two rounds stall), repeat.
- Share stills after every round without pausing. Do not start the final [video] render before I approve the stills.

Deliverable
- [About 1 minute] video, [1080p 30fps], impressive first frame (thumbnail), best scene first, a new place every 6 to 7 seconds, no text on screen.
- [Public repo with README, credits, cleaned prompt, honest numbers, and privacy scan. / Keep everything local.]

If you have questions, ask now in one message with defaults. After that, do not ask again and do not stop until it is done. Go cook.
```

## Short version

The skill fills in the defaults for everything you leave out.

```text
Go cook: recreate the [N] attached references in [three.js], code only, no external assets.
Bar: [95/100 anchored + blind-pair pass / 99.9%]. At least [8h].
Stills after every round, no final render before I approve.
Ask open questions once with defaults, then go cook.
```

## Tips

- **3D worlds:** generate 6 to 12 reference images first (in Antigravity, ask the agent to generate candidates via `image-generator` / Nano Banana during intake; elsewhere use Imagen or GPT Image). Then the agent builds that exact look in code.
- **UI:** attach real product screens (e.g., from Mobbin) at fixed viewport sizes as the bar.
- **Motion:** attach a folder of reference videos. On Gemini, the agent watches them natively for rhythm/easing/sound and extracts exact frames around cuts.
- **Mid-run feedback** works best with a concrete target: a color, a marked region, a timecode, or a distance band.
- If something looks off and you cannot name why, ask the agent how it built that part, so you have the exact words to steer it.
- A dictated, rough prompt is fine. The agent cleans it up into `cook/BRIEF.md` without altering your intent.
