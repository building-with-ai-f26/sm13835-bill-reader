// Builds data/districts/<st>-NN.json (at-large seats: <st>-al.json) for every member file made by
// scripts/build-members.js, with the same parts as the New Jersey files:
//   facts      Census ACS 2024 1-year (119th Congress lines), read through Census Reporter (no key);
//              student loan estimates (Urban Institute county data weighted to the district, like
//              scripts/add-student-debt.js); the 2024 margin and turnout
//   elections  House general elections 2006-2024: MIT Election Lab "U.S. House 1976-2024" (CC0),
//              read from public copies because the original (Harvard Dataverse) asks for an email first.
//              2006-2022 come from TidyTuesday's copy; 2024 from a copy of the 2024 release, and every
//              year both copies share must match exactly or nothing is written.
//   lines_note For states that redrew their districts for the 2026 election (REDRAWN_2026): the
//              figures describe today's lines, which change on January 3, 2027.
// Party registration stays New Jersey only (each state publishes it in its own format, if at all).
// Hand-made files (New Jersey) are never touched: only files marked "built_by" are rewritten.
// Everything is read in memory; nothing else is saved. Free.
//   node scripts/build-districts.js            build every district
//   node scripts/build-districts.js --resume   skip states whose district files this script already wrote today
//   node scripts/build-districts.js --check-nj compare this script's formulas with the NJ files; writes nothing
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');
const DIR = path.join(DATA, 'districts');
const HEADERS = { 'User-Agent': 'BillReader-class-project/1.0' };
const ACS = 'https://api.censusreporter.org/1.0/data/show/acs2024_1yr';
const ACS_SOURCE = 'ACS 2024 1-year estimates';
const MIT_2022 = 'https://raw.githubusercontent.com/rfordatascience/tidytuesday/main/data/2023/2023-11-07/house.csv';
const MIT_2024 = 'https://raw.githubusercontent.com/aydon14/CRProject/main/public/data/jsoncsv/mit-1976-2024-house.csv';
const MIT_PAGE = 'https://dataverse.harvard.edu/dataset.xhtml?persistentId=doi:10.7910/DVN/IG0UN2';
const URBAN_CSV = 'https://raw.githubusercontent.com/UrbanInstitute/debt-interactive-map/master/data/20261022-update/county_student.csv';
const URBAN_PAGE = 'https://apps.urban.org/features/debt-interactive-map/';
const DEBT_SOURCE = 'Estimate: Urban Institute Debt in America (credit records, Aug. 2026), county figures weighted by population';
const ELECTION_SOURCE = 'MIT Election Lab, U.S. House 1976-2024';
const YEARS = [2006, 2008, 2010, 2012, 2014, 2016, 2018, 2020, 2022, 2024];

const FIPS = { AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10', FL: '12', GA: '13', HI: '15', ID: '16', IL: '17', IN: '18', IA: '19', KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27', MS: '28', MO: '29', MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35', NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42', RI: '44', SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53', WV: '54', WI: '55', WY: '56' };
// Full state names from the U.S. map file (scripts/build-us-map.js), e.g. NJ -> New Jersey.
const STATE_FULL = Object.fromEntries(JSON.parse(fs.readFileSync(path.join(DATA, 'us-map.json'), 'utf8')).states.map((x) => [x.abbr, x.name]));

// States whose House districts were redrawn for the November 2026 election (Wikipedia, "2025-2026
// United States redistricting", read December 2026). Missouri and Virginia passed maps that were not used.
const REDRAWN_2026 = ['AL', 'CA', 'FL', 'LA', 'NC', 'OH', 'TN', 'TX', 'UT'];
// Elections held on new lines: every state with more than one seat in 2012 and 2022 (after each census),
// plus these mid-decade redraws (court-ordered or legislative).
const NEW_LINES = { 2016: ['FL', 'NC', 'VA'], 2018: ['PA'], 2020: ['NC'], 2024: ['AL', 'GA', 'LA', 'NC', 'NY', 'OH'] };

const ACS_5YR = 'https://api.censusreporter.org/1.0/data/show/acs2024_5yr';
const ACS_5YR_SOURCE = 'ACS 2020-2024 5-year estimates (the 1-year figure is not published for this district)';
// Which Census table each fact comes from, for the 5-year fallback label.
const FACT_TABLE = {
  population: 'B01003', median_age: 'B01002', median_household_income: 'B19013', avg_household_size: 'B25010',
  median_property_tax: 'B25103', owner_occupied_pct: 'B25003', snap_households_pct: 'B22003', medicaid_coverage_pct: 'C27007',
  poverty_pct: 'B17001', seniors_voting_age_pct: 'B29001', veterans_pct: 'B21001', race_white_pct: 'B03002',
  race_asian_pct: 'B03002', race_black_pct: 'B03002', race_hispanic_pct: 'B03002', occ_management_pct: 'C24010',
  occ_service_pct: 'C24010', occ_sales_office_pct: 'C24010', occ_construction_pct: 'C24010', occ_production_pct: 'C24010',
  commute_transit_pct: 'B08301', commute_rail_pct: 'B08301', work_from_home_pct: 'B08301', foreign_born_pct: 'B05002',
  noncitizen_pct: 'B05002', other_language_pct: 'C16001', limited_english_pct: 'C16001', social_security_households_pct: 'B19055',
  medicare_coverage_pct: 'C27006', uninsured_pct: 'B27010', bachelors_pct: 'B15003', unemployment_pct: 'B23025',
  median_home_value: 'B25077', median_gross_rent: 'B25064',
};
const TABLES = ['B01003', 'B01002', 'B19013', 'B25010', 'B25103', 'B25003', 'B22003', 'C27007', 'B17001', 'B29001', 'B21001',
  'B03002', 'C24010', 'B08301', 'B05002', 'C16001', 'B19055', 'C27006', 'B27010', 'B15003', 'B23025', 'B25077', 'B25064'];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Polite pacing: Census Reporter answers 429 ("too fast") to quick bursts, so wait between its requests
// and back off when told to. A 400 (data not published) is passed on to the caller.
async function get(url, as = 'text') {
  for (let attempt = 1; ; attempt++) {
    if (url.includes('censusreporter')) await sleep(1500);
    const res = await fetch(url, { headers: HEADERS });
    if (res.ok) return as === 'json' ? res.json() : res.text();
    const retry = res.status === 429 || res.status >= 500;
    if (!retry || attempt >= 6) {
      const error = new Error(`${url.slice(0, 120)} answered ${res.status}`);
      error.status = res.status;
      throw error;
    }
    await sleep(res.status === 429 ? 15000 * attempt : 3000 * attempt);
  }
}

// CSV with quoted fields (names can hold commas or quotes).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
    } else field += ch;
  }
  if (field || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

// ---------- Census facts ----------
const num = (n) => Math.round(n).toLocaleString('en-US');
const pct = (part, whole) => Math.round((part / whole) * 1000) / 10;
const sumWhere = (r, geo, table, pattern) => Object.entries(r.tables[table].columns)
  .filter(([, c]) => pattern.test(c.name)).reduce((t, [id]) => t + r.data[geo][table].estimate[id], 0);

function censusFacts(r, geo) {
  const e = (table, column) => r.data[geo][table].estimate[column];
  const used = r.fallback[geo] || new Set();
  // A fact whose table came from the 5-year release (see censusFor) names that source.
  const sourceFor = (key) => (used.has(FACT_TABLE[key]) ? ACS_5YR_SOURCE : ACS_SOURCE);
  const plain = (key, label, value, display) => ({ key, label, value, display, source: sourceFor(key) });
  const share = (key, label, part, whole, unit) => plain(key, label, pct(part, whole), unit ? `${pct(part, whole).toFixed(1)}% (${num(part)} ${unit})` : `${pct(part, whole).toFixed(1)}%`);
  const tax = e('B25103', 'B25103001');
  const race = e('B03002', 'B03002001');
  const workers = e('C24010', 'C24010001');
  const occ = (pattern) => sumWhere(r, geo, 'C24010', pattern);
  const commuters = e('B08301', 'B08301001');
  const age5 = e('C16001', 'C16001001');
  const people = e('B05002', 'B05002001');
  return [
    plain('population', 'Total population', e('B01003', 'B01003001'), num(e('B01003', 'B01003001'))),
    plain('median_age', 'Median age', e('B01002', 'B01002001'), `${e('B01002', 'B01002001').toFixed(1)} years`),
    plain('median_household_income', 'Median household income', e('B19013', 'B19013001'), `$${num(e('B19013', 'B19013001'))}`),
    plain('avg_household_size', 'Average household size', e('B25010', 'B25010001'), e('B25010', 'B25010001').toFixed(2)),
    // The Census reports 10,001 for "$10,000 or more", its top bracket.
    plain('median_property_tax', 'Median annual real estate taxes (owner-occupied homes)', Math.min(tax, 10000), tax > 10000 - 1 && tax !== 10000 ? '$10,000 or more (the Census top bracket)' : `$${num(tax)}`),
    share('owner_occupied_pct', 'Homes that are owner-occupied', e('B25003', 'B25003002'), e('B25003', 'B25003001')),
    share('snap_households_pct', 'Households receiving SNAP', e('B22003', 'B22003002'), e('B22003', 'B22003001'), 'households'),
    share('medicaid_coverage_pct', 'Residents with Medicaid or other means-tested coverage', sumWhere(r, geo, 'C27007', /^With Medicaid/), e('C27007', 'C27007001'), 'people'),
    share('poverty_pct', 'Residents below the poverty line', e('B17001', 'B17001002'), e('B17001', 'B17001001')),
    share('seniors_voting_age_pct', 'Citizens of voting age who are 65 or older', e('B29001', 'B29001005'), e('B29001', 'B29001001')),
    share('veterans_pct', 'Civilian adults who are veterans', e('B21001', 'B21001002'), e('B21001', 'B21001001'), 'veterans'),
    share('race_white_pct', 'White, non-Hispanic', e('B03002', 'B03002003'), race),
    share('race_asian_pct', 'Asian, non-Hispanic', e('B03002', 'B03002006'), race),
    share('race_black_pct', 'Black, non-Hispanic', e('B03002', 'B03002004'), race),
    share('race_hispanic_pct', 'Hispanic or Latino, any race', e('B03002', 'B03002012'), race),
    share('occ_management_pct', 'Workers in management, business, science and arts', occ(/^Management, business, science, and arts occupations/), workers),
    share('occ_service_pct', 'Workers in service occupations', occ(/^Service occupations/), workers),
    share('occ_sales_office_pct', 'Workers in sales and office occupations', occ(/^Sales and office occupations/), workers),
    share('occ_construction_pct', 'Workers in construction and maintenance', occ(/^Natural resources, construction, and maintenance occupations/), workers),
    share('occ_production_pct', 'Workers in production and transportation', occ(/^Production, transportation, and material moving occupations/), workers),
    share('commute_transit_pct', 'Commuters using public transit', e('B08301', 'B08301010'), commuters, 'people'),
    share('commute_rail_pct', 'Commuters using commuter rail', e('B08301', 'B08301013'), commuters),
    share('work_from_home_pct', 'Workers who work from home', e('B08301', 'B08301021'), commuters),
    // The same facts and wording as scripts/add-district-facts.js.
    share('foreign_born_pct', 'Residents born outside the U.S.', e('B05002', 'B05002013'), people, 'people'),
    share('noncitizen_pct', 'Residents who are not U.S. citizens', e('B05002', 'B05002021'), people, 'people'),
    share('other_language_pct', 'Residents 5 and older who speak a language other than English at home', age5 - e('C16001', 'C16001002'), age5, 'people'),
    share('limited_english_pct', 'Residents 5 and older who speak English less than "very well"', sumWhere(r, geo, 'C16001', /less than "very well"/), age5, 'people'),
    share('social_security_households_pct', 'Households receiving Social Security', e('B19055', 'B19055002'), e('B19055', 'B19055001'), 'households'),
    share('medicare_coverage_pct', 'Residents with Medicare coverage', sumWhere(r, geo, 'C27006', /^With Medicare coverage$/), e('C27006', 'C27006001'), 'people'),
    share('uninsured_pct', 'Residents without health insurance', sumWhere(r, geo, 'B27010', /^No health insurance coverage$/), e('B27010', 'B27010001'), 'people'),
    share('bachelors_pct', 'Adults 25 and older with a bachelor\'s degree or higher', ['B15003022', 'B15003023', 'B15003024', 'B15003025'].reduce((t, c) => t + e('B15003', c), 0), e('B15003', 'B15003001'), 'adults'),
    plain('unemployment_pct', 'Unemployment rate (civilian labor force)', pct(e('B23025', 'B23025005'), e('B23025', 'B23025003')), `${pct(e('B23025', 'B23025005'), e('B23025', 'B23025003')).toFixed(1)}%`),
    plain('median_home_value', 'Median home value (owner-occupied)', e('B25077', 'B25077001'), `$${num(e('B25077', 'B25077001'))}`),
    plain('median_gross_rent', 'Median gross rent', e('B25064', 'B25064001'), `$${num(e('B25064', 'B25064001'))} a month`),
  ];
}

// Named districts (Census geo ids like 50000US3405), all tables, a few tables per request (Census
// Reporter limits request size; its "every district in a state" shortcut fails for some states).
// A table the 1-year release lacks for a district (Census Reporter answers 400 for the whole request)
// is fetched per district, and if still missing, from the 2020-2024 5-year release; those facts say so.
async function censusFor(geos) {
  const merged = { tables: {}, data: {}, fallback: {} };
  const add = (r) => {
    Object.assign(merged.tables, r.tables);
    for (const [geo, tables] of Object.entries(r.data)) Object.assign((merged.data[geo] ||= {}), tables);
  };
  // Only "not published" (400) counts as missing; any other failure stops the run.
  const tryGet = (url) => get(url, 'json').then((r) => (r.error ? null : r), (e) => { if (e.status === 400) return null; throw e; });
  for (let i = 0; i < TABLES.length; i += 6) {
    const chunk = TABLES.slice(i, i + 6);
    const r = await tryGet(`${ACS}?table_ids=${chunk.join(',')}&geo_ids=${geos.join(',')}`);
    if (r) { add(r); continue; }
    for (const table of chunk) {
      const all = await tryGet(`${ACS}?table_ids=${table}&geo_ids=${geos.join(',')}`);
      if (all) { add(all); continue; }
      for (const geo of geos) {
        const one = await tryGet(`${ACS}?table_ids=${table}&geo_ids=${geo}`);
        if (one) { add(one); continue; }
        const five = await tryGet(`${ACS_5YR}?table_ids=${table}&geo_ids=${geo}`);
        if (!five) throw new Error(`${geo}: table ${table} is in neither ACS release`);
        add(five);
        (merged.fallback[geo] ||= new Set()).add(table);
      }
    }
  }
  return merged;
}

// ---------- Elections ----------
const NOT_VOTES = /^(BLANKS?|BLANK VOTES|VOID|UNDER ?VOTES|OVER ?VOTES|EXHAUSTED BALLOTS?)$/;
const SMALL = new Set(['II', 'III', 'IV', 'V']);
// "DONALD M PAYNE JR" -> "Donald M. Payne Jr."; "MCCARTHY" -> "McCarthy"; "O'ROURKE" -> "O'Rourke"
function properName(raw) {
  return raw.replace(/[“”]/g, '"').trim().split(/\s+/).map((w) => {
    if (SMALL.has(w.replace(/,$/, ''))) return w;
    if (/^(JR|SR)\.?,?$/.test(w)) return `${w[0]}${w[1].toLowerCase()}.`;
    if (/^[A-Z]$/.test(w)) return `${w}.`;
    return w.toLowerCase().replace(/(^|[-'"(])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/^Mc([a-z])/, (_, c) => `Mc${c.toUpperCase()}`);
  }).join(' ');
}
const lastName = (name) => name.replace(/,? (Jr\.|Sr\.|II|III|IV)$/, '').split(' ').pop().replace(/^"|"$/g, '');

// rows: one district-year from MIT's file. Returns the NJ-style election row, or null if none was held.
function electionRow(rows, year, st, firstOnLines) {
  // Some states also report blank, void and over/under votes as rows; they are not votes for anyone.
  let gen = rows.filter((r) => r.stage === 'GEN' && r.special !== 'TRUE' && !NOT_VOTES.test(r.candidate));
  if (!gen.length) return null;
  if (gen.some((r) => r.runoff === 'TRUE')) gen = gen.filter((r) => r.runoff === 'TRUE'); // Georgia/Louisiana runoffs decide the seat
  if (gen.some((r) => r.mode === 'TOTAL')) gen = gen.filter((r) => r.mode === 'TOTAL');
  // A candidate can appear once per party line (New York fusion tickets) or per voting mode: add them up.
  const people = new Map();
  for (const r of gen) {
    const p = people.get(r.candidate) || { name: r.candidate, votes: 0, parties: new Set(), writein: r.writein === 'TRUE' };
    p.votes += Number(r.candidatevotes) || 0;
    p.parties.add(r.party);
    people.set(r.candidate, p);
  }
  const all = [...people.values()].sort((a, b) => b.votes - a.votes);
  const total = all.reduce((t, p) => t + p.votes, 0); // votes cast for someone (the NJ files count the same way)
  const top = (party) => all.find((p) => p.parties.has(party) && !p.writein);
  const d = top('DEMOCRAT') || top('DEMOCRATIC-FARMER-LABOR') || top('DEMOCRATIC-NPL');
  const r = top('REPUBLICAN');
  const dv = d ? d.votes : 0, rv = r ? r.votes : 0;
  const pc = (v) => (total ? Math.round((v / total) * 1000) / 10 : 0);
  // Top-two (California, Washington) and Louisiana-style ballots can put two candidates of one party
  // in the general election; say so, because the table's Democrat/Republican columns can't show it.
  const partyOf = (p) => (p.parties.has('REPUBLICAN') ? 'Republican' : [...p.parties].some((x) => /^DEMOCRAT/.test(x)) ? 'Democrat' : null);
  const [first, second] = all;
  const sameParty = first && second && partyOf(first) && partyOf(first) === partyOf(second) && !(d && r);
  const note = sameParty
    ? `Two ${partyOf(first)}s in the general election: ${properName(first.name)} ${pc(first.votes)}%, ${properName(second.name)} ${pc(second.votes)}%.`
    : null;
  return {
    year,
    dem: d ? properName(d.name) : null,
    dem_votes: dv,
    rep: r ? properName(r.name) : null,
    rep_votes: rv,
    other_votes: total - dv - rv,
    total_votes: total,
    dem_pct: pc(dv),
    rep_pct: pc(rv),
    margin_pts: Math.round((pc(dv) - pc(rv)) * 10) / 10,
    new_lines: firstOnLines,
    ...(note ? { note } : {}),
    winner: all[0] && { name: properName(all[0].name), party: all[0].parties.has('REPUBLICAN') ? 'R' : [...all[0].parties].some((x) => /^DEMOCRAT/.test(x)) ? 'D' : 'I', pct: pc(all[0].votes), next_pct: pc(all[1] ? all[1].votes : 0) },
    unopposed_no_count: total === 0,
  };
}

// Differences between the two copies that the newer release corrects (checked by hand).
const KNOWN_FIXES = new Set(['2022|ME|2']); // older copy: 1,146,142 and 1,165,136 votes, a typo for 146,142 and 165,136

async function loadElections() {
  const [a, raw] = await Promise.all([get(MIT_2022), get(MIT_2024)]);
  // Most of the 2024 copy's lines were saved twice as UTF-8 ("RAÃL" for "RAÚL"); undo that on each such
  // line. A line that is already right (it has characters beyond Latin-1, like ’) is left alone.
  const repair = (line) => {
    if (![...line].every((ch) => ch.charCodeAt(0) <= 255) || !/[\u0080-ÿ]/.test(line)) return line;
    const fixed = Buffer.from(line, 'latin1').toString('utf8');
    return fixed.includes('�') ? line : fixed;
  };
  const b = raw.split('\n').map(repair).join('\n');
  if (!b.includes('RAÚL M GRIJALVA')) throw new Error('Could not repair the 2024 copy\'s text');
  const older = parseCsv(a), latest = parseCsv(b);
  // Use the newer release for every year, after checking it against the older copy race by race.
  const totals = (rows) => rows.reduce((m, r) => {
    if (Number(r.year) < 2006 || Number(r.year) > 2022) return m;
    const k = `${r.year}|${r.state_po}|${Number(r.district)}`;
    m.set(k, (m.get(k) || 0) + (Number(r.candidatevotes) || 0));
    return m;
  }, new Map());
  const ta = totals(older), tb = totals(latest);
  const differ = [...new Set([...ta.keys(), ...tb.keys()])].filter((k) => ta.get(k) !== tb.get(k) && !KNOWN_FIXES.has(k));
  if (differ.length) throw new Error(`The two copies of MIT's file disagree on ${differ.length} races (${differ.slice(0, 5).join(', ')}); stopping`);
  const rows = latest.filter((r) => Number(r.year) >= 2006);
  const by = new Map();
  for (const r of rows) {
    const k = `${r.year}|${r.state_po}|${Number(r.district)}`;
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(r);
  }
  return by;
}

function electionsFor(by, st, seat) {
  const out = [];
  for (const y of YEARS) {
    // A seat that did not exist yet under that number (Montana before 2022) falls back to the at-large race.
    const rows = by.get(`${y}|${st}|${seat}`) || by.get(`${y}|${st}|0`);
    const multi = [...by.keys()].some((k) => k.startsWith(`${y}|${st}|`) && !k.endsWith('|0'));
    const firstOnLines = seat !== 0 && ((y === 2012 || y === 2022) ? multi : (NEW_LINES[y] || []).includes(st));
    const row = rows && electionRow(rows, y, st, firstOnLines);
    if (row) out.push(row);
  }
  return out;
}

// ---------- Student loans (same method as scripts/add-student-debt.js, any state) ----------
async function debtFor(st, counties) {
  const f = FIPS[st];
  const [rel, pop] = await Promise.all([
    get(`https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/tab20_cd11920_tract20_st${f}.txt`),
    get(`https://api.censusreporter.org/1.0/data/show/acs2024_5yr?table_ids=B01003&geo_ids=140|04000US${f}`, 'json'),
  ]);
  if (pop.error) throw new Error(pop.error);
  const lines = rel.replace(/^﻿/, '').trim().split('\n');
  const col = Object.fromEntries(lines[0].trim().split('|').map((h, i) => [h, i]));
  const pieces = {};
  for (const line of lines.slice(1)) {
    const c = line.trim().split('|');
    const cd = c[col.GEOID_CD119_20], tract = c[col.GEOID_TRACT_20];
    if (!cd || cd.endsWith('ZZ')) continue;
    const people = pop.data[`14000US${tract}`]?.B01003.estimate.B01003001;
    if (people === undefined) continue;
    const land = Number(c[col.AREALAND_TRACT_20]);
    const part = land > 0 ? Number(c[col.AREALAND_PART]) / land : 0;
    const county = tract.slice(0, 5);
    ((pieces[cd] ||= {})[county] ||= 0);
    pieces[cd][county] += people * part;
  }
  const result = {};
  for (const [cd, byCounty] of Object.entries(pieces)) {
    let people = 0, borrowers = 0, balance = 0, behind = 0, missing = 0;
    for (const [id, n] of Object.entries(byCounty)) {
      const c = counties.get(id);
      if (!c) { missing += n; continue; }
      people += n; borrowers += n * c.share; balance += n * c.share * c.median; behind += n * c.share * c.behind;
    }
    // Urban leaves out small counties. Estimate from the counties it has when they hold at least 75% of
    // the district's residents, and say how much was covered; below that, leave the facts out.
    const covered = people / (people + missing);
    if (!people || covered < 0.75) continue;
    const source = covered > 0.995 ? DEBT_SOURCE : `${DEBT_SOURCE}; covers the ${Math.round(covered * 100)}% of residents in counties Urban reports`;
    const share = Math.round((borrowers / people) * 1000) / 10;
    const median = Math.round(balance / borrowers / 100) * 100;
    const late = Math.round((behind / borrowers) * 1000) / 10;
    result[cd] = [
      { key: 'student_debt_pct', label: 'Residents with student loan debt (estimate)', value: share, display: `${share.toFixed(1)}%`, source },
      { key: 'student_debt_median', label: 'Typical student loan balance, among borrowers (estimate)', value: median, display: `$${median.toLocaleString('en-US')}`, source },
      { key: 'student_debt_behind_pct', label: 'Student loan borrowers behind on payments (estimate)', value: late, display: `${late.toFixed(1)}%`, source },
    ];
  }
  return result;
}

async function loadCounties() {
  const counties = new Map();
  for (const row of parseCsv(await get(URBAN_CSV))) {
    const share = Number(row.stdtot), median = Number(row.stdtotpos_p50), behind = Number(row.stddelderogofstdtot);
    if ([share, median, behind].every(Number.isFinite)) counties.set(row.id, { share, median, behind });
  }
  return counties;
}

// ---------- Main ----------
const fileFor = (district) => {
  const [st, seat] = district.split('-');
  return path.join(DIR, `${st.toLowerCase()}-${seat === 'AL' ? 'al' : seat.padStart(2, '0')}.json`);
};

async function checkNj() {
  // Compare this script's Census formulas with the hand-made NJ files; prints differences, writes nothing.
  const r = await censusFor(Array.from({ length: 12 }, (_, i) => `50000US34${String(i + 1).padStart(2, '0')}`));
  for (let n = 1; n <= 12; n++) {
    const file = path.join(DIR, `nj-${String(n).padStart(2, '0')}.json`);
    const have = new Map(JSON.parse(fs.readFileSync(file, 'utf8')).facts.map((f) => [f.key, f]));
    const diffs = censusFacts(r, `50000US34${String(n).padStart(2, '0')}`).filter((f) => have.get(f.key)?.display !== f.display)
      .map((f) => `${f.key}: file "${have.get(f.key)?.display}" vs now "${f.display}"`);
    console.log(`NJ-${n}: ${diffs.length ? diffs.join('; ') : 'all match'}`);
  }
}

// --fix-nj: correct the hand-made NJ files where they disagree with the sources (back them up first).
// Election rows whose vote counts differ from MIT's are replaced (the NJ name spelling is kept when the
// votes match); the Medicaid fact is recomputed with the same table as every other district; the 2024
// margin and turnout facts follow a corrected 2024 row. Add --dry-run to only list the changes.
async function fixNj() {
  const dry = process.argv.includes('--dry-run');
  const elections = await loadElections();
  const census = dry ? null : await censusFor(Array.from({ length: 12 }, (_, i) => `50000US34${String(i + 1).padStart(2, '0')}`));
  for (let n = 1; n <= 12; n++) {
    const file = path.join(DIR, `nj-${String(n).padStart(2, '0')}.json`);
    const d = JSON.parse(fs.readFileSync(file, 'utf8'));
    const fresh = electionsFor(elections, 'NJ', n);
    const changes = [];
    d.elections = d.elections.map((old) => {
      const row = fresh.find((e) => e.year === old.year);
      if (!row) return old;
      // Fix rows whose Democratic or Republican votes are wrong, or whose name was cut short (". Norcross").
      // Small differences in "other" votes (write-ins counted differently by the two sources) are left as they are.
      const same = row.dem_votes === old.dem_votes && row.rep_votes === old.rep_votes;
      const cut = (name) => name != null && (/^[^A-Za-z]/.test(name) || /^[a-z]/.test(name));
      if (same && !cut(old.dem) && !cut(old.rep)) return old;
      const { winner, unopposed_no_count, ...clean } = row;
      // Keep the NJ file's spelling when it is the same name ("LaMonica" rather than "Lamonica").
      const letters = (s) => (s || '').toLowerCase().replace(/[^a-z]/g, '');
      for (const side of ['dem', 'rep']) {
        const before = d.elections.find((e) => letters(e.dem) === letters(clean[side])) || d.elections.find((e) => letters(e.rep) === letters(clean[side]));
        if (before) clean[side] = letters(before.dem) === letters(clean[side]) ? before.dem : before.rep;
      }
      changes.push(`${old.year}: ${old.dem} ${old.dem_votes} / ${old.rep} ${old.rep_votes} / other ${old.other_votes} -> ${clean.dem} ${clean.dem_votes} / ${clean.rep} ${clean.rep_votes} / other ${clean.other_votes}`);
      if (old.year === 2024 && winner) {
        const margin = Math.round((winner.pct - winner.next_pct) * 10) / 10;
        const fact = d.facts.find((f) => f.key === 'margin_2024');
        if (fact) Object.assign(fact, { value: winner.party === 'R' ? -margin : margin, display: `${lastName(winner.name)} (${winner.party}) +${margin.toFixed(1)} points` });
        const turnout = d.facts.find((f) => f.key === 'turnout_2024');
        if (turnout && census) {
          const cvap = census.data[`50000US34${String(n).padStart(2, '0')}`].B29001.estimate.B29001001;
          Object.assign(turnout, { value: pct(clean.total_votes, cvap), display: `${pct(clean.total_votes, cvap).toFixed(1)}% (${num(clean.total_votes)} votes)` });
        }
        changes.push(`  margin_2024 -> ${fact && fact.display}; turnout_2024 -> ${turnout && turnout.display}`);
      }
      return { ...clean, new_lines: old.new_lines };
    });
    if (census) {
      const fact = d.facts.find((f) => f.key === 'medicaid_coverage_pct');
      const now = censusFacts(census, `50000US34${String(n).padStart(2, '0')}`).find((f) => f.key === 'medicaid_coverage_pct');
      if (fact.display !== now.display) { changes.push(`medicaid: ${fact.display} -> ${now.display}`); Object.assign(fact, now); }
    }
    console.log(`NJ-${n}: ${changes.length ? `\n  ${changes.join('\n  ')}` : 'no changes'}`);
    if (!dry && changes.length) fs.writeFileSync(file, JSON.stringify(d, null, 2) + '\n');
  }
}

async function main() {
  if (process.argv.includes('--check-nj')) return checkNj();
  if (process.argv.includes('--fix-nj')) return fixNj();
  const members = fs.readdirSync(path.join(DATA, 'members')).map((f) => JSON.parse(fs.readFileSync(path.join(DATA, 'members', f), 'utf8')))
    .filter((m) => m.built_by);
  const byState = {};
  for (const m of members) (byState[m.district.split('-')[0]] ||= []).push(m);

  console.log('Reading election results and county student debt figures...');
  const [elections, counties] = await Promise.all([loadElections(), loadCounties()]);

  let written = 0;
  const problems = [];
  const today = new Date().toISOString().slice(0, 10);
  for (const st of Object.keys(byState).sort()) {
    if (process.argv.includes('--resume') && byState[st].every((m) => {
      const f = fileFor(m.district);
      return fs.existsSync(f) && JSON.parse(fs.readFileSync(f, 'utf8')).built === today;
    })) { console.log(`${st}: already built today, skipped`); continue; }
    const geo = (m) => { const s = m.district.split('-')[1]; return `50000US${FIPS[st]}${s === 'AL' ? '00' : s.padStart(2, '0')}`; };
    const [census, debt] = await Promise.all([censusFor(byState[st].map(geo)), debtFor(st, counties)]);
    for (const m of byState[st]) {
      const file = fileFor(m.district);
      if (fs.existsSync(file) && !JSON.parse(fs.readFileSync(file, 'utf8')).built_by) { problems.push(`${m.district}: hand-made file kept`); continue; }
      const seatText = m.district.split('-')[1];
      const seat = seatText === 'AL' ? 0 : Number(seatText);
      const cd = `${FIPS[st]}${String(seat).padStart(2, '0')}`;
      const geo = `50000US${cd}`;
      if (!census.data[geo]) { problems.push(`${m.district}: no Census data`); continue; }
      const facts = censusFacts(census, geo);
      if (debt[cd]) facts.push(...debt[cd]); else problems.push(`${m.district}: student debt left out (county data missing)`);

      const rows = electionsFor(elections, st, seat);
      const last = rows.find((e) => e.year === 2024);
      if (last && last.winner && !last.unopposed_no_count) {
        const w = last.winner;
        const margin = Math.round((w.pct - w.next_pct) * 10) / 10;
        facts.push({ key: 'margin_2024', label: '2024 House race margin', value: w.party === 'R' ? -margin : margin,
          display: `${lastName(w.name)} (${w.party}) +${margin.toFixed(1)} points${w.next_pct === 0 ? ' (unopposed)' : ''}`, source: ELECTION_SOURCE });
        const cvap = census.data[geo].B29001.estimate.B29001001;
        facts.push({ key: 'turnout_2024', label: '2024 House votes as a share of citizens of voting age', value: pct(last.total_votes, cvap),
          display: `${pct(last.total_votes, cvap).toFixed(1)}% (${num(last.total_votes)} votes)`, source: `${ELECTION_SOURCE}; ACS 2024 citizen voting-age population` });
      } else problems.push(`${m.district}: no counted 2024 race (unopposed races are not counted in some states)`);
      if (rows.length < YEARS.length) problems.push(`${m.district}: ${rows.length} of ${YEARS.length} elections (missing ${YEARS.filter((y) => !rows.some((e) => e.year === y)).join(', ')})`);

      const out = {
        id: m.district,
        state: STATE_FULL[st], // full name, like the New Jersey files ("New Jersey")
        lines_note: REDRAWN_2026.includes(st)
          ? `These figures describe the district's current lines. ${STATE_FULL[st]} redrew its House districts for the 2026 election, so ${m.district} covers different areas from January 3, 2027.`
          : null,
        facts,
        elections: rows.map(({ winner, unopposed_no_count, ...e }) => e),
        infrastructure: [],
        sources: [
          { name: 'Census ACS 2024 1-year, via Census Reporter', url: `https://censusreporter.org/profiles/${geo}/` },
          { name: 'MIT Election Lab, U.S. House 1976-2024 (CC0), general elections 2006-2024', url: MIT_PAGE },
          ...(debt[cd] ? [{ name: 'Urban Institute, Debt in America (student debt, credit data Aug. 2026), weighted to the district with Census tract populations', url: URBAN_PAGE }] : []),
        ],
        built_by: 'scripts/build-districts.js',
        built: today,
      };
      fs.writeFileSync(file, JSON.stringify(out, null, 2) + '\n');
      written++;
    }
    console.log(`${st}: ${byState[st].length} districts`);
  }
  console.log(`Wrote ${written} district files.`);
  if (problems.length) console.log(`Notes (${problems.length}):\n  ${problems.join('\n  ')}`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
