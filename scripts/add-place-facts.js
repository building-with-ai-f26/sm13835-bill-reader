// Adds "what is here, how it earns a living, and what money flows in" facts to district files, beyond
// the Census demographics: power plants (incl. nuclear), military installations, hospitals, Superfund and
// brownfield sites, affordable-housing (LIHTC) properties, federal contracts and grants, jobs by industry,
// and the change in jobs since 2019. Free public data, read in memory; nothing else is saved.
//   node scripts/add-place-facts.js --districts NJ-5,NY-15,AL-5     only these districts (the pilot)
//   node scripts/add-place-facts.js --all                           every district file
//   node scripts/add-place-facts.js --all --missing                 only districts that don't have them yet
//   node scripts/add-place-facts.js --all --only safety [--ffl <ATF list .txt>]   only the Public Safety facts
// Run it after scripts/build-districts.js (which rewrites the built files). Safe to re-run: facts with the
// same key are replaced. Back up data/districts/ first (AGENTS.md rule 7).
//
// Public Safety: firearm deaths, homicides and drug overdose deaths (County Health Rankings, CDC mortality
// files, per 100,000) are county rates weighted to the district by resident counts: ESTIMATES. Police
// stations, fire/EMS stations and prisons come from the USGS National Structures Dataset (points inside the
// boundary; USGS notes coverage varies). Licensed gun dealers come from ATF's monthly list of federal firearms
// licensees, placed by premise ZIP code; ATF's site refuses automated downloads, so the file is downloaded by
// hand and passed with --ffl (read where it is, never copied). Without --ffl an existing dealer count is kept.
//
// How each place is assigned to a district:
//   points with coordinates (plants, installations, cleanup sites, housing) fall inside the district's
//     2024 Census boundary (119th Congress, 1:500,000), checked point by point;
//   hospitals (CMS lists ZIP codes, not coordinates) go to the district holding most of their ZIP code's land;
//   federal awards are filed by district in USAspending (place of performance);
//   jobs by industry are published by district (ACS); the job change is an ESTIMATE: county employment
//     (BLS QCEW) weighted by how many of the district's residents live in each county, labelled as such.
const fs = require('fs');
const path = require('path');
const { loadShapefile } = require('./lib/shapefile.js');

const DIR = path.join(__dirname, '..', 'data', 'districts');
const HEADERS = { 'User-Agent': 'BillReader-class-project/1.0' };
const CD_ZIP = 'https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_us_cd119_500k.zip';
const FED = 'https://services2.arcgis.com/FiaPA4ga0iQKduv3/arcgis/rest/services'; // Esri U.S. Federal Datasets (mirrors of agency data)
const EPA = 'https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services'; // U.S. EPA
const HUD = 'https://services.arcgis.com/VTyQ9soqVukalItT/arcgis/rest/services'; // U.S. HUD
const USGS = 'https://carto.nationalmap.gov/arcgis/rest/services/structures/MapServer'; // USGS National Structures Dataset
const LAYERS = {
  plants: `${FED}/Power_Plants_in_the_US/FeatureServer/0`,
  military: `${FED}/MIRTA_Points_A_view/FeatureServer/0`,
  superfund: `${EPA}/Superfund_National_Priorities_List_(NPL)_Sites_with_Status_Information/FeatureServer/0`,
  brownfields: `${EPA}/FRS_INTERESTS_ACRES/FeatureServer/0`,
  housing: `${HUD}/LIHTC/FeatureServer/0`,
  fire: `${USGS}/16`,
  police: `${USGS}/18`,
  prisons: `${USGS}/19`,
};
// County Health Rankings, Supplemental Data Release of March 25, 2026 (codebook: firearm fatalities
// 2019-2023, homicides 2017-2023, drug overdose deaths 2021-2023; NCHS mortality files, per 100,000).
const CHR_CSV = 'https://www.countyhealthrankings.org/sites/default/files/media/document/analytic_supplement_20260325%5B1%5D.csv';
const CHR_RATES = [
  ['firearm_death_rate', 'v148_rawvalue', 'Firearm deaths (suicides, homicides and accidents) per 100,000 residents, 2019–2023 (estimate)'],
  ['homicide_rate', 'v015_rawvalue', 'Homicides per 100,000 residents, 2017–2023 (estimate)'],
  ['overdose_death_rate', 'v138_rawvalue', 'Drug overdose deaths per 100,000 residents, 2021–2023 (estimate)'],
];
const CMS_HOSPITALS = 'https://data.cms.gov/provider-data/api/1/datastore/query/xubh-q36u/0';
const ZCTA_TO_CD = 'https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/tab20_cd11920_zcta520_natl.txt';
const USASPENDING = 'https://api.usaspending.gov/api/v2/search/spending_by_category';
const FY = { label: 'FY2025', start: '2024-10-01', end: '2025-09-30' };
const ACS = 'https://api.censusreporter.org/1.0/data/show';
const QCEW = (year, county) => `https://data.bls.gov/cew/data/api/${year}/a/area/${county}.csv`;
const JOB_BASE_YEAR = 2019;
const FIPS = { AL: '01', AK: '02', AZ: '04', AR: '05', CA: '06', CO: '08', CT: '09', DE: '10', FL: '12', GA: '13', HI: '15', ID: '16', IL: '17', IN: '18', IA: '19', KS: '20', KY: '21', LA: '22', ME: '23', MD: '24', MA: '25', MI: '26', MN: '27', MS: '28', MO: '29', MT: '30', NE: '31', NV: '32', NH: '33', NJ: '34', NM: '35', NY: '36', NC: '37', ND: '38', OH: '39', OK: '40', OR: '41', PA: '42', RI: '44', SC: '45', SD: '46', TN: '47', TX: '48', UT: '49', VT: '50', VA: '51', WA: '53', WV: '54', WI: '55', WY: '56' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(url, { as = 'json', body = null, pace = 0 } = {}) {
  for (let attempt = 1; ; attempt++) {
    if (pace) await sleep(pace);
    const res = await fetch(url, body ? { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: HEADERS });
    if (res.ok) return as === 'json' ? res.json() : res.text();
    if (attempt >= 5 || !(res.status === 429 || res.status >= 500)) throw new Error(`${url.slice(0, 110)} answered ${res.status}`);
    await sleep(res.status === 429 ? 15000 * attempt : 3000 * attempt);
  }
}
const censusReporter = (url) => get(url, { pace: 1500 }); // Census Reporter answers 429 to quick bursts

// ---------- Geometry ----------
// Even-odd rule over every ring, so holes (and islands) count correctly.
function inside([x, y], rings) {
  let hit = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
    }
  }
  return hit;
}
const bboxOf = (rings) => rings.flat().reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);

// Every feature of an ArcGIS layer inside the district's bounding box (paged), then kept only if inside the district.
async function pointsIn(layer, district, fields) {
  const [x0, y0, x1, y1] = district.bbox;
  const out = [];
  for (let offset = 0; ; offset += 1000) {
    const q = new URLSearchParams({ where: '1=1', geometry: `${x0},${y0},${x1},${y1}`, geometryType: 'esriGeometryEnvelope', inSR: '4326', outSR: '4326',
      spatialRel: 'esriSpatialRelIntersects', outFields: fields, returnGeometry: 'true', resultOffset: String(offset), resultRecordCount: '1000', f: 'json' });
    const page = await get(`${layer}/query?${q}`);
    if (page.error) throw new Error(`${layer}: ${page.error.message}`);
    for (const f of page.features) if (f.geometry && inside([f.geometry.x, f.geometry.y], district.rings)) out.push(f.attributes);
    if (!page.exceededTransferLimit && page.features.length < 1000) break;
  }
  return out;
}

// ---------- Formatting ----------
const num = (n) => Math.round(n).toLocaleString('en-US');
const pct1 = (x) => Math.round(x * 10) / 10;
const money = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)} billion` : n >= 1e6 ? `$${Math.round(n / 1e6).toLocaleString('en-US')} million` : `$${num(n)}`);
const short = (n) => (n >= 1e9 ? `$${(n / 1e9).toFixed(1)}B` : `$${Math.round(n / 1e6).toLocaleString('en-US')}M`);
const title = (s) => String(s || '').replace(/USARMY/gi, 'U.S. Army').toLowerCase().replace(/(^|[\s\-/(&'.])([a-z])/g, (_, a, b) => a + b.toUpperCase()).replace(/\b(Llc|Usa|Nasa|Ii|Iii|Ibm|Saic|Ge|Cms)\b/g, (w) => w.toUpperCase()).replace(/\bU\.s\. Army\b/gi, 'U.S. Army');
const list = (items, max = 4) => items.slice(0, max).join('; ') + (items.length > max ? `; and ${items.length - max} more` : '');

// ---------- Each layer ----------
async function plantFacts(d) {
  const plants = await pointsIn(LAYERS.plants, d, 'Plant_Name,PrimSource,Total_MW,Nuclear_MW,Period');
  const source = `EIA-860/860M/923 power plant list (${plants[0] ? plants[0].Period.replace(/(\d{4})(\d{2})/, '$2/$1') : 'latest'}), via Esri U.S. Federal Datasets`;
  const byFuel = {};
  for (const p of plants) byFuel[p.PrimSource] = (byFuel[p.PrimSource] || 0) + (p.Total_MW || 0);
  const total = plants.reduce((t, p) => t + (p.Total_MW || 0), 0);
  const nuclear = plants.filter((p) => p.Nuclear_MW > 0);
  const sorted = [...plants].sort((a, b) => b.Total_MW - a.Total_MW);
  // The largest plant shows large, the next ones small underneath: "Browns Ferry (nuclear, 3,662 MW; then …)".
  const next = sorted.slice(1).map((p) => `${title(p.Plant_Name)}, ${p.PrimSource}, ${num(p.Total_MW)} MW`);
  const largestText = sorted.length ? `${title(sorted[0].Plant_Name)} (${sorted[0].PrimSource}, ${num(sorted[0].Total_MW)} MW${next.length ? `; then ${list(next, 2)}` : ''})` : 'None';
  return [
    { key: 'power_plants', label: 'Power plants in the district', value: plants.length,
      display: plants.length ? `${plants.length} (${num(total)} MW: ${Object.entries(byFuel).sort((a, b) => b[1] - a[1]).map(([f, mw]) => `${f} ${num(mw)}`).join(', ')})` : 'None', source },
    { key: 'largest_power_plants', label: 'Largest power plants', value: plants.length, display: largestText, source },
    { key: 'nuclear_mw', label: 'Nuclear power plants', value: nuclear.reduce((t, p) => t + p.Nuclear_MW, 0),
      display: nuclear.length ? `${num(nuclear.reduce((t, p) => t + p.Nuclear_MW, 0))} MW (${nuclear.map((p) => title(p.Plant_Name)).join('; ')})` : 'None in the district', source },
  ];
}

// DoD's reporting components, written out.
const BRANCH = { usa: 'Army', usn: 'Navy', usaf: 'Air Force', usmc: 'Marine Corps', whs: 'DoD', armynationalguard: 'Army National Guard',
  airnationalguard: 'Air National Guard', usar: 'Army Reserve', usnr: 'Navy Reserve', usmcr: 'Marine Corps Reserve', afr: 'Air Force Reserve', brac: 'closed base (BRAC)' };
async function militaryFacts(d) {
  const sites = (await pointsIn(LAYERS.military, d, 'siteName,featureName,siteReportingComponent,siteOperationalStatus'))
    .filter((s) => !/closed|excess|inactive/i.test(s.siteOperationalStatus || ''));
  const names = [...new Map(sites.map((s) => [s.siteName || s.featureName, `${title(s.siteName || s.featureName)} (${BRANCH[(s.siteReportingComponent || '').toLowerCase()] || s.siteReportingComponent})`])).values()];
  return [{ key: 'military_sites', label: 'Military installations and ranges', value: names.length,
    display: names.length ? `${names.length} (${list(names)})` : 'None', source: 'Defense Department, Military Installations, Ranges and Training Areas (MIRTA), via Esri U.S. Federal Datasets' }];
}

async function cleanupFacts(d) {
  const npl = (await pointsIn(LAYERS.superfund, d, 'Site_Name,Status')).filter((s) => !/deleted/i.test(s.Status || ''));
  const brown = await pointsIn(LAYERS.brownfields, d, 'PRIMARY_NAME');
  return [
    { key: 'superfund_sites', label: 'Superfund sites on the National Priorities List', value: npl.length,
      display: npl.length ? `${npl.length} (${list(npl.map((s) => title(s.Site_Name)))})` : 'None', source: 'EPA, Superfund National Priorities List (current and proposed sites)' },
    { key: 'brownfield_sites', label: 'Properties in EPA\'s brownfields program', value: brown.length,
      display: `${num(brown.length)}`, source: 'EPA Facility Registry Service, brownfields program (ACRES) properties' },
  ];
}

async function housingFacts(d) {
  const props = await pointsIn(LAYERS.housing, d, 'PROJECT,N_UNITS,LI_UNITS,YR_PIS');
  const units = props.reduce((t, p) => t + (p.LI_UNITS > 0 ? p.LI_UNITS : 0), 0);
  const years = props.map((p) => p.YR_PIS).filter((y) => y > 1980 && y < 2100); // HUD uses 8888 and 9999 for "unknown"
  return [{ key: 'lihtc_properties', label: 'Affordable-housing tax credit (LIHTC) properties', value: props.length,
    display: props.length ? `${num(props.length)} (${num(units)} low-income units, placed in service ${Math.min(...years)}–${Math.max(...years)})` : 'None', source: 'HUD, Low-Income Housing Tax Credit database' }];
}

let zipToCd = null;
const hospitalsByState = new Map(); // one CMS download per state
async function loadZipToCd() {
  if (!zipToCd) {
    // Each ZIP code area goes to the district that holds most of its land.
    const text = await get(ZCTA_TO_CD, { as: 'text' });
    const lines = text.replace(/^﻿/, '').trim().split('\n');
    const col = Object.fromEntries(lines[0].trim().split('|').map((h, i) => [h, i]));
    const best = new Map();
    for (const line of lines.slice(1)) {
      const c = line.trim().split('|');
      const zip = c[col.GEOID_ZCTA5_20], cd = c[col.GEOID_CD119_20], land = Number(c[col.AREALAND_PART]);
      if (!zip || !cd) continue;
      if (!best.has(zip) || best.get(zip).land < land) best.set(zip, { cd, land });
    }
    zipToCd = new Map([...best].map(([zip, v]) => [zip, v.cd]));
  }
  return zipToCd;
}

async function hospitalFacts(d) {
  await loadZipToCd();
  if (!hospitalsByState.has(d.state)) {
    const rows = [];
    for (let offset = 0; ; offset += 1500) {
      const page = await get(`${CMS_HOSPITALS}?limit=1500&offset=${offset}&conditions[0][property]=state&conditions[0][value]=${d.state}`);
      rows.push(...page.results);
      if (page.results.length < 1500) break;
    }
    hospitalsByState.set(d.state, rows);
  }
  const rows = hospitalsByState.get(d.state);
  const here = rows.filter((h) => zipToCd.get(String(h.zip_code).slice(0, 5)) === d.geoid);
  const types = {};
  for (const h of here) types[h.hospital_type] = (types[h.hospital_type] || 0) + 1;
  const er = here.filter((h) => h.emergency_services === 'Yes').length;
  return [{ key: 'hospitals', label: 'Hospitals (Medicare-certified)', value: here.length,
    display: here.length ? `${here.length} (${Object.entries(types).map(([t, n]) => `${n} ${t.replace(/ Hospitals?$/, '').toLowerCase()}`).join(', ')}; ${er} with emergency rooms: ${list(here.map((h) => title(h.facility_name)), 5)})` : 'None',
    source: 'CMS Hospital General Information; placed by ZIP code' }];
}

async function federalFacts(d) {
  const place = [{ country: 'USA', state: d.state, district_current: d.seat }];
  const query = (category, codes, limit) => get(`${USASPENDING}/${category}/`, { body: { filters: { time_period: [{ start_date: FY.start, end_date: FY.end }], place_of_performance_locations: place, award_type_codes: codes }, limit } });
  const contractCodes = ['A', 'B', 'C', 'D'];
  const grantCodes = ['02', '03', '04', '05'];
  const [cAgency, cRecipient, gAgency] = await Promise.all([
    query('awarding_agency', contractCodes, 50), query('recipient', contractCodes, 3), query('awarding_agency', grantCodes, 50)]);
  const sum = (r) => r.results.reduce((t, x) => t + Math.max(0, x.amount), 0);
  const shortName = (n) => n.replace(/^Department of (the )?/, '').replace('National Aeronautics and Space Administration', 'NASA').replace('Health and Human Services', 'HHS');
  const top = (r) => r.results.filter((x) => x.amount > 0).slice(0, 3).map((x) => `${shortName(x.name)} ${short(x.amount)}`).join(', ');
  const source = `USAspending.gov, ${FY.label} obligations by place of performance`;
  return [
    { key: 'fed_contracts', label: `Federal contracts performed in the district (${FY.label})`, value: Math.round(sum(cAgency)),
      display: `${money(sum(cAgency))} (${top(cAgency)}${cRecipient.results.length ? `; largest contractors: ${cRecipient.results.map((x) => title(x.name)).join(', ')}` : ''})`, source },
    { key: 'fed_grants', label: `Federal grants to the district (${FY.label})`, value: Math.round(sum(gAgency)), display: `${money(sum(gAgency))} (${top(gAgency)})`, source },
  ];
}

const SECTORS = [
  ['agriculture', 'Agriculture, forestry, fishing and hunting, and mining', 'Agriculture, forestry, fishing and mining'],
  ['construction', 'Construction', 'Construction'],
  ['manufacturing', 'Manufacturing', 'Manufacturing'],
  ['wholesale', 'Wholesale trade', 'Wholesale trade'],
  ['retail', 'Retail trade', 'Retail trade'],
  ['transport', 'Transportation and warehousing, and utilities', 'Transportation, warehousing and utilities'],
  ['information', 'Information', 'Information'],
  ['finance', 'Finance and insurance, and real estate, and rental and leasing', 'Finance, insurance and real estate'],
  ['professional', 'Professional, scientific, and management, and administrative, and waste management services', 'Professional, scientific and administrative services'],
  ['education_health', 'Educational services, and health care and social assistance', 'Education, health care and social assistance'],
  ['leisure', 'Arts, entertainment, and recreation, and accommodation and food services', 'Arts, entertainment, lodging and food service'],
  ['other_services', 'Other services, except public administration', 'Other services'],
  ['public_admin', 'Public administration', 'Public administration (government)'],
];
async function industryFacts(d) {
  const r = await censusReporter(`${ACS}/acs2024_1yr?table_ids=C24030&geo_ids=50000US${d.geoid}`);
  if (r.error) throw new Error(r.error);
  const { columns } = r.tables.C24030;
  const est = r.data[`50000US${d.geoid}`].C24030.estimate;
  const total = est.C24030001;
  return SECTORS.map(([key, census, label]) => {
    const n = Object.entries(columns).filter(([, c]) => c.name.replace(/:$/, '') === census).reduce((t, [id]) => t + est[id], 0);
    return { key: `ind_${key}_pct`, label: `Workers in ${label.toLowerCase().replace('(government)', '(government)')}`, value: pct1((n / total) * 100),
      display: `${pct1((n / total) * 100).toFixed(1)}% (${num(n)} workers)`, source: 'ACS 2024 1-year estimates (industry of residents\' jobs)' };
  }).sort((a, b) => b.value - a.value);
}

// County employment (BLS QCEW, private sector by industry, plus federal government), weighted to the district
// by the share of each county's residents who live in the district (Census tract populations).
const JOB_SERIES = [
  ['jobs_chg_private', 'All private-sector jobs', '5', '10'],
  ['jobs_chg_manufacturing', 'Manufacturing jobs', '5', '31-33'],
  ['jobs_chg_construction', 'Construction jobs', '5', '23'],
  ['jobs_chg_health', 'Health care and social assistance jobs', '5', '62'],
  ['jobs_chg_retail', 'Retail jobs', '5', '44-45'],
  ['jobs_chg_federal', 'Federal government jobs', '1', '10'],
];
const qcewCache = new Map();
async function qcew(year, county) {
  const k = `${year}:${county}`;
  if (!qcewCache.has(k)) {
    const text = await get(QCEW(year, county), { as: 'text', pace: 300 }).catch(() => '');
    const rows = text.trim().split('\n').slice(1).map((l) => l.split(',').map((v) => v.replace(/"/g, '')));
    const m = new Map();
    for (const r of rows) if (r[1] && (r[0] === county)) m.set(`${r[1]}|${r[2]}`, { disclosed: r[7] !== 'N', jobs: Number(r[9]) });
    qcewCache.set(k, m);
  }
  return qcewCache.get(k);
}
async function latestQcewYear() {
  for (let y = new Date().getFullYear() - 1; y > 2022; y--) {
    const t = await get(QCEW(y, '34003'), { as: 'text' }).catch(() => '');
    if (t.includes('"34003"')) return y;
  }
  throw new Error('No recent QCEW annual data found');
}
const tractsByState = new Map(); // one tract-to-district file and one tract population download per state
async function loadTracts(f) {
  if (!tractsByState.has(f)) {
    tractsByState.set(f, await Promise.all([
      get(`https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/tab20_cd11920_tract20_st${f}.txt`, { as: 'text' }),
      censusReporter(`${ACS}/acs2024_5yr?table_ids=B01003&geo_ids=140|04000US${f}`),
    ]));
  }
  return tractsByState.get(f);
}
// Connecticut: ACS now codes tracts by planning region (09110...), the district file by the old counties
// (09001...). Tract numbers carry over, so match on them where exactly one new tract has that number
// (879 of 883; the few ambiguous ones are left out).
function ctTracts(f, pop) {
  const ctTract = new Map();
  if (f === '09') {
    const seenNo = new Map();
    for (const g of Object.keys(pop.data)) { const no = g.slice(-6); seenNo.set(no, seenNo.has(no) ? null : g); }
    for (const [no, g] of seenNo) if (g) ctTract.set(no, g);
  }
  return ctTract;
}
async function countyWeights(d) {
  const f = FIPS[d.state];
  const [rel, pop] = await loadTracts(f);
  const ctTract = ctTracts(f, pop);
  const lines = rel.replace(/^﻿/, '').trim().split('\n');
  const col = Object.fromEntries(lines[0].trim().split('|').map((h, i) => [h, i]));
  const inDistrict = {}, countyPop = {};
  const seen = new Set();
  for (const line of lines.slice(1)) {
    const c = line.trim().split('|');
    const tract = c[col.GEOID_TRACT_20];
    const people = (pop.data[`14000US${tract}`] || pop.data[ctTract.get(tract.slice(-6))])?.B01003.estimate.B01003001;
    if (people === undefined) continue;
    const county = tract.slice(0, 5);
    if (!seen.has(tract)) { seen.add(tract); countyPop[county] = (countyPop[county] || 0) + people; }
    if (c[col.GEOID_CD119_20] !== d.geoid) continue;
    const land = Number(c[col.AREALAND_TRACT_20]);
    inDistrict[county] = (inDistrict[county] || 0) + people * (land > 0 ? Number(c[col.AREALAND_PART]) / land : 0);
  }
  // weight = share of the county's residents who live in this district; people = how many of the district's residents
  return Object.entries(inDistrict).filter(([, n]) => n > 0).map(([county, n]) => ({ county, weight: n / countyPop[county], people: n }));
}
async function jobFacts(d, latest) {
  const counties = await countyWeights(d);
  const everyone = counties.reduce((t, c) => t + c.people, 0);
  const facts = [];
  for (const [key, label, own, industry] of JOB_SERIES) {
    let before = 0, after = 0, covered = 0;
    for (const c of counties) {
      const [a, b] = await Promise.all([qcew(JOB_BASE_YEAR, c.county), qcew(latest, c.county)]);
      const x = a.get(`${own}|${industry}`), y = b.get(`${own}|${industry}`);
      if (!x || !y || !x.disclosed || !y.disclosed || !(x.jobs > 0)) continue; // suppressed for privacy in small counties
      before += c.weight * x.jobs; after += c.weight * y.jobs; covered += c.people;
    }
    if (!before || covered / everyone < 0.75) continue; // too little disclosed data to estimate
    const change = pct1(((after - before) / before) * 100);
    facts.push({ key, label: `${label}, ${JOB_BASE_YEAR}–${latest} (estimate)`, value: change,
      display: `${change > 0 ? '+' : ''}${change.toFixed(1)}% (${num(before)} → ${num(after)} jobs)`,
      source: `Estimate: BLS Quarterly Census of Employment and Wages, ${JOB_BASE_YEAR} and ${latest} annual averages by county, weighted to the district by Census tract populations${covered / everyone < 0.995 ? `; covers counties with ${Math.round((covered / everyone) * 100)}% of residents (others not disclosed)` : ''}` });
  }
  return facts;
}

// ---------- Public Safety ----------
let chr = null; // fips -> row, plus the header
async function loadChr() {
  if (!chr) {
    const lines = (await get(CHR_CSV, { as: 'text' })).replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    const header = lines[0].split(','); // no quoted commas in the columns used here (names come after them)
    chr = { col: Object.fromEntries(header.map((h, i) => [h, i])), rows: new Map(lines.slice(1).map((l) => { const c = l.split(','); return [c[2], c]; })) };
    for (const [, code] of CHR_RATES) if (!(code in chr.col)) throw new Error(`County Health Rankings file has no ${code}`);
  }
  return chr;
}
const rate1 = (x) => (Math.round(x * 10) / 10).toFixed(1);

async function rateFacts(d, stateName) {
  const { col, rows } = await loadChr();
  const counties = await countyWeights(d);
  const everyone = counties.reduce((t, c) => t + c.people, 0);
  const facts = [];
  for (const [key, code, label] of CHR_RATES) {
    let sum = 0, covered = 0;
    for (const c of counties) {
      const v = rows.get(c.county)?.[col[code]];
      if (v === undefined || v === '' || !Number.isFinite(Number(v))) continue; // suppressed: too few deaths to publish
      sum += Number(v) * c.people; covered += c.people;
    }
    if (!covered || covered / everyone < 0.75) continue; // too little published data to estimate
    const value = Math.round((sum / covered) * 10) / 10;
    const st = rows.get(`${FIPS[d.state]}000`)?.[col[code]], us = rows.get('00000')?.[col[code]];
    facts.push({ key, label, value,
      display: `${rate1(value)} per 100,000${st || us ? ` (${[st ? `${stateName} ${rate1(Number(st))}` : '', us ? `U.S. ${rate1(Number(us))}` : ''].filter(Boolean).join(', ')})` : ''}`,
      source: `Estimate: County Health Rankings (March 2026 release) from CDC/NCHS mortality files; county rates weighted to the district by Census tract populations${covered / everyone < 0.995 ? `; covers counties with ${Math.round((covered / everyone) * 100)}% of residents (others suppressed for small numbers)` : ''}` });
  }
  return facts;
}

async function structureFacts(d) {
  const USGS_NOTE = 'USGS National Structures Dataset; coverage varies by place, so counts may be incomplete';
  const [fire, police, prisons] = await Promise.all([pointsIn(LAYERS.fire, d, 'NAME'), pointsIn(LAYERS.police, d, 'NAME'), pointsIn(LAYERS.prisons, d, 'NAME')]);
  const names = [...new Set(prisons.map((p) => String(p.NAME || p.name || '').trim()).filter(Boolean))];
  return [
    { key: 'police_stations', label: 'Police stations (as mapped by USGS)', value: police.length, display: police.length ? num(police.length) : 'None mapped', source: USGS_NOTE },
    { key: 'fire_stations', label: 'Fire and EMS stations (as mapped by USGS)', value: fire.length, display: fire.length ? num(fire.length) : 'None mapped', source: USGS_NOTE },
    { key: 'prisons', label: 'Prisons, jails and detention centers (as mapped by USGS)', value: prisons.length,
      display: prisons.length ? `${prisons.length} (${list(names, 5)})` : 'None mapped', source: USGS_NOTE },
  ];
}

// ATF license types: 01 dealer or gunsmith, 02 pawnbroker, 03 collector (left out: often a home collection),
// 06/07/08/10/11 manufacturers and importers, 09 dealer in destructive devices.
let ffl = null;
function loadFfl(file) {
  if (!ffl) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    const sep = lines[0].includes('\t') ? '\t' : lines[0].includes('|') ? '|' : ',';
    // Names like "HERNANDEZ-MUNOZ, GILBERTO" are quoted and contain the separator, so split outside quotes.
    const split = (l) => { const out = []; let cell = '', q = false;
      for (const ch of l) { if (ch === '"') q = !q; else if (ch === sep && !q) { out.push(cell); cell = ''; } else cell += ch; }
      out.push(cell); return out; };
    const header = split(lines[0]).map((h) => h.trim().toUpperCase());
    const at = (name) => { const i = header.findIndex((h) => h === name || h.replace(/\s+/g, '_') === name); if (i < 0) throw new Error(`ATF list has no ${name} column (found: ${header.join(', ')})`); return i; };
    const type = at('LIC_TYPE'), zip = at('PREMISE_ZIP_CODE');
    const rows = lines.slice(1).map(split);
    const bad = rows.filter((c) => c.length !== header.length).length;
    if (bad > rows.length * 0.001) throw new Error(`ATF list: ${bad} rows don't have ${header.length} columns; is the file complete?`);
    // The list is sorted by ATF region, so a download cut short still parses but stops partway through the country.
    const st = header.indexOf('PREMISE_STATE');
    const states = st < 0 ? 51 : new Set(rows.map((c) => c[st])).size;
    if (states < 51 || rows.length < 50000) throw new Error(`ATF list looks incomplete: ${rows.length.toLocaleString('en-US')} licenses in ${states} states (the full list, without collectors, has about 77,000 across every state). Download it again.`);
    // The month comes from the file name: ATF's "1126-ffl-list-complete.txt" or a saved "ATFList_Nov26.csv".
    const name = path.basename(file), mon = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const word = name.match(/(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[-_ ]?(\d\d)(?!\d)/i);
    ffl = { rows: rows.map((c) => ({ type: String(c[type]).trim().padStart(2, '0'), zip: ((z) => z.padStart(z.length > 5 ? 9 : 5, '0').slice(0, 5))(String(c[zip]).trim().replace(/-/g, '')) })),
      month: word ? [String(mon.indexOf(word[1].toLowerCase()) + 1).padStart(2, '0'), word[2]] : (name.match(/^(\d\d)(\d\d)/) || []).slice(1) };
    console.log(`ATF list: ${ffl.rows.length.toLocaleString('en-US')} licenses read from ${path.basename(file)}.`);
  }
  return ffl;
}
async function dealerFacts(d, file) {
  const { rows, month } = loadFfl(file);
  const zips = await loadZipToCd();
  const here = rows.filter((r) => zips.get(r.zip) === d.geoid);
  const n = (types) => here.filter((r) => types.includes(r.type)).length;
  const dealers = n(['01', '09']), pawn = n(['02']), makers = n(['06', '07', '08', '10', '11']);
  const when = month.length ? ` (${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][Number(month[0]) - 1]} 20${month[1]})` : '';
  return [{ key: 'gun_dealers', label: 'Licensed gun dealers and pawnshops', value: dealers + pawn,
    // Details go in one closing parenthesis, which District Info shows as small grey text under the number.
    display: `${num(dealers + pawn)}${((parts) => parts.length ? ` (${parts.join('; ')})` : '')([
      ...(dealers + pawn ? [`${num(dealers)} dealer${dealers === 1 ? '' : 's'}, ${num(pawn)} pawnshop${pawn === 1 ? '' : 's'}`] : []),
      ...(makers ? [`plus ${num(makers)} gun or ammunition maker${makers === 1 ? '' : 's'} or importer${makers === 1 ? '' : 's'}`] : [])])}`,
    source: `ATF Federal Firearms Licensees list${when}; placed by premise ZIP code; collectors' licenses left out` }];
}

// ---------- Police officers (FBI Law Enforcement Employees, hand-downloaded) ----------
// The FBI counts officers by department, not by district. City and township departments are matched by name to
// their Census place or county subdivision; one inside a single district counts there, one crossing district
// lines (New York City, Los Angeles...) is split by where its residents live (Census tract centers inside its
// boundary). Sheriffs, county police, campus, transit and other local departments, and any city department whose
// name doesn't match, are split across their counties by residents. State police and federal agencies cover a
// whole state or more, so they are left out.
const REL = (kind, f) => `https://www2.census.gov/geo/docs/maps-data/data/rel2020/cd-sld/tab20_cd11920_${kind}20_st${f}.txt`;
const GAZ_TRACTS = (f) => `https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2020_Gazetteer/2020_gaz_tracts_${f}.txt`;
const BOUNDS = (kind, f) => `https://www2.census.gov/geo/tiger/GENZ2024/shp/cb_2024_${f}_${kind}_500k.zip`;
const LEFT_OUT = new Set(['State Police', 'Other State Agency', 'Federal']);
const LEE_LINK = { name: 'FBI Crime Data Explorer, Law Enforcement Employees', url: 'https://cde.ucr.cjis.gov/LATEST/webapp/#/pages/downloads' };

const relRows = (text) => {
  const lines = text.replace(/^﻿/, '').trim().split(/\r?\n/);
  const col = Object.fromEntries(lines[0].trim().split('|').map((h, i) => [h, i]));
  return lines.slice(1).map((l) => { const c = l.trim().split('|'); return (name) => c[col[name]]; });
};
// "St. Louis city" and "ST LOUIS" both become "st louis"; "Cinnaminson township" and "Cinnaminson Township" match.
const placeKey = (s) => String(s).toLowerCase().replace(/\(.*?\)/g, '').replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt')
  .replace(/[.'’]/g, '').replace(/-/g, ' ').replace(/\s+(city|town|township|village|borough|cdp|municipality|charter township|plantation)$/, '')
  .replace(/\s+/g, ' ').trim();
const countyKey = (s) => String(s).toLowerCase().replace(/[.'’]/g, '').replace(/-/g, ' ')
  .replace(/\s+(county|parish|borough|census area|city and borough|municipality)$/, '').replace(/\s+/g, ' ').trim();

let lee = null;
function loadLee(file) {
  if (!lee) {
    const lines = fs.readFileSync(file, 'utf8').replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
    const split = (l) => { const out = []; let cell = '', q = false;
      for (const ch of l) { if (ch === '"') q = !q; else if (ch === ',' && !q) { out.push(cell); cell = ''; } else cell += ch; }
      out.push(cell); return out; };
    const header = split(lines[0]);
    const at = (n) => { const i = header.indexOf(n); if (i < 0) throw new Error(`FBI file has no ${n} column`); return i; };
    const [yr, st, nm, cty, ty, off, civ] = ['data_year', 'state_abbr', 'pub_agency_name', 'county_name', 'agency_type_name', 'officer_ct', 'civilian_ct'].map(at);
    const year = lines.slice(1).reduce((y, l) => Math.max(y, Number(l.slice(0, 4)) || 0), 0); // ~900,000 rows: too many to spread
    // The FBI still writes Nebraska with its old abbreviation, NB.
    const rows = lines.slice(1).filter((l) => l.startsWith(`${year},`)).map(split).map((c) => ({ state: c[st] === 'NB' ? 'NE' : c[st], name: c[nm],
      counties: c[cty], type: c[ty], officers: Number(c[off]) || 0, civilians: Number(c[civ]) || 0 }));
    const states = new Set(rows.map((r) => r.state)).size;
    if (states < 50 || rows.length < 10000) throw new Error(`FBI file looks incomplete: ${rows.length} departments in ${states} states for ${year}`);
    lee = { year, rows };
    console.log(`FBI file: ${rows.length.toLocaleString('en-US')} departments reported for ${year}.`);
  }
  return lee;
}

// Every tract's residents in each district (split tracts divided by land area), with the tract's county.
async function tractParts(f) {
  const [rel, pop] = await loadTracts(f);
  const ctTract = ctTracts(f, pop);
  const parts = [];
  for (const r of relRows(rel)) {
    const tract = r('GEOID_TRACT_20'), land = Number(r('AREALAND_TRACT_20'));
    const people = (pop.data[`14000US${tract}`] || pop.data[ctTract.get(tract.slice(-6))])?.B01003.estimate.B01003001;
    if (people === undefined || !(land > 0) || !r('GEOID_CD119_20')) continue;
    // Connecticut tracts also get their planning region (the FBI codes Connecticut departments by region).
    const region = f === '09' && !pop.data[`14000US${tract}`] ? ctTract.get(tract.slice(-6))?.slice(7, 12) : null;
    parts.push({ tract, county: tract.slice(0, 5), region, cd: r('GEOID_CD119_20'), people: people * (Number(r('AREALAND_PART')) / land) });
  }
  return parts;
}
// Shares of a set of tracts' residents by district.
function sharesOf(parts) {
  const by = new Map(); let all = 0;
  for (const p of parts) { by.set(p.cd, (by.get(p.cd) || 0) + p.people); all += p.people; }
  return all ? new Map([...by].map(([cd, n]) => [cd, n / all])) : null;
}

const policeByState = new Map();
async function statePolice(f, abbr) {
  if (policeByState.has(f)) return policeByState.get(f);
  const { rows } = lee;
  const [parts, placeRel, cousubRel, countyRel] = await Promise.all([tractParts(f),
    get(REL('place', f), { as: 'text' }), get(REL('cousub', f), { as: 'text' }), get(REL('county', f), { as: 'text' })]);
  // Places and county subdivisions with the land they have in each district.
  const juris = new Map();
  for (const [kind, text] of [['place', placeRel], ['cousub', cousubRel]]) {
    for (const r of relRows(text)) {
      const geoid = r(`GEOID_${kind.toUpperCase()}_20`), name = r(`NAMELSAD_${kind.toUpperCase()}_20`), cd = r('GEOID_CD119_20');
      if (!geoid || !cd || /not defined/i.test(name)) continue;
      const j = juris.get(kind + geoid) || { kind, geoid, name, key: placeKey(name), township: /township$/i.test(name), cdp: / CDP$/.test(name), land: new Map() };
      j.land.set(cd, (j.land.get(cd) || 0) + Number(r('AREALAND_PART')));
      juris.set(kind + geoid, j);
    }
  }
  const byKey = new Map();
  for (const j of juris.values()) byKey.set(j.key, [...(byKey.get(j.key) || []), j]);
  const countyFips = new Map();
  for (const r of relRows(countyRel)) countyFips.set(countyKey(r('NAMELSAD_COUNTY_20')), r('GEOID_COUNTY_20'));
  // Connecticut's nine planning regions (Census codes 09110-09190, in alphabetical order).
  if (f === '09') ['capitol', 'greater bridgeport', 'lower connecticut river valley', 'naugatuck valley', 'northeastern connecticut',
    'northwest hills', 'south central connecticut', 'southeastern connecticut', 'western connecticut']
    .forEach((n, i) => countyFips.set(`${n} planning region`, `091${i + 1}0`));

  // Boundaries and tract centers, loaded only if a department's town crosses a district line.
  let gaz = null; const bounds = {};
  const splitByResidents = async (j) => {
    if (!gaz) {
      gaz = new Map();
      const lines = (await get(GAZ_TRACTS(f), { as: 'text' })).trim().split(/\r?\n/);
      const h = lines[0].split('\t').map((x) => x.trim());
      for (const l of lines.slice(1)) { const c = l.split('\t'); gaz.set(c[h.indexOf('GEOID')].trim(), [Number(c[h.indexOf('INTPTLONG')]), Number(c[h.indexOf('INTPTLAT')])]); }
    }
    if (!bounds[j.kind]) bounds[j.kind] = await loadShapefile(BOUNDS(j.kind, f));
    const i = bounds[j.kind].rows.findIndex((r) => r.GEOID === j.geoid);
    if (i >= 0) {
      const rings = bounds[j.kind].shapes[i], [x0, y0, x1, y1] = bboxOf(rings);
      const inTown = parts.filter((p) => { const pt = gaz.get(p.tract); return pt && pt[0] >= x0 && pt[0] <= x1 && pt[1] >= y0 && pt[1] <= y1 && inside(pt, rings); });
      const s = sharesOf(inTown);
      if (s) return s;
    }
    const all = [...j.land.values()].reduce((a, b) => a + b, 0); // no tract center inside (a tiny town): use land area
    return new Map([...j.land].map(([cd, n]) => [cd, n / all]));
  };
  const countyShares = (names) => {
    const fips = new Set(String(names).split(/[,;]/).map((n) => countyFips.get(countyKey(n))).filter(Boolean));
    return fips.size ? sharesOf(parts.filter((p) => fips.has(p.county) || fips.has(p.region))) : null;
  };
  const findTown = (a) => {
    // "Hamilton Township, Mercer County": the county narrows it down. "Webster Town and Village" is the whole town.
    let name = a.name.trim(), countyNames = String(a.counties);
    const inCounty = name.match(/^(.*?),\s*(.+?) county$/i);
    if (inCounty) { name = inCounty[1]; countyNames += `,${inCounty[2]}`; }
    name = name.replace(/\s+town and village$/i, ' town');
    const township = /township$/i.test(name), town = /\btown$/i.test(name);
    // (Connecticut planning regions can't narrow townships, which still carry the old county codes.)
    const counties = new Set(countyNames.split(/[,;]/).map((n) => countyFips.get(countyKey(n))).filter((c) => c && !/^091\d0$/.test(c)));
    const pick = (list) => (list.length === 1 ? list[0] : null);
    // "Jersey City" is the place "Jersey City city": try the name as written before dropping a last word like "City".
    const full = String(name).toLowerCase().replace(/\bsaint\b/g, 'st').replace(/\bmount\b/g, 'mt').replace(/[.'’]/g, '').replace(/-/g, ' ').replace(/\s+/g, ' ').trim();
    for (const want of [full, placeKey(name)]) {
      const cands = (byKey.get(want) || []).filter((j) => !j.cdp && (j.kind === 'place' || !counties.size || counties.has(j.geoid.slice(0, 5))));
      if (!cands.length) continue;
      if (township) return pick(cands.filter((j) => j.township));
      if (town) return pick(cands.filter((j) => j.kind === 'cousub' && !j.township)) || pick(cands.filter((j) => j.kind === 'place'));
      return pick(cands.filter((j) => j.kind === 'place')) || pick(cands.filter((j) => j.kind === 'cousub' && !j.township)) || pick(cands);
    }
    return null;
  };

  const byCd = new Map(), tally = { town: 0, county: 0, none: 0, leftOut: 0 };
  const add = (shares, a) => { for (const [cd, s] of shares) { const t = byCd.get(cd) || { officers: 0, civilians: 0 }; t.officers += a.officers * s; t.civilians += a.civilians * s; byCd.set(cd, t); } };
  for (const a of rows.filter((r) => r.state === abbr)) {
    if (LEFT_OUT.has(a.type)) { tally.leftOut += a.officers; continue; }
    const town = a.type === 'City' ? findTown(a) : null;
    const shares = town ? (town.land.size === 1 ? new Map([[[...town.land.keys()][0], 1]]) : await splitByResidents(town)) : countyShares(a.counties);
    if (!shares) { tally.none += a.officers; continue; }
    tally[town ? 'town' : 'county'] += a.officers;
    if (!town && a.type === 'City') (tally.unmatched ||= []).push(a);
    add(shares, a);
  }
  const placed = [...byCd.values()].reduce((t, x) => t + x.officers, 0);
  const result = { byCd, tally, rate: placed / parts.reduce((t, p) => t + p.people, 0) * 1000 };
  const pct = (n) => Math.round((n / (tally.town + tally.county + tally.none)) * 100);
  console.log(`  ${abbr} police: ${pct(tally.town)}% of local officers placed by town, ${pct(tally.county)}% by county, ${pct(tally.none)}% unplaced; ${num(tally.leftOut)} state/federal officers left out${
    tally.unmatched ? `; largest city departments split by county: ${tally.unmatched.sort((a, b) => b.officers - a.officers).slice(0, 5).map((a) => `${a.name} (${a.officers})`).join(', ')}` : ''}`);
  policeByState.set(f, result);
  return result;
}

let usPoliceRate = null;
async function policeFacts(d, stateName) {
  const { year, rows } = lee;
  if (usPoliceRate === null) {
    const us = await censusReporter(`${ACS}/acs2024_5yr?table_ids=B01003&geo_ids=01000US`);
    usPoliceRate = rows.filter((r) => !LEFT_OUT.has(r.type) && (r.state in FIPS || r.state === 'DC')).reduce((t, r) => t + r.officers, 0) / us.data['01000US'].B01003.estimate.B01003001 * 1000;
  }
  const f = FIPS[d.state];
  const { byCd, rate } = await statePolice(f, d.state);
  const here = byCd.get(d.geoid) || { officers: 0, civilians: 0 };
  const people = (await tractParts(f)).filter((p) => p.cd === d.geoid).reduce((t, p) => t + p.people, 0);
  const per = (here.officers / people) * 1000;
  return [{ key: 'police_officers', label: `Police officers at local departments and sheriff's offices, ${year} (estimate)`, value: Math.round(here.officers),
    display: `${num(here.officers)} (${per.toFixed(1)} per 1,000 residents; ${stateName} ${rate.toFixed(1)}, U.S. ${usPoliceRate.toFixed(1)}; plus ${num(here.civilians)} civilian staff)`,
    source: `Estimate: FBI Uniform Crime Reporting, Law Enforcement Employees (${year}), departments that reported; city and township departments placed by their Census boundaries and split by residents where they cross district lines; sheriffs, county police, campus and other local departments split across their counties by residents; state police and federal agencies left out` }];
}

// ---------- Main ----------
const SAFETY_LINKS = [
  { name: 'County Health Rankings, Supplemental Data Release (March 2026)', url: 'https://www.countyhealthrankings.org/health-data/methodology-and-sources/data-documentation' },
  { name: 'USGS National Structures Dataset (police, fire/EMS, prisons)', url: 'https://www.usgs.gov/programs/national-geospatial-program/national-map' },
];
const FFL_LINK = { name: 'ATF Federal Firearms Licensees list', url: 'https://www.atf.gov/firearms/listing-federal-firearms-licensees' };
const SOURCE_LINKS = [
  { name: 'EIA power plants (EIA-860), via Esri U.S. Federal Datasets', url: 'https://www.eia.gov/electricity/data/eia860/' },
  { name: 'DoD Military Installations, Ranges and Training Areas', url: 'https://www.acq.osd.mil/eie/imr/rpid/' },
  { name: 'EPA Superfund National Priorities List and brownfields (ACRES)', url: 'https://www.epa.gov/superfund/search-superfund-sites-where-you-live' },
  { name: 'HUD Low-Income Housing Tax Credit database', url: 'https://www.huduser.gov/portal/datasets/lihtc.html' },
  { name: 'CMS Hospital General Information', url: 'https://data.cms.gov/provider-data/dataset/xubh-q36u' },
  { name: 'USAspending.gov federal awards by congressional district', url: 'https://www.usaspending.gov/search' },
  { name: 'BLS Quarterly Census of Employment and Wages (county)', url: 'https://www.bls.gov/cew/' },
];
const fileFor = (id) => { const [st, seat] = id.split('-'); return path.join(DIR, `${st.toLowerCase()}-${seat === 'AL' ? 'al' : seat.padStart(2, '0')}.json`); };

async function main() {
  const arg = process.argv.indexOf('--districts');
  let ids = process.argv.includes('--all')
    ? fs.readdirSync(DIR).sort().map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8')).id)
    : arg > 0 ? process.argv[arg + 1].split(',') : null;
  if (!ids) throw new Error('Name districts with --districts NJ-5,NY-15 or use --all');
  const onlyArg = process.argv.indexOf('--only');
  const policeOnly = onlyArg > 0 && process.argv[onlyArg + 1] === 'police';
  const safetyOnly = (onlyArg > 0 && process.argv[onlyArg + 1] === 'safety') || policeOnly;
  if (onlyArg > 0 && !safetyOnly) throw new Error('--only takes "safety" or "police"');
  const fflArg = process.argv.indexOf('--ffl');
  const fflFile = fflArg > 0 ? path.resolve(process.argv[fflArg + 1] || '') : null;
  if (fflFile && !fs.existsSync(fflFile)) throw new Error(`No ATF list at ${fflFile}`);
  if (fflFile) loadFfl(fflFile);
  const leeArg = process.argv.indexOf('--lee');
  const leeFile = leeArg > 0 ? path.resolve(process.argv[leeArg + 1] || '') : null;
  if (leeFile && !fs.existsSync(leeFile)) throw new Error(`No FBI file at ${leeFile}`);
  if (policeOnly && !leeFile) throw new Error('--only police needs the FBI file: --lee <path to lee_*.csv>');
  if (leeFile) loadLee(leeFile);
  // --missing: skip districts that already have these facts (to finish an interrupted run).
  const doneKey = policeOnly ? 'police_officers' : safetyOnly ? (fflFile ? 'gun_dealers' : 'police_stations') : 'fed_contracts';
  if (process.argv.includes('--missing')) ids = ids.filter((id) => !JSON.parse(fs.readFileSync(fileFor(id), 'utf8')).facts.some((f) => f.key === doneKey));
  console.log(`${ids.length} districts to do${policeOnly ? ' (police officers only)' : safetyOnly ? ' (Public Safety facts only)' : ''}.`);
  const failed = [];

  console.log('Reading district boundaries (Census, 119th Congress)...');
  const cd = await loadShapefile(CD_ZIP);
  const latest = safetyOnly ? null : await latestQcewYear();
  if (latest) console.log(`Job change: ${JOB_BASE_YEAR} to ${latest}.`);
  // Keys this run owns: replaced, or removed when a district no longer qualifies (e.g. too little data).
  const SAFETY_KEYS = policeOnly ? ['police_officers']
    : ['firearm_death_rate', 'homicide_rate', 'overdose_death_rate', 'police_stations', 'fire_stations', 'prisons', ...(fflFile ? ['gun_dealers'] : []), ...(leeFile ? ['police_officers'] : [])];
  for (const id of ids) {
    const [state, seatText] = id.split('-');
    const seat = seatText === 'AL' ? '00' : seatText.padStart(2, '0');
    const geoid = `${FIPS[state]}${seat}`;
    const i = cd.rows.findIndex((r) => r.STATEFP === FIPS[state] && r.CD119FP === seat);
    if (i < 0) { console.log(`${id}: no boundary found, skipped`); continue; }
    const rings = cd.shapes[i];
    const d = { id, state, seat, geoid, rings, bbox: bboxOf(rings) };
    const file = fileFor(id);
    const district = JSON.parse(fs.readFileSync(file, 'utf8'));
    let facts;
    try {
      const police = leeFile ? await policeFacts(d, district.state) : [];
      const safety = policeOnly ? police : [...(await rateFacts(d, district.state)), ...(await structureFacts(d)), ...police, ...(fflFile ? await dealerFacts(d, fflFile) : [])];
      facts = safetyOnly ? safety : [
        ...(await industryFacts(d)), ...(await jobFacts(d, latest)),
        ...(await plantFacts(d)), ...(await militaryFacts(d)), ...(await hospitalFacts(d)),
        ...(await cleanupFacts(d)), ...(await housingFacts(d)), ...(await federalFacts(d)), ...safety,
      ];
    } catch (error) { failed.push(`${id}: ${error.message}`); console.log(`${id}: FAILED (${error.message}); file left as it was`); continue; }
    const keys = new Set([...facts.map((f) => f.key), ...SAFETY_KEYS]);
    const kept = district.facts.filter((f) => !keys.has(f.key) && (safetyOnly || !/^(ind_|jobs_chg_)/.test(f.key)));
    const firstElection = kept.findIndex((f) => /_20\d\d$/.test(f.key)); // margin_2024, turnout_2024 stay last
    const at = firstElection < 0 ? kept.length : firstElection;
    district.facts = [...kept.slice(0, at), ...facts, ...kept.slice(at)];
    const links = [...(safetyOnly ? [] : SOURCE_LINKS), ...(policeOnly ? [] : SAFETY_LINKS), ...(fflFile ? [FFL_LINK] : []), ...(leeFile ? [LEE_LINK] : [])];
    const urls = new Set(links.map((s) => s.url));
    district.sources = [...district.sources.filter((s) => !urls.has(s.url)), ...links];
    fs.writeFileSync(file, JSON.stringify(district, null, 2) + '\n');
    if (ids.length <= 5) {
      console.log(`\n${id}: ${facts.length} facts added`);
      for (const f of facts.filter((x) => !x.key.startsWith('ind_')).concat(facts.filter((x) => x.key.startsWith('ind_')).slice(0, 3))) console.log(`  ${f.label}: ${f.display}`);
    } else console.log(`${id}: ${facts.length} facts`);
  }
  if (failed.length) console.log(`\n${failed.length} failed (re-run with --all --missing):\n  ${failed.join('\n  ')}`);
}

main().catch((error) => { console.error(error.message); process.exit(1); });
