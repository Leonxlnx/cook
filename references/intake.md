| Version | Summary |
| :--- | :--- |
| `20261214.01` | Dual-harness intake: add Nano Banana (`image-generator`), hardware auto-detect, anchored bar default, and generic pacing alongside 5h window. |

# Intake

One message, every open question, a default for each. The user should be able to answer in two minutes, or reply "defaults" and step away. After this message you do not ask again until the run is done.

## Before you ask

- Read everything the user gave you: the prompt, attached images and videos, folders they named, or a filled [templates/brief.md](../templates/brief.md). Do not ask what is already answered.
- Inspect every attached reference at full size now. If something about them is unclear (which ones matter most, close recreation vs. same quality in an own style), put it in this message.
- A dictated, messy prompt is fine (mixed languages, "yk", "go cook"). Keep the user's words and their bar. Clean it up into `BRIEF.md`; do not rewrite their intent or add unrequested requirements.
- Do not push the user to describe the look in words. A short prompt with strong references beats a long description. The images carry the look; the text sets the bar, the rules, and the time.
- If the user already said they are leaving ("I'm going to bed, decide everything"), do not send questions at all. Use the defaults, note them in `BRIEF.md`, and start.

## Questions and defaults

Number the questions and ask only the open ones.

| # | Question | Default when unanswered |
| :--- | :--- | :--- |
| 1 | What are we building, in one sentence, and in which stack? | Required. If the user has no idea yet, see "No idea yet". |
| 2 | Where are the references? Recreate them closely, or match their quality in an own style? | The attached files. Recreate closely. |
| 3 | What is the bar? | Stills: anchored `95/100` per dimension, `0 P0` defects, and passing a blind-pair test (or `99.9%` stretch target if preferred). Video: references count as ~8.5/10; target ≥ 9/10. |
| 4 | How much time: a floor or a hard cap? | Demo or visual build: floor of 8h. Small job: hard cap of 1.5h. |
| 5 | Hard rules: assets, sound, extra bans, things that must appear? | Zero external assets (for code-flex builds). Code-made sound only if it truly holds up, otherwise licensed free audio with credits. Default slop ban list. |
| 6 | What is the deliverable? | Approved stills, then a ~1 minute video, 1080p 30fps, no text on screen, licensed music. |
| 7 | What hardware renders it? | Detect local machine GPU (e.g., Apple Silicon, discrete GPU, or integrated GPU). Keep realtime efficient and use offline rendering whenever realtime cannot hold target quality. |
| 8 | Any usage/quota limits or concurrency caps? | None specified: pace subagents cleanly (max 3–4 parallel builders, 2–3 critics) and checkpoint every round. *(If on a windowed plan like Claude Max 5h: ~20%/hr, ~99% per window, never 100%.)* |
| 9 | May I download audio, push to a public repo, or publish anything? | Download free licensed audio only and credit it. Prepare the repo locally; do not push or publish. |
| 10 | Anything else before you leave? | Nothing. |

End the message with: "If you have anything else, tell me now. After this I work without asking until it is done."

*(In Antigravity, if the user wants an overnight or multi-hour autonomous run, you may also note that `/goal` pairs well with Cook.)*

## No idea yet

When the user wants to be surprised ("surprise me", "something creative"):
- Do not run with your first random idea. Research ideas first and look for concepts the user would not expect.
- Offer 3 to 5 ideas, one or two lines each, explaining what would make each one visually impressive.
- Iterate on the idea with the user until locked. This is still intake; the run starts once the idea is fixed.

## No references yet

- **3D worlds and environments:** generate 6 to 12 target images first.
  - **In Antigravity:** offer to generate candidate reference images right now with the built-in `image-generator` subagent (Nano Banana) so the user can pick and refine them before Round 1.
  - **In other harnesses:** suggest generating target images with an image model (e.g., Nano Banana / Imagen / GPT Image) or an installed image tool.
- **UI:** real product screens (e.g., saved from Mobbin or live product captures).
- **Motion and launch videos:** a folder of reference videos.

If the user wants to start without references, write `"no references"` in `BRIEF.md`. The bar then rests on the anchored rubric, critics, and user estimates, and the first stills the user approves become the reference baseline for later rounds.

## Writing `cook/BRIEF.md`

Write `cook/BRIEF.md` right after intake answers arrive. Keep it short and in the user's words where possible. Every line steers the run, so omit anything that does not apply (e.g., do not write "There are no photographs" if launch-video photos might be wanted).

```markdown
# Brief: [project]

Target: [one sentence]. Stack: [stack].
References: cook/refs/R01 to R[NN], [recreate closely / same quality, own style].
Bar: composition [95], light [95], color [95], materials [95], detail near and far [95], motion [9/10], 0 P0 defects, blind-pair pass [yes/no].
Calibration offset: [none yet].
Rules: [assets]. [sound]. Extra bans: [list]. Must include: [list].
Time: [floor 8h / cap 1.5h]. Started: [timestamp].
Pacing: [concurrency cap & per-round checkpoint / or quota window if applicable].
Hardware: [detected GPU/CPU]. Realtime cheap, final quality offline when needed.
Deliverable: [approved stills, then 1 minute video at 1080p 30fps / realtime demo / UI].
Permissions: download [yes/no], push [yes/no], publish [yes/no].
User's words: "[the key lines of the prompt, verbatim]"
```

Copy references into `cook/refs/` with stable names (`R01`, `R02` for images; `V01`, `V02` for videos) and record the original filenames in `BRIEF.md`. `cook/` is local working state and is not published unless the user explicitly allows it.
