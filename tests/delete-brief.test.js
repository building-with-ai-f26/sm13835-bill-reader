// Run with: node --test
// Deleting an analysis moves the brief to a recovery folder instead of erasing it. Uses a
// temporary folder, never the real data/ files.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { deleteBrief, deleteBill, getBill } = require('../app/bills.js');

function fakeBill(dir) {
  return { id: 'u0123456789ab', briefFile: (memberId) => path.join(dir, 'briefs', `${memberId}.json`) };
}

test('moves the brief to the deleted folder, contents unchanged', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const bill = fakeBill(dir);
  fs.mkdirSync(path.join(dir, 'briefs'));
  fs.writeFileSync(bill.briefFile('gottheimer'), '{"cost_usd":0.33}');
  const deletedDir = path.join(dir, 'deleted');

  const moved = deleteBrief(bill, 'gottheimer', deletedDir);
  assert.ok(moved.startsWith(deletedDir));
  assert.match(path.basename(moved), /-u0123456789ab-gottheimer\.json$/);
  assert.strictEqual(fs.readFileSync(moved, 'utf8'), '{"cost_usd":0.33}');
  assert.strictEqual(fs.existsSync(bill.briefFile('gottheimer')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

test('does nothing when there is no brief, and leaves other members alone', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const bill = fakeBill(dir);
  fs.mkdirSync(path.join(dir, 'briefs'));
  fs.writeFileSync(bill.briefFile('kean'), '{}');
  assert.strictEqual(deleteBrief(bill, 'gottheimer', path.join(dir, 'deleted')), null);
  assert.strictEqual(fs.existsSync(bill.briefFile('kean')), true);
  assert.strictEqual(fs.existsSync(path.join(dir, 'deleted')), false);
  fs.rmSync(dir, { recursive: true, force: true });
});

// An upload in a temporary folder, shaped like upload() in bills.js returns it.
function fakeUpload(root, { member, briefs = [] }) {
  const dir = path.join(root, 'uploads', 'u0123456789ab');
  fs.mkdirSync(path.join(dir, 'briefs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'original.pdf'), '%PDF-');
  for (const m of briefs) fs.writeFileSync(path.join(dir, 'briefs', `${m}.json`), '{}');
  return { id: 'u0123456789ab', kind: 'upload', member, dir, owners: member ? [member] : briefs,
    briefFile: (memberId) => path.join(dir, 'briefs', `${memberId}.json`) };
}

test('deleting an analyzed upload removes the whole bill from the list, into the deleted folder', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const bill = fakeUpload(root, { member: 'gottheimer', briefs: ['gottheimer'] });
  const deletedDir = path.join(root, 'deleted');
  const removed = deleteBill(bill, 'gottheimer', deletedDir);
  assert.strictEqual(fs.existsSync(bill.dir), false);
  assert.match(path.basename(removed.bill), /-u0123456789ab$/);
  assert.strictEqual(fs.readFileSync(path.join(removed.bill, 'original.pdf'), 'utf8'), '%PDF-');
  assert.ok(removed.brief.startsWith(deletedDir));
  fs.rmSync(root, { recursive: true, force: true });
});

test('an upload with no analysis can be deleted too', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const bill = fakeUpload(root, { member: 'gottheimer' });
  const removed = deleteBill(bill, 'gottheimer', path.join(root, 'deleted'));
  assert.strictEqual(removed.brief, null);
  assert.strictEqual(fs.existsSync(bill.dir), false);
  fs.rmSync(root, { recursive: true, force: true });
});

test('an older upload shared with another member stays for them', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const bill = fakeUpload(root, { briefs: ['gottheimer', 'kean'] });
  const removed = deleteBill(bill, 'gottheimer', path.join(root, 'deleted'));
  assert.strictEqual(removed.bill, null);
  assert.strictEqual(fs.existsSync(bill.briefFile('gottheimer')), false); // off Gottheimer's list
  assert.strictEqual(fs.existsSync(bill.briefFile('kean')), true); // still on Kean's
  fs.rmSync(root, { recursive: true, force: true });
});

test('H.R. 1 keeps the bill; only the analysis goes', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'bill-reader-'));
  const file = path.join(root, 'hr1-gottheimer.json');
  fs.writeFileSync(file, '{}');
  const bill = { id: 'hr1', kind: 'official', briefFile: () => file };
  const removed = deleteBill(bill, 'gottheimer', path.join(root, 'deleted'));
  assert.strictEqual(removed.bill, null);
  assert.ok(removed.brief);
  fs.rmSync(root, { recursive: true, force: true });
});

test('bill ids from the browser cannot point outside the bill folders', () => {
  assert.strictEqual(getBill('../briefs'), null);
  assert.strictEqual(getBill('u../../x'), null);
});
