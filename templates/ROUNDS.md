# Cook ledger: [project]

Copy this to `cook/ROUNDS.md` at the start of a run. Keep the header current. Add one round entry per round, newest at the bottom. Label every number as measured or eyeballed.

Started: [YYYY-MM-DD HH:MM, timezone]
Harness / Model: [e.g., Antigravity / Gemini Pro, or Claude Code]
Mode: [recreate closely | same quality, own style]
Time: floor [8h] | cap [none]
Bar: composition [95] | light [95] | color [95] | materials [95] | detail [95] | motion [9/10] | P0 defects [0] | blind-pair [pass]
Calibration offset: [none yet] (from [user estimate, date])
Pacing / Usage: [concurrency cap & per-round checkpoint / or quota window]
Gate: stills approved [no] | final render [not started]
Best so far: round [N], `cook/stills/r[NN]/`, [commit or snapshot]

## Decisions

Made without asking, one line each.
- [time] [decision], because [reason]

## User feedback inbox

Exact words. Close an item only when a still or clip proves it.
- [time] "[quote]" | round [N] | [open / done, proof: path]

---

## Round [NN] (use Round 00 for Greybox & Pipeline Calibration)

Time: [start] to [end] | total elapsed [h]
Pacing / Usage: [parallel builders / critics used; quota % if applicable or "n/a"]
Focus: [shot and dimension], because [Round 0 calibration / user feedback / P0 defect / lowest score / stagnation root-cause]

Changes:
- [what changed, where]

Stills: `cook/stills/r[NN]/`
Compare: `cook/compare/r[NN]/` (per-shot) | `cook/compare/r[NN]/crops/` (1:1 crops) | `cook/compare/r[NN]/diff/` ("recreate closely" only) | `cook/compare/r[NN]/color.json`
Regression gate (`color-check.mjs --prev`): [baseline (r00) | PASS | FAILED (reverted/fixed) | OVERRIDDEN (see Decisions)]

Scores, eyeballed: critic median after calibration ([n] fresh critics, [models], evidence-first)

| Shot | Comp | Light | Color | Materials | Detail | Motion | P0 count | vs last round |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| S01 | | | | | | | | |
| S02 | | | | | | | | |

Raw critic medians before calibration: [ ]
Blind-pair check (when run): [X/Y fooled | not run this round] (key: `cook/compare/r[NN]/blind_key.json`)
Own score (logged, never decides): [ ]

Measured (command and result):
- [color-check S01: sat delta [+/-0.000], val delta [+/-0.000], contrast [+/-0.000], flags [OK / TOO_GREY / ASPECT_MISMATCH], worst [rXcY]]
- [spatial S01 ("recreate closely" only): SSIM [0.0000] (vs prev [+/-0.0000]), PSNR [NN.NN dB]]
- [render: [N] s per frame at [resolution], [N] sub-frames]
- [audio (if applicable): max_volume [dB], mean_volume [dB], reviewed by ear [yes/no]]

Not checked this round:
- [what, and why]

Top defects from critics (evidence-first):
1. [P0/P1/P2] [shot, region, what is wrong, exact fix]
2. [ ]
3. [ ]

Progress note / Artifact updated: [time] (gallery: `cook_gallery.md` or chat)
Compaction needed? [yes/no; compact every 4-6 rounds]
Stop check: bar [no] | 0 P0 [no] | blind [n/a] | floor [no] | stills approved [no] | final checked [no] -> [next round / ship / stop at cap]
Next focus: [ ]
