// Builds data/members/<id>.json for every House member who serves in the 119th Congress AND won
// re-election to the same district in the 120th (data/house-119.json and data/house-120.json share
// the Bioguide ID and the district). New Jersey's members are skipped: their files are hand-made.
// Also skipped for now: non-voting delegates, and members whose district number changes in January
// (redistricting); see AGENTS.md.
//
// Each file has the same fields as the NJ files: name, title, Congressman/Congresswoman, party
// (D/R/I, which colours the name and district), district, Bioguide ID and the member's two H.R. 1
// votes from the Clerk's official roll calls. Commitments start empty (the Media Panel comes later).
//
// Sources, read in memory, nothing else saved; free, no key:
//   unitedstates/congress-legislators (public domain): gender, for the honorific
//   Clerk of the House roll calls 145 and 190 (2025): H.R. 1 votes
// Re-running rewrites only files this script made (marked "built_by"), never a hand-made file.
//   node scripts/build-members.js
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
const OUT = path.join(DATA, 'members');
const LEGISLATORS = 'https://unitedstates.github.io/congress-legislators/legislators-current.json';
const ROLLS = [
  { roll: 145, date: '2025-05-22', question: 'On Passage (House version)' },
  { roll: 190, date: '2025-07-03', question: 'On Motion to Concur in the Senate Amendment (final bill)' },
];
const SKIP_STATES = new Set(['NJ']);
const HEADERS = { 'User-Agent': 'BillReader-class-project/1.0' };

// "Alexandria Ocasio-Cortez", "NY-14" -> "ocasio-cortez-ny14"; accents dropped.
function memberId(name, district) {
  const words = name.replace(/\b(Jr\.|Sr\.|II|III|IV)$/, '').trim().split(/\s+/);
  const last = words[words.length - 1].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z-]/g, '');
  return `${last}-${district.toLowerCase().replace('-', '')}`;
}

async function get(url) {
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`${url} returned ${res.status}`);
  return res.text();
}

async function main() {
  const now = require(path.join(DATA, 'house-119.json')).members;
  const next = new Map(require(path.join(DATA, 'house-120.json')).members.filter((m) => m.bioguide_id).map((m) => [m.bioguide_id, m]));
  const returning = now.filter((m) => !SKIP_STATES.has(m.state) && !/-Del$/.test(m.district) && m.title === 'Rep.'
    && next.get(m.bioguide_id)?.district === m.district);

  const people = JSON.parse(await get(LEGISLATORS));
  const gender = new Map(people.map((p) => [p.id.bioguide, p.bio.gender]));

  // Each roll call's XML lists <legislator name-id="BIOGUIDE" ...>Name</legislator><vote>Yea</vote>.
  const votes = new Map();
  for (const r of ROLLS) {
    const url = `https://clerk.house.gov/evs/2025/roll${r.roll}.xml`;
    const xml = await get(url);
    const map = new Map();
    for (const m of xml.matchAll(/<legislator name-id="([A-Z]\d{6})"[^>]*>[^<]*<\/legislator>\s*<vote>([^<]+)<\/vote>/g)) map.set(m[1], m[2]);
    if (map.size < 400) throw new Error(`Roll ${r.roll}: only ${map.size} votes read; the Clerk's format may have changed`);
    votes.set(r.roll, { ...r, url, map });
  }

  const ids = new Set();
  let written = 0, kept = 0, noVote = 0;
  for (const m of returning) {
    const id = memberId(m.name, m.district);
    if (ids.has(id)) throw new Error(`Two members would share the id ${id}`);
    ids.add(id);
    const file = path.join(OUT, `${id}.json`);
    if (fs.existsSync(file) && !JSON.parse(fs.readFileSync(file, 'utf8')).built_by) { kept++; continue; }
    const g = gender.get(m.bioguide_id);
    if (!g) throw new Error(`No gender listed for ${m.name}`);
    if (!['D', 'R', 'I'].includes(m.party)) throw new Error(`Unexpected party ${m.party} for ${m.name}`);
    const votesOnBill = ROLLS.map((r) => {
      const v = votes.get(r.roll);
      const vote = v.map.get(m.bioguide_id);
      return vote && { date: v.date, question: v.question, roll: v.roll, vote, url: v.url };
    }).filter(Boolean);
    if (votesOnBill.length < ROLLS.length) noVote++;
    const out = {
      id,
      name: m.name,
      title: m.title,
      honorific: g === 'F' ? 'Congresswoman' : 'Congressman',
      party: m.party,
      district: m.district,
      congress: '119th',
      bioguide_id: m.bioguide_id,
      note: votesOnBill.length === 0 ? 'Joined the House after the 2025 H.R. 1 roll calls, so has no H.R. 1 votes.'
        : votesOnBill.length < ROLLS.length ? 'Not recorded on every 2025 H.R. 1 roll call.' : null,
      votes_on_bill: votesOnBill,
      promises: [],
      sources: [
        { name: 'Clerk of the House, roll calls 145 and 190 (2025)', url: 'https://clerk.house.gov/Votes' },
        { name: 'unitedstates/congress-legislators (public domain)', url: 'https://github.com/unitedstates/congress-legislators' },
      ],
      built_by: 'scripts/build-members.js',
    };
    fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
    written++;
  }
  console.log(`Returning members outside NJ: ${returning.length}. Wrote ${written}, kept ${kept} hand-made, ${noVote} missing at least one H.R. 1 vote.`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
