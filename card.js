// Card data, the card template, and PDF export.
// Everything that draws a card (preview, library, print) goes through drawCard, so they always match.

const TYPES = {
  Normal: '#9a9b7c', Fire: '#f0592b', Water: '#3b82e8', Electric: '#f5c518', Grass: '#4fae3d', Ice: '#6fcfd3',
  Fighting: '#c2352f', Poison: '#9c45a6', Ground: '#d1a14b', Flying: '#8aa4f0', Psychic: '#f2558a', Bug: '#97ab1f',
  Rock: '#ab9440', Ghost: '#6a5695', Dragon: '#5b3df0', Dark: '#4d3f38', Steel: '#8f9fb0', Fairy: '#ea8fb4',
};
const RARITIES = ['Common', 'Uncommon', 'Rare', 'Ultra Rare', 'Legendary'];
const FIELDS = ['name', 'type1', 'type2', 'rarity', 'atk', 'def', 'move', 'ability', 'idea', 'pic'];
const blankCard = () => Object.fromEntries(FIELDS.map(f => [f, '']));

// Sizes in millimetres. A standard trading card is 63 x 88.
const CARD = { w: 63, h: 88 };
const BOX = {
  name: [3, 3, 57, 7.5], pic: [3, 10.5, 57, 46], atk: [3, 56.5, 28.5, 7], def: [31.5, 56.5, 28.5, 7],
  move: [3, 63.5, 57, 6.5], ability: [3, 70, 57, 9], type: [3, 79, 28.5, 6], rarity: [31.5, 79, 28.5, 6],
};
const PIC = { w: 1140, h: 920 }; // picture pixels: the picture box at 20 px per mm
const HEAD = '"Lilita One", "Arial Black", sans-serif', BODY = 'Nunito, Arial, sans-serif';

function mix(hex, other, t) {
  const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), a = p(hex), b = p(other);
  return `rgb(${a.map((v, i) => Math.round(v + (b[i] - v) * t)).join()})`;
}

function wrap(ctx, text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    const next = line ? line + ' ' + word : word;
    if (line && ctx.measureText(next).width > width) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

function star(ctx, x, y, r) {
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, q = i % 2 ? r * .45 : r;
    ctx.lineTo(x + q * Math.cos(a), y + q * Math.sin(a));
  }
  ctx.closePath();
}

function rarityMark(ctx, rarity, x, y, r) {
  ctx.lineWidth = .35;
  const circle = () => { ctx.beginPath(); ctx.arc(x, y, r, 0, 7); };
  if (rarity === 'Common') { circle(); ctx.stroke(); }
  if (rarity === 'Uncommon') { circle(); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, r, Math.PI / 2, Math.PI * 1.5); ctx.fill(); }
  if (rarity === 'Rare') { circle(); ctx.fill(); }
  if (rarity === 'Ultra Rare') { star(ctx, x, y, r * 1.25); ctx.fill(); }
  if (rarity === 'Legendary') { circle(); ctx.lineWidth = .3; ctx.stroke(); star(ctx, x, y, r * .85); ctx.fill(); }
}

// opts: s = pixels per mm, plain = black and white outline, noPic = leave the picture box empty
function drawCard(ctx, card, pic, { s = 16, plain = false, noPic = false } = {}) {
  const c1 = TYPES[card.type1] || '#8b8f98', c2 = TYPES[card.type2] || c1, ink = '#17171b';
  ctx.save();
  ctx.setTransform(s, 0, 0, s, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, CARD.w, CARD.h);
  if (!plain) {
    const g = ctx.createLinearGradient(0, 0, CARD.w, CARD.h);
    g.addColorStop(.35, c1); g.addColorStop(.65, c2);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, CARD.w, CARD.h);
  }
  const fill = {
    name: mix(c1, '#000000', .45), atk: mix(c1, '#ffffff', .8), def: mix(c2, '#ffffff', .8), move: mix(c1, '#ffffff', .62),
  };
  for (const [k, b] of Object.entries(BOX)) { ctx.fillStyle = !plain && fill[k] || '#fff'; ctx.fillRect(...b); }

  if (pic && !noPic) {
    const [x, y, w, h] = BOX.pic;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(pic, x, y, w, h);
  }
  ctx.strokeStyle = ink; ctx.lineWidth = .45;
  for (const b of Object.values(BOX)) ctx.strokeRect(...b);
  if (plain) { ctx.lineWidth = .25; ctx.strokeRect(.12, .12, CARD.w - .25, CARD.h - .25); }

  ctx.textBaseline = 'middle';
  const text = (str, x, y, max, size, font, align = 'left', weight = '') => {
    str = String(str ?? '');
    ctx.textAlign = align;
    for (; ; size *= .94) { ctx.font = `${weight} ${size}px ${font}`; if (size < 1.6 || ctx.measureText(str).width <= max) break; }
    ctx.fillText(str, x, y, max);
  };
  const label = (str, k) => { ctx.fillStyle = '#5c5c66'; text(str, BOX[k][0] + 1.2, BOX[k][1] + 1.7, 20, 1.75, BODY, 'left', '800'); };

  ctx.fillStyle = plain ? ink : '#fff';
  text(card.name, 31.5, 6.95, 53, 5.2, HEAD, 'center');
  label('Attack', 'atk'); label('Defense', 'def'); label('Attack move', 'move'); label('Special ability', 'ability');
  ctx.fillStyle = ink;
  text(card.atk, 17.25, 60.3, 14, 5.4, HEAD, 'center');
  text(card.def, 45.75, 60.3, 14, 5.4, HEAD, 'center');
  text(card.move, 4.2, 67.6, 54.6, 3.5, HEAD);

  const ability = String(card.ability || '').trim();
  if (ability) {
    let size = 3, lines;
    do { size -= .1; ctx.font = `700 ${size}px ${BODY}`; lines = wrap(ctx, ability, 54.4); } while (lines.length * size * 1.12 > 6 && size > 1.5);
    ctx.textAlign = 'left';
    lines.forEach((l, i) => ctx.fillText(l, 4.2, 73.2 + size / 2 + i * size * 1.12, 54.6));
  }

  const types = [card.type1, card.type2].filter(t => TYPES[t]);
  if (plain) text(types.join(' / '), 17.25, 82.1, 26, 3.2, BODY, 'center', '800');
  else types.forEach((t, i) => {
    const w = types.length > 1 ? 13 : 20, x = types.length > 1 ? 3.9 + i * 13.7 : 7.25;
    ctx.fillStyle = mix(TYPES[t], '#000000', .4);
    ctx.beginPath(); ctx.roundRect(x, 80, w, 4, 2); ctx.fill();
    ctx.fillStyle = '#fff';
    text(t, x + w / 2, 82.1, w - 2, 2.7, BODY, 'center', '800');
  });
  ctx.fillStyle = ink;
  if (card.rarity) {
    rarityMark(ctx, card.rarity, 36, 82, 1.45);
    text(card.rarity, 39, 82.1, 20, 3.2, BODY, 'left', '800');
  }
  ctx.restore();
}

function cardCanvas(card, pic, opts = {}) {
  const s = opts.s || 16, c = document.createElement('canvas');
  c.width = CARD.w * s; c.height = CARD.h * s;
  drawCard(c.getContext('2d'), card, pic, { ...opts, s });
  return c;
}

// items: [{card, pic}], one entry per printed card. Returns a PDF blob, nine real-size cards to an A4 page.
async function makePdf(items, opts, onPage = () => {}) {
  const pdf = new jspdf.jsPDF({ unit: 'mm', format: 'a4', compress: true });
  const left = (210 - 3 * CARD.w) / 2, top = (297 - 3 * CARD.h) / 2, seen = new Map();
  for (let i = 0; i < items.length; i++) {
    const n = i % 9;
    if (n === 0) {
      if (i) pdf.addPage();
      onPage(i / 9 + 1);
      await new Promise(r => setTimeout(r)); // let the page repaint
      pdf.setLineWidth(.15); pdf.setDrawColor(90);
      for (let k = 0; k <= 3; k++) { // cutting guides in the margins
        const x = left + k * CARD.w, y = top + k * CARD.h;
        pdf.line(x, top - 7, x, top - 1.5); pdf.line(x, 297 - top + 1.5, x, 297 - top + 7);
        pdf.line(left - 7, y, left - 1.5, y); pdf.line(210 - left + 1.5, y, 210 - left + 7, y);
      }
    }
    const { card, pic } = items[i];
    if (!seen.has(card)) seen.set(card, { alias: 'c' + seen.size, data: cardCanvas(card, pic, { ...opts, s: 16 }).toDataURL('image/jpeg', .93) });
    const { alias, data } = seen.get(card);
    pdf.addImage(data, 'JPEG', left + n % 3 * CARD.w, top + Math.floor(n / 3) * CARD.h, CARD.w, CARD.h, alias);
  }
  return pdf.output('blob');
}
