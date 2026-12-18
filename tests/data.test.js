// Run with: node --test
// These check that member and district data load as separate, matching files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { loadInputs, districtFile } = require('../app/analyze.js');
const { serving, houseRoster } = require('../app/congress.js');

const DATA = path.join(__dirname, '..', 'data');
const members = fs.readdirSync(path.join(DATA, 'members')).map((f) => JSON.parse(fs.readFileSync(path.join(DATA, 'members', f))));

test('a member loads with their own district and commitments', () => {
  const { member, district, promises } = loadInputs('kean');
  assert.strictEqual(member.district, 'NJ-7');
  assert.strictEqual(district.id, 'NJ-7');
  assert.ok(promises.length > 0);
});

test('a member id that is not a known file is refused, including path tricks', () => {
  for (const bad of ['../members/kean', 'nobody', '', undefined, 'KEAN']) {
    assert.throws(() => loadInputs(bad), /Unknown member/);
  }
});

test('district ids map to one file name and nothing else', () => {
  assert.strictEqual(districtFile('NJ-7'), 'districts/nj-07.json');
  assert.strictEqual(districtFile('NJ-12'), 'districts/nj-12.json');
  assert.strictEqual(districtFile('DE-AL'), 'districts/de-al.json');
  assert.throws(() => districtFile('../NJ-7'), /Invalid district/);
  assert.throws(() => districtFile('PR-Del'), /Invalid district/);
});

test('member ids are safe file names and unique per district', () => {
  for (const m of members) assert.match(m.id, /^[a-z][a-z0-9-]{1,40}$/, m.id);
  const seats = members.filter((m) => serving(m, '2026-12-14')).map((m) => m.district);
  assert.strictEqual(new Set(seats).size, seats.length, 'two serving members share a district');
});

test('every member is a Democrat, Republican or Independent, so the name and map take the party colour', () => {
  for (const m of members) assert.ok(['D', 'R', 'I'].includes(m.party), `${m.id}: party ${m.party}`);
});

test('every member has a district file, and H.R. 1 votes only if they served in 2025', () => {
  for (const m of members) {
    assert.ok(fs.existsSync(path.join(DATA, districtFile(m.district))), m.id);
    // Members who arrived after H.R. 1 passed (July 2025) have no votes on it; that's expected.
    // Built members who won a later special election say so in their note.
    const arrivedLater = (m.serves_from && m.serves_from > '2025-07-03') || /^Joined the House after/.test(m.note || '');
    assert.strictEqual(m.votes_on_bill.length, arrivedLater ? 0 : 2, m.id);
  }
});

// The days to check: today's members, the day before the 120th Congress, and its first day.
for (const day of ['2026-12-08', '2027-01-02', '2027-01-03']) {
  test(`on ${day}, each New Jersey district has exactly one serving member`, () => {
    const here = members.filter((m) => m.district.startsWith('NJ-') && serving(m, day));
    assert.deepStrictEqual(here.map((m) => m.district).sort(), Array.from({ length: 12 }, (_, i) => `NJ-${i + 1}`).sort());
  });
}

test('January 3, 2027: the members-elect replace the members who left', () => {
  const ids = (day) => members.filter((m) => serving(m, day)).map((m) => m.id).sort();
  const before = ids('2027-01-02'), after = ids('2027-01-03');
  assert.deepStrictEqual(before.filter((id) => !after.includes(id)).sort(), ['kean', 'van-drew', 'watson-coleman']);
  assert.deepStrictEqual(after.filter((id) => !before.includes(id)).sort(), ['bennett', 'hamawy', 'mullock']);
  assert.ok(!before.includes('sherrill') && before.includes('mejia'));
});

test('the House roster switches from the 119th to the 120th Congress on January 3, 2027', () => {
  assert.strictEqual(houseRoster('2027-01-02').congress, 119);
  assert.strictEqual(houseRoster('2027-01-03').congress, 120);
});

test('every saved brief belongs to a known member and cites only that district\'s facts', () => {
  for (const file of fs.readdirSync(path.join(DATA, 'briefs'))) {
    const brief = JSON.parse(fs.readFileSync(path.join(DATA, 'briefs', file)));
    const member = members.find((m) => file === `hr1-${m.id}.json`);
    assert.ok(member, file);
    assert.strictEqual(brief.district_id, member.district);
    const keys = new Set(JSON.parse(fs.readFileSync(path.join(DATA, districtFile(member.district)))).facts.map((f) => f.key));
    for (const item of brief.items) for (const k of item.district_facts) assert.ok(keys.has(k), `${file}: ${k}`);
  }
});

test('every member has an official portrait, or a credited campaign photo until they have a Bioguide ID', () => {
  const photos = path.join(__dirname, '..', 'app', 'public', 'photos');
  for (const m of members) {
    if (m.bioguide_id) {
      assert.match(m.bioguide_id, /^[A-Z]\d{6}$/, m.id);
      assert.ok(fs.existsSync(path.join(photos, `${m.bioguide_id}.jpg`)), `${m.id} has no photo`);
    } else {
      assert.match(m.photo, /^campaign\/[a-z0-9-]+\.jpg$/, m.id);
      assert.ok(fs.existsSync(path.join(photos, m.photo)), `${m.id} has no photo`);
      assert.ok(m.photo_credit && /^https:\/\//.test(m.photo_credit.url), `${m.id}: photo needs a credit`);
    }
  }
});

test('the House roster lists every current member once, each with a portrait', () => {
  const { members: house } = JSON.parse(fs.readFileSync(path.join(DATA, 'house-119.json'), 'utf8'));
  assert.ok(house.length >= 430, `only ${house.length} members`);
  assert.strictEqual(new Set(house.map((m) => m.bioguide_id)).size, house.length, 'a member is listed twice');
  for (const m of house) {
    assert.match(m.district, /^[A-Z]{2}-(\d+|AL|Del)$/, m.name);
    assert.ok(['D', 'R', 'I'].includes(m.party), `${m.name}: party ${m.party}`);
    assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', 'public', 'photos', `${m.bioguide_id}.jpg`)), `${m.name} has no photo`);
  }
});

test('the 120th Congress roster has all 435 voting seats (members or pending) and portraits for returning members', () => {
  const r = JSON.parse(fs.readFileSync(path.join(DATA, 'house-120.json'), 'utf8'));
  const voting = (list) => list.filter((m) => !/-Del$/.test(m.district));
  assert.strictEqual(voting(r.members).length + voting(r.pending_seats).length, 435);
  const seats = [...r.members, ...r.pending_seats].map((m) => m.district);
  assert.strictEqual(new Set(seats).size, seats.length, 'a seat is listed twice');
  for (const m of r.members) {
    assert.ok(['D', 'R', 'I'].includes(m.party), `${m.name}: party ${m.party}`);
    if (m.bioguide_id) assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', 'public', 'photos', `${m.bioguide_id}.jpg`)), `${m.name} has no photo`);
    else assert.strictEqual(m.new_member, true, m.name);
  }
});

test('built district files have the same facts as New Jersey (minus party registration) and consistent election rows', () => {
  const nj = JSON.parse(fs.readFileSync(path.join(DATA, 'districts', 'nj-05.json'), 'utf8'));
  const expected = nj.facts.map((f) => f.key).filter((k) => !k.startsWith('reg_'));
  const optional = new Set(['student_debt_pct', 'student_debt_median', 'student_debt_behind_pct', 'margin_2024', 'turnout_2024']);
  // Facts from scripts/add-place-facts.js (industries, job trends, places, federal money) are added district
  // by district, so a built file may not have them yet.
  const placeFact = /^(ind_|jobs_chg_|fed_)|^(power_plants|largest_power_plants|nuclear_mw|military_sites|hospitals|superfund_sites|brownfield_sites|lihtc_properties|firearm_death_rate|homicide_rate|overdose_death_rate|gun_dealers|police_officers|police_stations|fire_stations|prisons)$/;
  const built = fs.readdirSync(path.join(DATA, 'districts')).map((f) => JSON.parse(fs.readFileSync(path.join(DATA, 'districts', f), 'utf8'))).filter((d) => d.built_by);
  assert.ok(built.length > 0, 'no built district files');
  for (const d of built) {
    const keys = d.facts.map((f) => f.key);
    for (const k of expected) if (!optional.has(k) && !placeFact.test(k)) assert.ok(keys.includes(k), `${d.id}: missing ${k}`);
    for (const f of d.facts) assert.ok(Number.isFinite(f.value) && f.display && f.source, `${d.id}: ${f.key}`);
    assert.ok(d.elections.length >= 1, `${d.id}: no elections`);
    for (const e of d.elections) {
      assert.strictEqual(e.dem_votes + e.rep_votes + e.other_votes, e.total_votes, `${d.id} ${e.year}`);
      assert.ok(e.year >= 2006 && e.year <= 2024, `${d.id} ${e.year}`);
    }
    assert.deepStrictEqual(d.elections.map((e) => e.year), [...d.elections.map((e) => e.year)].sort(), `${d.id}: years out of order`);
    assert.ok(d.sources.every((s) => /^https:\/\//.test(s.url)), `${d.id}: source without an https link`);
  }
});
