{
  let cards = [], loaded = false, view = 'login';
  let card = null, id = null, dirty = false, saving = null, picking = null, timer = 0, oldPics = new Set();
  let groups = [], group = ''; // collections, and the one being looked at ('' is all cards)
  let picks = new Set(), counts = new Map(), blanks = 0, printFrom = 'library';
  const thumbs = new Map();
  const TEXT = ['idea', 'name', 'type1', 'type2', 'atk', 'def', 'ability', 'rarity', 'collection'];

  const body = c => Object.fromEntries([...FIELDS, 'collection'].map(f => [f, String(c[f] ?? '')]));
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
    for (const v of ['login', 'library', 'editor', 'print']) $(v).hidden = v !== name;
    scrollTo(0, 0);
  }
  // Opening a screen adds a step to the browser's history, so the phone's back gesture works like the back arrow.
  function open(name) { if (view !== name) history.pushState({ screen: name }, ''); show(name); }
  let ignorePop = false;
  addEventListener('popstate', async e => {
    if (ignorePop) { ignorePop = false; return; }
    const from = view;
    if (from === 'library' || from === 'login') { if (e.state?.screen) history.back(); return; }
    if (from === 'editor' && !await leave()) return history.pushState({ screen: from }, '');
    if (from === 'print' && printFrom === 'editor' && card) { fields(); show('editor'); paint(); } else { show('library'); library(); }
  });
  function whyNot(e) {
    switch (e?.code) {
      case 'cancelled': return '';
      case 'no_key': case 'bad_key': return "The AI isn't set up yet. A grown-up needs to add the OpenAI key.";
      case 'no_credit': return 'The AI credit has run out. A grown-up needs to top it up.';
      case 'daily_limit': return "That's all the AI goes for today. More tomorrow!";
      case 'rate_limited': return 'The AI is busy. Try again in a minute.';
      case 'refused': return "The AI couldn't make that one. Try a different idea.";
      case 'not_member': return 'Sign in again, then try once more.';
      default: return "That didn't work. Try again.";
    }
  }

  // ---------- library ----------
  function matches(c) {
    const q = $('search').value.trim().toLowerCase(), t = $('filter-type').value;
    return (!group || c.collection === group) && (!q || [c.name, c.ability].some(s => String(s).toLowerCase().includes(q))) && (!t || c.type1 === t || c.type2 === t);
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
    $('groups').hidden = !cards.length && !groups.length;
    $('no-match').hidden = !cards.length || shown.length > 0;
    $('no-match').textContent = group && !cards.some(c => c.collection === group) ? 'Nothing in this collection yet. Press New card, or go to All cards, tick some and press Move.' : 'No cards match that.';
    chips();
    for (const k of thumbs.keys()) if (!cards.some(c => c.id === k)) thumbs.delete(k);
    const want = shown.map(thumb), grid = $('grid');
    if (want.length !== grid.children.length || want.some((li, i) => li !== grid.children[i])) grid.replaceChildren(...want);
    bar();
  }

  // ---------- collections ----------
  function chips() {
    const chip = (text, on, click, icon) => {
      const b = document.createElement('button');
      b.className = 'chip'; b.textContent = text; b.onclick = click;
      if (icon) b.dataset.icon = icon; else b.setAttribute('aria-pressed', on);
      return b;
    };
    const go = to => () => { group = to; library(); };
    const at = $('groups').contains(document.activeElement) && document.activeElement.textContent;
    $('groups').replaceChildren(chip('All cards', !group, go('')), ...groups.flatMap(g => [chip(g.name, group === g.id, go(g.id)), ...(group === g.id ? [chip('Edit', false, editGroup, 'edit')] : [])]),
      chip('New collection', false, async () => { const g = await newGroup(); if (g) { group = g; library(); } }, 'create_new_folder'));
    if (at) [...$('groups').children].find(b => b.textContent === at)?.focus();
  }
  // Asks for a name. Resolves to the name, 'delete' as {gone: true}, or null if cancelled.
  function askName(old) {
    const d = $('name-group'), input = $('group-name');
    $('group-title').textContent = old ? 'Edit collection' : 'New collection';
    input.value = old ?? ''; $('group-delete').hidden = $('group-note').hidden = old === undefined;
    d.showModal(); input.select();
    return new Promise(done => {
      const end = v => { d.onclose = null; d.close(); done(v); };
      $('group-form').onsubmit = e => { e.preventDefault(); const name = input.value.trim(); if (name) end({ name }); };
      $('group-cancel').onclick = () => end(null);
      $('group-delete').onclick = () => end({ gone: true });
      d.onclose = () => done(null);
    });
  }
  async function newGroup() {
    const got = await askName();
    if (!got) return null;
    const g = { id: store.newId(), name: got.name, created_at: Date.now() };
    try { await store.saveCollection(g); return g.id; }
    catch { toast("The collection didn't save. Check the internet and try again."); return null; }
  }
  async function editGroup() {
    const g = groups.find(g => g.id === group), got = g && await askName(g.name);
    if (!got) return;
    try {
      if (!got.gone) return await store.saveCollection({ ...g, name: got.name });
      const inside = cards.filter(c => c.collection === g.id).map(c => c.id);
      await store.removeCollection(g.id);
      toast(`Deleted ${g.name}. Its cards are in All cards.`, async () => {
        try { await store.saveCollection(g); if (inside.length) await store.move(inside, g.id); } catch { toast("The collection couldn't be brought back."); }
      });
    } catch { toast("That didn't save. Check the internet and try again."); }
  }
  async function movePicks() {
    const d = $('move-to'), ids = [...picks];
    let to = await new Promise(done => {
      const end = v => { d.onclose = null; d.close(); done(v); };
      const item = (text, icon, v) => { const b = document.createElement('button'); b.className = 'text'; b.dataset.icon = icon; b.textContent = text; b.onclick = () => end(v); return b; };
      $('move-list').replaceChildren(...groups.map(g => item(g.name, 'folder', g.id)), item('New collection', 'create_new_folder', 'new'),
        ...(groups.length ? [item('No collection', 'close', '')] : []));
      $('move-cancel').onclick = () => end(null);
      d.onclose = () => done(null);
      d.showModal();
    });
    if (to === 'new') to = await newGroup();
    if (to === null) return;
    try {
      await store.move(ids, to);
      picks.clear(); library();
      const where = groups.find(g => g.id === to)?.name;
      toast(`${ids.length === 1 ? '1 card' : ids.length + ' cards'} ${where ? 'moved to ' + where : 'taken out'}.`);
    } catch { toast("The cards weren't moved. Check the internet and try again."); }
  }
  function groupChoices() {
    const el = $('f-collection'), key = JSON.stringify(groups);
    el.parentElement.hidden = !groups.length;
    if (el.dataset.key === key) return;
    el.dataset.key = key;
    el.replaceChildren(new Option('None', ''), ...groups.map(g => new Option(g.name, g.id)));
    if (card) el.value = card.collection ?? '';
  }

  function onCards(list) {
    loaded = true;
    groups = [...store.collections];
    const known = i => groups.some(g => g.id === i);
    if (!known(group)) group = '';
    if (card?.collection && !known(card.collection)) card.collection = ''; // deleted on another device
    groupChoices();
    cards = list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    picks = new Set([...picks].filter(p => cards.some(c => c.id === p)));
    library();
    // The open card changed on another device: take it, unless there are unsaved changes here.
    const now = cards.find(c => c.id === id);
    if (view === 'editor' && now && !dirty && !saving && (now.updatedAt || 0) > (card.updatedAt || 0)) { Object.assign(card, now); fields(); paint(); }
  }

  // ---------- editor ----------
  function edit(c) {
    card = c ? { ...blankCard(), ...c } : { ...blankCard(), collection: group, createdAt: Date.now() };
    id = c?.id ?? null; dirty = false; oldPics = new Set();
    $('saved').textContent = '';
    fields(); open('editor'); paint();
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
    fields(); paint();
    if (!id && isEmpty(card)) return; // nothing worth saving yet
    dirty = true;
    if (!id) { id = store.newId(); fields(); }
    $('saved').textContent = 'Saving…';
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
    try { await saving; if (into === card && !dirty) $('saved').textContent = 'Saved'; }
    catch (e) {
      if (into === card) { dirty = true; $('saved').textContent = 'Not saved yet'; timer = setTimeout(flush, 6000); store.load(); }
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
    } catch {
      $('saved').textContent = '';
      toast("The picture didn't save. Check the internet and try again.");
    }
  }

  // ---------- AI ----------
  const AI = ['name', 'type1', 'type2', 'rarity', 'atk', 'def', 'ability'];
  async function invent(keys, fresh, btn) {
    const on = card, known = Object.fromEntries(AI.filter(k => card[k] && !(fresh && keys.includes(k))).map(k => [k, card[k]]));
    const avoid = keys.includes('name') ? [...new Set([card.name, ...cards.slice(0, 59).map(c => c.name)])].filter(Boolean) : [];
    const buttons = [...document.querySelectorAll('#form button.ai, .ideas button, #ai-pic')], was = btn.textContent;
    buttons.forEach(b => b.disabled = true); btn.textContent = 'Thinking…';
    try {
      const got = await store.ask({ action: 'ideas', keys, known, avoid, idea: card.idea, old: keys.length === 1 ? card[keys[0]] : '' });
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
      if (!Object.keys(patch).length) throw {};
      document.activeElement?.blur();
      apply(patch, keys.length === 1 ? 'Here’s a new one.' : 'Done! Change anything you like.');
    } catch (e) { const w = whyNot(e); if (w) toast(w); }
    finally { buttons.forEach(b => b.disabled = false); btn.textContent = was; }
  }
  async function generatePic() {
    if (!card.idea && !card.name && !card.type1) return toast('Say what it looks like in the idea box first.');
    const on = card, about = Object.fromEntries(['idea', 'name', 'type1', 'type2', 'ability', 'rarity'].filter(k => card[k]).map(k => [k, card[k]]));
    const style = await making.choose();
    if (!style) return;
    try {
      const canvas = await making.open(about, style);
      if (on === card) await setPic(canvas, style === 'sketch' ? 'Here’s your sketch. Press Draw picture to colour it, or print it.' : 'Here’s your picture. Press Draw picture to add to it.');
    } catch (e) { const w = whyNot(e); if (w) toast(w); }
  }

  // ---------- print ----------
  function openPrint(ids, from) {
    printFrom = from;
    counts = new Map(ids.map(i => [i, 1]));
    blanks = ids.length ? 0 : 9;
    open('print'); sheets();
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
      store.saveFile('trading-cards.pdf', pdf);
      toast('PDF saved. Print it at 100% size.');
    } catch {
      toast("The PDF didn't save. Try again.");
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
  $('back').onclick = $('print-back').onclick = () => history.back();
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
    ignorePop = true; history.back();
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
  $('ai-fill').onclick = e => {
    // A single-type creature is a finished choice, so an empty second type alone is not a gap.
    const gaps = AI.filter(k => !card[k] && (k !== 'type2' || !card.type1));
    gaps.length ? invent(gaps, false, e.target) : toast('Nothing is empty. Press New idea next to a bit you want to change.');
  };
  $('ai-all').onclick = e => invent(AI, true, e.target);
  document.querySelectorAll('[data-ai]').forEach(b => b.onclick = () => invent([b.dataset.ai], true, b));

  $('search').oninput = $('filter-type').onchange = library;
  $('pick-all').onclick = () => {
    const shown = cards.filter(matches), all = shown.every(c => picks.has(c.id));
    shown.forEach(c => all ? picks.delete(c.id) : picks.add(c.id));
    library();
  };
  $('clear-picks').onclick = () => { picks.clear(); library(); };
  $('to-move').onclick = movePicks;
  $('to-print').onclick = () => openPrint(cards.filter(c => picks.has(c.id)).map(c => c.id), 'library');
  $('print-one').onclick = async () => {
    if (!id) return openPrint([], 'editor');
    if (await leave()) openPrint([id], 'editor');
  };
  document.querySelectorAll('#options input').forEach(i => i.onchange = () => sheets());
  $('save-pdf').onclick = savePdf;
  addEventListener('pagehide', () => { if (dirty) flush(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && dirty) flush(); });

  $('login-form').onsubmit = async e => {
    e.preventDefault();
    const btn = $('login-go');
    btn.disabled = true; $('login-note').textContent = 'Signing in…';
    try { await store.signIn($('login-email').value.trim(), $('login-password').value); $('login-password').value = ''; }
    catch (err) { $('login-note').textContent = err?.code === 'invalid_credentials' ? "That email or password isn't right." : "Couldn't sign in. Check the internet and try again."; }
    finally { btn.disabled = false; }
  };
  $('sign-out').onclick = () => store.signOut();

  // ---------- start ----------
  function who(state) {
    if (state === 'in') { if (view === 'login') show('library'); return; }
    clearTimeout(timer);
    cards = []; groups = []; group = ''; loaded = false; card = null; id = null; dirty = false; picks.clear(); thumbs.clear();
    $('grid').replaceChildren(); $('loading').hidden = false; $('empty').hidden = $('groups').hidden = true;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    $('login-note').textContent = state === 'stranger' ? "This login hasn't been added to TCG Creator yet." : '';
    show('login'); bar();
  }
  const faces = () => { for (const c of ['empty-card', 'login-card']) drawCard($(c).getContext('2d'), BLANK, null, { s: 10 }); };
  faces();
  history.replaceState(null, '');
  store.start(who, onCards, text => { $('notice').textContent = text; $('notice').hidden = !text; });
  Promise.all(['10px "Lilita One"', '700 10px Nunito', '800 10px Nunito'].map(f => document.fonts.load(f))).catch(() => {}).then(() => {
    faces(); thumbs.forEach(t => t.key = ''); library();
    if (view === 'editor') paint();
    if (view === 'print') sheets();
  });
}
