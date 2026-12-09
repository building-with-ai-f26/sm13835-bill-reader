// Which members are serving on a given day, and which House roster applies.
// Member files may carry serves_from / serves_until (YYYY-MM-DD, New York time). A member is shown
// from serves_from up to the day before serves_until, so on January 3, 2027 the members-elect of the
// 120th Congress replace those who left, with no redeploy. Members who have left stay in data/ but
// are never shown. BILL_READER_DATE=YYYY-MM-DD pretends it is that day (for checking the switch).
const fs = require('fs');
const path = require('path');

const DATA = path.join(__dirname, '..', 'data');

function today(now = new Date()) {
  if (/^\d{4}-\d{2}-\d{2}$/.test(process.env.BILL_READER_DATE || '')) return process.env.BILL_READER_DATE;
  // en-CA formats dates as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

const serving = (member, day = today()) =>
  (!member.serves_from || member.serves_from <= day) && (!member.serves_until || day < member.serves_until);

// The newest data/house-<n>.json whose start date has arrived (a roster with no start date always counts).
function houseRoster(day = today(), dir = DATA) {
  const rosters = fs.readdirSync(dir).filter((f) => /^house-\d+\.json$/.test(f))
    .map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')))
    .filter((r) => !r.starts || r.starts <= day)
    .sort((a, b) => b.congress - a.congress);
  return rosters[0] || null;
}

module.exports = { today, serving, houseRoster };
