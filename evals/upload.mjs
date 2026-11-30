// Uploads each test input through the real Upload page (headless Chrome, as a user would), for its member.
// Records the resulting bill id, or the page's refusal message, in evals/.local/uploads.json (Git-ignored,
// like data/uploads/). A case that already has an upload is skipped, so later rounds reuse the same bill.
//   node app/server.js   (in another terminal), then:   node evals/upload.mjs [case ids...]
// Free: uploading reads the file in the browser and saves it locally; no model is called.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const DIR = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.join(DIR, '..');
const LOCAL = path.join(DIR, '.local', 'uploads.json');
const { cases } = JSON.parse(readFileSync(path.join(DIR, 'cases.json'), 'utf8'));
const only = process.argv.slice(2);
const done = existsSync(LOCAL) ? JSON.parse(readFileSync(LOCAL, 'utf8')) : {};
const todo = cases.filter((c) => (!only.length || only.includes(c.id)) && !done[c.id]?.bill);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const profile = mkdtempSync(path.join(tmpdir(), 'billreader-upload-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--disable-gpu', '--remote-debugging-port=9373', `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
try {
  let targets;
  for (let i = 0; i < 40 && !targets; i++) { try { targets = await (await fetch('http://127.0.0.1:9373/json')).json(); } catch { await sleep(250); } }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener('open', r));
  let id = 0; const pending = new Map();
  ws.addEventListener('message', (e) => { const m = JSON.parse(e.data); if (pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); } });
  const send = (method, params = {}) => new Promise((r) => { const n = ++id; pending.set(n, r); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async (x) => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result.result.value; };
  const until = async (x, tries = 150) => { for (let i = 0; i < tries; i++) { if (await ev(x)) return true; await sleep(100); } return false; };
  await send('Runtime.enable'); await send('DOM.enable');

  for (const c of todo) {
    const member = JSON.parse(readFileSync(path.join(ROOT, 'data', 'members', `${c.member}.json`), 'utf8'));
    await send('Page.navigate', { url: `http://localhost:3000/#/bills/${c.member}/${member.district}/upload` });
    await until('!!document.getElementById("file")');
    const { root } = (await send('DOM.getDocument')).result;
    const { nodeId } = (await send('DOM.querySelector', { nodeId: root.nodeId, selector: '#file' })).result;
    await send('DOM.setFileInputFiles', { nodeId, files: [path.join(DIR, 'inputs', c.file)] });
    await ev(`document.getElementById('file').dispatchEvent(new Event('change'))`);
    await until('!!document.getElementById("save") || /look like a bill|Could not read/.test(document.getElementById("preview").textContent)');
    if (!(await ev('!!document.getElementById("save")'))) {
      done[c.id] = { refused: (await ev('document.getElementById("preview").innerText')).trim() };
      console.log(c.id, 'refused by the upload page:', done[c.id].refused.slice(0, 120));
      continue;
    }
    await ev(`(() => { document.getElementById('title').value = ${JSON.stringify(c.title)}; document.getElementById('save').requestSubmit(); })()`);
    await until(`/^#\\/brief\\//.test(location.hash)`);
    const bill = (await ev('location.hash')).split('/')[4];
    done[c.id] = { bill, member: c.member, uploaded_at: new Date().toISOString() };
    console.log(c.id, '→', bill, `(${c.member}, ${member.district})`);
  }
  ws.close();
} finally {
  chrome.kill();
  mkdirSync(path.dirname(LOCAL), { recursive: true });
  writeFileSync(LOCAL, JSON.stringify(done, null, 2));
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
