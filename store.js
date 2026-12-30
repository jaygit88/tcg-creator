// Everything that talks to Supabase: signing in, cards, pictures and the AI helper. The rest of the app only uses `store`.
const BUCKET = 'tcg-pictures', NUMS = { createdAt: 'created_at', updatedAt: 'updated_at' };
const sb = supabase.createClient(CONFIG.url, CONFIG.key, { auth: { storageKey: 'tcg-creator' } });

const store = {
  cards: new Map(), pics: new Map(), writes: 0, loading: null, live: null,

  // onWho(state) gets 'out', 'stranger' (signed in but not on the list) or 'in'.
  async start(onWho, onCards, onProblem) {
    Object.assign(this, { onWho, onCards, onProblem });
    addEventListener('online', () => this.load());
    document.addEventListener('visibilitychange', () => { if (!document.hidden) this.load(); });
    const { data } = await sb.auth.getSession();
    await this.enter(data.session);
    sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_OUT') this.enter(null); });
  },
  async enter(session) {
    this.member = false;
    if (!session) {
      this.cards.clear(); this.pics.clear();
      if (this.live) { sb.removeChannel(this.live); this.live = null; }
      return this.onWho('out');
    }
    const { data, error } = await sb.rpc('tcg_is_member');
    if (error) { this.onWho('in'); this.onProblem("Your cards can't be reached. Check the internet, then reload the page."); return; }
    if (!data) return this.onWho('stranger');
    this.member = true;
    this.onWho('in');
    await this.load();
    let due;
    this.live ??= sb.channel('tcg-cards').on('postgres_changes', { event: '*', schema: 'public', table: 'tcg_cards' }, () => { clearTimeout(due); due = setTimeout(() => this.load(), 300); }).subscribe();
  },
  async signIn(email, password) {
    const { data, error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
    return this.enter(data.session);
  },
  signOut() { return sb.auth.signOut({ scope: 'local' }); },

  async load() {
    if (!this.member) return;
    if (this.loading) return this.loading;
    this.loading = (async () => {
      for (;;) {
        const at = this.writes, { data, error } = await sb.from('tcg_cards').select('*');
        if (error) return this.onProblem("Your cards can't be reached right now. Check the internet.");
        if (at !== this.writes) continue; // something was saved meanwhile, so this copy may be old
        this.onProblem('');
        this.cards = new Map(data.map(({ created_at, updated_at, ...c }) => [c.id, { ...c, createdAt: created_at, updatedAt: updated_at }]));
        return this.tell();
      }
    })().finally(() => this.loading = null);
    return this.loading;
  },
  tell() { this.onCards([...this.cards.values()]); },

  newId: () => crypto.randomUUID(),
  async save(id, body) {
    this.writes++;
    const row = { id };
    for (const [k, v] of Object.entries(body)) row[NUMS[k] ?? k] = v;
    const { error } = await sb.from('tcg_cards').upsert(row);
    this.writes++;
    if (error) throw error;
    this.cards.set(id, { id, ...body }); this.tell();
  },
  async remove(id) {
    this.writes++;
    const { error } = await sb.from('tcg_cards').delete().eq('id', id);
    this.writes++;
    if (error) throw error;
    this.cards.delete(id); this.tell();
  },

  // Pictures: upload a canvas, get back a file name to keep on the card.
  async addPic(canvas) {
    const copy = document.createElement('canvas');
    copy.width = PIC.w; copy.height = PIC.h;
    copy.getContext('2d').drawImage(canvas, 0, 0, PIC.w, PIC.h);
    const blob = await new Promise(r => copy.toBlob(r, 'image/jpeg', .9)), id = crypto.randomUUID() + '.jpg';
    const { error } = await sb.storage.from(BUCKET).upload(id, blob, { contentType: 'image/jpeg', cacheControl: '31536000' });
    if (error) throw error;
    this.pics.set(id, Promise.resolve(copy));
    return id;
  },
  pic(id) {
    if (!id) return Promise.resolve(null);
    if (!this.pics.has(id)) this.pics.set(id, sb.storage.from(BUCKET).download(id).then(({ data, error }) => { if (error) throw error; return loadImage(data); })
      .catch(() => { this.pics.delete(id); return null; }));
    return this.pics.get(id);
  },
  dropPic(id) { this.pics.delete(id); sb.storage.from(BUCKET).remove([id]).catch(() => {}); },

  // AI, through the tcg-ai function that holds the key. Throws {code}.
  async ask(body, signal) {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) throw { code: 'not_member' };
    let res;
    try {
      res = await fetch(CONFIG.url + '/functions/v1/tcg-ai', { method: 'POST', signal, headers: { apikey: CONFIG.key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw await res.json().catch(() => ({}));
      return await (body.action === 'picture' ? res.blob() : res.json());
    } catch (e) { throw signal?.aborted ? { code: 'cancelled' } : e; }
  },

  saveFile(filename, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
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
