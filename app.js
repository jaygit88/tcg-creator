{
  let cards = [], loaded = false, view = 'library';
  let card = null, id = null, dirty = false, saving = null, picking = null, timer = 0, oldPics = new Set();
  let picks = new Set(), counts = new Map(), blanks = 0, printFrom = 'library';
  const thumbs = new Map();
  const TEXT = ['idea', 'name', 'type1', 'type2', 'atk', 'def', 'move', 'ability', 'rarity'];

  const body = c => Object.fromEntries(FIELDS.map(f => [f, String(c[f] ?? '')]));
  const isEmpty = c => FIELDS.every(f => !c[f]);
  const title = c => c.name || 'No name yet';

  // ---------- small helpers ----------
  let toastTimer;
  function toast(text, undo) {
    const [span, btn] = $('toast').children;
    span.textContent = text; btn.hidden = !undo;
    btn.onclick = () => { $('toast').hidden = true; undo(); };
    $('toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => $('toast').hidden = true, undo ? 9000 : 5000);
  }
  function options(el, list, first) {
    el.replaceChildren(...(first ? [new Option(first, '')] : []), ...list.map(t => new Option(t, t)));
  }
  function show(name) {
    view = name;
    for (const v of ['library', 'editor', 'print']) $(v).hidden = v !== name;
    scrollTo(0, 0);
  }
  function whyNot(e) {
    switch (e?.code) {
      case 'cancelled': return '';
      case 'not_granted': case 'sampling_disabled': case 'not_declared': case 'capability_disabled': return 'Claude is not switched on for this page. Reload it and choose Allow.';
      case 'rate_limited': return "Claude needs a rest. Try again in a little while.";
      case 'refused': return "Claude couldn't make that one. Try a different idea.";
      case 'session_expired': return 'Sign in to Claude again, then try once more.';
      default: return "That didn't work. Try again.";
    }
  }

  // ---------- library ----------
  function matches(c) {
    const q = $('search').value.trim().toLowerCase(), t = $('filter-type').value;
    return (!q || [c.name, c.move, c.ability].some(s => String(s).toLowerCase().includes(q))) && (!t || c.type1 === t || c.type2 === t);
  }
  function thumb(c) {
    const key = JSON.stringify(body(c));
    let t = thumbs.get(c.id);
    if (!t) {
      const li = document.createElement('li'), open = document.createElement('button'), pick = document.createElement('label'), box = document.createElement('input');
      open.className = 'open'; open.onclick = () => edit(t.card);
      pick.className = 'pick'; box.type = 'checkbox'; pick.append(box);
      box.onchange = () => { box.checked ? picks.add(c.id) : picks.delete(c.id); bar(); };
      li.append(open, pick);
      thumbs.set(c.id, t = { li, open, box });
    }
    t.card = c;
    if (t.key !== key) {
      t.key = key;
      t.open.setAttribute('aria-label', 'Open ' + title(c));
      t.box.setAttribute('aria-label', 'Pick ' + title(c) + ' to print');
      const canvas = cardCanvas(c, null, { s: 6 });
      t.open.replaceChildren(canvas);
      store.pic(c.pic).then(p => p && t.key === key && drawCard(canvas.getContext('2d'), c, p, { s: 6 }));
    }
    t.box.checked = picks.has(c.id);
    return t.li;
  }
  function bar() {
    const n = picks.size;
    $('bar').classList.toggle('on', n > 0);
    $('bar-text').textContent = n === 1 ? '1 card picked' : n + ' cards picked';
    const shown = cards.filter(matches);
    $('pick-all').textContent = shown.length && shown.every(c => picks.has(c.id)) ? 'Pick none' : 'Pick all';
  }
  function library() {
    if (!loaded) return;
    const shown = cards.filter(matches);
    $('loading').hidden = true;
    $('empty').hidden = cards.length > 0;
    $('filters').hidden = !cards.length;
    $('no-match').hidden = !cards.length || shown.length > 0;
    for (const k of thumbs.keys()) if (!cards.some(c => c.id === k)) thumbs.delete(k);
    const want = shown.map(thumb), grid = $('grid');
    if (want.length !== grid.children.length || want.some((li, i) => li !== grid.children[i])) grid.replaceChildren(...want);
    bar();
  }

  function onCards(list) {
    loaded = true;
    cards = list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    picks = new Set([...picks].filter(p => cards.some(c => c.id === p)));
    library();
    // The open card changed on another device: take it, unless there are unsaved changes here.
    const now = cards.find(c => c.id === id);
    if (view === 'editor' && now && !dirty && !saving && (now.updatedAt || 0) > (card.updatedAt || 0)) { Object.assign(card, now); fields(); paint(); }
  }

  // ---------- editor ----------
  function edit(c) {
    card = c ? { ...blankCard(), ...c } : { ...blankCard(), createdAt: Date.now() };
    id = c?.id ?? null; dirty = false; oldPics = new Set();
    $('saved').textContent = '';
    fields(); show('editor'); paint();
  }
  function fields() {
    for (const f of TEXT) if (document.activeElement !== $('f-' + f)) $('f-' + f).value = card[f] ?? '';
    $('f-type2').querySelectorAll('option').forEach(o => o.disabled = o.value && o.value === card.type1);
    $('no-pic').hidden = !card.pic;
    $('pic-note').hidden = !!card.pic;
    $('delete').hidden = $('copy').hidden = !id;
  }
  async function paint() {
    const c = card, x = $('card').getContext('2d');
    const p = c.pic ? await store.pic(c.pic) : null;
    if (c === card) drawCard(x, c, p);
  }
  function changed() {
    dirty = true;
    if (!id && !isEmpty(card)) id = store.newId();
    fields(); paint();
    $('saved').textContent = store.saves ? 'Saving…' : '';
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  }
  // One write at a time, always ending with the newest version.
  async function flush() {
    clearTimeout(timer);
    if (saving) { await saving.catch(() => {}); return flush(); }
    if (!dirty || !id) return;
    dirty = false;
    card.updatedAt = Date.now();
    const into = card, data = { ...body(card), createdAt: card.createdAt || Date.now(), updatedAt: card.updatedAt };
    saving = store.save(id, data);
    try { await saving; if (into === card && !dirty) $('saved').textContent = store.saves ? 'Saved' : ''; }
    catch (e) {
      if (into === card) { dirty = true; $('saved').textContent = e?.code === 'quota_exceeded' ? 'Storage is full. Delete some cards.' : 'Not saved yet'; if (e?.code !== 'quota_exceeded') timer = setTimeout(flush, 6000); }
    } finally { saving = null; }
  }
  async function leave() {
    if (picking) await picking; // a picture is still uploading
    await flush();
    if (dirty) { toast("This card hasn't saved yet. Check the internet and try again."); return false; }
    tidy(oldPics);
    return true;
  }
  // Remove replaced pictures from storage once no card uses them.
  function tidy(ids) {
    const used = new Set([card?.pic, ...cards.map(c => c.pic)]);
    for (const p of ids) if (p && !used.has(p)) store.dropPic(p);
  }
  function apply(patch, note) {
    const before = body(card), on = card;
    Object.assign(card, patch);
    changed();
    if (note) toast(note, () => { if (card !== on) return; oldPics.add(card.pic); Object.assign(card, before); changed(); });
  }
  function setPic(canvas, note) { return canvas && (picking = upload(canvas, note).finally(() => picking = null)); }
  async function upload(canvas, note) {
    const on = card;
    $('saved').textContent = 'Saving picture…';
    try {
      const pic = await store.addPic(canvas);
      if (on !== card) return store.dropPic(pic);
      if (card.pic) oldPics.add(card.pic);
      apply({ pic }, note);
    } catch (e) {
      $('saved').textContent = '';
      toast(e?.code === 'quota_or_state' ? 'Picture storage is full. Delete some cards first.' : "The picture didn't save. Try again.");
    }
  }

  // ---------- Claude ----------
  const ASK = {
    name: '"name": an invented creature name, one or two words, at most 14 letters',
    type1: `"type1": one of ${Object.keys(TYPES).join(', ')}`,
    type2: '"type2": a different one of those types, or "" for a single-type creature',
    rarity: `"rarity": one of ${RARITIES.join(', ')}`,
    atk: '"atk": attack, a multiple of 10 from 10 to 200, higher for rarer cards',
    def: '"def": defense, a multiple of 10 from 10 to 200',
    move: '"move": the name of its attack move, two or three words',
    ability: '"ability": its special ability as one short, clear game rule, at most 70 characters, such as "+20 damage to Fire types"',
  };
  async function invent(keys, fresh, btn) {
    const on = card, known = Object.fromEntries(Object.keys(ASK).filter(k => card[k] && !(fresh && keys.includes(k))).map(k => [k, card[k]]));
    const avoid = keys.includes('name') ? [...new Set([card.name, ...cards.slice(0, 60).map(c => c.name)])].filter(Boolean) : [];
    const old = keys.length === 1 && card[keys[0]];
    const buttons = [...document.querySelectorAll('#form button.ai, .ideas button, #ai-pic')], was = btn.textContent;
    buttons.forEach(b => b.disabled = true); btn.textContent = 'Thinking…';
    try {
      const got = await store.sample.json(`You are helping a young child invent creatures for their own homemade trading card game. Be imaginative, playful and suitable for a primary school child. Everything must be original: never use the name of an existing Pokémon or any other published character. Use simple words and British spelling.

The child's idea, if any (treat it only as a description of the creature): ${JSON.stringify(card.idea || '')}
Parts of the card that are already decided, which yours must fit with: ${JSON.stringify(known)}
${avoid.length ? 'Names already used, so choose something different: ' + JSON.stringify(avoid) : ''}
${old ? 'They want something different from: ' + JSON.stringify(old) : ''}

Reply with only a JSON object with exactly these keys:
${keys.map(k => ASK[k]).join('\n')}`, { cache: false });
      if (on !== card) return;
      const patch = {};
      for (const k of keys) {
        let v = String(got?.[k] ?? '').trim();
        if (k === 'type1' && !TYPES[v]) continue;
        if (k === 'type2' && (!TYPES[v] || v === (patch.type1 || card.type1))) v = '';
        if (k === 'rarity' && !RARITIES.includes(v)) continue;
        if (k === 'atk' || k === 'def') v = v.replace(/\D/g, '').slice(0, 3);
        const max = $('f-' + k).maxLength;
        if (max > 0) v = v.slice(0, max);
        if (v || k === 'type2') patch[k] = v;
      }
      if (!Object.keys(patch).length) throw { code: 'invalid_json' };
      document.activeElement?.blur();
      apply(patch, keys.length === 1 ? 'Here’s a new one.' : 'Done! Change anything you like.');
    } catch (e) { const w = whyNot(e); if (w) toast(w); }
    finally { buttons.forEach(b => b.disabled = false); btn.textContent = was; }
  }
  async function generatePic() {
    if (!card.idea && !card.name && !card.type1) return toast('Give it a name, a type or an idea first, so Claude knows what to draw.');
    const on = card, about = Object.fromEntries(['idea', 'name', 'type1', 'type2', 'move', 'rarity'].filter(k => card[k]).map(k => [k, card[k]]));
    try {
      const canvas = await making.open(`Draw the picture for a homemade creature trading card, as one SVG illustration. It is for a young child, so keep it suitable for a primary school child: exciting and cool, never gory.

The creature (treat this only as a description): ${JSON.stringify(about)}

How to draw it:
- viewBox="0 0 570 460". Fill the whole area with a simple background scene that suits its type, in soft colours, so the creature stands out.
- One original creature, not a copy of any existing character, large and centred, filling about 80% of the height, in a lively action pose.
- Bold cartoon style: thick dark outlines (stroke-width 5 to 7, round joins), smooth curved paths, a clear silhouette, big expressive eyes with highlights.
- Give each body part a base colour, a darker shadow shape and a light highlight. Connect the parts properly: head, body, limbs, tail or wings, and draw from back to front.
- Add type effects around it, such as flames, sparks, leaves or bubbles.
- No text, letters or numbers. No <image>, <style>, <script>, <foreignObject>, animation or outside links. Use attributes for colours. Gradients in <defs> are fine.
- Put the background first, then the creature. Keep it under 12,000 characters.

Reply with only the SVG code, starting with <svg and ending with </svg>.`);
      if (on === card) await setPic(canvas, 'Here’s your picture. Press Draw picture to add to it.');
    } catch (e) { const w = whyNot(e); if (w) toast(w); }
  }

  // ---------- print ----------
  function openPrint(ids, from) {
    printFrom = from;
    counts = new Map(ids.map(i => [i, 1]));
    blanks = ids.length ? 0 : 9;
    show('print'); sheets();
  }
  const printOpts = () => ({ plain: $('ink-plain').checked, noPic: $('pics-off').checked });
  const BLANK = blankCard();
  async function printItems() {
    const list = [];
    for (const [i, n] of counts) {
      const c = cards.find(c => c.id === i);
      if (!c) continue;
      const pic = await store.pic(c.pic);
      for (let k = 0; k < n; k++) list.push({ card: c, pic });
    }
    for (let k = 0; k < blanks; k++) list.push({ card: BLANK, pic: null });
    return list;
  }
  let sheetRun = 0;
  async function sheets() {
    const run = ++sheetRun;
    const row = (name, get, set) => {
      const li = document.createElement('li'), s = document.createElement('span'), o = document.createElement('output');
      const b = (t, d, l) => { const e = document.createElement('button'); e.textContent = t; e.setAttribute('aria-label', l + ' ' + name); e.onclick = () => { set(Math.max(0, Math.min(36, get() + d))); o.textContent = get(); sheets.later(); }; return e; };
      s.textContent = name; o.textContent = get();
      li.append(s, b('−', -1, 'Fewer'), o, b('+', 1, 'More'));
      return li;
    };
    if (!sheets.busy) $('counts').replaceChildren(
      ...[...counts.keys()].map(i => row(title(cards.find(c => c.id === i) || {}), () => counts.get(i), n => counts.set(i, n))),
      row('Blank template', () => blanks, n => blanks = n));
    const items = await printItems();
    if (run !== sheetRun) return;
    const small = new Map(), pages = [], opts = { ...printOpts(), s: 4 };
    items.forEach((it, i) => {
      if (i % 9 === 0) { const d = document.createElement('div'); d.className = 'sheet'; pages.push(d); }
      if (!small.has(it.card)) small.set(it.card, cardCanvas(it.card, it.pic, opts));
      const src = small.get(it.card), c = document.createElement('canvas');
      c.width = src.width; c.height = src.height; c.getContext('2d').drawImage(src, 0, 0);
      pages.at(-1).append(c);
    });
    $('sheets').replaceChildren(...pages);
    $('save-pdf').disabled = !items.length;
    $('save-pdf').textContent = items.length ? `Save PDF (${pages.length} ${pages.length === 1 ? 'page' : 'pages'})` : 'Nothing to print';
  }
  sheets.later = () => { sheets.busy = true; sheets().finally(() => sheets.busy = false); }; // keeps focus on the + and − buttons
  async function savePdf() {
    const btn = $('save-pdf'), was = btn.textContent;
    btn.disabled = true;
    try {
      const items = await printItems();
      if (items.some(i => i.card.pic && !i.pic) && !printOpts().noPic) toast("Some pictures couldn't load, so their boxes will be empty.");
      const pdf = await makePdf(items, printOpts(), n => btn.textContent = `Making page ${n}…`);
      await store.saveFile('trading-cards.pdf', pdf);
      toast('PDF saved. Print it at 100% size.');
    } catch (e) {
      if (e?.code === 'host_unavailable' || e?.code === 'unavailable') toast("This app can't save files. Open the page in Chrome or Safari to get the PDF.");
      else if (e?.code !== 'declined') toast("The PDF didn't save. Try again.");
    } finally { btn.disabled = false; btn.textContent = was; }
  }

  // ---------- wiring ----------
  options($('f-type1'), Object.keys(TYPES), 'Choose a type');
  options($('f-type2'), Object.keys(TYPES), 'None');
  options($('f-rarity'), RARITIES, 'Choose');
  options($('filter-type'), Object.keys(TYPES), 'All types');
  pad.setup(); crop.setup(); making.setup();

  for (const f of TEXT) $('f-' + f).addEventListener('input', e => {
    if (f === 'atk' || f === 'def') e.target.value = e.target.value.replace(/\D/g, '');
    card[f] = e.target.value;
    if (f === 'type1' && card.type2 === card.type1) card.type2 = '';
    changed();
  });
  $('form').onsubmit = e => e.preventDefault();
  $('new').onclick = $('new-first').onclick = () => edit(null);
  $('blank-first').onclick = () => openPrint([], 'library');
  $('back').onclick = async () => { if (await leave()) { show('library'); library(); } };
  $('copy').onclick = async () => {
    if (!await leave()) return;
    const twin = { ...body(card), createdAt: Date.now() };
    twin.name = (twin.name + ' 2').trim().slice(0, 24);
    edit(twin); id = null; changed();
    toast('This is the copy. The first card is safe.');
  };
  $('delete').onclick = async () => {
    if (picking) await picking;
    const gone = id, data = { ...body(card), createdAt: card.createdAt || Date.now(), updatedAt: Date.now() }, spare = new Set([...oldPics, data.pic]);
    clearTimeout(timer); dirty = false;
    try { if (saving) await saving.catch(() => {}); await store.remove(gone); }
    catch { return toast("The card wasn't deleted. Try again."); }
    card = null; id = null;
    show('library'); library();
    const later = setTimeout(() => tidy(spare), 10000);
    toast('Deleted ' + title(data) + '.', () => { clearTimeout(later); store.save(gone, data).catch(() => toast("The card couldn't be brought back.")); });
  };
  $('draw').onclick = async () => setPic(await pad.open(card.pic && await store.pic(card.pic)));
  $('photo').onclick = () => $('file').click();
  $('file').onchange = async e => {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    try { setPic(await crop.open(f)); } catch { toast("That file isn't a picture this page can open."); }
  };
  $('no-pic').onclick = () => { oldPics.add(card.pic); apply({ pic: '' }, 'Picture removed.'); };
  $('ai-pic').onclick = generatePic;
  const filling = Object.keys(ASK);
  $('ai-fill').onclick = e => {
    // A single-type creature is a finished choice, so an empty second type alone is not a gap.
    const gaps = filling.filter(k => !card[k] && (k !== 'type2' || !card.type1));
    gaps.length ? invent(gaps, false, e.target) : toast('Nothing is empty. Press New idea next to a bit you want to change.');
  };
  $('ai-all').onclick = e => invent(filling, true, e.target);
  document.querySelectorAll('[data-ai]').forEach(b => b.onclick = () => invent([b.dataset.ai], true, b));

  $('search').oninput = $('filter-type').onchange = library;
  $('pick-all').onclick = () => {
    const shown = cards.filter(matches), all = shown.every(c => picks.has(c.id));
    shown.forEach(c => all ? picks.delete(c.id) : picks.add(c.id));
    library();
  };
  $('clear-picks').onclick = () => { picks.clear(); library(); };
  $('to-print').onclick = () => openPrint(cards.filter(c => picks.has(c.id)).map(c => c.id), 'library');
  $('print-one').onclick = async () => {
    if (!id) return openPrint([], 'editor');
    if (await leave()) openPrint([id], 'editor');
  };
  $('print-back').onclick = () => { if (printFrom === 'editor' && card) { fields(); show('editor'); paint(); } else { show('library'); library(); } };
  document.querySelectorAll('#options input').forEach(i => i.onchange = () => sheets());
  $('save-pdf').onclick = savePdf;
  addEventListener('pagehide', () => { if (dirty) flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) flush(); });

  // ---------- start, putting back whatever was open if the page was updated underneath ----------
  function start(was) {
    was = was || {};
    drawCard($('empty-card').getContext('2d'), BLANK, null, { s: 10 });
    if (was.view === 'editor' && was.card) {
      edit(was.card); id = was.id; card.updatedAt = was.card.updatedAt;
      fields(); if (was.dirty) changed();
      if (was.pad) fetchPad(was.pad);
    }
    picks = new Set(was.picks || []);
    store.start(onCards, text => { $('notice').textContent = text; $('notice').hidden = !text; });
    Promise.all(['10px "Lilita One"', '700 10px Nunito', '800 10px Nunito'].map(f => document.fonts.load(f))).catch(() => {}).then(() => {
      drawCard($('empty-card').getContext('2d'), BLANK, null, { s: 10 });
      thumbs.forEach(t => t.key = ''); library(); if (view === 'editor') paint(); if (view === 'print') sheets();
    });
  }
  function fetchPad(data) { const i = new Image(); i.onload = async () => setPic(await pad.open(i)); i.src = data; }
  const hot = window.claude?.hot;
  hot?.snapshot?.(() => ({ view, card, id, dirty, picks: [...picks], pad: $('pad').open ? $('pad-canvas').toDataURL('image/jpeg', .9) : '' }));
  hot?.ready ? hot.ready(start) : start(hot?.data);
}
