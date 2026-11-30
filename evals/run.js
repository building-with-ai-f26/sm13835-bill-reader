// Runs Bill Reader's real analysis on every uploaded test input and keeps a copy of each brief as one
// round's results (evals/results/<round>/<case>.json). PAID: each case costs about $0.02-0.15.
//   node evals/run.js <round>                      shows each case's estimate and cap; spends nothing
//   node evals/run.js <round> --budget 1.00        runs every case; a case starts only if what was spent so far plus
//                                                  its own cap still fits in $1.00, so the round can never pass it
// A saved result is never overwritten: a round that already has some results runs only the missing cases.
// Needs the inputs uploaded first (evals/upload.mjs).
const fs = require('fs');
const path = require('path');
const { loadKey, estimateFor, runAnalysis, checkAvailableCredits } = require('../app/analyze.js');
const { getBill } = require('../app/bills.js');

const DIR = __dirname;
const round = process.argv[2];
const budgetFlag = process.argv.indexOf('--budget');
const budget = budgetFlag > 0 ? Number(process.argv[budgetFlag + 1]) : null;
if (!/^[a-z0-9-]+$/.test(round || '')) {
  console.error('Usage: node evals/run.js <round> [--budget <dollars>]   e.g. node evals/run.js before');
  process.exit(1);
}

async function main() {
  const { cases } = JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'));
  const uploads = JSON.parse(fs.readFileSync(path.join(DIR, '.local', 'uploads.json'), 'utf8'));
  const out = path.join(DIR, 'results', round);
  // A round's saved results are never overwritten: only cases with no result yet are run.
  const pendingCases = cases.filter((c) => !fs.existsSync(path.join(out, `${c.id}.json`)));
  if (!pendingCases.length) throw new Error(`Every case already has a result in evals/results/${round}/; pick a new round name.`);
  if (pendingCases.length < cases.length) console.log(`evals/results/${round}/ has ${cases.length - pendingCases.length} results already; running only: ${pendingCases.map((c) => c.id).join(', ')}`);

  // Every case's estimate and cap, before anything is spent.
  const plan = pendingCases.map((c) => {
    const u = uploads[c.id] || {};
    if (!u.bill) return { c, refused: u.refused || 'not uploaded' };
    return { c, bill: u.bill, ...estimateFor(c.member, u.bill) };
  });
  const totalCap = plan.reduce((sum, p) => sum + (p.cap || 0), 0);
  for (const p of plan) console.log(`${p.c.id.padEnd(3)} ${p.c.member.padEnd(15)} ${p.bill ? `estimate $${p.estimate.toFixed(2)}, cap $${p.cap.toFixed(2)}` : `no run: ${p.refused.split('\n')[0].slice(0, 90)}`}`);
  const totalEstimate = plan.reduce((sum, p) => sum + (p.estimate || 0), 0);
  console.log(`Total: estimate $${totalEstimate.toFixed(2)}, caps add up to $${totalCap.toFixed(2)}.`);
  if (budget === null) return console.log('Nothing spent. To run: node evals/run.js', round, '--budget <dollars>');
  if (!(budget > 0)) throw new Error('Give a budget in dollars, e.g. --budget 1.00. Nothing spent.');
  if (!loadKey()) throw new Error('No OpenRouter key in .env. Nothing spent.');
  const available = await checkAvailableCredits();
  if (available < budget) throw new Error(`Only $${available.toFixed(2)} of credit for a $${budget.toFixed(2)} budget. Nothing spent.`);

  fs.mkdirSync(out, { recursive: true });
  let spent = 0;
  for (const p of plan) {
    const meta = { case: p.c.id, kind: p.c.kind, member: p.c.member, title: p.c.title, round, run_at: new Date().toISOString() };
    if (!p.bill) {
      fs.writeFileSync(path.join(out, `${p.c.id}.json`), JSON.stringify({ ...meta, refused: p.refused }, null, 2));
      console.log(`${p.c.id}: refused at upload (recorded)`);
      continue;
    }
    // Each run stops itself at its cap, so starting one only when spent + cap fits keeps the round in budget.
    if (spent + p.cap > budget) throw new Error(`Stopped before ${p.c.id}: $${spent.toFixed(2)} spent, and its $${p.cap.toFixed(2)} cap would pass the $${budget.toFixed(2)} budget.`);
    const brief = await runAnalysis({ memberId: p.c.member, billId: p.bill, onProgress: (m) => console.log(`  ${p.c.id}: ${m}`) });
    spent += brief.cost_usd;
    const bill = getBill(p.bill);
    fs.writeFileSync(path.join(out, `${p.c.id}.json`), JSON.stringify({ ...meta, bill_title: bill.title, section_count: bill.section_count, split_method: bill.split_method, brief }, null, 2));
  }
  console.log(`Round "${round}" done. Spent $${spent.toFixed(4)} in total.`);
}

main().catch((error) => { console.error(error.message || error); process.exit(1); });
