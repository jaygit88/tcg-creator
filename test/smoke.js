// End-to-end check with a stand-in for claude.ai. Needs Playwright and jspdf 2.5.2:
//   JSPDF=path/to/jspdf.umd.min.js OUT=some/folder node test/smoke.js
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), out = process.env.OUT || '.';
const blobs = new Map();
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0];
  if (u.startsWith('/_blob/')) { const b = blobs.get(u.slice(7)); r.writeHead(b ? 200 : 404, { 'content-type': 'image/jpeg' }); return r.end(b); }
  const f = path.join(root, u === '/' ? 'index.html' : u);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' }[path.extname(f)] }); r.end(fs.readFileSync(f));
});
const fake = () => {
  window.__b64 = b => new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result.split(',')[1]); f.readAsDataURL(b); });
  const docs = window.__docs = new Map(JSON.parse(localStorage.docs || '[]')), subs = [];
  const snap = () => ({ empty: !docs.size, metadata: { fromCache: false }, docs: [...docs].map(([id, d]) => ({ id, data: () => Object.freeze({ ...d }) })) });
  const fire = () => { localStorage.docs = JSON.stringify([...docs]); subs.forEach(f => f(snap())); };
  window.__remote = (id, d) => { docs.set(id, { ...docs.get(id), ...d }); fire(); };
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 570 460"><rect width="570" height="460" fill="#fbd3a0"/><script>window.top.bad=1</scr' + 'ipt><circle cx="285" cy="240" r="140" fill="#443" stroke="#111" stroke-width="7"/><path d="M160 180Q190 20 285 90Q390 10 410 180Z" fill="#f0592b" stroke="#111" stroke-width="7"/><ellipse cx="235" cy="240" rx="26" ry="34" fill="#fff"/><ellipse cx="335" cy="240" rx="26" ry="34" fill="#fff"/></svg>';
  const sample = async (p, o) => { window.__prompt = p; for (const n of [200, 400, SVG.length]) { o.onText({ text: SVG.slice(0, n) }); await new Promise(r => setTimeout(r, 700)); } return { text: SVG }; };
  sample.json = async p => { window.__prompt = p; return { name: 'Emberwisp', type1: 'Ghost', type2: 'Fire', rarity: 'Legendary', atk: '120', def: 80, move: 'Lantern Lash', ability: 'Heals 10 health each time it hits a Grass type, and once per game it can dodge.' }; };
  let n = 0;
  const caps = {
    sample,
    db: { collection: () => ({ doc: () => ({ id: 'd' + Date.now() + n++ }), onSnapshot: f => { subs.push(f); setTimeout(() => f(snap()), 50); } }),
      doc: p => ({ set: async d => { await new Promise(r => setTimeout(r, 60)); docs.set(p.split('/')[1], JSON.parse(JSON.stringify(d))); window.__writes = (window.__writes || 0) + 1; fire(); }, delete: async () => { docs.delete(p.split('/')[1]); fire(); } }) },
    assets: { upload: async b => ({ id: await window.__put(await window.__b64(b)) }), delete: async id => { (window.__dropped ||= []).push(id); } },
    downloads: { save: async ({ filename, data }) => window.__file(filename, await window.__b64(data)) },
  };
  window.claude = { use: async k => caps[k] ?? null };
};
(async () => {
  await new Promise(r => server.listen(8123, r));
  const b = await chromium.launch(), errors = [];
  const go = async o => {
    const p = await (await b.newContext(o)).newPage();
    p.on('pageerror', e => errors.push(e.stack)); p.on('console', m => m.type() === 'error' && !/Failed to load|ERR_/.test(m.text()) && errors.push(m.text()));
    await p.route('**/jspdf.umd.min.js', r => r.fulfill({ path: process.env.JSPDF, contentType: 'text/javascript' }));
    await p.exposeFunction('__put', a => { const id = 'b' + blobs.size; blobs.set(id, Buffer.from(a, 'base64')); return id; });
    await p.exposeFunction('__file', (n, a) => { fs.writeFileSync(path.join(out, n), Buffer.from(a, 'base64')); return { status: 'saved' }; });
    await p.addInitScript(fake); await p.goto('http://localhost:8123/');
    return p;
  };
  const p = await go({ viewport: { width: 1100, height: 850 } }), docs = () => p.evaluate(() => [...window.__docs]);
  await p.waitForSelector('#empty:not([hidden])'); await p.waitForTimeout(500); await p.screenshot({ path: out + '/1-empty.png' });

  // Type a card in, draw on it
  await p.click('#new-first'); await p.fill('#f-name', 'Blazeshade'); await p.selectOption('#f-type1', 'Dark'); await p.selectOption('#f-type2', 'Fire');
  await p.fill('#f-atk', '7x0'); await p.fill('#f-def', '90'); await p.fill('#f-move', 'Phantom claw'); await p.fill('#f-ability', '+20 damage to Fire types'); await p.selectOption('#f-rarity', 'Rare');
  await p.click('#draw');
  const box = await p.locator('#pad-canvas').boundingBox(), at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
  await p.mouse.move(...at(.3, .5)); await p.mouse.down();
  for (let i = 0; i <= 40; i++) await p.mouse.move(...at(.5 - .2 * Math.cos(i / 40 * 6.3), .5 - .3 * Math.sin(i / 40 * 6.3)));
  await p.mouse.up();
  await p.click('[data-tool=fill]'); await p.click('[aria-label=Orange]'); await p.mouse.click(...at(.5, .5));
  const px = await p.evaluate(() => [570, 20].map(x => [...pad.x.getImageData(x, 460, 1, 1).data].slice(0, 3).join()));
  assert.deepEqual(px, ['244,123,32', '255,255,255'], 'fill should stay inside the outline');
  await p.screenshot({ path: out + '/2-pad.png' });
  await p.click('#pad-undo'); await p.click('#pad-redo'); await p.click('#pad-done');
  await p.waitForFunction(() => document.getElementById('saved').textContent === 'Saved');
  let d = (await docs())[0][1];
  assert.equal(d.atk, '70'); assert.equal(d.pic, 'b0'); assert.equal((await docs()).length, 1);
  await p.screenshot({ path: out + '/3-editor.png' });

  // A change from another device shows up; a remove can be undone
  await p.evaluate(() => window.__remote([...window.__docs][0][0], { move: 'Shadow bite', updatedAt: Date.now() + 5 }));
  await p.waitForFunction(() => document.getElementById('f-move').value === 'Shadow bite');
  await p.click('#no-pic'); await p.click('#toast button'); await p.waitForTimeout(1000);
  assert.equal((await docs())[0][1].pic, 'b0');
  await p.click('#back'); await p.waitForTimeout(200);

  // Claude fills a card and draws it
  await p.click('#new'); await p.fill('#f-idea', 'a ghost lantern'); await p.fill('#f-name', 'Mine'); await p.click('#ai-fill');
  await p.waitForFunction(() => document.getElementById('f-move').value === 'Lantern Lash');
  assert.equal(await p.inputValue('#f-name'), 'Mine');
  await p.click('#ai-pic'); await p.waitForTimeout(1500); await p.screenshot({ path: out + '/4-making.png' });
  await p.waitForSelector('#making', { state: 'hidden' }); await p.waitForTimeout(1500);
  assert.equal((await docs()).find(x => x[1].name === 'Mine')[1].pic, 'b1');
  assert.equal(await p.evaluate(() => window.bad), undefined);

  // Copy shares the picture; deleting the copy must not delete it
  await p.click('#copy'); await p.waitForTimeout(1200); assert.equal((await docs()).length, 2 + 1);
  await p.click('#delete'); await p.waitForTimeout(300); assert.equal((await docs()).length, 2);
  await p.waitForTimeout(10500); assert.deepEqual(await p.evaluate(() => window.__dropped || []), []);

  // Photo of a real drawing
  if (process.env.PHOTO) {
    await p.click('#new'); await p.fill('#f-name', 'From paper'); await p.setInputFiles('#file', process.env.PHOTO); await p.waitForSelector('#crop[open]');
    await p.check('#crop-clean'); await p.waitForTimeout(600); await p.screenshot({ path: out + '/5-crop.png' });
    await p.click('#crop-done'); await p.click('#back'); await p.waitForSelector('#library:not([hidden])'); // leaving waits for the upload
    const pic = (await docs()).find(x => x[1].name === 'From paper')[1].pic;
    assert.ok(pic); fs.writeFileSync(out + '/from-paper.jpg', blobs.get(pic));
  }

  // Reload: pictures come back from storage. Then print 11 cards over two pages.
  await p.reload(); await p.waitForSelector('#grid li'); await p.waitForTimeout(800); await p.click('#pick-all'); await p.waitForTimeout(200); await p.screenshot({ path: out + '/6-library.png' });
  await p.click('#to-print'); await p.waitForTimeout(300);
  const more = p.locator('#counts li').first().getByRole('button').last(); const n = await p.locator('#counts li').count() - 1;
  for (let i = n; i < 10; i++) await more.click();
  await p.locator('#counts li').last().getByRole('button').last().click(); await p.waitForTimeout(500);
  assert.match(await p.textContent('#save-pdf'), /2 pages/); await p.screenshot({ path: out + '/7-print.png' });
  await p.click('#save-pdf'); await p.waitForFunction(() => /PDF saved/.test(document.getElementById('toast').textContent));
  fs.renameSync(out + '/trading-cards.pdf', out + '/colour.pdf');
  await p.check('#ink-plain'); await p.check('#pics-off'); await p.waitForTimeout(400); await p.click('#save-pdf'); await p.waitForFunction(() => document.getElementById('save-pdf').textContent.startsWith('Save')); await p.waitForTimeout(500);

  // Phone, dark
  const state = await p.evaluate(() => localStorage.docs), m = await go({ viewport: { width: 380, height: 780 }, hasTouch: true, colorScheme: 'dark' });
  await m.evaluate(s => localStorage.docs = s, state); await m.reload(); await m.waitForSelector('#grid li'); await m.waitForTimeout(600); await m.screenshot({ path: out + '/8-phone.png' });
  await m.click('#grid .open'); await m.waitForTimeout(400); await m.screenshot({ path: out + '/9-phone-edit.png', fullPage: true });
  assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= 380), 'sideways scroll');
  await m.click('#draw'); await m.waitForTimeout(300); await m.screenshot({ path: out + '/10-phone-pad.png' });
  assert.deepEqual(errors, []);
  console.log('all good'); await b.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
