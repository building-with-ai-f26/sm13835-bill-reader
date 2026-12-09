// Builds data/house-120.json: the House of the 120th Congress (sworn in January 3, 2027), from the
// November 2026 election results, for the setup page's member boxes. The app switches to it on its
// start date (see app/congress.js); until then it keeps showing data/house-119.json.
//
// Source: Wikipedia's "2026 United States House of Representatives elections" results tables, read
// in memory (free, no key). Each winner is matched to a 119th-Congress member (same state, same last
// name, compatible first name) to reuse their Bioguide ID and official portrait; anyone unmatched is
// a new member with no Bioguide ID yet, shown without a photo. Results are unofficial until each
// state certifies them, so re-run this after certification and after any runoff, then replace it
// in January with the official roster (node scripts/build-house-roster.js, once
// congress-legislators lists the 120th Congress).
//   node scripts/build-house-120.js
const fs = require('fs');
const path = require('path');

const PAGE = '2026_United_States_House_of_Representatives_elections';
const SOURCE = `https://en.wikipedia.org/w/index.php?title=${PAGE}&action=raw`;
const OUT = path.join(__dirname, '..', 'data', 'house-120.json');
const H119 = path.join(__dirname, '..', 'data', 'house-119.json');
const STARTS = '2027-01-03';
const PARTY = { Democratic: 'D', DFL: 'D', Republican: 'R', Independent: 'I' };
const DELEGATES = new Set(['AS', 'DC', 'GU', 'MP', 'VI', 'PR']);
const DELEGATE_TITLE = { PR: 'Res. Comm.' };
const NOT_UP = ['PR']; // Puerto Rico's Resident Commissioner serves four years (next election 2028)
const NICKNAMES = [['tom', 'thomas'], ['nick', 'nicholas'], ['nick', 'nicolas'], ['jim', 'james'], ['bill', 'william'],
  ['bob', 'robert'], ['greg', 'gregorio'], ['greg', 'gregory'], ['mike', 'michael'], ['amata', 'aumua']];

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\(.*?\)/g, '')
  .replace(/\b(jr|sr|ii|iii|iv)\b\.?/g, '').replace(/[^a-z ]/g, ' ').trim();
const first = (s) => norm(s).split(/\s+/)[0];
const last = (s) => norm(s).split(/\s+/).pop();
const sameFirst = (a, b) => {
  const [x, y] = [first(a), first(b)];
  return x === y || (Math.min(x.length, y.length) >= 3 && (x.startsWith(y) || y.startsWith(x)))
    || NICKNAMES.some(([p, q]) => (x === p && y === q) || (x === q && y === p));
};

// One row per seat: "!{{ushr|NJ|2|X}}" (some rows start "!rowspan=2 |{{ushr|..."), then the candidates;
// the winner is the one marked {{aye}} or {{yea}}. A seat with no mark (a runoff) has no winner yet.
function parseSeats(text) {
  const body = text.slice(text.indexOf('\n==Alabama=='));
  return body.split(/\n!(?:[^\n{]*\|)?\s*\{\{ushr\|/).slice(1).map((row) => {
    const m = row.match(/^([A-Z]{2})\|([^|}]+)\|/);
    if (!m) return null;
    const [, state, d] = m;
    const end = row.indexOf('{{endplainlist}}');
    const cell = end > 0 ? row.slice(0, end) : row.slice(0, 3000);
    const linked = cell.match(/\{\{(?:aye|yea)\}\}\s*'''\s*\[\[([^\]|]+)(?:\|([^\]]+))?\]\]\s*'''\s*\(([^)]+)\)/i);
    const plain = cell.match(/\{\{(?:aye|yea)\}\}\s*'''\s*([^'[]+?)\s*'''\s*\(([^)]+)\)/i);
    const winner = linked ? { name: (linked[2] || linked[1]).trim(), party: linked[3] } : plain ? { name: plain[1], party: plain[2] } : null;
    const status = (cell.match(/\n\|(?:\{\{[^}]*\}\}\s*\|)?([^\n]*(?:re-elected|retired|lost|elected|withdrew)[^\n]*)/i) || [])[1] || '';
    const runoff = /runoff|\{\{mby\}\}/i.test(cell);
    return { state, seat: d === 'AL' ? 0 : Number(d), winner, status, runoff };
  }).filter(Boolean);
}

async function main() {
  const res = await fetch(SOURCE, { headers: { 'User-Agent': 'BillReader-class-project/1.0' } });
  if (!res.ok) throw new Error(`Could not download the results (${res.status})`);
  const seats = parseSeats(await res.text());
  const h119 = JSON.parse(fs.readFileSync(H119, 'utf8')).members;

  const members = [], pending = [], problems = [];
  for (const s of seats) {
    const delegate = DELEGATES.has(s.state);
    const district = delegate ? `${s.state}-Del` : s.seat === 0 ? `${s.state}-AL` : `${s.state}-${s.seat}`;
    if (!s.winner) { pending.push({ state: s.state, district, note: s.runoff ? 'Runoff pending' : 'Not called yet' }); continue; }
    const party = PARTY[s.winner.party];
    if (!party) problems.push(`${district}: unknown party "${s.winner.party}"`);
    const reelected = /^Incumbent re-elected/i.test(s.status);
    const matches = h119.filter((m) => m.state === s.state && last(m.name) === last(s.winner.name)
      && (sameFirst(m.name, s.winner.name) || (first(m.name).length === 1 && m.district === district) || (reelected && (m.district === district || delegate))));
    if (matches.length > 1) problems.push(`${district}: ${s.winner.name} matches ${matches.length} members`);
    const prior = matches.length === 1 ? matches[0] : null;
    if (!prior && reelected) problems.push(`${district}: ${s.winner.name} was re-elected but is not in the 119th roster`);
    members.push({
      bioguide_id: prior ? prior.bioguide_id : null,
      name: prior ? prior.name : s.winner.name,
      title: delegate ? DELEGATE_TITLE[s.state] || 'Del.' : 'Rep.',
      party: party || s.winner.party,
      state: s.state,
      district,
      seat: delegate ? 0 : s.seat,
      ...(prior ? {} : { new_member: true }),
    });
  }
  for (const m of h119.filter((x) => NOT_UP.includes(x.state))) members.push({ ...m });

  const voting = members.filter((m) => !DELEGATES.has(m.state)).length + pending.filter((p) => !DELEGATES.has(p.state)).length;
  if (voting !== 435) problems.push(`expected 435 voting seats, found ${voting}`);
  const ids = members.map((m) => m.bioguide_id).filter(Boolean);
  if (new Set(ids).size !== ids.length) problems.push('a returning member appears twice');
  if (problems.length) throw new Error(`Not saved; check these first:\n  ${problems.join('\n  ')}`);

  members.sort((a, b) => a.state.localeCompare(b.state) || a.seat - b.seat);
  const out = {
    congress: 120,
    starts: STARTS,
    source: 'Wikipedia, 2026 United States House of Representatives elections (unofficial results, before certification)',
    source_url: `https://en.wikipedia.org/wiki/${PAGE}`,
    built: new Date().toISOString().slice(0, 10),
    note: 'Members-elect. Returning members keep their Bioguide ID and portrait; new members have none until the House assigns them. Replace with the official roster in January (scripts/build-house-roster.js).',
    pending_seats: pending,
    members,
  };
  fs.writeFileSync(OUT, JSON.stringify(out, null, 1) + '\n');
  const parties = members.filter((m) => !DELEGATES.has(m.state)).reduce((t, m) => ({ ...t, [m.party]: (t[m.party] || 0) + 1 }), {});
  console.log(`Wrote ${members.length} members (${members.filter((m) => m.new_member).length} new) and ${pending.length} pending seats to ${path.relative(process.cwd(), OUT)}.`);
  console.log('Voting seats by party:', parties, pending.length ? `· pending: ${pending.map((p) => p.district).join(', ')}` : '');
}

main().catch((error) => { console.error(error.message); process.exit(1); });
