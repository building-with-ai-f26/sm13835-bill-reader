# Evaluation: is a Bill Reader brief useful, or AI slop?

A 10-input test set, a 4-rule rubric, and before/after runs of the real analysis pipeline.
Results are published on the Product Page (`docs/index.html#evaluation`).

| File | What it is |
|---|---|
| `rubric.md` | The 4 rules (grounded, district-specific, clear, honest with bad input), 0–2 points each |
| `cases.json` | The 10 inputs: 5 normal, 3 messy, 2 adversarial, each a bill uploaded for one NJ member |
| `sources/`, `make-inputs.mjs` | Real bill text, and the script that builds the messy and adversarial files from it (every change written out) |
| `inputs/` | The exact PDFs uploaded: official GovInfo texts and the built files |
| `results/<round>/` | Every brief from each round: `before`, `after-1` (first fix), `after` (final) |
| `scores/<round>.json` | Hand scores with a note per case |
| `scorecard.md` | Built by `score.js`: per-case scores, automatic checks and the change across rounds |

## Re-running

1. `node app/server.js` (the upload step drives the real Upload page in headless Chrome).
2. `node evals/upload.mjs`: uploads each input for its member (free). Bill ids go to `evals/.local/uploads.json`, which Git ignores, like `data/uploads/`.
3. `node evals/run.js <round>`: shows every estimate and cap; spends nothing.
4. `node evals/run.js <round> --budget 1.00`: **paid** (about $0.16–0.18 for all 10). A case starts only if what was spent plus its own cap still fits the budget; saved results are never overwritten.
5. Write `scores/<round>.json` by reading each brief against `rubric.md`, then `node evals/score.js`.

`make-inputs.mjs` rebuilds the messy and adversarial PDFs (needs Google Chrome; free).

## Notes

- The test uploads live in each member's local bill list (Git-ignored), like any upload.
- n5's clinic is at 222 High St, Newton, which the Census geocoder places in NJ-5, not NJ-7 (Sussex County is split).
- The prompt's examples are deliberately unlike any test input, so the test set isn't taught to the model.
