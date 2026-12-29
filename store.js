// Where cards live. On claude.ai this is the page's own database and file store, so every device sees the same cards.
// Anywhere else it falls back to memory, which is only good for trying the app out.
// To move the app to another backend, replace this file: the rest of the app only uses `store`.

const store = {
  saves: false, sample: null, downloads: null, db: null, assets: null, mem: new Map(), pics: new Map(),

  async start(onCards, onProblem) {
    const use = async n => { try { return await window.claude?.use(n) ?? null; } catch { return null; } };
    use('sample').then(s => { this.sample = s; document.body.classList.toggle('no-ai', !s); document.querySelectorAll('.ai').forEach(e => e.hidden = !s); });
    use('downloads').then(d => this.downloads = d);
    use('assets').then(a => this.assets = a);
    const timer = setTimeout(() => onProblem("Your cards are taking a while to load. Check the internet connection."), 10000);
    this.db = await use('db');
    if (!this.db) {
      clearTimeout(timer);
      onProblem("Cards can't be saved here. Open this page while signed in to Claude to keep them.");
      this.changed = () => onCards([...this.mem].map(([id, c]) => ({ id, ...c })));
      return this.changed();
    }
    this.saves = true;
    this.db.collection('cards').onSnapshot(snap => {
      if (snap.metadata.fromCache && snap.empty) return;
      if (!snap.metadata.fromCache) { clearTimeout(timer); onProblem(''); }
      onCards(snap.docs.map(d => ({ id: d.id, ...d.data() })));
    }, () => { clearTimeout(timer); onProblem("Your cards can't be reached right now. Close this page and open it again."); });
  },

  newId() { return this.db ? this.db.collection('cards').doc().id : 'c' + Math.random().toString(36).slice(2); },
  async save(id, body) {
    if (this.db) return this.db.doc('cards/' + id).set(body);
    this.mem.set(id, body); this.changed();
  },
  async remove(id) {
    if (this.db) return this.db.doc('cards/' + id).delete();
    this.mem.delete(id); this.changed();
  },

  // Pictures: upload a canvas, get back an id to keep on the card.
  async addPic(canvas) {
    const blob = await new Promise(r => canvas.toBlob(r, 'image/jpeg', .92));
    let id;
    if (this.assets) ({ id } = await this.assets.upload(blob));
    else if (this.db) throw { code: 'no_pictures' };
    else id = 'p' + Math.random().toString(36).slice(2);
    const copy = document.createElement('canvas');
    copy.width = PIC.w; copy.height = PIC.h;
    copy.getContext('2d').drawImage(canvas, 0, 0, PIC.w, PIC.h);
    this.pics.set(id, Promise.resolve(copy));
    return id;
  },
  // Fetched as a blob so the canvas it is drawn on can still be exported to PDF.
  pic(id) {
    if (!id) return Promise.resolve(null);
    if (!this.pics.has(id)) this.pics.set(id, (async () => {
      const res = await fetch('/_blob/' + encodeURIComponent(id));
      if (!res.ok) throw new Error('picture ' + res.status);
      return loadImage(await res.blob());
    })().catch(() => { this.pics.delete(id); return null; }));
    return this.pics.get(id);
  },
  dropPic(id) { this.pics.delete(id); this.assets?.delete(id).catch(() => {}); },

  async saveFile(filename, blob) {
    if (this.downloads) return this.downloads.save({ filename, data: blob });
    if (window.claude) throw { code: 'unavailable' };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename; a.click();
  },
};

function loadImage(blob) {
  return new Promise((ok, no) => {
    const url = URL.createObjectURL(blob), img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => { URL.revokeObjectURL(url); no(new Error('not a picture')); };
    img.src = url;
  });
}
