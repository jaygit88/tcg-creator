// Three ways to make a picture: the drawing pad, a photo, or AI. Each resolves to a canvas, or null if cancelled.
const $ = id => document.getElementById(id);

const pad = {
  colours: ['#17171b', '#ffffff', '#8a8a92', '#7a4a2b', '#d92b25', '#f47b20', '#ffd52e', '#3fa535', '#2fb8c6', '#2563eb', '#7b3fc4', '#f26aa5', '#f7c9a0'],
  tool: 'pen', colour: '#17171b', undo: [], redo: [], finish: null,

  open(start) {
    const c = $('pad-canvas'), x = this.x = c.getContext('2d', { willReadFrequently: true });
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    if (start) x.drawImage(start, 0, 0, c.width, c.height);
    this.undo = []; this.redo = []; this.sawPen = false; this.stroke = null;
    this.buttons();
    $('pad').showModal();
    return new Promise(r => this.finish = r);
  },
  close(result) { const done = this.finish; this.finish = null; $('pad').close(); done?.(result); },
  leave() { this.undo.length ? $('sure').showModal() : this.close(null); },
  grab() { return this.x.getImageData(0, 0, PIC.w, PIC.h); },
  remember() { this.undo.push(this.grab()); if (this.undo.length > 15) this.undo.shift(); this.redo = []; this.buttons(); },
  step(from, to) { if (!from.length) return; to.push(this.grab()); this.x.putImageData(from.pop(), 0, 0); this.buttons(); },
  buttons() { $('pad-undo').disabled = !this.undo.length; $('pad-redo').disabled = !this.redo.length; },
  at(e) { const r = $('pad-canvas').getBoundingClientRect(); return [(e.clientX - r.left) * PIC.w / r.width, (e.clientY - r.top) * PIC.h / r.height]; },

  fill(px, py) {
    const img = this.grab(), d = new Uint32Array(img.data.buffer), W = PIC.w, H = PIC.h, b = img.data;
    const start = (py | 0) * W + (px | 0), o = start * 4, [r0, g0, b0] = [b[o], b[o + 1], b[o + 2]];
    const n = parseInt(this.colour.slice(1), 16), to = (255 << 24 | (n & 255) << 16 | (n >> 8 & 255) << 8 | n >> 16) >>> 0;
    const seen = new Uint8Array(W * H), stack = [start];
    seen[start] = 1;
    const same = i => Math.abs(b[i * 4] - r0) + Math.abs(b[i * 4 + 1] - g0) + Math.abs(b[i * 4 + 2] - b0) < 150;
    const out = [];
    while (stack.length) {
      const i = stack.pop(), cx = i % W;
      out.push(i);
      for (const j of [cx > 0 && i - 1, cx < W - 1 && i + 1, i - W, i + W])
        if (j !== false && j >= 0 && j < W * H && !seen[j]) { seen[j] = 1; if (same(j)) stack.push(j); else out.push(-j - 1); }
    }
    // Neighbours on the edge are blended so no pale halo is left beside a line.
    for (const i of out) if (i >= 0) d[i] = to;
    const [r, g, bl] = [n >> 16, n >> 8 & 255, n & 255];
    for (const i of out) if (i < 0) { const p = (-i - 1) * 4; b[p] = Math.min(b[p], r); b[p + 1] = Math.min(b[p + 1], g); b[p + 2] = Math.min(b[p + 2], bl); }
    this.x.putImageData(img, 0, 0);
  },

  setup() {
    const c = $('pad-canvas');
    const mark = (box, on) => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', on(b)));
    const names = ['Black', 'White', 'Grey', 'Brown', 'Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'Peach'];
    const pick = col => {
      this.colour = col;
      mark($('pad-colours'), b => b.dataset.c === col);
      if (this.tool === 'rub') { this.tool = 'pen'; mark($('pad-tools'), b => b.dataset.tool === 'pen'); }
    };
    this.colours.forEach((col, i) => {
      const b = document.createElement('button');
      b.dataset.c = col; b.style.background = col; b.setAttribute('aria-label', names[i]); b.onclick = () => pick(col);
      $('pad-colours').append(b);
    });
    const any = document.createElement('input');
    any.type = 'color'; any.id = 'pad-any'; any.value = '#ff6600'; any.setAttribute('aria-label', 'Any colour'); any.oninput = () => pick(any.value);
    $('pad-colours').append(any);
    pick(this.colour);
    $('pad-tools').onclick = e => { const t = e.target.dataset.tool; if (t) { this.tool = t; mark($('pad-tools'), b => b.dataset.tool === t); } };

    c.onpointerdown = e => {
      if (e.pointerType === 'pen') this.sawPen = true;
      if (this.stroke || e.button || (this.sawPen && e.pointerType === 'touch')) return; // ignore a resting palm
      e.preventDefault();
      const p = this.at(e);
      this.remember();
      if (this.tool === 'fill') return this.fill(...p);
      c.setPointerCapture(e.pointerId);
      this.stroke = { id: e.pointerId, last: p, mid: p };
      this.line(e, true);
    };
    c.onpointermove = e => {
      if (e.pointerId !== this.stroke?.id) return;
      const all = e.getCoalescedEvents?.() ?? [];
      for (const q of all.length ? all : [e]) this.line(q);
    };
    c.onpointerup = c.onpointercancel = e => {
      const s = this.stroke, x = this.x;
      if (e.pointerId !== s?.id) return;
      x.beginPath(); x.moveTo(...s.mid); x.lineTo(...s.last); x.stroke(); // curves stop at midpoints, so finish the line
      this.stroke = null;
    };

    $('pad-undo').onclick = () => this.step(this.undo, this.redo);
    $('pad-redo').onclick = () => this.step(this.redo, this.undo);
    $('pad-clear').onclick = () => { this.remember(); this.x.fillStyle = '#fff'; this.x.fillRect(0, 0, PIC.w, PIC.h); };
    $('pad-cancel').onclick = () => this.leave();
    $('sure-no').onclick = () => $('sure').close();
    $('sure-yes').onclick = () => { $('sure').close(); this.close(null); };
    $('pad-done').onclick = () => this.close(c);
    $('pad').oncancel = e => { e.preventDefault(); this.leave(); };
    $('pad').onclose = () => this.close(c); // Android can insist on closing after repeated back gestures: keep the drawing
  },
  line(e, dot) {
    const x = this.x, s = this.stroke, p = this.at(e), size = +$('pad-size').value, rub = this.tool === 'rub';
    x.lineCap = x.lineJoin = 'round';
    x.strokeStyle = rub ? '#fff' : this.colour;
    x.lineWidth = rub ? size * 2 : e.pointerType === 'pen' && e.pressure ? size * (.35 + e.pressure * 1.3) : size;
    const mid = [(s.last[0] + p[0]) / 2, (s.last[1] + p[1]) / 2];
    x.beginPath(); x.moveTo(...s.mid);
    if (dot) x.lineTo(p[0] + .1, p[1]); else x.quadraticCurveTo(...s.last, ...mid);
    x.stroke();
    s.last = p; s.mid = dot ? p : mid;
  },
};

const crop = {
  async open(file) {
    this.img = await loadImage(file);
    Object.assign(this, { turn: 0, dx: 0, dy: 0 });
    $('crop-zoom').value = 0; $('crop-clean').checked = false;
    this.paint();
    $('crop').showModal();
    return new Promise(r => this.finish = r);
  },
  close(result) { $('crop').close(); this.finish?.(result); this.finish = null; },
  paint() {
    const c = $('crop-canvas'), x = c.getContext('2d', { willReadFrequently: true }), { img, turn } = this;
    const side = turn % 2, w = side ? img.naturalHeight : img.naturalWidth, h = side ? img.naturalWidth : img.naturalHeight;
    // The slider runs from the whole photo in view to six times larger than filling the box.
    const fit = Math.min(PIC.w / w, PIC.h / h), cover = Math.max(PIC.w / w, PIC.h / h), t = $('crop-zoom').value / 100;
    const k = this.k = fit * (cover * 6 / fit) ** t;
    const lim = (size, box) => Math.abs(size * k - box) / 2;
    this.dx = Math.max(-lim(w, PIC.w), Math.min(lim(w, PIC.w), this.dx));
    this.dy = Math.max(-lim(h, PIC.h), Math.min(lim(h, PIC.h), this.dy));
    x.setTransform(1, 0, 0, 1, 0, 0);
    x.fillStyle = '#fff'; x.fillRect(0, 0, PIC.w, PIC.h);
    x.translate(PIC.w / 2 + this.dx, PIC.h / 2 + this.dy); x.rotate(turn * Math.PI / 2); x.scale(k, k);
    x.imageSmoothingQuality = 'high';
    x.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    x.setTransform(1, 0, 0, 1, 0, 0);
    if ($('crop-clean').checked) { // only the photo itself, not the white around it
      const l = Math.max(0, Math.ceil((PIC.w - w * k) / 2 + this.dx)), t = Math.max(0, Math.ceil((PIC.h - h * k) / 2 + this.dy));
      const rt = Math.min(PIC.w, Math.floor((PIC.w + w * k) / 2 + this.dx)), b = Math.min(PIC.h, Math.floor((PIC.h + h * k) / 2 + this.dy));
      if (rt - l > 40 && b - t > 40) cleanPaper(x, l, t, rt - l, b - t);
    }
  },
  setup() {
    const c = $('crop-canvas');
    let from = null, due = 0;
    const soon = () => { cancelAnimationFrame(due); due = requestAnimationFrame(() => this.paint()); };
    c.onpointerdown = e => { c.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY, this.dx, this.dy]; };
    c.onpointermove = e => {
      if (!from) return;
      const q = PIC.w / c.getBoundingClientRect().width;
      this.dx = from[2] + (e.clientX - from[0]) * q; this.dy = from[3] + (e.clientY - from[1]) * q;
      soon();
    };
    c.onpointerup = c.onpointercancel = () => from = null;
    $('crop-zoom').oninput = () => { const k = this.k; const o = [this.dx, this.dy]; this.paint(); this.dx = o[0] * this.k / k; this.dy = o[1] * this.k / k; soon(); };
    $('crop-clean').onchange = soon;
    $('crop-turn').onclick = () => { this.turn = (this.turn + 1) % 4; soon(); };
    $('crop-cancel').onclick = () => this.close(null);
    $('crop-done').onclick = () => { this.paint(); this.close(c); };
    $('crop').oncancel = () => { this.finish?.(null); this.finish = null; };
  },
};

// Estimates how bright the bare paper is around each spot, then divides it out. Shadows vanish, pencil stays.
function cleanPaper(x, left, top, W, H) {
  const img = x.getImageData(left, top, W, H), d = img.data;
  const g = 20, gw = Math.ceil(W / g), gh = Math.ceil(H / g);
  let cell = new Float32Array(gw * gh);
  for (let gy = 0; gy < gh; gy++) for (let gx = 0; gx < gw; gx++) {
    const v = [];
    for (let y = gy * g; y < Math.min(H, gy * g + g); y += 3) for (let q = gx * g; q < Math.min(W, gx * g + g); q += 3) { const i = (y * W + q) * 4; v.push((d[i] + d[i + 1] + d[i + 2]) / 3); }
    v.sort((a, b) => a - b);
    cell[gy * gw + gx] = v[v.length * .8 | 0];
  }
  const pass = (r, f) => { // f combines the values in a square window
    const out = new Float32Array(cell.length);
    for (let y = 0; y < gh; y++) for (let q = 0; q < gw; q++) {
      const v = [];
      for (let j = Math.max(0, y - r); j <= Math.min(gh - 1, y + r); j++) for (let i = Math.max(0, q - r); i <= Math.min(gw - 1, q + r); i++) v.push(cell[j * gw + i]);
      out[y * gw + q] = f(v);
    }
    cell = out;
  };
  // Grow bright paper over dark shading, shrink back so shadow edges stay put, then smooth.
  pass(3, v => Math.max(...v)); pass(3, v => Math.min(...v)); pass(1, v => v.reduce((a, b) => a + b) / v.length);
  for (let y = 0; y < H; y++) {
    const fy = Math.max(0, Math.min(gh - 1.001, y / g - .5)), y0 = fy | 0, ty = fy - y0;
    for (let q = 0; q < W; q++) {
      const fx = Math.max(0, Math.min(gw - 1.001, q / g - .5)), x0 = fx | 0, tx = fx - x0, a = y0 * gw + x0, i = (y * W + q) * 4;
      const bg = Math.max(30, (cell[a] * (1 - tx) + cell[a + 1] * tx) * (1 - ty) + (cell[a + gw] * (1 - tx) + cell[a + gw + 1] * tx) * ty);
      const m = (d[i] + d[i + 1] + d[i + 2]) / 3;
      const v = Math.max(0, Math.min(1, (m / bg - .3) / .55)); // stretch: paper to white, pencil to black
      for (let k = 0; k < 3; k++) d[i + k] = Math.max(0, Math.min(255, v * 255 + (d[i + k] - m) * 1.2 * (v < .97 ? 1 : 0)));
    }
  }
  x.putImageData(img, left, top);
}

// Makes a sketch pure black on white, so it prints cleanly and the Fill tool reaches the lines.
function inkOnly(x) {
  const img = x.getImageData(0, 0, PIC.w, PIC.h), d = img.data;
  for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = Math.max(0, Math.min(255, (d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11 - 70) * 2.2));
  x.putImageData(img, 0, 0);
}

// The AI picture: waits for it, with a Stop button, then trims it to the shape of the picture box.
const making = {
  setup() {
    $('making-stop').onclick = () => this.ctl?.abort();
    $('making').oncancel = e => { e.preventDefault(); this.ctl?.abort(); };
  },
  // Asks which style first. Resolves to null if cancelled.
  choose() {
    const d = $('style'), say = (text, off) => { $('style-left').textContent = text; $('style-colour').disabled = $('style-sketch').disabled = off; };
    say('', false);
    d.showModal();
    store.picturesLeft().then(n => {
      if (n === 0) say('No AI pictures left for now. You can still draw one or add a photo.', true);
      else if (n) say(n === 1 ? '1 AI picture left today' : n + ' AI pictures left today', false);
    });
    return new Promise(done => {
      const pick = style => { d.onclose = null; d.close(); done(style); };
      $('style-colour').onclick = () => pick('colour');
      $('style-sketch').onclick = () => pick('sketch');
      $('style-cancel').onclick = () => pick(null);
      d.onclose = () => done(null); // Escape or the back gesture
    });
  },
  async open(about, style) {
    this.ctl = new AbortController();
    $('making').showModal();
    try {
      const img = await loadImage(await store.ask({ action: 'picture', about, style }, this.ctl.signal));
      const c = document.createElement('canvas'), k = Math.max(PIC.w / img.naturalWidth, PIC.h / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
      c.width = PIC.w; c.height = PIC.h;
      const x = c.getContext('2d');
      x.imageSmoothingQuality = 'high';
      x.drawImage(img, (PIC.w - w) / 2, (PIC.h - h) / 2, w, h);
      URL.revokeObjectURL(img.src);
      if (style === 'sketch') inkOnly(x);
      return c;
    } finally { $('making').close(); }
  },
};
