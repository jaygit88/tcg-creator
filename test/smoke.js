// End-to-end check of the page, using the real Supabase library against a stand-in server. Needs Playwright.
//   OUT=some/folder [PHOTO=drawing.jpg] node test/smoke.js           (cards, pictures, AI, printing)
//   OUT=some/folder node test/smoke.js collections                    (the two can run side by side)
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path'), assert = require('assert');
const root = path.join(__dirname, '..'), out = process.env.OUT || '.';
const SB = 'https://fflrvzqaogrbqqyqkcdd.supabase.co', rows = new Map(), groups = new Map(), blobs = new Map(), dropped = [], asked = [];
let member = true, aiError = '', left = 3;
const server = http.createServer((q, r) => {
  const u = q.url.split('?')[0], f = path.join(root, u === '/' ? 'index.html' : u);
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' }[path.extname(f)] }); r.end(fs.readFileSync(f));
});
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const user = { id: '11111111-1111-4111-8111-111111111111', email: 'kid@example.com', aud: 'authenticated' };
const token = [b64({ alg: 'HS256', typ: 'JWT' }), b64({ sub: user.id, exp: 4102444800 }), 'x'].join('.');
const art = fs.readFileSync(path.join(root, 'icon-512.png'));
async function fake(route) {
  const q = route.request(), u = new URL(q.url()), p = u.pathname, m = q.method();
  const h = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*, authorization, apikey, content-type, x-client-info, prefer, x-upsert, cache-control, accept-profile, content-profile, x-supabase-api-version', 'access-control-allow-methods': '*, DELETE, PATCH' };
  const json = (o, status = 200) => route.fulfill({ status, headers: h, contentType: 'application/json', body: JSON.stringify(o) });
  if (m === 'OPTIONS') return route.fulfill({ status: 200, headers: h });
  if (p === '/auth/v1/token') return q.postDataJSON().password === 'right' ? json({ access_token: token, refresh_token: 'r', token_type: 'bearer', expires_in: 999999, expires_at: 4102444800, user }) : json({ code: 'invalid_credentials', error_code: 'invalid_credentials', msg: 'Invalid login credentials' }, 400);
  if (p === '/auth/v1/logout') return route.fulfill({ status: 204, headers: h });
  assert.equal(q.headers().authorization, 'Bearer ' + token, 'must be signed in: ' + p);
  if (p === '/rest/v1/rpc/tcg_is_member') return json(member);
  if (p === '/rest/v1/rpc/tcg_pictures_left') return json(left);
  if (p === '/rest/v1/tcg_collections') {
    if (m === 'GET') return json([...groups.values()]);
    if (m === 'POST') { const d = q.postDataJSON(); groups.set(d.id, d); return route.fulfill({ status: 201, headers: h }); }
    if (m === 'DELETE') { const id = u.searchParams.get('id').slice(3); groups.delete(id); for (const r of rows.values()) if (r.collection === id) r.collection = null; return route.fulfill({ status: 204, headers: h }); }
  }
  if (p === '/rest/v1/tcg_cards') {
    if (m === 'PATCH') { for (const i of u.searchParams.get('id').slice(4, -1).split(',')) Object.assign(rows.get(i), q.postDataJSON()); return route.fulfill({ status: 204, headers: h }); }
    if (m === 'GET') return json([...rows.values()]);
    if (m === 'POST') { const d = q.postDataJSON(); rows.set(d.id, d); return route.fulfill({ status: 201, headers: h }); }
    if (m === 'DELETE') { rows.delete(u.searchParams.get('id').slice(3)); return route.fulfill({ status: 204, headers: h }); }
  }
  if (p === '/storage/v1/object/tcg-pictures' && m === 'DELETE') { dropped.push(...q.postDataJSON().prefixes); return json([]); }
  if (p.startsWith('/storage/v1/object/')) {
    const id = p.split('/').pop();
    if (m === 'POST') { const b = q.postDataBuffer(); blobs.set(id, b.subarray(b.indexOf(Buffer.from([255, 216, 255])))); return json({ Key: id, Id: id }); }
    return blobs.has(id) ? route.fulfill({ headers: h, contentType: 'image/jpeg', body: blobs.get(id) }) : json({ message: 'not found' }, 404);
  }
  if (p === '/functions/v1/tcg-ai') {
    const d = q.postDataJSON(); asked.push(d);
    if (aiError) return json({ code: aiError }, 429);
    await new Promise(r => setTimeout(r, 900));
    if (d.action === 'picture') return route.fulfill({ headers: h, contentType: 'image/png', body: art }).catch(() => {});
    const all = { name: 'Emberwisp', type1: 'Ghost', type2: 'Fire', rarity: 'Legendary', atk: 120, def: 80, ability: 'Heals 10 health each time it hits a Grass type, and once per game it can dodge.' };
    return json(Object.fromEntries(d.keys.map(k => [k, all[k]])));
  }
  throw new Error('unexpected request ' + m + ' ' + p);
}
async function collections(go, signIn) {
  const card = (n, name) => { const id = `00000000-0000-4000-8000-00000000000${n}`; rows.set(id, { id, name, type1: 'Fire', type2: '', rarity: '', atk: '', def: '', ability: '', idea: '', pic: '', collection: null, created_at: n, updated_at: n }); return id; };
  const [a, c] = [card(1, 'Ash'), card(2, 'Coal')]; card(3, 'Ember');
  const p = await go({ viewport: { width: 380, height: 780 }, hasTouch: true });
  await signIn(p); await p.waitForSelector('#grid li');
  const names = () => p.locator('#grid .open').evaluateAll(l => l.map(e => e.getAttribute('aria-label').slice(5)).join());
  const chip = t => p.locator('#groups').getByRole('button', { name: t, exact: true });
  // Pick two and move them to a new collection
  await p.check('[aria-label="Pick Ash to print"]'); await p.check('[aria-label="Pick Coal to print"]'); await p.click('#to-move'); await p.getByRole('button', { name: 'New collection' }).last().click();
  await p.fill('#group-name', 'Monsters'); await p.screenshot({ path: out + '/c1-name.png' }); await p.keyboard.press('Enter'); await p.waitForFunction(() => /2 cards moved to Monsters/.test(document.getElementById('toast').textContent));
  const g = [...groups.keys()][0]; assert.equal(rows.get(a).collection, g); assert.equal(rows.get(c).collection, g);
  assert.equal(await names(), 'Ember,Coal,Ash'); await chip('Monsters').click(); assert.equal(await names(), 'Coal,Ash');
  // A card made here belongs here, and can be changed from the card itself
  await p.click('#new'); assert.equal(await p.inputValue('#f-collection'), g);
  await p.selectOption('#f-collection', ''); await p.click('#back'); await p.waitForSelector('#library:not([hidden])'); assert.equal(rows.size, 3, 'an empty card is not saved');
  await p.click('#new'); await p.fill('#f-name', 'Flare'); await p.waitForFunction(() => document.getElementById('saved').textContent === 'Saved'); await p.screenshot({ path: out + '/c2-edit.png', fullPage: true });
  assert.equal([...rows.values()].find(r => r.name === 'Flare').collection, g);
  await p.click('#back'); await p.waitForSelector('#library:not([hidden])'); assert.equal(await names(), 'Flare,Coal,Ash'); await p.screenshot({ path: out + '/c3-library.png' });
  // Empty collection, rename, cancel
  await chip('New collection').click(); await p.fill('#group-name', 'Robots'); await p.click('#group-form button:last-child'); await p.waitForSelector('#no-match:not([hidden])'); assert.match(await p.textContent('#no-match'), /Nothing in this collection/);
  await chip('Edit').click(); await p.fill('#group-name', 'Robot wars'); await p.keyboard.press('Enter'); await chip('Robot wars').waitFor(); assert.equal(groups.size, 2);
  await chip('New collection').click(); await p.keyboard.press('Escape'); assert.equal(groups.size, 2);
  // Deleting keeps the cards, and undo puts everything back
  await chip('Monsters').click(); await chip('Edit').click(); await p.click('#group-delete'); await p.waitForFunction(() => /Deleted Monsters/.test(document.getElementById('toast').textContent));
  assert.equal(rows.size, 4); assert.equal(rows.get(a).collection, null); assert.equal(await names(), 'Flare,Ember,Coal,Ash');
  await p.click('#toast button'); await chip('Monsters').waitFor(); await p.waitForTimeout(300); assert.equal(rows.get(a).collection, g);
  // Take one out again
  await p.check('[aria-label="Pick Ash to print"]'); await p.click('#to-move'); await p.screenshot({ path: out + '/c4-move.png' }); await p.getByRole('button', { name: 'No collection' }).click(); await p.waitForFunction(() => /taken out/.test(document.getElementById('toast').textContent)); assert.equal(rows.get(a).collection, null);
  // Deleted on another device while one of its cards is open: the card still saves
  await p.click('[aria-label="Open Coal"]'); groups.delete(g); for (const r of rows.values()) if (r.collection === g) r.collection = null;
  await p.evaluate(() => dispatchEvent(new Event('online'))); await p.waitForFunction(() => document.getElementById('f-collection').value === '');
  await p.fill('#f-atk', '5'); await p.waitForFunction(() => document.getElementById('saved').textContent === 'Saved'); assert.equal(rows.get(c).collection, null);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 380), 'sideways scroll');
  // An AI picture made on a phone stays on its card, through leaving, reopening and reloading
  await p.click('#ai-pic'); await p.waitForFunction(() => document.getElementById('style-left').textContent === '3 AI pictures left today'); await p.screenshot({ path: out + '/c5-left.png' });
  await p.tap('#style-sketch'); await p.waitForSelector('#no-pic:not([hidden])'); await p.screenshot({ path: out + '/c6-made.png' }); await p.waitForTimeout(6000);
  const made = rows.get(c).pic; assert.ok(made);
  await p.tap('#back'); await p.waitForSelector('#library:not([hidden])'); await p.tap('[aria-label="Open Coal"]'); await p.tap('#back'); await p.reload(); await p.waitForSelector('#grid li'); await p.waitForTimeout(500);
  assert.equal(rows.get(c).pic, made); assert.deepEqual(dropped, []);
  // None left
  left = 0; await p.click('[aria-label="Open Coal"]'); await p.click('#ai-pic'); await p.waitForFunction(() => /No AI pictures left/.test(document.getElementById('style-left').textContent)); assert.ok(await p.isDisabled('#style-sketch')); await p.click('#style-cancel');
}
(async () => {
  const only = process.argv[2] === 'collections', port = only ? 8124 : 8123;
  await new Promise(r => server.listen(port, r));
  const b = await chromium.launch(), errors = [];
  const go = async o => {
    const p = await (await b.newContext(o)).newPage();
    p.on('pageerror', e => errors.push(e.stack)); p.on('console', m => m.type() === 'error' && !/Failed to load|ERR_|WebSocket/.test(m.text()) && errors.push(m.text()));
    await p.route(SB + '/**', r => fake(r).catch(e => { errors.push(e.stack); r.abort().catch(() => {}); }));
    await p.goto(`http://localhost:${port}/`);
    return p;
  };
  const signIn = async (p, word = 'right') => { await p.fill('#login-email', user.email); await p.fill('#login-password', word); await p.click('#login-go'); };
  if (only) { await collections(go, signIn); assert.deepEqual(errors, []); console.log('collections good'); await b.close(); return server.close(); }
  const p = await go({ viewport: { width: 1100, height: 850 } }), docs = async () => [...rows];
  await p.waitForSelector('#login:not([hidden])'); await p.waitForTimeout(400); await p.screenshot({ path: out + '/0-login.png' });
  await signIn(p, 'wrong'); await p.waitForFunction(() => /isn't right/.test(document.getElementById('login-note').textContent));
  member = false; await signIn(p); await p.waitForFunction(() => /hasn't been added/.test(document.getElementById('login-note').textContent));
  member = true; await signIn(p);
  await p.waitForSelector('#empty:not([hidden])'); await p.waitForTimeout(500); await p.screenshot({ path: out + '/1-empty.png' });

  // Type a card in, draw on it
  await p.click('#new-first'); await p.fill('#f-name', 'Blazeshade'); await p.selectOption('#f-type1', 'Dark'); await p.selectOption('#f-type2', 'Fire');
  await p.fill('#f-atk', '7x0'); await p.fill('#f-def', '90'); await p.fill('#f-ability', '+20 damage to Fire types'); await p.selectOption('#f-rarity', 'Rare');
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
  assert.equal(d.atk, '70'); const pic0 = d.pic; assert.ok(blobs.has(pic0)); assert.equal((await docs()).length, 1);
  await p.screenshot({ path: out + '/3-editor.png' });

  // A change from another device shows up; a remove can be undone
  Object.assign([...rows.values()][0], { ability: 'Shadow bite', updated_at: Date.now() + 5 }); await p.evaluate(() => dispatchEvent(new Event('online')));
  await p.waitForFunction(() => document.getElementById('f-ability').value === 'Shadow bite');
  await p.click('#no-pic'); await p.click('#toast button'); await p.waitForTimeout(1000);
  assert.equal((await docs())[0][1].pic, pic0);
  await p.click('#draw'); await p.mouse.click(...at(.2, .2)); await p.keyboard.press('Escape'); await p.click('#sure-no'); await p.click('#pad-cancel'); await p.click('#sure-yes');
  await p.waitForSelector('#pad', { state: 'hidden' }); assert.equal(await p.evaluate(() => document.querySelectorAll('dialog[open]').length), 0);
  await p.goBack(); await p.waitForSelector('#library:not([hidden])'); // the phone's back gesture

  // Claude fills a card and draws it
  await p.click('#new'); await p.fill('#f-idea', 'a ghost lantern'); await p.fill('#f-name', 'Mine'); await p.click('#ai-fill');
  await p.waitForFunction(() => document.getElementById('f-ability').value.startsWith('Heals 10'));
  assert.equal(await p.inputValue('#f-name'), 'Mine');
  assert.ok(!asked[0].keys.includes('name')); assert.equal(asked[0].known.name, 'Mine');
  await p.click('#ai-pic'); await p.waitForTimeout(300); await p.screenshot({ path: out + '/11-style.png' }); await p.keyboard.press('Escape'); await p.waitForTimeout(100); assert.equal(asked.length, 1, 'cancelling must not ask the AI');
  await p.click('#ai-pic'); await p.click('#style-colour'); await p.waitForTimeout(300); await p.click('#making-stop'); await p.waitForSelector('#making', { state: 'hidden' }); assert.equal((await docs()).find(x => x[1].name === 'Mine')[1].pic, '');
  await p.click('#ai-pic'); await p.click('#style-sketch'); await p.waitForTimeout(400); await p.screenshot({ path: out + '/4-making.png' });
  await p.waitForSelector('#making', { state: 'hidden' }); await p.waitForTimeout(1500);
  assert.equal((await docs()).find(x => x[1].name === 'Mine')[1].pic.length, 40);
  assert.deepEqual(asked.slice(1).map(a => a.style), ['colour', 'sketch']);
  assert.ok(await p.evaluate(() => { const d = document.getElementById('card').getContext('2d').getImageData(100, 250, 800, 500).data; for (let i = 0; i < d.length; i += 4) if (Math.abs(d[i] - d[i + 1]) + Math.abs(d[i] - d[i + 2]) > 6) return false; return true; }), 'a sketch has no colour');
  aiError = 'daily_limit'; await p.click('[data-ai=ability]'); await p.waitForFunction(() => /More tomorrow/.test(document.getElementById('toast').textContent)); aiError = '';

  // Copy shares the picture; deleting the copy must not delete it
  await p.click('#copy'); await p.waitForTimeout(1200); assert.equal((await docs()).length, 2 + 1);
  await p.click('#delete'); await p.waitForTimeout(300); assert.equal((await docs()).length, 2);
  await p.waitForTimeout(10500); assert.deepEqual(dropped, []);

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
  const pdf = async n => { const [d] = await Promise.all([p.waitForEvent('download'), p.click('#save-pdf')]); await d.saveAs(out + n); };
  await pdf('/colour.pdf');
  await p.check('#ink-plain'); await p.check('#pics-off'); await p.waitForTimeout(400); await pdf('/trading-cards.pdf');

  // Phone, dark
  const m = await go({ viewport: { width: 380, height: 780 }, hasTouch: true, colorScheme: 'dark' });
  await signIn(m); await m.waitForSelector('#grid li'); assert.ok((await m.locator('#filter-type').boundingBox()).width > 130, 'filter squashed'); await m.waitForTimeout(600); await m.screenshot({ path: out + '/8-phone.png' });
  await m.click('#grid .open'); await m.waitForTimeout(400); await m.screenshot({ path: out + '/9-phone-edit.png', fullPage: true });
  assert.ok(await m.evaluate(() => document.documentElement.scrollWidth <= 380), 'sideways scroll');
  await m.click('#draw'); await m.waitForTimeout(300); await m.screenshot({ path: out + '/10-phone-pad.png' });
  await p.click('#print-back'); await p.click('#clear-picks'); await p.click('#sign-out'); await p.waitForSelector('#login:not([hidden])'); assert.equal(await p.locator('#grid li').count(), 0);
  assert.deepEqual(errors, []);
  console.log('all good'); await b.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
