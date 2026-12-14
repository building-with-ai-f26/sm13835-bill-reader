# Sponsor Memo: Bill Reader

**To:** Sponsor · **From:** Scott Mueller · **Date:** December 14, 2026
**Product:** [Bill Reader](https://sm13835-bill-reader.onrender.com) · [Product Page](https://building-with-ai-f26.github.io/sm13835-bill-reader/) · [Repository](https://github.com/building-with-ai-f26/sm13835-bill-reader)

## Decision: Continue

Bill Reader turns a long House bill into a cited, plain-English brief for one member's district. It also flags where a yes vote could conflict with that member's public commitments. I am continuing it for three reasons:

1. **It works.** On a 10-bill test set (normal, messy and adversarial inputs), brief quality rose from 55/80 to 77/80. The brief also caught both planted-instruction attacks.
2. **It's cheap.** A 300-section bill like H.R. 1 costs about $1.25 to analyze. A typical bill costs cents. All the model spending on this project so far is $8.34.
3. **The customer is clear.** It's a House member's office, where the chief of staff or legislative director buys from the office budget. Their pain is weekly: long bills, little time, and the risk of voting against something the member said on TV.

What I can't yet show is an outside user. The unassisted test is still pending, so the next three months are about getting proof, not adding features.

## What I realistically need

### The "intelligence," parsed

Most of Bill Reader is ordinary code. Only four steps use a model:

| Step | Model | Why this one |
|---|---|---|
| Screen every section for district relevance, and tag issues | Claude Haiku 5.5 | Cheap enough to read all 309 sections of H.R. 1 |
| Explain flagged sections, and check commitments against the bill | Claude Sonnet 5.5 | This pair scored 77/80 in my evals. I haven't tested anything cheaper, so I price this pair. |
| Transcribe TV interviews | Gemini 2.5 Flash | It watches the YouTube link itself, so nothing is downloaded |
| Pull commitments out of transcripts | Claude Sonnet 5.5 | Every quote must then match the member's own words exactly |

Everything else is deterministic code that I already have:
- splitting bills into sections and checking that a file is a bill;
- Census and election data for each district;
- checking every quote and citation against the source, and dropping anything that fails;
- cost estimates and hard spending caps;
- 83 automated tests.

I don't need a better model. I need better inputs and judgment:
- district data beyond the Census, such as small businesses by district;
- commitments for members beyond New Jersey;
- someone to tune how sensitive the promise alerts are.

### Fixed costs (paid no matter how many offices use it), 3 months

| Item | Monthly | 3 months |
|---|---|---|
| Claude Pro subscription for building (coding agent) | $20 | $60 |
| Render web service, paid tier, so it doesn't sleep and can keep a pilot office's uploads | $7 | $21 |
| Render persistent disk, 1 GB, for uploads and briefs | about $0.25 | about $1 |
| Domain name | — | about $12 a year |
| PostHog analytics, GitHub, GitHub Pages | $0 (free tiers) | $0 |
| **Total** | | **about $94** |

### Variable costs (per office, per month)

These are model costs only, through OpenRouter on prepaid credits, with a hard cap on every run.

| Task | Unit cost (measured) | Assumed use per office | Monthly |
|---|---|---|---|
| Brief on a very large bill, with full coverage | about $3. Today's $1.25 H.R. 1 brief stops at its cap after 60 of 158 relevant sections, and covering all of them is about 2.5× that. | 2 | $6.00 |
| Brief on a mid-size bill (30–80 sections) | $0.11–$0.67 | 6 | about $1.50 |
| Brief on a short bill (1–3 sections) | under $0.06 | 12 | about $0.40 |
| Media Panel: one-time setup of TV commitments | about $1.25 per member (about 7¢ an interview) | one-time | $1.25 once |
| Media Panel: keeping it current | about $0.05 per member | ongoing | $0.05 |
| **Per office** | | | **about $8 a month, plus $1.25 once** |

At 10 pilot offices that's about $80 a month in model costs.

### One-time: a Media Panel for every member of the House

Building the Media Panel for all 441 seats of the 120th Congress costs about **$550** in model costs. That covers 435 members and 6 delegates. The range is $300–$1,250.

- **Unit cost.** About 1¢ per minute of TV, or about 7¢ for a typical 7-minute interview.
- **How many interviews.** TV exposure varies widely, so I assume three groups. That totals about 8,200 interviews:
  - about 300 members with around 10 interviews each;
  - 120 regular TV guests with around 30;
  - 20 leadership and frequent TV voices with around 80.
- **The range.** The floor, if few members are on TV much, is about $300. The ceiling, if every member appears as often as a regular TV guest, is about $1,250.
- **Keeping it current.** $10–30 a month for the whole House after that.
- **The bigger cost is review.** Roughly 18,000 statements need approval, about 150 staff hours at 30 seconds each.
- **What it leaves out.** Finding the interviews uses no model credits. Senators are not included.

I would build this in batches as offices sign up, not all at once. Before the first batch, the $10 monthly limit on the OpenRouter key would need raising.

The cost that matters more is people. Every TV statement needs a staffer's approval. Setting up a member's Media Panel means reviewing roughly 40 statements, about 20 minutes once, plus a few new statements each month. Reading a saved brief costs nothing.

### Domain expertise

- **A legislative director or legislative assistant.** They would judge which findings are worth a staffer's time, and help tune promise alerts. Alerts are still too sensitive: the tool flagged two false alarms on a member's own SALT bill.
- **Someone who knows the House's rules for paying for and approving software.** That covers what the office budget may pay for, keeping official work apart from campaign work, and what the House requires before an office may use an AI tool on draft bills.
- **A policy or data analyst.** They would find sources for district effects the Census doesn't measure, such as small businesses, federal grants and facilities.
- **Legal advice on media content,** before quoting network transcripts at scale.

### Meetings

None needed yet. The first step is the unassisted outside test, then a pilot with an office I can reach myself. I'll ask for introductions once there's evidence to show them.

## Next 3 months

1. **Prove it.**
   - Finish the unassisted outside test, with PostHog evidence.
   - Pilot with one House office on a live bill.
   - Measure time saved, and which findings staff actually used.
2. **Make it safe for real drafts.**
   - Real sign-in, with each office's uploads kept apart.
   - Saved storage on the hosted app.
   - Zero-data-retention routing for bill text.
   - Cover the House's approval questions.
3. **Fix trust.**
   - Lower the false-alarm rate on promise alerts, and re-run the evals before and after.
   - Analyze every relevant section of very large bills, not just the first 60.

## Biggest risks

- **No outside user yet.** Everything above is measured on my own runs.
- **Promise alerts.** One wrong alert on a member's own bill can lose an office's trust.
- **Sales.** Offices are willing to pay, but budgets are mostly salaries, and House approval takes time.
- **Misuse.** Lobbyists, opposition researchers and PACs would pay more, but would turn commitment conflicts into attack material. I'm keeping the product for offices.
