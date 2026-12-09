/**
 * The Pressing — Year in Review v2. A period cut to vinyl: one story of "tracks" (cards), Side A for what you
 * played, Side B for what only Deep Cuts knows — eras, depth, the map, scenes, attention, sound, weather, words —
 * ending in a matrix code (a four-letter listening type built from real signals, every threshold shown).
 *
 * Every section is optional: when enrichment hasn't reached it (no popularity, no origins, no weather…) it comes
 * back null and its card is left out, so the story is always as long as the record can honestly make it.
 */
import { query, num, str } from './db';
import { playsWhere } from './filter';
import { eras as allEras, periodReview, type Period, type YearReview } from './insightQueries';
import { awards, type Award } from './awardQueries';
import { rangeWeather } from './weatherQueries';
import { bucketInfo } from './weather';

export type PressingEra = { name: string; /** weeks inside the period */ start: string; end: string; weeks: number; hours: number; lead: string | null; inProgress: boolean };
export type PressingDepth = { avg: number; allTime: number; coverage: number; deepest: { artist: string; listeners: number; plays: number } | null; surface: { artist: string; listeners: number; plays: number } | null; underground: number };
export type PressingAtlas = { countries: number; top: { country: string; name: string; hours: number; share: number }[]; newCountries: string[]; coverage: number };
export type PressingScenes = { top: { scene: string; label: string; share: number }[]; newScene: string | null };
export type PressingAttention = { attended: number; attendedHours: number; sessions: number; topShape: string | null; topShapeShare: number; albumShare: number };
export type PressingSound = { bpm: number; energy: number | null; minor: number; coverage: number; fastest: { track: string; artist: string; bpm: number } | null; slowest: { track: string; artist: string; bpm: number } | null };
export type PressingWeather = { label: string; glyph: string; lift: number; share: number; rainSong: { track: string; artist: string; plays: number } | null };
export type PressingWords = { words: { text: string; weight: number }[]; tracks: number };
export type MatrixAxis = { id: 'time' | 'depth' | 'loyalty' | 'form'; letter: string; word: string; other: string; value: number; threshold: number; receipt: string };
export type Matrix = { code: string; name: string; line: string; axes: MatrixAxis[] };

export type Pressing = {
  review: YearReview;
  eras: PressingEra[];
  depth: PressingDepth | null;
  atlas: PressingAtlas | null;
  scenes: PressingScenes | null;
  attention: PressingAttention | null;
  sound: PressingSound | null;
  weather: PressingWeather | null;
  words: PressingWords | null;
  awards: Award[];
  topShare: number;
  matrix: Matrix;
  catalogue: string; // e.g. DC-2025-NDWA
};

const safe = async <T,>(fn: () => Promise<T>): Promise<T | null> => { try { return await fn(); } catch { return null; } };

export async function pressing(period: Period): Promise<Pressing> {
  const R = `played_at >= DATE '${period.from}' AND played_at < DATE '${period.to}'`;
  const W = `WHERE ${R} ${playsWhere()}`;
  const review = await periodReview(period, 10);
  const [erasR, depth, atlas, scenes, attention, sound, weather, words, aw, ts] = await Promise.all([
    safe(() => periodEras(period)), safe(() => periodDepth(W)), safe(() => periodAtlas(R, W)), safe(() => periodScenes(R, W)),
    safe(() => periodAttention(period)), safe(() => periodSound(W)), safe(() => periodWeather(period, W)), safe(() => periodWords(W)),
    safe(() => awards(period)), safe(() => topShare(W)),
  ]);
  const matrix = matrixFor({ review, depth, topShare: ts ?? 0, attention });
  const slug = /^\d{4}$/.test(period.label) ? period.label : period.from.slice(0, 7).replace('-', '');
  return {
    review, eras: erasR ?? [], depth: depth && depth.coverage >= 0.2 ? depth : null, atlas: atlas && atlas.countries > 0 ? atlas : null,
    scenes: scenes && scenes.top.length ? scenes : null, attention, sound: sound && sound.coverage >= 0.15 ? sound : null, weather,
    words: words && words.words.length >= 4 ? words : null, awards: (aw ?? []).filter((a) => a.available && a.winner), topShare: ts ?? 0,
    matrix, catalogue: `DC-${slug}-${matrix.code}`,
  };
}

async function periodEras(p: Period): Promise<PressingEra[]> {
  const list = await allEras();
  return list.filter((e) => e.endExclusive > p.from && e.start < p.to)
    .map((e) => { const start = e.start < p.from ? p.from : e.start, end = e.endExclusive > p.to ? p.to : e.endExclusive; return { name: e.name, start, end, weeks: Math.max(1, Math.round((Date.parse(end) - Date.parse(start)) / 604800e3)), hours: e.hours, lead: e.topArtists[0]?.artist ?? null, inProgress: e.inProgress }; })
    .sort((a, b) => a.start.localeCompare(b.start)).slice(-6);
}

async function topShare(W: string): Promise<number> {
  const [r] = await query(`WITH a AS (SELECT artist_id, SUM(ms_played) AS ms FROM plays_resolved ${W} AND artist_id IS NOT NULL GROUP BY 1)
    SELECT (SELECT SUM(ms) FROM (SELECT ms FROM a ORDER BY ms DESC LIMIT 5)) * 1.0 / NULLIF(SUM(ms), 0) AS s FROM a`);
  return num(r?.s);
}

async function periodDepth(W: string): Promise<PressingDepth> {
  const [r] = await query(`
    WITH a AS (SELECT p.artist_id, ANY_VALUE(p.artist_name) AS name, COUNT(*) AS plays, SUM(p.ms_played) AS ms FROM plays_resolved p ${W.replace(/played_at/g, 'p.played_at')} AND p.artist_id IS NOT NULL GROUP BY 1),
         j AS (SELECT a.*, o.obscurity, o.listeners FROM a LEFT JOIN artist_obscurity o USING (artist_id)),
         allp AS (SELECT p.artist_id, SUM(p.ms_played) AS ms FROM plays_resolved p WHERE p.artist_id IS NOT NULL ${playsWhere('p')} GROUP BY 1)
    SELECT SUM(ms * obscurity) FILTER (WHERE obscurity IS NOT NULL) / NULLIF(SUM(ms) FILTER (WHERE obscurity IS NOT NULL), 0) AS avg,
           SUM(ms) FILTER (WHERE obscurity IS NOT NULL) * 1.0 / NULLIF(SUM(ms), 0) AS cov,
           SUM(ms) FILTER (WHERE listeners < 50000) * 1.0 / NULLIF(SUM(ms) FILTER (WHERE obscurity IS NOT NULL), 0) AS under,
           (SELECT SUM(allp.ms * o.obscurity) / NULLIF(SUM(allp.ms), 0) FROM allp JOIN artist_obscurity o USING (artist_id)) AS alltime,
           (SELECT struct_pack(n := name, l := listeners, c := plays) FROM j WHERE obscurity IS NOT NULL AND plays >= 5 ORDER BY obscurity DESC, plays DESC LIMIT 1) AS deep,
           (SELECT struct_pack(n := name, l := listeners, c := plays) FROM j WHERE obscurity IS NOT NULL AND plays >= 5 ORDER BY obscurity ASC, plays DESC LIMIT 1) AS surf
    FROM j`);
  const pick = (v: unknown) => { const s = v as { n: string; l: number; c: number } | null; return s ? { artist: String(s.n), listeners: num(s.l), plays: num(s.c) } : null; };
  return { avg: num(r?.avg), allTime: num(r?.alltime), coverage: num(r?.cov), underground: num(r?.under), deepest: pick(r?.deep), surface: pick(r?.surf) };
}

async function periodAtlas(R: string, W: string): Promise<PressingAtlas> {
  const rows = await query(`SELECT o.country, ANY_VALUE(o.country_name) AS name, SUM(p.ms_played)/3600000.0 AS h FROM plays_resolved p JOIN artist_origin o USING (artist_id)
    ${W.replace(/played_at/g, 'p.played_at')} AND o.country IS NOT NULL GROUP BY 1 ORDER BY h DESC`);
  const [cov] = await query(`SELECT SUM(ms_played) FILTER (WHERE artist_id IN (SELECT artist_id FROM artist_origin WHERE country IS NOT NULL)) * 1.0 / NULLIF(SUM(ms_played), 0) AS c FROM plays_resolved ${W}`);
  const fresh = await query(`WITH f AS (SELECT o.country, ANY_VALUE(o.country_name) AS name, MIN(p.played_at) AS first_at FROM plays_resolved p JOIN artist_origin o USING (artist_id) WHERE o.country IS NOT NULL ${playsWhere('p')} GROUP BY 1)
    SELECT name FROM f WHERE ${R.replace(/played_at/g, 'first_at')} ORDER BY first_at`);
  const total = rows.reduce((s, r) => s + num(r.h), 0) || 1;
  return { countries: rows.length, coverage: num(cov?.c), top: rows.slice(0, 5).map((r) => ({ country: String(r.country), name: String(r.name ?? r.country), hours: num(r.h), share: num(r.h) / total })), newCountries: fresh.map((r) => String(r.name)).slice(0, 6) };
}

async function periodScenes(R: string, W: string): Promise<PressingScenes> {
  const rows = await query(`SELECT s.scene, COALESCE(ANY_VALUE(f.label), s.scene) AS label, SUM(p.ms_played * s.weight) AS w FROM plays_resolved p JOIN artist_scene s USING (artist_id) LEFT JOIN scene_families f ON f.scene = s.scene
    ${W.replace(/played_at/g, 'p.played_at')} AND COALESCE(f.hidden, FALSE) = FALSE GROUP BY 1 ORDER BY w DESC LIMIT 5`);
  const [n] = await query(`WITH f AS (SELECT s.scene, MIN(p.played_at) AS first_at, SUM(p.ms_played) AS ms FROM plays_resolved p JOIN artist_scene s USING (artist_id) WHERE 1=1 ${playsWhere('p')} GROUP BY 1)
    SELECT COALESCE(sf.label, f.scene) AS label FROM f LEFT JOIN scene_families sf USING (scene) WHERE ${R.replace(/played_at/g, 'f.first_at')} ORDER BY f.ms DESC LIMIT 1`);
  const total = rows.reduce((s, r) => s + num(r.w), 0) || 1;
  return { top: rows.map((r) => ({ scene: String(r.scene), label: String(r.label), share: num(r.w) / total })), newScene: str(n?.label) };
}

async function periodAttention(p: Period): Promise<PressingAttention> {
  // attention is measured on everything, ignoring the attentive-only lens (otherwise it would always read 100 %)
  const [a] = await query(`SELECT SUM(ms_played) FILTER (WHERE attended) * 1.0 / NULLIF(SUM(ms_played), 0) AS att, SUM(ms_played) FILTER (WHERE attended) / 3600000.0 AS h
    FROM plays_resolved WHERE played_at >= DATE '${p.from}' AND played_at < DATE '${p.to}'`);
  const shapes = await query(`SELECT session_shape AS s, COUNT(*) AS n FROM sessions WHERE start_at >= DATE '${p.from}' AND start_at < DATE '${p.to}' AND track_count >= 3 GROUP BY 1 ORDER BY 2 DESC`);
  const total = shapes.reduce((s, r) => s + num(r.n), 0);
  const named = shapes.filter((r) => r.s !== 'steady');
  const album = shapes.filter((r) => r.s === 'album_ride' || r.s === 'deep_dive').reduce((s, r) => s + num(r.n), 0);
  return { attended: num(a?.att), attendedHours: num(a?.h), sessions: total, topShape: named[0] ? String(named[0].s) : null, topShapeShare: named[0] && total ? num(named[0].n) / total : 0, albumShare: total ? album / total : 0 };
}

async function periodSound(W: string): Promise<PressingSound> {
  const [r] = await query(`WITH x AS (SELECT p.track_id, p.track_name, p.artist_name, p.ms_played, f.bpm, f.energy, f.mode FROM plays_resolved p LEFT JOIN track_features f USING (track_id) ${W.replace(/played_at/g, 'p.played_at')})
    SELECT SUM(ms_played * bpm) FILTER (WHERE bpm > 0) / NULLIF(SUM(ms_played) FILTER (WHERE bpm > 0), 0) AS bpm,
           SUM(ms_played * energy) FILTER (WHERE energy IS NOT NULL) / NULLIF(SUM(ms_played) FILTER (WHERE energy IS NOT NULL), 0) AS energy,
           SUM(ms_played) FILTER (WHERE mode = 0) * 1.0 / NULLIF(SUM(ms_played) FILTER (WHERE mode IN (0, 1)), 0) AS minor,
           SUM(ms_played) FILTER (WHERE bpm > 0) * 1.0 / NULLIF(SUM(ms_played), 0) AS cov FROM x`);
  const ext = async (dir: 'DESC' | 'ASC') => { const [t] = await query(`SELECT p.track_name AS t, ANY_VALUE(p.artist_name) AS a, ANY_VALUE(f.bpm) AS b FROM plays_resolved p JOIN track_features f USING (track_id) ${W.replace(/played_at/g, 'p.played_at')} AND f.bpm BETWEEN 40 AND 220 GROUP BY p.track_id, p.track_name HAVING COUNT(*) >= 3 ORDER BY b ${dir} LIMIT 1`); return t ? { track: String(t.t), artist: String(t.a ?? ''), bpm: Math.round(num(t.b)) } : null; };
  return { bpm: num(r?.bpm), energy: r?.energy == null ? null : num(r.energy), minor: num(r?.minor), coverage: num(r?.cov), fastest: await ext('DESC'), slowest: await ext('ASC') };
}

async function periodWeather(p: Period, W: string): Promise<PressingWeather | null> {
  const w = await rangeWeather(p.from, p.to);
  const [rs] = await query(`SELECT p.track_name AS t, ANY_VALUE(p.artist_name) AS a, COUNT(*) AS n FROM plays_resolved p JOIN weather_daily d ON d.date = CAST(p.played_at AS DATE) AND d.kind = 'observed'
    ${W.replace(/played_at/g, 'p.played_at')} AND d.bucket IN ('rain', 'storm') AND p.track_id IS NOT NULL GROUP BY p.track_id, p.track_name HAVING n >= 3 ORDER BY n DESC LIMIT 1`);
  const rainSong = rs ? { track: String(rs.t), artist: String(rs.a ?? ''), plays: num(rs.n) } : null;
  if (!w && !rainSong) return null;
  const info = w ? { label: w.label, glyph: w.glyph } : { label: bucketInfo('rain')?.label ?? 'Rain', glyph: bucketInfo('rain')?.glyph ?? '·' };
  return { ...info, lift: w?.lift ?? 0, share: w?.share ?? 0, rainSong };
}

async function periodWords(W: string): Promise<PressingWords> {
  const rows = await query(`WITH pl AS (SELECT track_id, COUNT(*) AS c FROM plays_resolved p ${W.replace(/played_at/g, 'p.played_at')} AND track_id IS NOT NULL GROUP BY 1)
    SELECT k.term AS word, SUM(pl.c * LEAST(k.score, 8)) AS w, COUNT(DISTINCT k.track_id) AS t FROM track_lyric_keywords k JOIN pl USING (track_id)
    WHERE k.rank <= 8 AND k.lang = 'en' AND length(k.term) >= 3 GROUP BY 1 HAVING t >= 2 ORDER BY w DESC LIMIT 12`);
  const [n] = await query(`SELECT COUNT(DISTINCT k.track_id) AS n FROM track_lyric_keywords k WHERE k.track_id IN (SELECT track_id FROM plays_resolved p ${W.replace(/played_at/g, 'p.played_at')})`);
  return { words: rows.map((r) => ({ text: String(r.word), weight: num(r.w) })), tracks: num(n?.n) };
}

/** obscurity = 1 − log10(listeners+1)/7, so it inverts cleanly into "the listener count of your average artist". */
export const listenersAt = (obscurity: number) => Math.round(10 ** ((1 - obscurity) * 7));
export const fmtListeners = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const DEPTH_T = 0.25; // ≈ 180k Last.fm listeners

// ── The matrix code ───────────────────────────────────────────────────────────────────────────────
// Four axes, each a real number against a stated threshold. 16 types; the receipts print on the card.
export const MATRIX_NAMES: Record<string, [string, string]> = {
  NDFA: ['The Night Archivist', 'Whole records, obscure ones, after dark, from the same few hands.'],
  NDFM: ['The Midnight Loyalist', 'A small crew of deep cuts, shuffled into the small hours.'],
  NDWA: ['The Nocturnal Crate-Digger', 'New, obscure, front to back — and always after 11.'],
  NDWM: ['The Static Hunter', 'Turning the dial at 2 AM looking for the signal nobody else has.'],
  NSFA: ['The Late Show', 'The big records, played whole, when the house is asleep.'],
  NSFM: ['The Night Shift', 'Familiar voices on rotation to keep the lights on.'],
  NSWA: ['The Insomniac Tourist', 'Every big album you hadn’t got to yet, after midnight.'],
  NSWM: ['The After-Hours DJ', 'Hits, from everywhere, mixed for the small hours.'],
  LDFA: ['The Liner-Note Reader', 'Daylight, the deep end, whole albums by artists you know by heart.'],
  LDFM: ['The Devoted Few', 'Your obscure favourites, on shuffle, all day.'],
  LDWA: ['The Crate-Digger', 'Records nobody’s heard of, played start to finish, by daylight.'],
  LDWM: ['The Scout', 'Always ahead of the algorithm, always moving on.'],
  LSFA: ['The Classicist', 'The canon, played properly, in daylight.'],
  LSFM: ['The Heavy Rotation', 'Your favourites are everybody’s favourites, and that’s fine.'],
  LSWA: ['The Grand Tour', 'One big record after another, never staying long.'],
  LSWM: ['The Open Window', 'Whatever’s playing, wherever it’s from, all day long.'],
};

export function matrixFor({ review, depth, topShare, attention }: { review: Pick<YearReview, 'lateShare' | 'newArtists' | 'artists'>; depth: Pick<PressingDepth, 'avg' | 'coverage'> | null; topShare: number; attention: Pick<PressingAttention, 'albumShare'> | null }): Matrix {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const time: MatrixAxis = { id: 'time', letter: review.lateShare >= 0.12 ? 'N' : 'L', word: review.lateShare >= 0.12 ? 'Nocturnal' : 'Daylight', other: review.lateShare >= 0.12 ? 'Daylight' : 'Nocturnal', value: review.lateShare, threshold: 0.12, receipt: `${pct(review.lateShare)} of plays between 11 PM and 4 AM (threshold 12%)` };
  const haveDepth = !!depth && depth.coverage >= 0.2;
  const newRate = review.artists ? review.newArtists / review.artists : 0;
  const deep = haveDepth ? depth!.avg >= DEPTH_T : newRate >= 0.35;
  const depthAx: MatrixAxis = haveDepth
    ? { id: 'depth', letter: deep ? 'D' : 'S', word: deep ? 'Deep' : 'Surface', other: deep ? 'Surface' : 'Deep', value: depth!.avg, threshold: DEPTH_T, receipt: `your average artist ≈ ${fmtListeners(listenersAt(depth!.avg))} listeners (threshold ${fmtListeners(listenersAt(DEPTH_T))})` }
    : { id: 'depth', letter: deep ? 'D' : 'S', word: deep ? 'Deep' : 'Surface', other: deep ? 'Surface' : 'Deep', value: newRate, threshold: 0.35, receipt: `${pct(newRate)} of artists new to you (threshold 35% — no popularity data yet)` };
  const loyal = topShare >= 0.35;
  const loyalty: MatrixAxis = { id: 'loyalty', letter: loyal ? 'F' : 'W', word: loyal ? 'Faithful' : 'Wandering', other: loyal ? 'Wandering' : 'Faithful', value: topShare, threshold: 0.35, receipt: `top 5 artists = ${pct(topShare)} of hours (threshold 35%)` };
  const al = attention?.albumShare ?? 0;
  const form: MatrixAxis = { id: 'form', letter: al >= 0.2 ? 'A' : 'M', word: al >= 0.2 ? 'Album' : 'Mixtape', other: al >= 0.2 ? 'Mixtape' : 'Album', value: al, threshold: 0.2, receipt: `${pct(al)} of sessions were album rides or deep dives (threshold 20%)` };
  const axes = [time, depthAx, loyalty, form];
  const code = axes.map((a) => a.letter).join('');
  const [name, line] = MATRIX_NAMES[code] ?? ['The Listener', ''];
  return { code, name, line, axes };
}
