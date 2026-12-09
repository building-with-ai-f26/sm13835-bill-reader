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
  assert.throws(() => districtFile('../NJ-7'), /Invalid district/);
});

test('every member has a district file, and H.R. 1 votes only if they served in 2025', () => {
  for (const m of members) {
    assert.ok(fs.existsSync(path.join(DATA, districtFile(m.district))), m.id);
    // Members who arrived after H.R. 1 passed (July 2025) have no votes on it; that's expected.
    const arrivedLater = m.serves_from && m.serves_from > '2025-07-03';
    assert.strictEqual(m.votes_on_bill.length, arrivedLater ? 0 : 2, m.id);
  }
});

// The days to check: today's members, the day before the 120th Congress, and its first day.
for (const day of ['2026-12-08', '2027-01-02', '2027-01-03']) {
  test(`on ${day}, each New Jersey district has exactly one serving member`, () => {
    const here = members.filter((m) => serving(m, day));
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
