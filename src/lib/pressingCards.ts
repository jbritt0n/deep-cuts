/**
 * The Pressing — card renderer. Every card is drawn locally on a canvas in the current skin (C), so the in-app
 * player, the PNGs and the HTML export are the same pixels. Story cards are 1080×1920 (Stories/Reels/TikTok);
 * the sleeve is 1080×1350 (feed portrait). Nothing leaves the machine. Album art is drawn when its host allows
 * CORS; if the canvas comes back tainted the card is redrawn without it, never failing the export.
 */
import { C } from './theme';
import { SHAPE_LABELS, fmtHours, fmtInt } from './format';
import { fmtListeners, listenersAt, type Pressing } from './pressingQueries';
import world from '@/assets/world-110m.json';

const WORLD = world as { width: number; height: number; sphere: string; paths: Record<string, string> };

/** playlist: key into Pressing.playlists; optional: hidden until picked (e.g. the roast). */
export type CardSpec = { id: string; side: 'A' | 'B' | 'R' | 'S' | 'D' | 'Q'; title: string; w: number; h: number; playlist?: string; optional?: boolean; draw: (g: CanvasRenderingContext2D, art: ArtMap) => void };
type ArtMap = Map<string, HTMLImageElement>;

const SERIF = 'Fraunces, Georgia, serif', SANS = 'Outfit, system-ui, sans-serif', MONO = '"IBM Plex Mono", ui-monospace, monospace';
const W = 1080, H = 1920, M = 90;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const fmtDay = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

// ── drawing helpers ───────────────────────────────────────────────────────────────────────────────
function font(g: CanvasRenderingContext2D, size: number, fam: string, weight = 400) { g.font = `${weight} ${size}px ${fam}`; }
function ellipsize(g: CanvasRenderingContext2D, s: string, max: number) { if (g.measureText(s).width <= max) return s; let t = s; while (t.length > 1 && g.measureText(t + '…').width > max) t = t.slice(0, -1); return t + '…'; }
/** Largest size ≤ start that fits `max` width on at most `lines` lines; draws it and returns the bottom y. */
function fitText(g: CanvasRenderingContext2D, s: string, x: number, y: number, max: number, start: number, fam = SERIF, lines = 2, color = C.cream, minSize = 40): number {
  let size = start, out: string[] = [];
  for (; size >= minSize; size -= 4) { font(g, size, fam); out = wrap(g, s, max); if (out.length <= lines) break; }
  font(g, size, fam); if (out.length > lines) { out = out.slice(0, lines); out[lines - 1] = ellipsize(g, out[lines - 1] + '…', max); }
  g.fillStyle = color; const lh = size * 1.04;
  out.forEach((l, i) => g.fillText(l, x, y + size + i * lh)); return y + size + (out.length - 1) * lh + size * 0.28;
}
function wrap(g: CanvasRenderingContext2D, s: string, max: number) { const out: string[] = []; let line = ''; for (const w of s.split(/\s+/)) { const t = line ? `${line} ${w}` : w; if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t; } if (line) out.push(line); return out; }
function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, fam: string, color: string, opts: { align?: CanvasTextAlign; max?: number; weight?: number } = {}) {
  font(g, size, fam, opts.weight); g.fillStyle = color; g.textAlign = opts.align ?? 'left'; g.fillText(opts.max ? ellipsize(g, s, opts.max) : s, x, y); g.textAlign = 'left';
}
function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) { g.beginPath(); g.roundRect(x, y, w, h, r); }
function alpha(hex: string, a: number) { const h = hex.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`; }

/** A record: grooves, a label in `labelColor`, a spindle hole. */
function vinyl(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, labelColor = C.amber, label?: string) {
  const grd = g.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  grd.addColorStop(0, alpha(C.raised, 1)); grd.addColorStop(1, alpha(C.surface, 1));
  g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fillStyle = grd; g.fill();
  for (let rr2 = r * 0.38; rr2 < r - 4; rr2 += 7) { g.beginPath(); g.arc(cx, cy, rr2, 0, Math.PI * 2); g.strokeStyle = alpha(C.cream, 0.045); g.lineWidth = 1; g.stroke(); }
  // sheen
  g.save(); g.beginPath(); g.arc(cx, cy, r, -2.2, -1.4); g.arc(cx, cy, r * 0.4, -1.4, -2.2, true); g.closePath(); g.fillStyle = alpha(C.cream, 0.05); g.fill(); g.restore();
  g.beginPath(); g.arc(cx, cy, r * 0.33, 0, Math.PI * 2); g.fillStyle = labelColor; g.fill();
  if (label) { text(g, label, cx, cy + r * 0.13, r * 0.14, SERIF, C.ink, { align: 'center' }); }
  g.beginPath(); g.arc(cx, cy, Math.max(5, r * 0.025), 0, Math.PI * 2); g.fillStyle = C.ink; g.fill();
}

/** Shared chrome: background, off-canvas grooves, header strip, catalogue footer. */
function frame(g: CanvasRenderingContext2D, p: Pressing, side: string, idx: string, kicker: string, w = W, h = H) {
  g.fillStyle = C.ink; g.fillRect(0, 0, w, h);
  // the record peeking from the edge, rotated per card so the story feels like it's spinning
  const seed = [...idx].reduce((s, c) => s + c.charCodeAt(0), 0);
  const cx = w * (seed % 2 ? 1.05 : -0.05), cy = h * (0.55 + ((seed % 5) - 2) * 0.06);
  for (let r = 140; r < 1100; r += 9) { g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.strokeStyle = alpha(C.cream, r % 63 < 9 ? 0.05 : 0.022); g.lineWidth = 1; g.stroke(); }
  // header
  text(g, `THE PRESSING · ${p.review.label.toUpperCase()}`, M, 120, 26, MONO, C.dust);
  text(g, `${side}${idx}`, w - M, 120, 26, MONO, C.amber, { align: 'right' });
  g.strokeStyle = C.line; g.lineWidth = 2; g.beginPath(); g.moveTo(M, 150); g.lineTo(w - M, 150); g.stroke();
  if (kicker) text(g, kicker, M, 225, 34, SANS, C.dust, { weight: 300 });
  // footer
  g.strokeStyle = C.line; g.beginPath(); g.moveTo(M, h - 140); g.lineTo(w - M, h - 140); g.stroke();
  text(g, p.catalogue, M, h - 85, 24, MONO, C.dust);
  text(g, 'deep cuts · pressed locally', w - M, h - 85, 24, MONO, C.dust, { align: 'right' });
}

function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, share: number, color = C.amber) {
  rr(g, x, y, w, h, h / 2); g.fillStyle = alpha(C.cream, 0.07); g.fill();
  rr(g, x, y, Math.max(h, w * Math.min(1, share)), h, h / 2); g.fillStyle = color; g.fill();
}

/** Ranked rows: number · label (+ sub) · value. Returns bottom y. */
function ranked(g: CanvasRenderingContext2D, rows: { label: string; sub?: string; value: string }[], y: number, rowH = 118, size = 50) {
  rows.forEach((r, i) => {
    text(g, String(i + 1).padStart(2, '0'), M, y + 52, 28, MONO, i === 0 ? C.amber : C.dust);
    text(g, r.label, M + 80, y + 52, size, SERIF, C.cream, { max: W - 2 * M - 80 - 190 });
    if (r.sub) text(g, r.sub, M + 80, y + 52 + 44, 28, SANS, C.dust, { max: W - 2 * M - 80 - 190, weight: 300 });
    text(g, r.value, W - M, y + 52, 28, MONO, C.dust, { align: 'right' });
    y += rowH;
  });
  return y;
}

function art(g: CanvasRenderingContext2D, img: HTMLImageElement | undefined, x: number, y: number, s: number, fallbackLabel: string) {
  g.save(); rr(g, x, y, s, s, 18); g.clip();
  if (img) g.drawImage(img, x, y, s, s);
  else { g.fillStyle = C.surface; g.fillRect(x, y, s, s); vinyl(g, x + s / 2, y + s / 2, s * 0.42, C.amber); text(g, fallbackLabel.slice(0, 1).toUpperCase(), x + s / 2, y + s / 2 + s * 0.05, s * 0.12, SERIF, C.ink, { align: 'center' }); }
  g.restore(); g.strokeStyle = C.line; g.lineWidth = 2; rr(g, x, y, s, s, 18); g.stroke();
}

// ── the cards ─────────────────────────────────────────────────────────────────────────────────────
export function buildCards(p: Pressing): CardSpec[] {
  const y = p.review, cards: CardSpec[] = [];
  // each card's number on its side (A1, A2… B1…), captured when it is added and read while it draws
  let cur = '1'; const count = { A: 0, B: 0 };
  const add = (side: 'A' | 'B') => (id: string, title: string, draw: CardSpec['draw'], meta: Partial<CardSpec> = {}) => { const idx = String(++count[side]); cards.push({ id, side, title, w: W, h: H, ...meta, draw: (g, a) => { cur = idx; draw(g, a); } }); };
  const A = add('A'), B = add('B'); const n = () => cur;
  const hoursLabel = y.hours >= 10 ? `${fmtInt(y.hours)} hours` : fmtHours(y.hours);

  // A1 — the cover
  A('cover', 'Cover', (g) => {
    frame(g, p, 'A', '1', '');
    text(g, 'THE', M, 330, 64, SANS, C.dust, { weight: 300 });
    text(g, 'PRESSING', M, 430, 120, SERIF, C.cream);
    vinyl(g, W / 2, 900, 380, C.amber, y.label.length <= 6 ? y.label : '');
    text(g, hoursLabel, M, 1450, 120, SERIF, C.cream);
    text(g, `${fmtInt(y.plays)} plays · ${fmtInt(y.artists)} artists · ${fmtInt(y.days)} of ${fmtInt(y.spanDays)} days`, M, 1530, 34, MONO, C.dust);
    text(g, `${fmtInt(y.newArtists)} artist${y.newArtists === 1 ? '' : 's'} you'd never played before`, M, 1600, 34, SANS, C.amber, { weight: 300 });
    text(g, 'tap to drop the needle →', M, 1700, 28, MONO, C.dust);
  });

  // A2 — headliner (or, when nobody dominated, the ensemble cast)
  const topArtistShare = y.topArtists[0] ? y.topArtists[0].hours / Math.max(1, y.hours) : 0;
  if (y.topArtists.length && topArtistShare < 0.03 && y.artists >= 200) A('headliner', 'Ensemble cast', (g) => {
    frame(g, p, 'A', n(), 'No headliner this year');
    text(g, fmtInt(y.artists), M, 470, 230, SERIF, C.cream);
    text(g, 'artists shared the bill', M, 545, 44, SERIF, C.dust);
    text(g, `and nobody got more than ${Math.max(1, Math.ceil(topArtistShare * 100))}% of your time`, M, 610, 34, SANS, C.amber, { weight: 300 });
    // a field of dots: one per artist (capped), the top 10 lit — the spread is the point
    const cols = 40, rows = 14, gap = (W - 2 * M) / cols, dots = Math.min(cols * rows, y.artists);
    for (let k = 0; k < dots; k++) { g.beginPath(); g.arc(M + (k % cols) * gap + gap / 2, 700 + Math.floor(k / cols) * gap + gap / 2, k < 10 ? 9 : 5, 0, Math.PI * 2); g.fillStyle = k < 10 ? C.amber : alpha(C.cream, 0.18); g.fill(); }
    if (y.artists > dots) text(g, `+ ${fmtInt(y.artists - dots)} more`, W - M, 700 + rows * gap + 40, 26, MONO, C.dust, { align: 'right' });
    text(g, 'The front row', M, 1250, 34, SANS, C.dust, { weight: 300 });
    ranked(g, y.topArtists.slice(0, 4).map((a) => ({ label: a.artist, value: fmtHours(a.hours) })), 1280, 105, 50);
  });
  else if (y.topArtists.length) A('headliner', 'Headliner', (g) => {
    frame(g, p, 'A', n(), 'Your headliner');
    const top = y.topArtists[0];
    let yy = fitText(g, top.artist, M, 280, W - 2 * M, 150, SERIF, 3);
    text(g, `${fmtHours(top.hours)} · ${fmtInt(top.plays)} plays · ${pct(top.hours / Math.max(1, y.hours))} of your year`, M, yy + 40, 32, MONO, C.amber);
    yy = Math.max(yy + 160, 900);
    text(g, 'Also on the bill', M, yy, 34, SANS, C.dust, { weight: 300 });
    ranked(g, y.topArtists.slice(1, 6).map((a) => ({ label: a.artist, value: fmtHours(a.hours) })), yy + 40, 120, 54);
  });

  // A3 — top tracks
  if (y.topTracks.length) A('tracks', 'Top tracks', (g) => {
    frame(g, p, 'A', n(), 'The songs that wore the groove');
    const t = y.topTracks[0];
    let yy = fitText(g, t.track, M, 280, W - 2 * M, 120, SERIF, 2);
    text(g, t.artist, M, yy + 30, 40, SANS, C.dust, { max: W - 2 * M, weight: 300 });
    text(g, `${fmtInt(t.plays)} plays`, M, yy + 100, 34, MONO, C.amber);
    yy = Math.max(yy + 220, 820);
    ranked(g, y.topTracks.slice(1, 8).map((t) => ({ label: t.track, sub: t.artist, value: `${t.plays}×` })), yy, 132, 46);
  });

  // Earworms — the songs you looped
  if (p.earworms.length) A('earworms', 'Earworms', (g) => {
    frame(g, p, 'A', n(), 'Stuck in your head');
    const e = p.earworms[0];
    // the loop: a ring with one notch per day you couldn't stop playing it
    const cx = W / 2, cy = 560, r = 230, marks = Math.max(1, Math.min(60, e.loopDays || e.bestRun));
    g.strokeStyle = alpha(C.cream, 0.1); g.lineWidth = 34; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    for (let k = 0; k < marks; k++) { const a = -Math.PI / 2 + (k / marks) * Math.PI * 2; g.strokeStyle = C.coral; g.lineWidth = Math.max(4, Math.min(18, 300 / marks)); g.beginPath(); g.moveTo(cx + Math.cos(a) * (r - 17), cy + Math.sin(a) * (r - 17)); g.lineTo(cx + Math.cos(a) * (r + 17), cy + Math.sin(a) * (r + 17)); g.stroke(); }
    text(g, String(e.loopDays || e.bestRun), cx, cy + 40, 150, SERIF, C.cream, { align: 'center' });
    text(g, e.loopDays ? 'days on repeat' : 'in a row', cx, cy + 100, 28, MONO, C.dust, { align: 'center' });
    let yy = fitText(g, e.track, M, 860, W - 2 * M, 96, SERIF, 2);
    text(g, e.artist, M, yy + 25, 36, SANS, C.dust, { weight: 300, max: W - 2 * M });
    text(g, `${fmtInt(e.plays)} plays · 3+ in a day on ${e.loopDays} day${e.loopDays === 1 ? '' : 's'}`, M, yy + 85, 28, MONO, C.coral, { max: W - 2 * M });
    if (e.bestRun >= 2 && e.bestRunDay) text(g, `${e.bestRun} times back-to-back on ${fmtDay(e.bestRunDay)}`, M, yy + 130, 28, MONO, C.coral, { max: W - 2 * M });
    yy = Math.max(yy + 220, 1180);
    text(g, 'Also looping', M, yy, 32, SANS, C.dust, { weight: 300 });
    ranked(g, p.earworms.slice(1, 5).map((w) => ({ label: w.track, sub: w.artist, value: `${w.loopDays}d · ${w.bestRun}×` })), yy + 20, 118, 44);
  });

  // A4 — record of the year
  if (y.topAlbums.length) A('record', 'Record of the year', (g, artMap) => {
    frame(g, p, 'A', n(), /^\d{4}$/.test(y.label) ? 'Record of the year' : 'Record of the period');
    const a = y.topAlbums[0];
    art(g, artMap.get(a.albumId), M, 290, W - 2 * M, a.album);
    let yy = fitText(g, a.album, M, 1220, W - 2 * M, 84, SERIF, 2);
    text(g, `${a.artist} · ${fmtHours(a.hours)}`, M, yy + 30, 34, SANS, C.dust, { max: W - 2 * M, weight: 300 });
    yy += 110;
    y.topAlbums.slice(1, 4).forEach((b, i) => { art(g, artMap.get(b.albumId), M + i * 310, yy, 270, b.album); });
  });

  // A5 — eras
  if (p.eras.length) A('eras', 'Eras', (g) => {
    frame(g, p, 'A', n(), p.eras.length === 1 ? 'One era, start to finish' : `Your year in ${p.eras.length} eras`);
    const top = 300, bottom = 1700, span = Date.parse(y.period.to) - Date.parse(y.period.from);
    const colors = [C.amber, C.coral, C.moss, C.violet, C.cream, C.dust];
    // the timeline spine
    g.strokeStyle = C.line; g.lineWidth = 4; g.beginPath(); g.moveTo(M + 20, top); g.lineTo(M + 20, bottom); g.stroke();
    const rows = p.eras.map((e, i) => ({ e, y0: top + ((Date.parse(e.start) - Date.parse(y.period.from)) / span) * (bottom - top), y1: top + ((Date.parse(e.end) - Date.parse(y.period.from)) / span) * (bottom - top), c: colors[i % colors.length] }));
    const minGap = 200; let lastLabel = -Infinity;
    rows.forEach(({ e, y0, y1, c }) => {
      rr(g, M + 6, y0 + 4, 28, Math.max(12, y1 - y0 - 8), 14); g.fillStyle = c; g.fill();
      const ly = Math.max(y0 + 10, lastLabel + minGap); if (ly > bottom - 120) return; lastLabel = ly;
      const yy = fitText(g, e.name, M + 80, ly - 10, W - 2 * M - 80, 58, SERIF, 2, C.cream, 36);
      text(g, `${fmtDay(e.start)} – ${e.inProgress ? 'now' : fmtDay(e.end)} · ${e.weeks} wk${e.weeks === 1 ? '' : 's'}${e.lead ? ` · ${e.lead}` : ''}`, M + 80, yy + 26, 28, MONO, C.dust, { max: W - 2 * M - 80 });
    });
  });

  // Four seasons
  if (p.seasons.length) A('seasons', 'Seasons', (g) => {
    frame(g, p, 'A', n(), 'Four seasons');
    const col: Record<string, string> = { Winter: C.violet, Spring: C.moss, Summer: C.amber, Autumn: C.coral };
    const glyph: Record<string, string> = { Winter: '❄', Spring: '✿', Summer: '☀', Autumn: '❦' };
    const maxH = Math.max(...p.seasons.map((x) => x.hours), 1), cw = (W - 2 * M - 30) / 2, ch = 640;
    p.seasons.forEach((x, k) => {
      const bx = M + (k % 2) * (cw + 30), by = 290 + Math.floor(k / 2) * (ch + 30);
      rr(g, bx, by, cw, ch, 28); g.fillStyle = alpha(col[x.name], 0.14); g.fill(); g.strokeStyle = alpha(col[x.name], 0.5); g.lineWidth = 2; g.stroke();
      // fill level = hours that season, relative to the busiest
      g.save(); rr(g, bx, by, cw, ch, 28); g.clip(); g.fillStyle = alpha(col[x.name], 0.16); const fh = ch * (x.hours / maxH) * 0.55; g.fillRect(bx, by + ch - fh, cw, fh); g.restore();
      text(g, `${glyph[x.name]}  ${x.name.toUpperCase()}`, bx + 34, by + 70, 28, MONO, col[x.name]);
      if (!x.artist) { text(g, 'Silence', bx + 34, by + 170, 52, SERIF, C.dust); return; }
      const yy = fitText(g, x.artist, bx + 34, by + 100, cw - 68, 64, SERIF, 3, C.cream, 34);
      if (x.track) { const y2 = fitText(g, `“${x.track}”`, bx + 34, yy + 20, cw - 68, 36, SERIF, 2, C.dust, 26); void y2; }
      text(g, fmtHours(x.hours), bx + 34, by + ch - 40, 28, MONO, C.dust);
    });
  });

  // A6 — the clock
  A('clock', 'Clock', (g) => {
    frame(g, p, 'A', n(), 'When the needle dropped');
    const cx = W / 2, cy = 760, R0 = 150, R1 = 400; const max = Math.max(...y.clock.map((c) => c.hours), 0.01);
    for (const c of y.clock) {
      const a0 = (c.hour / 24) * Math.PI * 2 - Math.PI / 2, a1 = a0 + (Math.PI * 2) / 24 - 0.02, r = R0 + (R1 - R0) * (c.hours / max);
      const late = c.hour >= 23 || c.hour < 4;
      g.beginPath(); g.arc(cx, cy, r, a0, a1); g.arc(cx, cy, R0, a1, a0, true); g.closePath(); g.fillStyle = late ? C.violet : C.amber; g.globalAlpha = 0.35 + 0.65 * (c.hours / max); g.fill(); g.globalAlpha = 1;
    }
    for (const [h, l] of [[0, 'midnight'], [6, '6 AM'], [12, 'noon'], [18, '6 PM']] as const) { const a = (h / 24) * Math.PI * 2 - Math.PI / 2; text(g, l, cx + Math.cos(a) * (R1 + 55), cy + Math.sin(a) * (R1 + 55) + 10, 26, MONO, C.dust, { align: 'center' }); }
    vinyl(g, cx, cy, R0 - 10, C.amber);
    const peak = y.clock.reduce((a, b) => (b.hours > a.hours ? b : a), y.clock[0]);
    const hr = (h: number) => (h === 0 ? 'midnight' : h === 12 ? 'noon' : h < 12 ? `${h} AM` : `${h - 12} PM`);
    text(g, `Peak hour: ${hr(peak.hour)}`, M, 1310, 64, SERIF, C.cream);
    text(g, `${pct(y.lateShare)} of plays fell between 11 PM and 4 AM`, M, 1380, 32, SANS, C.violet, { weight: 300 });
    if (y.canon[0]) { text(g, 'Your after-midnight song', M, 1490, 30, SANS, C.dust, { weight: 300 }); fitText(g, y.canon[0].name, M, 1500, W - 2 * M, 64, SERIF, 1); text(g, `${y.canon[0].artist ?? ''} · ${y.canon[0].latePlays} late plays`, M, 1640, 28, MONO, C.dust, { max: W - 2 * M }); }
  });

  // ── Side B — what only Deep Cuts knows ──
  if (p.depth) B('depth', 'The deep end', (g) => {
    const d = p.depth!;
    frame(g, p, 'B', n(), 'How deep you went');
    text(g, `${fmtListeners(listenersAt(d.avg))}`, M, 420, 180, SERIF, C.cream);
    text(g, 'listeners — the size of your average artist’s audience', M, 480, 32, SANS, C.dust, { weight: 300 });
    // the dial: stadium → basement
    const x0 = M, x1 = W - M, yy = 620; const pos = Math.min(1, Math.max(0, d.avg / 0.6));
    const grd = g.createLinearGradient(x0, 0, x1, 0); grd.addColorStop(0, C.dust); grd.addColorStop(1, C.amber);
    rr(g, x0, yy, x1 - x0, 26, 13); g.fillStyle = grd; g.fill();
    const allPos = Math.min(1, Math.max(0, d.allTime / 0.6));
    g.fillStyle = C.cream; g.fillRect(x0 + (x1 - x0) * allPos - 2, yy - 18, 4, 62);
    g.beginPath(); g.arc(x0 + (x1 - x0) * pos, yy + 13, 30, 0, Math.PI * 2); g.fillStyle = C.ink; g.fill(); g.lineWidth = 8; g.strokeStyle = C.amber; g.stroke();
    text(g, 'STADIUM', x0, yy + 100, 24, MONO, C.dust); text(g, 'BASEMENT', x1, yy + 100, 24, MONO, C.dust, { align: 'right' });
    text(g, `▏ your all-time average · this period ${d.avg >= d.allTime ? 'deeper' : 'shallower'} than usual`, x0, yy + 150, 26, MONO, C.dust, { max: x1 - x0 });
    let y2 = 960;
    if (d.deepest) { text(g, 'Deepest cut', M, y2, 30, SANS, C.dust, { weight: 300 }); y2 = fitText(g, d.deepest.artist, M, y2 + 10, W - 2 * M, 84, SERIF, 2); text(g, `${fmtListeners(d.deepest.listeners)} listeners worldwide · you played them ${fmtInt(d.deepest.plays)} times`, M, y2 + 30, 28, MONO, C.amber, { max: W - 2 * M }); y2 += 160; }
    if (d.surface) { text(g, 'Your most mainstream habit', M, y2, 30, SANS, C.dust, { weight: 300 }); y2 = fitText(g, d.surface.artist, M, y2 + 10, W - 2 * M, 64, SERIF, 1); text(g, `${fmtListeners(d.surface.listeners)} listeners · ${fmtInt(d.surface.plays)} plays`, M, y2 + 30, 28, MONO, C.dust); y2 += 140; }
    if (d.underground > 0) text(g, `${pct(d.underground)} of your hours went to artists under 50k listeners`, M, Math.min(y2 + 20, 1700), 32, SANS, C.cream, { weight: 300, max: W - 2 * M });
  });

  if (p.atlas) B('atlas', 'Atlas', (g) => {
    const a = p.atlas!;
    frame(g, p, 'B', n(), 'Where it came from');
    text(g, String(a.countries), M, 440, 230, SERIF, C.cream);
    font(g, 230, SERIF); const wN = g.measureText(String(a.countries)).width;
    text(g, a.countries === 1 ? 'country' : 'countries', M + wN + 30, 440, 60, SERIF, C.dust);
    // world heatmap: Natural Earth 1:110m, log-scaled hours, darker = none
    const mw = W - 2 * M + 40, sc = mw / WORLD.width, mx = M - 20, my = 500;
    const hours = new Map(a.all.map((c) => [c.country, c.hours])); const maxH = Math.log1p(Math.max(...a.all.map((c) => c.hours), 1));
    g.save(); g.translate(mx, my); g.scale(sc, sc);
    g.fillStyle = alpha(C.cream, 0.03); g.fill(new Path2D(WORLD.sphere));
    for (const [cc, d] of Object.entries(WORLD.paths)) {
      const h = hours.get(cc), path = new Path2D(d);
      if (h) { const t = Math.log1p(h) / maxH; g.fillStyle = alpha(C.amber, 0.22 + 0.78 * t); } else g.fillStyle = alpha(C.cream, 0.08);
      g.fill(path); g.strokeStyle = C.ink; g.lineWidth = 0.6; g.stroke(path);
    }
    g.restore();
    let yy = my + WORLD.height * sc + 40;
    // legend
    const lg = g.createLinearGradient(M, 0, M + 300, 0); lg.addColorStop(0, alpha(C.amber, 0.22)); lg.addColorStop(1, C.amber);
    rr(g, M, yy, 300, 14, 7); g.fillStyle = lg; g.fill(); text(g, 'fewer hours → more', M + 320, yy + 14, 22, MONO, C.dust);
    yy += 50;
    a.top.slice(0, 4).forEach((c, i) => {
      text(g, c.name, M, yy + 44, 44, SERIF, C.cream, { max: 640 });
      text(g, `${pct(c.share)} · ${fmtHours(c.hours)}`, W - M, yy + 44, 28, MONO, C.dust, { align: 'right' });
      bar(g, M, yy + 66, W - 2 * M, 12, c.share / Math.max(a.top[0].share, 0.01), i === 0 ? C.amber : alpha(C.amber, 0.55)); yy += 112;
    });
    if (a.newCount) { text(g, `${a.newCount} new on your map`, M, yy + 50, 30, SANS, C.dust, { weight: 300 }); fitText(g, a.newCountries.join(' · ') + (a.newCount > a.newCountries.length ? ' …' : ''), M, yy + 60, W - 2 * M, 44, SERIF, 2, C.moss, 30); }
    else text(g, `Based on ${pct(a.coverage)} of your hours with a known origin`, M, yy + 50, 26, MONO, C.dust);
  });

  if (p.scenes) B('scenes', 'Scenes', (g) => {
    const s = p.scenes!;
    frame(g, p, 'B', n(), 'The scenes you lived in');
    const colors = [C.amber, C.coral, C.moss, C.violet, C.dust];
    // a "label" stack: each scene a slab sized by share
    let yy = 290; const total = 1150;
    s.top.forEach((sc, i) => {
      const h = Math.max(120, total * sc.share);
      rr(g, M, yy, W - 2 * M, h - 16, 22); g.fillStyle = alpha(colors[i], i === 0 ? 0.95 : 0.8); g.fill();
      text(g, sc.label, M + 40, yy + Math.min(h - 16, 140) / 2 + 24, i === 0 ? 72 : 52, SERIF, C.ink, { max: W - 2 * M - 220 });
      text(g, pct(sc.share), W - M - 40, yy + Math.min(h - 16, 140) / 2 + 18, 34, MONO, C.ink, { align: 'right' });
      yy += h;
    });
    if (s.newScene) text(g, `New this year: ${s.newScene}`, M, Math.min(yy + 70, 1720), 38, SANS, C.cream, { weight: 300, max: W - 2 * M });
  });

  if (p.attention && p.attention.sessions > 0) B('attention', 'Attention', (g) => {
    const a = p.attention!;
    frame(g, p, 'B', n(), 'How much you actually heard');
    // a ring: attended share
    const cx = W / 2, cy = 700, r = 300;
    g.lineWidth = 60; g.strokeStyle = alpha(C.cream, 0.08); g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = C.moss; g.lineCap = 'round'; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * a.attended); g.stroke(); g.lineCap = 'butt';
    text(g, pct(a.attended), cx, cy + 50, 170, SERIF, C.cream, { align: 'center' });
    text(g, `${fmtInt(a.attendedHours)} hours with you in the room`, M, 1140, 44, SERIF, C.cream);
    text(g, 'the rest was autoplay with nobody touching the controls', M, 1195, 28, SANS, C.dust, { weight: 300 });
    if (a.topShape) {
      const sh = SHAPE_LABELS[a.topShape];
      text(g, `Across ${fmtInt(a.sessions)} sessions your signature was`, M, 1330, 32, SANS, C.dust, { weight: 300 });
      text(g, sh?.label ?? a.topShape, M, 1440, 100, SERIF, C.amber);
      text(g, `${sh?.note ?? ''} · ${pct(a.topShapeShare)} of sessions`, M, 1510, 30, MONO, C.dust, { max: W - 2 * M });
    }
  });

  if (p.streak) B('streak', 'The streak', (g) => {
    const st = p.streak!;
    frame(g, p, 'B', n(), 'Never missed a day');
    text(g, String(st.days), M, 520, 300, SERIF, C.cream);
    font(g, 300, SERIF); const wD = g.measureText(String(st.days)).width;
    text(g, 'days', M + wD + 30, 520, 70, SERIF, C.amber);
    text(g, `in a row, ${fmtDay(st.from)} – ${fmtDay(st.to)}`, M, 590, 34, SANS, C.dust, { weight: 300 });
    // the chain: one link per day
    const links = Math.min(st.days, 70), per = 14, sz = (W - 2 * M) / per;
    for (let k = 0; k < links; k++) { rr(g, M + (k % per) * sz + 4, 660 + Math.floor(k / per) * sz + 4, sz - 8, sz - 8, 10); g.fillStyle = alpha(C.amber, 0.35 + 0.65 * ((k + 1) / links)); g.fill(); }
    let yy = 660 + Math.ceil(links / per) * sz + 110;
    if (st.bigDay) { text(g, 'Your biggest day', M, yy, 32, SANS, C.dust, { weight: 300 }); text(g, `${fmtDay(st.bigDay.day)} — ${fmtHours(st.bigDay.hours)}`, M, yy + 85, 72, SERIF, C.cream, { max: W - 2 * M }); if (st.bigDay.artist) text(g, `mostly ${st.bigDay.artist}`, M, yy + 140, 30, MONO, C.amber, { max: W - 2 * M }); yy += 250; }
    if (st.longestSession) { text(g, 'Your longest sitting', M, yy, 32, SANS, C.dust, { weight: 300 }); const h = Math.floor(st.longestSession.minutes / 60), m = Math.round(st.longestSession.minutes % 60); text(g, `${h ? `${h} h ` : ''}${m} min · ${st.longestSession.tracks} tracks`, M, yy + 85, 72, SERIF, C.cream, { max: W - 2 * M }); text(g, fmtDay(st.longestSession.day), M, yy + 140, 30, MONO, C.dust); }
  });

  if (p.sound) B('sound', 'Sound', (g) => {
    const s = p.sound!;
    frame(g, p, 'B', n(), 'The tempo of your year');
    text(g, String(Math.round(s.bpm)), M, 520, 300, SERIF, C.cream);
    font(g, 300, SERIF); const wB = g.measureText(String(Math.round(s.bpm))).width;
    text(g, 'BPM', M + wB + 30, 520, 60, MONO, C.amber);
    text(g, 'your average tempo, weighted by time', M, 590, 30, SANS, C.dust, { weight: 300 });
    // pulse line
    g.strokeStyle = C.amber; g.lineWidth = 5; g.beginPath(); const beats = Math.round(s.bpm / 15);
    for (let x = M; x <= W - M; x += 4) { const ph = ((x - M) / (W - 2 * M)) * beats; const f = ph - Math.floor(ph); const yv = 720 - (f < 0.12 ? Math.sin((f / 0.12) * Math.PI) * 70 : 0); if (x === M) g.moveTo(x, yv); else g.lineTo(x, yv); } g.stroke();
    let yy = 870;
    if (s.energy != null) { text(g, 'Energy', M, yy, 32, SANS, C.dust, { weight: 300 }); text(g, pct(s.energy), W - M, yy, 32, MONO, C.cream, { align: 'right' }); bar(g, M, yy + 25, W - 2 * M, 18, s.energy, C.coral); yy += 120; }
    text(g, 'In a minor key', M, yy, 32, SANS, C.dust, { weight: 300 }); text(g, pct(s.minor), W - M, yy, 32, MONO, C.cream, { align: 'right' }); bar(g, M, yy + 25, W - 2 * M, 18, s.minor, C.violet); yy += 160;
    if (s.fastest) { text(g, `Fastest · ${s.fastest.bpm} BPM`, M, yy, 30, MONO, C.amber); yy = fitText(g, s.fastest.track, M, yy + 5, W - 2 * M, 60, SERIF, 1); text(g, s.fastest.artist, M, yy + 25, 30, SANS, C.dust, { weight: 300 }); yy += 130; }
    if (s.slowest) { text(g, `Slowest · ${s.slowest.bpm} BPM`, M, yy, 30, MONO, C.moss); yy = fitText(g, s.slowest.track, M, yy + 5, W - 2 * M, 60, SERIF, 1); text(g, s.slowest.artist, M, yy + 25, 30, SANS, C.dust, { weight: 300 }); }
  });

  if (p.weather) B('weather', 'Weather', (g) => {
    const w = p.weather!;
    frame(g, p, 'B', n(), 'The forecast, in hindsight');
    text(g, w.glyph, W / 2, 720, 380, SANS, C.cream, { align: 'center' });
    if (w.lift >= 1.15) { fitText(g, `${w.label} days pulled you in`, M, 860, W - 2 * M, 96, SERIF, 2); text(g, `${pct(w.share)} of your listening fell on ${w.label.toLowerCase()} days — ${w.lift.toFixed(1)}× your usual`, M, 1130, 30, SANS, C.dust, { weight: 300, max: W - 2 * M }); }
    else fitText(g, 'Rain or shine, you kept playing', M, 860, W - 2 * M, 96, SERIF, 2);
    if (w.rainSong) { text(g, 'Your rainy-day song', M, 1320, 32, SANS, C.dust, { weight: 300 }); const yy = fitText(g, w.rainSong.track, M, 1330, W - 2 * M, 84, SERIF, 2, C.amber); text(g, `${w.rainSong.artist} · ${w.rainSong.plays} plays under grey skies`, M, yy + 30, 28, MONO, C.dust, { max: W - 2 * M }); }
  });

  if (p.words) B('words', 'Words', (g) => {
    const wd = p.words!;
    frame(g, p, 'B', n(), wd.distinctive ? 'Words your year leaned on' : 'What your year was singing about');
    const max = wd.words[0].weight, min = wd.words[wd.words.length - 1].weight;
    const colors = [C.amber, C.cream, C.coral, C.moss, C.violet, C.cream];
    let x = M, yy = 480, lineMax = 0;
    wd.words.forEach((w, i) => {
      const size = Math.round(70 + 150 * ((w.weight - min) / Math.max(1, max - min)) ** 1.4);
      font(g, size, SERIF); const ww = g.measureText(w.text).width;
      if (x + ww > W - M) { x = M; yy += lineMax * 1.35; lineMax = 0; }
      if (yy > 1600) return;
      g.fillStyle = colors[i % colors.length]; g.fillText(w.text, x, yy); x += ww + 40; lineMax = Math.max(lineMax, size);
    });
    text(g, wd.distinctive ? `sung more than your usual · ${fmtInt(wd.tracks)} songs' lyrics · keywords only` : `keywords from ${fmtInt(wd.tracks)} songs' lyrics · no lyrics stored`, M, 1720, 24, MONO, C.dust, { max: W - 2 * M });
  });

  if (y.keptDiscoveries.length || y.droppedDiscoveries.length) B('discoveries', 'Discoveries', (g) => {
    frame(g, p, 'B', n(), `${fmtInt(y.newArtists)} new artist${y.newArtists === 1 ? '' : 's'}. Some stayed.`);
    const col = (title: string, sub: string, list: { artist: string; plays: number }[], x: number, color: string) => {
      text(g, title, x, 340, 64, SERIF, color); text(g, sub, x, 390, 26, MONO, C.dust);
      list.slice(0, 7).forEach((d, i) => { text(g, d.artist, x, 500 + i * 150, 44, SERIF, C.cream, { max: 400 }); text(g, `${d.plays} plays`, x, 545 + i * 150, 26, MONO, C.dust); });
      if (!list.length) text(g, title === 'Stuck' ? 'Too soon to tell' : 'None — you kept them all', x, 500, 36, SANS, C.dust, { weight: 300 });
    };
    col('Stuck', 'still playing 90+ days on', y.keptDiscoveries, M, C.moss);
    g.strokeStyle = C.line; g.lineWidth = 2; g.beginPath(); g.moveTo(W / 2, 300); g.lineTo(W / 2, 1600); g.stroke();
    col('Faded', 'burned bright, gone in 90', y.droppedDiscoveries, W / 2 + 40, C.coral);
  });

  if (p.awards.length >= 2) B('awards', 'Superlatives', (g) => {
    frame(g, p, 'B', n(), 'And the awards go to…');
    const list = p.awards.slice(0, 5); let yy = 300;
    list.forEach((a) => {
      rr(g, M, yy, W - 2 * M, 250, 24); g.fillStyle = C.surface; g.fill(); g.strokeStyle = C.line; g.lineWidth = 2; g.stroke();
      text(g, a.title.toUpperCase(), M + 40, yy + 62, 26, MONO, C.amber);
      text(g, a.winner!.name, M + 40, yy + 140, 60, SERIF, C.cream, { max: W - 2 * M - 80 });
      text(g, a.winner!.stat, M + 40, yy + 200, 28, MONO, C.dust, { max: W - 2 * M - 80 });
      yy += 280;
    });
  });

  // Patient zero — the first track of every new scene
  if (p.patientZero.length) B('patientzero', 'Patient zero', (g) => {
    frame(g, p, 'B', n(), 'Where each new obsession started');
    const n0 = p.patientZero.length, slot = Math.min(380, 1400 / n0); let yy = 300;
    p.patientZero.forEach((z, i) => {
      text(g, `${fmtDay(z.day).toUpperCase()} · PATIENT ZERO FOR`, M, yy + 34, 26, MONO, C.dust);
      text(g, z.label, M, yy + 120, n0 <= 3 ? 84 : 66, SERIF, [C.amber, C.moss, C.coral, C.violet][i % 4], { max: W - 2 * M });
      const y2 = fitText(g, `“${z.track}”`, M, yy + 140, W - 2 * M, n0 <= 3 ? 54 : 44, SERIF, 2, C.cream, 32);
      text(g, `${z.artist} → ${fmtHours(z.hours)} of ${z.label} since`, M, y2 + 26, 28, MONO, C.dust, { max: W - 2 * M });
      yy += slot; if (i < n0 - 1) { g.strokeStyle = C.line; g.lineWidth = 2; g.beginPath(); g.moveTo(M, yy - 20); g.lineTo(W - M, yy - 20); g.stroke(); }
    });
  });

  // The comeback
  if (p.comeback) B('comeback', 'The comeback', (g) => {
    const c = p.comeback!;
    frame(g, p, 'B', n(), 'The comeback');
    const yrs = c.gapDays / 365;
    text(g, yrs >= 1.5 ? `${yrs.toFixed(yrs >= 10 ? 0 : 1)}` : String(Math.round(c.gapDays / 30)), M, 520, 300, SERIF, C.cream);
    font(g, 300, SERIF); const w0 = g.measureText(yrs >= 1.5 ? `${yrs.toFixed(yrs >= 10 ? 0 : 1)}` : String(Math.round(c.gapDays / 30))).width;
    text(g, yrs >= 1.5 ? 'years' : 'months', M + w0 + 30, 520, 70, SERIF, C.amber);
    text(g, 'of silence, then you came back to', M, 600, 36, SANS, C.dust, { weight: 300 });
    let yy = fitText(g, c.artist, M, 640, W - 2 * M, 130, SERIF, 3);
    // the gap drawn as a broken groove
    const y2 = yy + 120; g.lineWidth = 10; g.lineCap = 'round';
    g.strokeStyle = C.dust; g.beginPath(); g.moveTo(M, y2); g.lineTo(M + 140, y2); g.stroke();
    g.setLineDash([2, 22]); g.strokeStyle = alpha(C.cream, 0.3); g.beginPath(); g.moveTo(M + 170, y2); g.lineTo(W - M - 230, y2); g.stroke(); g.setLineDash([]);
    g.strokeStyle = C.amber; g.beginPath(); g.moveTo(W - M - 200, y2); g.lineTo(W - M, y2); g.stroke(); g.lineCap = 'butt';
    text(g, fmtDay(c.lastBefore) + ` ’${c.lastBefore.slice(2, 4)}`, M, y2 + 60, 26, MONO, C.dust);
    text(g, fmtDay(c.returned) + ` ’${c.returned.slice(2, 4)}`, W - M, y2 + 60, 26, MONO, C.amber, { align: 'right' });
    yy = y2 + 200;
    text(g, `${fmtInt(c.plays)} plays since you came back`, M, yy, 54, SERIF, C.cream);
  });

  // Heard in the wild
  if (p.wild) B('wild', 'Heard in the wild', (g) => {
    const w = p.wild!;
    frame(g, p, 'B', n(), 'Heard in the wild');
    text(g, fmtInt(w.captures), M, 470, 230, SERIF, C.cream);
    text(g, `songs caught playing around you · ${fmtInt(w.songs)} different ones`, M, 535, 32, SANS, C.dust, { weight: 300, max: W - 2 * M });
    text(g, `${fmtInt(w.neverStreamed)} you’ve never streamed yourself`, M, 600, 34, SANS, C.amber, { weight: 300 });
    let yy = 720;
    if (w.kept.length) {
      text(g, 'Heard it out there — then made it yours', M, yy, 34, SANS, C.dust, { weight: 300 });
      w.kept.forEach((k) => { text(g, k.track, M, yy + 120, 72, SERIF, C.cream, { max: W - 2 * M }); text(g, `${k.artist} · caught ${fmtDay(k.heard)} · ${k.plays} plays since`, M, yy + 175, 28, MONO, C.moss, { max: W - 2 * M }); yy += 190; });
    } else text(g, 'None of them crossed over into your record — yet.', M, yy + 60, 40, SERIF, C.cream, { max: W - 2 * M });
  });

  // Year over year
  if (p.yoy) B('yoy', 'Then vs now', (g) => {
    const { now, then } = p.yoy!;
    frame(g, p, 'B', n(), `${then.label === 'the period before' ? 'The period before' : then.label} → ${now.label}`);
    const L = M, Rx = W / 2 + 30, cw = W / 2 - M - 30;
    text(g, then.code, L, 430, 150, SERIF, C.dust); text(g, now.code, Rx, 430, 150, SERIF, C.amber);
    text(g, then.name, L, 490, 30, SERIF, C.dust, { max: cw }); text(g, now.name, Rx, 490, 30, SERIF, C.cream, { max: cw });
    const rows: [string, string, string, number, number][] = [
      ['HOURS', fmtInt(then.hours), fmtInt(now.hours), then.hours, now.hours],
      ['ARTISTS', fmtInt(then.artists), fmtInt(now.artists), then.artists, now.artists],
      ['NEW TO YOU', fmtInt(then.newArtists), fmtInt(now.newArtists), then.newArtists, now.newArtists],
      ...(then.listeners != null && now.listeners != null ? [['AVG ARTIST AUDIENCE', fmtListeners(then.listeners), fmtListeners(now.listeners), -then.listeners, -now.listeners] as [string, string, string, number, number]] : []),
      ...(then.countries != null && now.countries != null ? [['COUNTRIES', String(then.countries), String(now.countries), then.countries, now.countries] as [string, string, string, number, number]] : []),
    ];
    let yy = 600;
    rows.forEach(([k, a, b, va, vb]) => {
      text(g, k, L, yy, 22, MONO, C.dust);
      text(g, a, L, yy + 70, 60, SERIF, C.dust);
      text(g, b, Rx, yy + 70, 60, SERIF, C.cream);
      const up = vb > va * 1.03, down = vb < va * 0.97;
      text(g, up ? '▲' : down ? '▼' : '=', W / 2 - 15, yy + 62, 34, SANS, up ? C.moss : down ? C.coral : C.dust, { align: 'center' });
      yy += 140;
    });
    text(g, 'HEADLINER', L, yy + 10, 22, MONO, C.dust);
    text(g, then.topArtist ?? '—', L, yy + 70, 40, SERIF, C.dust, { max: cw }); text(g, now.topArtist ?? '—', Rx, yy + 70, 40, SERIF, C.cream, { max: cw });
    const changed = [...now.code].filter((ch, i) => ch !== then.code[i]).length;
    text(g, changed ? `${changed} letter${changed === 1 ? '' : 's'} of your code changed.` : 'Same code. Consistent.', L, Math.min(yy + 190, 1700), 38, SANS, C.amber, { weight: 300 });
    void cw;
  });

  // Run-out groove — the matrix code
  cards.push({ id: 'matrix', side: 'R', title: 'Matrix code', w: W, h: H, draw: (g) => {
    const m = p.matrix;
    frame(g, p, 'R', 'O', 'Etched in the run-out groove');
    const cw = (W - 2 * M) / 4;
    let ls = 300; font(g, ls, SERIF); while (ls > 120 && Math.max(...m.axes.map((ax) => g.measureText(ax.letter).width)) > cw - 24) { ls -= 10; font(g, ls, SERIF); }
    m.axes.forEach((ax, i) => { text(g, ax.letter, M + cw * i + cw / 2, 560, ls, SERIF, i % 2 ? C.cream : C.amber, { align: 'center' }); text(g, ax.word.toUpperCase(), M + cw * i + cw / 2, 640, 26, MONO, C.dust, { align: 'center' }); });
    let yy = fitText(g, m.name, M, 720, W - 2 * M, 110, SERIF, 2);
    yy = fitText(g, m.line, M, yy + 10, W - 2 * M, 40, SANS, 3, C.dust, 30);
    yy = Math.max(yy + 60, 1150);
    text(g, 'THE RECEIPTS', M, yy, 26, MONO, C.amber); yy += 30;
    m.axes.forEach((ax) => { yy = fitText(g, `${ax.letter} — ${ax.receipt}`, M, yy, W - 2 * M, 30, MONO, 2, C.dust, 24) + 30; });
  } });

  // Bonus track — the forecast for next year
  if (p.outlook) cards.push({ id: 'outlook', side: 'R', title: 'Next year', w: W, h: H, draw: (g) => {
    const o = p.outlook!;
    frame(g, p, 'R', '+', 'Bonus track: the forecast');
    text(g, 'Rising into', M, 340, 50, SERIF, C.dust);
    text(g, /^\d{4}$/.test(y.label) ? String(Number(y.label) + 1) : 'what comes next', M, 470, 140, SERIF, C.cream);
    let yy = 560;
    o.warm.forEach((f, i) => {
      rr(g, M, yy, W - 2 * M, 190, 24); g.fillStyle = alpha(C.amber, 0.1 + 0.05 * (3 - i)); g.fill();
      text(g, f.kind === 'scene' ? 'SCENE' : 'ARTIST', M + 36, yy + 52, 22, MONO, C.amber);
      text(g, f.label, M + 36, yy + 125, 60, SERIF, C.cream, { max: W - 2 * M - 260 });
      text(g, `${f.ratio >= 10 ? '10+' : f.ratio.toFixed(1)}×`, W - M - 36, yy + 125, 64, SERIF, C.amber, { align: 'right' });
      yy += 215;
    });
    if (o.cold.length) text(g, `Cooling: ${o.cold.map((c) => c.label).join(' · ')}`, M, Math.min(yy + 40, 1640), 30, SANS, C.dust, { weight: 300, max: W - 2 * M });
    text(g, `last 4 weeks vs the 12 before · as of ${fmtDay(o.asOf)}`, M, 1720, 22, MONO, C.dust, { max: W - 2 * M });
  } });

  // Back cover — the roast (optional; off until you pick it)
  if (p.roast) cards.push({ id: 'roast', side: 'R', title: 'Roast', w: W, h: H, optional: true, draw: (g) => {
    frame(g, p, 'R', '☠', 'Back cover: the roast');
    text(g, 'Your record', M, 340, 60, SERIF, C.dust); text(g, 'has notes.', M, 440, 110, SERIF, C.coral);
    let yy = 560;
    p.roast!.lines.forEach((l) => {
      yy = fitText(g, l.line, M, yy, W - 2 * M, 54, SERIF, 4, C.cream, 34);
      yy = fitText(g, l.receipt, M, yy + 5, W - 2 * M, 24, MONO, 2, C.dust, 20) + 70;
    });
    text(g, 'every line is a fact from your record · medium heat', M, 1720, 22, MONO, C.dust);
  } });

  // Sleeve — the summary, feed-sized
  cards.push({ id: 'sleeve', side: 'S', title: 'Sleeve', w: 1080, h: 1350, draw: (g, artMap) => {
    const w = 1080, h = 1350;
    frame(g, p, '', '', '', w, h);
    text(g, 'THE PRESSING', M, 270, 96, SERIF, C.cream);
    text(g, `${hoursLabel} · ${fmtInt(y.plays)} plays · ${fmtInt(y.artists)} artists`, M, 330, 30, MONO, C.dust);
    const s = 210; y.topAlbums.slice(0, 4).forEach((a, i) => art(g, artMap.get(a.albumId), M + i * (s + 20), 380, s, a.album));
    const cells: [string, string][] = [
      ['HEADLINER', y.topArtists[0]?.artist ?? '—'], ['TOP TRACK', y.topTracks[0]?.track ?? '—'],
      ['ERA', p.eras[p.eras.length - 1]?.name ?? '—'], ['SCENE', p.scenes?.top[0]?.label ?? '—'],
      ['DEPTH', p.depth ? `${fmtListeners(listenersAt(p.depth.avg))} listeners` : '—'], ['ATLAS', p.atlas ? `${p.atlas.countries} countries` : '—'],
    ];
    cells.forEach(([k, v], i) => { const cx = M + (i % 2) * 460, cy = 680 + Math.floor(i / 2) * 125; text(g, k, cx, cy, 22, MONO, C.amber); text(g, v, cx, cy + 56, 42, SERIF, C.cream, { max: 420 }); });
    text(g, p.matrix.code, M, 1180, 120, SERIF, C.amber);
    font(g, 120, SERIF); const cw2 = g.measureText(p.matrix.code).width;
    text(g, p.matrix.name, M + cw2 + 40, 1135, 40, SERIF, C.cream, { max: w - 2 * M - cw2 - 40 });
    text(g, p.matrix.axes.map((a) => a.word).join(' · '), M + cw2 + 40, 1180, 24, MONO, C.dust, { max: w - 2 * M - cw2 - 40 });
  } });
  const PL: Record<string, string> = { tracks: 'tracks', earworms: 'earworms', seasons: 'seasons', depth: 'deepest', atlas: 'atlas', weather: 'weather', patientzero: 'patientzero', comeback: 'comeback', wild: 'wild' };
  for (const c of cards) { const k = PL[c.id]; if (k && p.playlists[k]?.length) c.playlist = k; }
  return cards;
}

/** 1080×1080 one-fact cards for feeds. */
export function buildSquares(p: Pressing): CardSpec[] {
  const y = p.review, S = 1080, out: CardSpec[] = [];
  const sq = (id: string, kicker: string, big: string, sub: string, color = C.amber) => out.push({ id: `sq-${id}`, side: 'Q', title: kicker, w: S, h: S, draw: (g) => {
    g.fillStyle = C.ink; g.fillRect(0, 0, S, S);
    for (let r = 120; r < 900; r += 9) { g.beginPath(); g.arc(S * 1.02, S * 1.02, r, 0, Math.PI * 2); g.strokeStyle = alpha(C.cream, r % 63 < 9 ? 0.05 : 0.022); g.lineWidth = 1; g.stroke(); }
    text(g, `THE PRESSING · ${y.label.toUpperCase()}`, M, 120, 24, MONO, C.dust);
    text(g, kicker, M, 400, 40, SANS, C.dust, { weight: 300, max: S - 2 * M });
    const yy = fitText(g, big, M, 430, S - 2 * M, 170, SERIF, 3, C.cream, 60);
    fitText(g, sub, M, yy + 20, S - 2 * M, 40, SANS, 3, color, 28);
    text(g, p.catalogue, M, S - 80, 22, MONO, C.dust); text(g, 'deep cuts', S - M, S - 80, 22, MONO, C.dust, { align: 'right' });
  } });
  sq('hours', 'This year I listened to', `${fmtInt(y.hours)} hours`, `${fmtInt(y.artists)} artists · ${fmtInt(y.newArtists)} new`);
  if (y.topArtists[0]) sq('headliner', 'My headliner', y.topArtists[0].artist, `${fmtHours(y.topArtists[0].hours)} · ${pct(y.topArtists[0].hours / Math.max(1, y.hours))} of my year`);
  if (p.earworms[0]) sq('earworm', 'Stuck in my head', p.earworms[0].track, `${p.earworms[0].artist} · on repeat ${p.earworms[0].loopDays} days`, C.coral);
  if (p.depth?.deepest) sq('deepest', 'My deepest cut', p.depth.deepest.artist, `${fmtListeners(p.depth.deepest.listeners)} listeners worldwide — I played them ${p.depth.deepest.plays} times`);
  if (p.atlas) sq('atlas', 'My music came from', `${p.atlas.countries} countries`, p.atlas.top.slice(0, 3).map((c) => c.name).join(' · '), C.moss);
  if (p.comeback) sq('comeback', 'My comeback of the year', p.comeback.artist, `back after ${Math.round(p.comeback.gapDays / 30)} months`);
  if (p.streak) sq('streak', 'Never missed a day', `${p.streak.days} days`, `in a row, ${fmtDay(p.streak.from)} – ${fmtDay(p.streak.to)}`);
  sq('code', `${p.matrix.code} — my matrix code`, p.matrix.name, p.matrix.line);
  return out;
}

// ── rendering ─────────────────────────────────────────────────────────────────────────────────────
function loadImage(url: string, ms = 5000): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image(); img.crossOrigin = 'anonymous'; const t = setTimeout(() => resolve(null), ms);
    img.onload = () => { clearTimeout(t); resolve(img); }; img.onerror = () => { clearTimeout(t); resolve(null); }; img.src = url;
  });
}

export async function loadArt(p: Pressing): Promise<ArtMap> {
  const m: ArtMap = new Map();
  await Promise.all(p.review.topAlbums.slice(0, 4).filter((a) => a.imageUrl).map(async (a) => { const img = await loadImage(a.imageUrl!); if (img) m.set(a.albumId, img); }));
  return m;
}

export async function ensureFonts() {
  await Promise.all(['400 120px Fraunces', '300 34px Outfit', '400 28px "IBM Plex Mono"'].map((f) => document.fonts.load(f))).catch(() => {});
}

/** Draws a card to a fresh canvas. If cover art taints it, redraws without art so it can still be exported. */
export function renderCard(card: CardSpec, art: ArtMap): HTMLCanvasElement {
  const draw = (a: ArtMap) => { const c = document.createElement('canvas'); c.width = card.w; c.height = card.h; const g = c.getContext('2d')!; g.textBaseline = 'alphabetic'; card.draw(g, a); return c; };
  const c = draw(art);
  try { c.getContext('2d')!.getImageData(0, 0, 1, 1); return c; } catch { return draw(new Map()); }
}

export const cardFileName = (p: Pressing, card: CardSpec, i: number) => `deep-cuts-pressing-${p.review.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}-${String(i + 1).padStart(2, '0')}-${card.id}.png`;
