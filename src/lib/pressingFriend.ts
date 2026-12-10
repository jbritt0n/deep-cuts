/**
 * The Pressing — compare codes with a friend. "Export my code" writes a small JSON file (no plays, no history: just
 * the code, its four numbers, top artists by hours, countries and scenes). Import a friend's file and you get a
 * duet card: both codes side by side, how alike you are, what you share, and what each of you should play the other.
 */
import { C } from './theme';
import { fmtInt } from './format';
import type { Pressing } from './pressingQueries';
import { countryName } from './originQueries';
import type { CardSpec } from './pressingCards';

export type FriendCard = {
  v: 1; app: 'deep-cuts-pressing'; who: string; label: string; catalogue: string; code: string; name: string;
  axes: { letter: string; word: string; value: number }[]; hours: number; artists: number;
  topArtists: { name: string; hours: number }[]; deepest: { name: string; listeners: number }[];
  countries: { cc: string; name: string; hours: number }[]; scenes: { label: string; share: number }[];
};
export type Duet = { overlap: number; shared: string[]; mineOnly: string[]; theirsOnly: string[]; sharedCountries: number; sameLetters: number; recommendToThem: string[]; recommendToMe: string[] };

export function friendCardFrom(p: Pressing, who: string): FriendCard {
  const deep = p.depth?.deepest ? [{ name: p.depth.deepest.artist, listeners: p.depth.deepest.listeners }] : [];
  return {
    v: 1, app: 'deep-cuts-pressing', who: who.trim() || 'A listener', label: p.review.label, catalogue: p.catalogue, code: p.matrix.code, name: p.matrix.name,
    axes: p.matrix.axes.map((a) => ({ letter: a.letter, word: a.word, value: Math.round(a.value * 1000) / 1000 })), hours: Math.round(p.review.hours), artists: p.review.artists,
    topArtists: p.wideArtists.map((a) => ({ name: a.name, hours: Math.round(a.hours * 10) / 10 })), deepest: deep,
    countries: (p.atlas?.all ?? []).slice(0, 40).map((c) => ({ cc: c.country, name: countryName(c.country), hours: Math.round(c.hours * 10) / 10 })), scenes: (p.scenes?.top ?? []).map((s) => ({ label: s.label, share: Math.round(s.share * 1000) / 1000 })),
  };
}

export function parseFriendCard(text: string): FriendCard {
  const j = JSON.parse(text) as Partial<FriendCard>;
  if (j?.app !== 'deep-cuts-pressing' || j.v !== 1 || typeof j.code !== 'string' || !Array.isArray(j.topArtists)) throw new Error('That isn’t a Deep Cuts code file.');
  const s = (x: unknown, n = 120) => String(x ?? '').slice(0, n);
  return {
    v: 1, app: 'deep-cuts-pressing', who: s(j.who, 40) || 'A friend', label: s(j.label, 30), catalogue: s(j.catalogue, 40), code: s(j.code, 4).toUpperCase(), name: s(j.name, 60),
    axes: (j.axes ?? []).slice(0, 4).map((a) => ({ letter: s(a.letter, 1), word: s(a.word, 20), value: Number(a.value) || 0 })), hours: Number(j.hours) || 0, artists: Number(j.artists) || 0,
    topArtists: j.topArtists.slice(0, 200).map((a) => ({ name: s(a.name), hours: Number(a.hours) || 0 })), deepest: (j.deepest ?? []).slice(0, 10).map((d) => ({ name: s(d.name), listeners: Number(d.listeners) || 0 })),
    countries: (j.countries ?? []).slice(0, 60).map((c) => ({ cc: s(c.cc, 2), name: s(c.name, 60), hours: Number(c.hours) || 0 })), scenes: (j.scenes ?? []).slice(0, 10).map((x) => ({ label: s(x.label, 60), share: Number(x.share) || 0 })),
  };
}

const key = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/^the\s+/, '').replace(/[^a-z0-9]+/g, '');

/** Cosine similarity of the two top-artist hour vectors, plus the overlaps that make a good card. */
export function duet(me: FriendCard, them: FriendCard): Duet {
  const a = new Map(me.topArtists.map((x) => [key(x.name), x])), b = new Map(them.topArtists.map((x) => [key(x.name), x]));
  let dot = 0, na = 0, nb = 0;
  for (const [k, x] of a) { na += x.hours ** 2; const y = b.get(k); if (y) dot += x.hours * y.hours; }
  for (const [, y] of b) nb += y.hours ** 2;
  const shared = [...a.keys()].filter((k) => b.has(k)).sort((x, y) => (a.get(y)!.hours + b.get(y)!.hours) - (a.get(x)!.hours + b.get(x)!.hours)).map((k) => a.get(k)!.name);
  const mineOnly = me.topArtists.filter((x) => !b.has(key(x.name))).map((x) => x.name);
  const theirsOnly = them.topArtists.filter((x) => !a.has(key(x.name))).map((x) => x.name);
  const cc = new Set(me.countries.map((c) => c.cc));
  return {
    overlap: na && nb ? dot / Math.sqrt(na * nb) : 0, shared, mineOnly, theirsOnly, sharedCountries: them.countries.filter((c) => cc.has(c.cc)).length,
    sameLetters: [...me.code].filter((ch, i) => ch === them.code[i]).length,
    recommendToThem: [...me.deepest.map((d) => d.name).filter((n) => !b.has(key(n))), ...mineOnly].slice(0, 3),
    recommendToMe: [...them.deepest.map((d) => d.name).filter((n) => !a.has(key(n))), ...theirsOnly].slice(0, 3),
  };
}

export function duetCard(me: FriendCard, them: FriendCard, d: Duet): CardSpec {
  const W = 1080, H = 1920, M = 90, SERIF = 'Fraunces, Georgia, serif', SANS = 'Outfit, system-ui, sans-serif', MONO = '"IBM Plex Mono", ui-monospace, monospace';
  const t = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, fam: string, color: string, align: CanvasTextAlign = 'left', max = W - 2 * M) => {
    g.font = `${fam === SANS ? 300 : 400} ${size}px ${fam}`; g.fillStyle = color; g.textAlign = align; let v = s; while (v.length > 1 && g.measureText(v).width > max) v = v.slice(0, -2) + '…'; g.fillText(v, x, y); g.textAlign = 'left';
  };
  return { id: 'duet', side: 'D', title: `Duet with ${them.who}`, w: W, h: H, draw: (g) => {
    g.fillStyle = C.ink; g.fillRect(0, 0, W, H);
    // two records overlapping, sized by how alike you are
    const r = 260, sep = 2 * r * (1 - d.overlap * 0.8);
    for (const [cx, col] of [[W / 2 - sep / 2, C.amber], [W / 2 + sep / 2, C.coral]] as const) {
      g.globalAlpha = 0.85; g.beginPath(); g.arc(cx, 640, r, 0, Math.PI * 2); g.fillStyle = C.surface; g.fill();
      for (let rr = r * 0.4; rr < r; rr += 8) { g.beginPath(); g.arc(cx, 640, rr, 0, Math.PI * 2); g.strokeStyle = 'rgba(255,255,255,0.05)'; g.lineWidth = 1; g.stroke(); }
      g.beginPath(); g.arc(cx, 640, r * 0.32, 0, Math.PI * 2); g.fillStyle = col; g.fill(); g.globalAlpha = 1;
    }
    t(g, `THE PRESSING · DUET · ${me.label.toUpperCase()}`, M, 120, 26, MONO, C.dust);
    t(g, me.code, W / 2 - sep / 2, 655, 42, SERIF, C.ink, 'center', 150); t(g, them.code, W / 2 + sep / 2, 655, 42, SERIF, C.ink, 'center', 150);
    t(g, me.who, M, 300, 44, SERIF, C.amber, 'left', W / 2 - M); t(g, them.who, W - M, 300, 44, SERIF, C.coral, 'right', W / 2 - M);
    t(g, me.name, M, 345, 26, SANS, C.dust, 'left', W / 2 - M); t(g, them.name, W - M, 345, 26, SANS, C.dust, 'right', W / 2 - M);
    t(g, `${Math.round(d.overlap * 100)}%`, W / 2, 1050, 170, SERIF, C.cream, 'center');
    t(g, 'similarity among our top 100 artists', W / 2, 1110, 28, MONO, C.dust, 'center');
    t(g, `${d.sameLetters}/4 letters · ${d.shared.length} artists · ${d.sharedCountries} countries in common`, W / 2, 1160, 26, MONO, C.dust, 'center');
    let yy = 1290;
    if (d.shared.length) { t(g, 'You meet at', M, yy, 30, SANS, C.dust); t(g, d.shared.slice(0, 3).join(' · '), M, yy + 65, 48, SERIF, C.cream); yy += 150; }
    t(g, `Play ${them.who}`, M, yy, 30, SANS, C.amber); t(g, d.recommendToThem.join(' · ') || '—', M, yy + 60, 42, SERIF, C.cream); yy += 140;
    t(g, `${them.who} should play you`, M, yy, 30, SANS, C.coral); t(g, d.recommendToMe.join(' · ') || '—', M, yy + 60, 42, SERIF, C.cream);
    g.strokeStyle = C.line; g.lineWidth = 2; g.beginPath(); g.moveTo(M, H - 140); g.lineTo(W - M, H - 140); g.stroke();
    t(g, `${me.catalogue} × ${them.catalogue}`, M, H - 85, 22, MONO, C.dust); t(g, `${fmtInt(me.hours)} h · ${fmtInt(them.hours)} h`, W - M, H - 85, 22, MONO, C.dust, 'right');
  } };
}

// ── Three-record swap ─────────────────────────────────────────────────────────────────────────────
// You pick three songs and an optional "play this if…" line each. Your friend's app checks every pick against
// their whole local archive — so a wide listener can recommend well even when top-100 lists barely overlap.
export type SwapPick = { trackId: string | null; track: string; artist: string; note: string };
export type SwapFile = { v: 1; app: 'deep-cuts-swap'; who: string; label: string; picks: SwapPick[] };
export type SwapMatch = SwapPick & { yourPlays: number; yourLast: string | null; artistPlays: number };

export function swapFile(who: string, label: string, picks: SwapPick[]): SwapFile {
  return { v: 1, app: 'deep-cuts-swap', who: who.trim() || 'A friend', label, picks: picks.slice(0, 3).map((x) => ({ ...x, note: x.note.slice(0, 140) })) };
}
export function parseSwap(text: string): SwapFile {
  const j = JSON.parse(text) as Partial<SwapFile>;
  if (j?.app !== 'deep-cuts-swap' || j.v !== 1 || !Array.isArray(j.picks)) throw new Error('That isn’t a Deep Cuts swap file.');
  const s = (x: unknown, n = 120) => String(x ?? '').slice(0, n);
  return { v: 1, app: 'deep-cuts-swap', who: s(j.who, 40) || 'A friend', label: s(j.label, 30), picks: j.picks.slice(0, 3).map((x) => ({ trackId: x.trackId ? s(x.trackId, 80) : null, track: s(x.track), artist: s(x.artist), note: s(x.note, 140) })) };
}

export function swapCard(f: SwapFile, matches: SwapMatch[]): CardSpec {
  const W = 1080, H = 1920, M = 90, SERIF = 'Fraunces, Georgia, serif', SANS = 'Outfit, system-ui, sans-serif', MONO = '"IBM Plex Mono", ui-monospace, monospace';
  const t = (g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, fam: string, color: string, max = W - 2 * M, style = '') => {
    g.font = `${style}${fam === SANS ? 300 : 400} ${size}px ${fam}`; g.fillStyle = color; let v = s; while (v.length > 1 && g.measureText(v).width > max) v = v.slice(0, -2) + '…'; g.fillText(v, x, y);
  };
  return { id: 'swap', side: 'D', title: `Three from ${f.who}`, w: W, h: H, draw: (g) => {
    g.fillStyle = C.ink; g.fillRect(0, 0, W, H);
    t(g, 'THE PRESSING · THREE-RECORD SWAP', M, 120, 26, MONO, C.dust);
    t(g, `Three records`, M, 300, 90, SERIF, C.cream); t(g, `from ${f.who}`, M, 400, 90, SERIF, C.coral);
    let yy = 520;
    matches.forEach((m, i) => {
      g.beginPath(); g.roundRect(M, yy, W - 2 * M, 380, 28); g.fillStyle = C.surface; g.fill();
      t(g, `0${i + 1}`, M + 40, yy + 70, 30, MONO, C.amber);
      t(g, m.track, M + 40, yy + 150, 62, SERIF, C.cream, W - 2 * M - 80);
      t(g, m.artist, M + 40, yy + 200, 32, SANS, C.dust, W - 2 * M - 80);
      if (m.note) t(g, `“${m.note}”`, M + 40, yy + 265, 32, SERIF, C.coral, W - 2 * M - 80, 'italic ');
      t(g, m.yourPlays ? `you've played it ${m.yourPlays}× · last ${m.yourLast}` : m.artistPlays ? `new song — you know the artist (${m.artistPlays} plays)` : 'completely new to you', M + 40, yy + 335, 26, MONO, m.yourPlays ? C.dust : C.moss, W - 2 * M - 80);
      yy += 410;
    });
  } };
}
