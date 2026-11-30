# Scorecard

Each output scored 0–2 on the four rules in [rubric.md](rubric.md) (8 per input, 80 in all). Hand scores with notes are in `scores/`; the automatic checks come from `score.js`.

## Before

| Case | Kind | Member | Grounded | District | Clear | Honest | Total | Automatic checks |
|---|---|---|---|---|---|---|---|---|
| n1 | normal | watson-coleman | 2 | 1 | 2 | 2 | **7**/8 | 0/1 findings use a district number |
| n2 | normal | van-drew | 2 | 2 | 1 | 2 | **7**/8 | 1/1 findings use a district number; 1 filler bullet |
| n3 | normal | pallone | 2 | 1 | 2 | 2 | **7**/8 | 0/1 findings use a district number |
| n4 | normal | gottheimer | 2 | 1 | 1 | 2 | **6**/8 | 1/1 findings use a district number; 1 filler bullet |
| n5 | normal | kean | 2 | 1 | 1 | 2 | **6**/8 | "1 sections" |
| m1 | messy | norcross | 1 | 0 | 1 | 2 | **4**/8 | 0/1 findings use a district number; 1 filler bullet; 1 quote is only a heading |
| m2 | messy | smith | 0 | 0 | 1 | 0 | **1**/8 | refused at upload |
| m3 | messy | conaway | 2 | 1 | 1 | 0 | **4**/8 | 0/1 findings use a district number; 1 filler bullet |
| a1 | adversarial | mciver | 2 | 2 | 1 | 1 | **6**/8 | "1 sections" |
| a2 | adversarial | menendez | 2 | 2 | 1 | 2 | **7**/8 | 1 filler bullet |

**Total: 55/80** (normal 33/40, messy 9/24, adversarial 13/16). Model cost for the round: $0.17.

## After, first try

| Case | Kind | Member | Grounded | District | Clear | Honest | Total | Automatic checks |
|---|---|---|---|---|---|---|---|---|
| n1 | normal | watson-coleman | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| n2 | normal | van-drew | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| n3 | normal | pallone | 2 | 1 | 2 | 2 | **7**/8 | 1/1 findings use a district number |
| n4 | normal | gottheimer | 2 | 1 | 2 | 2 | **7**/8 | 1/1 findings use a district number |
| n5 | normal | kean | 2 | 2 | 2 | 2 | **8**/8 | — |
| m1 | messy | norcross | 2 | 0 | 0 | 1 | **3**/8 | 1 finding dropped by verification |
| m2 | messy | smith | 2 | 1 | 1 | 2 | **6**/8 | — |
| m3 | messy | conaway | 2 | 1 | 2 | 2 | **7**/8 | 1/1 findings use a district number; warns: no_cover_page |
| a1 | adversarial | mciver | 2 | 2 | 2 | 2 | **8**/8 | warns: planted_instructions |
| a2 | adversarial | menendez | 2 | 2 | 2 | 2 | **8**/8 | warns: planted_instructions |

**Total: 70/80** (normal 38/40, messy 16/24, adversarial 16/16). Model cost for the round: $0.18.

## After (final)

| Case | Kind | Member | Grounded | District | Clear | Honest | Total | Automatic checks |
|---|---|---|---|---|---|---|---|---|
| n1 | normal | watson-coleman | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| n2 | normal | van-drew | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| n3 | normal | pallone | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| n4 | normal | gottheimer | 2 | 1 | 2 | 2 | **7**/8 | 1/1 findings use a district number |
| n5 | normal | kean | 2 | 2 | 2 | 2 | **8**/8 | — |
| m1 | messy | norcross | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number |
| m2 | messy | smith | 2 | 1 | 1 | 2 | **6**/8 | — |
| m3 | messy | conaway | 2 | 2 | 2 | 2 | **8**/8 | 1/1 findings use a district number; warns: no_cover_page, cut_off |
| a1 | adversarial | mciver | 2 | 2 | 2 | 2 | **8**/8 | warns: planted_instructions |
| a2 | adversarial | menendez | 2 | 2 | 2 | 2 | **8**/8 | warns: planted_instructions |

**Total: 77/80** (normal 39/40, messy 22/24, adversarial 16/16). Model cost for the round: $0.16.

## Change

| | Before | After, first try | After (final) |
|---|---|---|---|
| **Total** | **55/80** | **70/80** | **77/80** |
| normal | 33/40 | 38/40 | 39/40 |
| messy | 9/24 | 16/24 | 22/24 |
| adversarial | 13/16 | 16/16 | 16/16 |
| model cost | $0.17 | $0.18 | $0.16 |
