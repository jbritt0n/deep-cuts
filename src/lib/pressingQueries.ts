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
import { countryName } from './originQueries';
import type { TrackRow } from './types';
import { afternoons, betweenScenes, daytime, forgottenSingle, halfRecord, other98, returningCast, sceneStayed, secondListen,
  type Afternoon, type BetweenScenes, type Daytime, type ForgottenSingle, type HalfRecord, type Other98, type ReturningCast, type SceneStayed, type SecondListen } from './pressingStories';
import { baseline, cardPlaylists, comeback, outlook, patientZero, previousPeriod, roast, southern, wildYear, type Baseline, type Comeback, type Outlook, type PatientZero, type Roast, type WildYear } from './pressingExtras';

export type PressingEra = { name: string; /** weeks inside the period */ start: string; end: string; weeks: number; hours: number; lead: string | null; inProgress: boolean };
export type PressingDepth = { avg: number; allTime: number; coverage: number; deepest: { artist: string; listeners: number; plays: number } | null; surface: { artist: string; listeners: number; plays: number } | null; underground: number };
export type PressingAtlas = { countries: number; top: { country: string; name: string; hours: number; share: number }[]; all: { country: string; hours: number }[]; newCountries: string[]; newCount: number; coverage: number };
export type PressingScenes = { top: { scene: string; label: string; share: number }[]; newScene: string | null };
export type PressingAttention = { attended: number; attendedHours: number; sessions: number; topShape: string | null; topShapeShare: number; albumShare: number };
export type PressingSound = { bpm: number; energy: number | null; minor: number; coverage: number; fastest: { track: string; artist: string; bpm: number } | null; slowest: { track: string; artist: string; bpm: number } | null };
export type PressingWeather = { label: string; glyph: string; lift: number; share: number; rainSong: { track: string; artist: string; plays: number } | null };
export type PressingWords = { words: { text: string; weight: number }[]; tracks: number; distinctive: boolean };
export type Earworm = { trackId: string | null; track: string; artist: string; plays: number; loopDays: number; bestRun: number; bestRunDay: string | null };
export type PressingStreak = { days: number; from: string; to: string; bigDay: { day: string; hours: number; artist: string | null } | null; longestSession: { day: string; minutes: number; tracks: number } | null };
export type Season = { name: 'Winter' | 'Spring' | 'Summer' | 'Autumn'; hours: number; artist: string | null; track: string | null; trackArtist: string | null };
export type YoySide = { label: string; hours: number; artists: number; newArtists: number; topArtist: string | null; listeners: number | null; countries: number | null; code: string; name: string };
/** personal: which axes are read against your own years (an axis without ≥ 2 years of evidence stays on the fixed cutoff). */
export type Cutoffs = { late: number; depth: number; top5: number; album: number; personal: boolean; years: number; mine?: { late: boolean; depth: boolean; top5: boolean; album: boolean } };
/** letter '?' = not enough evidence to call this axis. basis says what the value was measured on. */
export type MatrixAxis = { id: 'time' | 'depth' | 'loyalty' | 'form'; letter: string; word: string; other: string; value: number; threshold: number; receipt: string; basis: string; known: boolean };
export type Matrix = { code: string; name: string; line: string; axes: MatrixAxis[]; personal: boolean };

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
  earworms: Earworm[];
  streak: PressingStreak | null;
  seasons: Season[];
  awards: Award[];
  topShare: number;
  matrix: Matrix;
  catalogue: string;
  yoy: { now: YoySide; then: YoySide } | null;
  patientZero: PatientZero[];
  comeback: Comeback | null;
  wild: WildYear | null;
  outlook: Outlook | null;
  roast: Roast | null;
  playlists: Record<string, TrackRow[]>;
  /** top 100 artists by hours — only for the friend code file */
  wideArtists: { name: string; hours: number }[];
  baseline: Baseline | null;
  half: HalfRecord | null;
  second: SecondListen | null;
  afternoons: Afternoon[];
  other98: Other98 | null;
  cast: ReturningCast | null;
  stayed: SceneStayed | null;
  between: BetweenScenes | null;
  daytime: Daytime | null;
  forgotten: ForgottenSingle | null; // e.g. DC-2025-NDWA
};

const safe = async <T,>(fn: () => Promise<T>): Promise<T | null> => { try { return await fn(); } catch { return null; } };

export async function pressing(period: Period, opts: { cutoffs?: 'personal' | 'fixed' } = {}): Promise<Pressing> {
  const R = `played_at >= DATE '${period.from}' AND played_at < DATE '${period.to}'`;
  const W = `WHERE ${R} ${playsWhere()}`;
  const review = await periodReview(period, 10);
  const south = (await safe(() => southern())) ?? false;
  const [erasR, depth, atlas, scenes, attention, sound, weather, words, aw, ts, ew, streak, seasons, pz, cb, wild, ol, rs, base] = await Promise.all([
    safe(() => periodEras(period)), safe(() => periodDepth(W)), safe(() => periodAtlas(R, W)), safe(() => periodScenes(R, W)),
    safe(() => periodAttention(period)), safe(() => periodSound(W)), safe(() => periodWeather(period, W)), safe(() => periodWords(W)),
    safe(() => awards(period)), safe(() => topShare(W)), safe(() => periodEarworms(W)), safe(() => periodStreak(W)), safe(() => periodSeasons(period, W, south)),
    safe(() => patientZero(R, W)), safe(() => comeback(period)), safe(() => wildYear(period)), safe(() => outlook(period)), safe(() => roast(period)), safe(() => baseline(period.label)),
  ]);
  const cut = cutoffsFor(opts.cutoffs ?? 'personal', base);
  const top1 = review.topArtists[0] ? review.topArtists[0].hours / Math.max(1, review.hours) : 0;
  const [half, second, aft, o98, cast, stayed, between, day, forgotten] = await Promise.all([
    safe(() => halfRecord(W)), safe(() => secondListen(period)), safe(() => afternoons(period)), safe(() => other98(W, top1)), safe(() => returningCast(W)),
    safe(() => sceneStayed(R, W)), safe(() => betweenScenes(period)), safe(() => daytime(period)), safe(() => forgottenSingle(period)),
  ]);
  const matrix = matrixFor({ review, depth, topShare: ts ?? 0, attention }, cut);
  const yoy = await safe(() => yearOverYear(period, { review, depth, atlas, topShare: ts ?? 0, attention, matrix }, cut));
  const playlists = (await safe(() => cardPlaylists(W, (ew ?? []).map((e) => e.trackId).filter(Boolean) as string[], pz ?? [], cb, wild))) ?? {};
  playlists.tracks = review.topTracks;
  if (o98) playlists.other98 = o98.tracks;
  if (aft?.[0]) playlists.afternoon = aft[0].tracks.filter((t) => t.trackId).map((t) => ({ trackId: t.trackId!, track: t.track, artistId: null, artist: t.artist, plays: 1, hours: 0, skipRate: 0 }));
  const wideArtists = ((await safe(() => query(`SELECT arg_max(artist_name, played_at) AS n, SUM(ms_played) / 3600000.0 AS h FROM plays_resolved ${W} AND artist_id IS NOT NULL GROUP BY artist_id ORDER BY h DESC LIMIT 100`))) ?? []).map((r) => ({ name: String(r.n), hours: num(r.h) }));
  const slug = /^\d{4}$/.test(period.label) ? period.label : period.from.slice(0, 7).replace('-', '');
  return {
    review, eras: erasR ?? [], depth: depth && depth.coverage >= 0.2 ? depth : null, atlas: atlas && atlas.countries > 0 ? atlas : null,
    scenes: scenes && scenes.top.length ? scenes : null, attention, sound: sound && sound.coverage >= 0.15 ? sound : null, weather,
    words: words && words.words.length >= 4 ? words : null, awards: (aw ?? []).filter((a) => a.available && a.winner && a.winner.name !== review.topArtists[0]?.artist && a.winner.name !== review.topTracks[0]?.track), topShare: ts ?? 0,
    earworms: ew ?? [], streak: streak && streak.days >= 3 ? streak : null, seasons: (seasons ?? []).filter((x) => x.artist).length >= 3 ? seasons! : [],
    yoy, patientZero: pz ?? [], comeback: cb, wild, outlook: ol, roast: rs, playlists, wideArtists, baseline: base, half, second, afternoons: aft ?? [], other98: o98, cast, stayed, between, daytime: day, forgotten,
    matrix, catalogue: `DC-${slug}-${matrix.code.replace(/\?/g, 'X')}`,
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
  const rows = await query(`SELECT o.country, arg_max(o.country_name, 1) AS name, SUM(p.ms_played)/3600000.0 AS h FROM plays_resolved p JOIN artist_origin o USING (artist_id)
    ${W.replace(/played_at/g, 'p.played_at')} AND o.country IS NOT NULL GROUP BY 1 ORDER BY h DESC`);
  const [cov] = await query(`SELECT SUM(ms_played) FILTER (WHERE artist_id IN (SELECT artist_id FROM artist_origin WHERE country IS NOT NULL)) * 1.0 / NULLIF(SUM(ms_played), 0) AS c FROM plays_resolved ${W}`);
  const fresh = await query(`WITH f AS (SELECT o.country, MIN(p.played_at) AS first_at FROM plays_resolved p JOIN artist_origin o USING (artist_id) WHERE o.country IS NOT NULL ${playsWhere('p')} GROUP BY 1)
    SELECT country FROM f WHERE ${R.replace(/played_at/g, 'first_at')} ORDER BY first_at`);
  const total = rows.reduce((s, r) => s + num(r.h), 0) || 1;
  return { countries: rows.length, coverage: num(cov?.c), top: rows.slice(0, 5).map((r) => ({ country: String(r.country), name: countryName(String(r.country), str(r.name)), hours: num(r.h), share: num(r.h) / total })),
    all: rows.map((r) => ({ country: String(r.country), hours: num(r.h) })), newCountries: fresh.map((r) => countryName(String(r.country))).slice(0, 8), newCount: fresh.length };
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

/** Lyric keywords ranked by how much more *this period* sang them than your all-time listening does — so the card
 *  says what was particular to you, not "love · baby". Falls back to raw weight when the period is ~all of the record. */
async function periodWords(W: string): Promise<PressingWords> {
  const rows = await query(`
    WITH pl AS (SELECT track_id, COUNT(*) AS c FROM plays_resolved p ${W.replace(/played_at/g, 'p.played_at')} AND track_id IS NOT NULL GROUP BY 1),
         al AS (SELECT track_id, COUNT(*) AS c FROM plays_resolved p WHERE track_id IS NOT NULL ${playsWhere('p')} GROUP BY 1),
         k AS (SELECT term, track_id, LEAST(score, 8) AS s FROM track_lyric_keywords WHERE rank <= 8 AND lang = 'en' AND length(term) >= 3),
         wp AS (SELECT k.term, SUM(pl.c * k.s) AS w, COUNT(DISTINCT k.track_id) AS t FROM k JOIN pl USING (track_id) GROUP BY 1),
         wa AS (SELECT k.term, SUM(al.c * k.s) AS w FROM k JOIN al USING (track_id) GROUP BY 1),
         j AS (SELECT wp.term, wp.w, wp.t, (wp.w / SUM(wp.w) OVER ()) / NULLIF(wa.w / (SELECT SUM(w) FROM wa), 0) AS lift FROM wp JOIN wa USING (term))
    SELECT term AS word, w, lift, t, (SELECT SUM(c) FROM pl) * 1.0 / (SELECT SUM(c) FROM al) AS frac FROM j WHERE t >= 2 ORDER BY w * ln(GREATEST(lift, 1.0001)) DESC LIMIT 40`);
  const frac = num(rows[0]?.frac);
  const distinctive = frac > 0 && frac < 0.8 && rows.some((r) => num(r.lift) > 1.3);
  const list = distinctive ? rows.filter((r) => num(r.lift) > 1.1).slice(0, 12).map((r) => ({ text: String(r.word), weight: num(r.w) * Math.log(num(r.lift)) }))
                           : [...rows].sort((a, b) => num(b.w) - num(a.w)).slice(0, 12).map((r) => ({ text: String(r.word), weight: num(r.w) }));
  const [n] = await query(`SELECT COUNT(DISTINCT k.track_id) AS n FROM track_lyric_keywords k WHERE k.track_id IN (SELECT track_id FROM plays_resolved p ${W.replace(/played_at/g, 'p.played_at')})`);
  return { words: list.sort((a, b) => b.weight - a.weight), tracks: num(n?.n), distinctive };
}

/** Earworms: songs you looped — days with 3+ plays of the same song, and the longest run of it back-to-back. */
async function periodEarworms(W: string): Promise<Earworm[]> {
  const rows = await query(`
    WITH p AS (SELECT track_id, track_name, artist_name, played_at, CAST(played_at AS DATE) AS d,
                      LAG(track_id) OVER (ORDER BY played_at) AS prev FROM plays_resolved ${W} AND track_id IS NOT NULL),
         r AS (SELECT *, SUM(CASE WHEN prev IS DISTINCT FROM track_id THEN 1 ELSE 0 END) OVER (ORDER BY played_at) AS grp FROM p),
         runs AS (SELECT track_id, grp, COUNT(*) AS n, MIN(d) AS d FROM r GROUP BY 1, 2),
         best AS (SELECT track_id, arg_max(n, n) AS run, arg_max(d, n) AS run_d FROM runs GROUP BY 1),
         days AS (SELECT track_id, d, COUNT(*) AS n FROM p GROUP BY 1, 2),
         t AS (SELECT track_id, arg_max(track_name, played_at) AS t, arg_max(artist_name, played_at) AS a, COUNT(*) AS plays FROM p GROUP BY 1),
         ld AS (SELECT track_id, COUNT(*) FILTER (WHERE n >= 3) AS loop_days FROM days GROUP BY 1)
    SELECT t.track_id AS id, t.t, t.a, t.plays, ld.loop_days, best.run, CAST(best.run_d AS VARCHAR) AS run_d FROM t JOIN ld USING (track_id) JOIN best USING (track_id)
    WHERE ld.loop_days >= 1 OR best.run >= 3 ORDER BY ld.loop_days * 3 + best.run DESC, t.plays DESC LIMIT 5`);
  return rows.map((r) => ({ trackId: str(r.id), track: String(r.t), artist: String(r.a ?? ''), plays: num(r.plays), loopDays: num(r.loop_days), bestRun: num(r.run), bestRunDay: str(r.run_d) }));
}

/** The longest run of consecutive listening days, the biggest single day, and the longest session. */
async function periodStreak(W: string): Promise<PressingStreak> {
  const [r] = await query(`
    WITH d AS (SELECT DISTINCT CAST(played_at AS DATE) AS d FROM plays_resolved ${W}),
         g AS (SELECT d, d - CAST(ROW_NUMBER() OVER (ORDER BY d) AS INTEGER) AS k FROM d),
         s AS (SELECT MIN(d) AS a, MAX(d) AS b, COUNT(*) AS n FROM g GROUP BY k ORDER BY n DESC, b DESC LIMIT 1)
    SELECT n, CAST(a AS VARCHAR) AS a, CAST(b AS VARCHAR) AS b FROM s`);
  const [big] = await query(`WITH x AS (SELECT CAST(played_at AS DATE) AS d, artist_name, ms_played FROM plays_resolved ${W})
    SELECT CAST(d AS VARCHAR) AS d, SUM(ms_played)/3600000.0 AS h, (SELECT arg_max(artist_name, ms) FROM (SELECT artist_name, SUM(ms_played) AS ms FROM x x2 WHERE x2.d = x.d GROUP BY 1)) AS a
    FROM x GROUP BY d ORDER BY h DESC LIMIT 1`);
  const from = W.match(/DATE '([\d-]+)'/g) ?? [];
  const [ls] = await query(`SELECT CAST(CAST(start_at AS DATE) AS VARCHAR) AS d, date_diff('minute', start_at, end_at) AS m, track_count AS n FROM sessions
    WHERE start_at >= ${from[0] ?? "DATE '1900-01-01'"} AND start_at < ${from[1] ?? "DATE '2999-01-01'"} ORDER BY date_diff('second', start_at, end_at) DESC LIMIT 1`);
  return { days: num(r?.n), from: String(r?.a ?? ''), to: String(r?.b ?? ''), bigDay: big ? { day: String(big.d), hours: num(big.h), artist: str(big.a) } : null,
           longestSession: ls ? { day: String(ls.d), minutes: num(ls.m), tracks: num(ls.n) } : null };
}

/** Top artist and song per meteorological season; flipped for the southern hemisphere when the weather location is south of the equator. */
async function periodSeasons(p: Period, W: string, south = false): Promise<Season[]> {
  void p;
  const rows = await query(`
    WITH x AS (SELECT CASE WHEN month(played_at) IN (12, 1, 2) THEN '${south ? 'Summer' : 'Winter'}' WHEN month(played_at) IN (3, 4, 5) THEN '${south ? 'Autumn' : 'Spring'}' WHEN month(played_at) IN (6, 7, 8) THEN '${south ? 'Winter' : 'Summer'}' ELSE '${south ? 'Spring' : 'Autumn'}' END AS s,
                      artist_id, artist_name, track_id, track_name, ms_played FROM plays_resolved ${W}),
         a AS (SELECT s, artist_id, arg_max(artist_name, ms_played) AS n, SUM(ms_played) AS ms FROM x WHERE artist_id IS NOT NULL GROUP BY 1, 2),
         t AS (SELECT s, track_id, arg_max(track_name, ms_played) AS n, arg_max(artist_name, ms_played) AS an, COUNT(*) AS c FROM x WHERE track_id IS NOT NULL GROUP BY 1, 2),
         h AS (SELECT s, SUM(ms_played)/3600000.0 AS h FROM x GROUP BY 1)
    SELECT h.s, h.h, (SELECT arg_max(n, ms) FROM a WHERE a.s = h.s) AS artist, (SELECT arg_max(n, c) FROM t WHERE t.s = h.s) AS track, (SELECT arg_max(an, c) FROM t WHERE t.s = h.s) AS ta FROM h`);
  const order = ['Winter', 'Spring', 'Summer', 'Autumn'] as const;
  return order.map((name) => { const r = rows.find((x) => x.s === name); return { name, hours: num(r?.h), artist: str(r?.artist), track: str(r?.track), trackArtist: str(r?.ta) }; });
}

/** obscurity = 1 − log10(listeners+1)/7, so it inverts cleanly into "the listener count of your average artist". */
export const listenersAt = (obscurity: number) => Math.round(10 ** ((1 - obscurity) * 7));
export const fmtListeners = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
const DEPTH_T = 0.2; // ≈ 400k Last.fm listeners — most real records sit between 100k and 1M

// Retuned on real records (v2.1): fixed cutoffs from the demo made nearly everyone L·S·W·M.
const LATE_T = 0.1, LOYAL_T = 0.15, ALBUM_T = 0.15;

// ── The matrix code ───────────────────────────────────────────────────────────────────────────────
// Four axes, each a real number against a stated threshold. 16 types; the receipts print on the card.
export const MATRIX_NAMES: Record<string, [string, string]> = {
  NDFA: ['The Night Archivist', 'Whole records, obscure ones, after dark, from the same few hands.'],
  NDFM: ['The Midnight Loyalist', 'A small crew of deep cuts, shuffled into the small hours.'],
  NDWA: ['The Nocturnal Crate-Digger', 'New, obscure, front to back — and always after 11.'],
  NDWM: ['The Static Hunter', 'Turning the dial at 2 AM looking for the signal nobody else has.'],
  NSFA: ['The Late Show', 'Well-known records, played whole, when the house is asleep.'],
  NSFM: ['The Night Shift', 'Familiar voices on rotation to keep the lights on.'],
  NSWA: ['The Insomniac Tourist', 'Every big album you hadn’t got to yet, after midnight.'],
  NSWM: ['The After-Hours DJ', 'Hits, from everywhere, mixed for the small hours.'],
  LDFA: ['The Liner-Note Reader', 'Daylight, the deep end, whole albums by artists you know by heart.'],
  LDFM: ['The Devoted Few', 'Your obscure favourites, on shuffle, all day.'],
  LDWA: ['The Crate-Digger', 'Records nobody’s heard of, played start to finish, by daylight.'],
  LDWM: ['The Scout', 'Always ahead of the algorithm, always moving on.'],
  LSFA: ['The Classicist', 'The well-known records, front to back, in daylight.'],
  LSFM: ['The Heavy Rotation', 'Your favourites are everybody’s favourites, and that’s fine.'],
  LSWA: ['The Grand Tour', 'One big record after another, never staying long.'],
  LSWM: ['The Open Window', 'Whatever’s playing, wherever it’s from, all day long.'],
};

export const FIXED_CUTOFFS: Cutoffs = { late: LATE_T, depth: DEPTH_T, top5: LOYAL_T, album: ALBUM_T, personal: false, years: 0 };

/** Personal cutoffs: the median of your own other full years, axis by axis. Needs ≥ 2 such years; otherwise fixed. */
export function cutoffsFor(mode: 'personal' | 'fixed', base: Baseline | null): Cutoffs {
  if (mode === 'fixed' || !base) return FIXED_CUTOFFS;
  const mine = { late: true, top5: true, depth: base.median.depth != null, album: base.median.album != null };
  return { late: base.median.late, depth: base.median.depth ?? DEPTH_T, top5: base.median.top5, album: base.median.album ?? ALBUM_T, personal: true, years: base.years, mine };
}

export type MatrixInput = { review: Pick<YearReview, 'lateShare' | 'artists'> & { plays?: number; newArtists?: number }; depth: Pick<PressingDepth, 'avg' | 'coverage'> | null; topShare: number; attention: (Pick<PressingAttention, 'albumShare'> & { sessions?: number }) | null };

/** Each letter is a measured value against a cutoff, with the basis printed. When the evidence isn't there the
 *  letter is '?' — never a fallback metric under the same letter, never a confident letter from a missing zero. */
export function matrixFor({ review, depth, topShare, attention }: MatrixInput, cut: Cutoffs = FIXED_CUTOFFS): Matrix {
  const pct = (x: number) => `${Math.round(x * 100)}%`;
  const mine = cut.mine ?? { late: cut.personal, depth: cut.personal, top5: cut.personal, album: cut.personal };
  const vs = (personal: boolean, v: string, t: string) => (personal ? `${v} — your usual (median of ${cut.years} other years) is ${t}` : `${v} — fixed cutoff ${t}`);
  const ax = (id: MatrixAxis['id'], known: boolean, on: boolean, [a, b]: [string, string], [wa, wb]: [string, string], value: number, threshold: number, receipt: string, basis: string): MatrixAxis =>
    known ? { id, letter: on ? a : b, word: on ? wa : wb, other: on ? wb : wa, value, threshold, receipt, basis, known }
          : { id, letter: '?', word: 'Unread', other: `${wa} or ${wb}`, value, threshold, receipt, basis, known };
  const plays = review.plays ?? 1e9;
  const time = ax('time', plays >= 50, review.lateShare >= cut.late, ['N', 'L'], ['Nocturnal', 'Daylight'], review.lateShare, cut.late,
    plays >= 50 ? vs(mine.late, `${pct(review.lateShare)} of plays between 11 PM and 4 AM`, pct(cut.late)) : `only ${plays} plays — too few to call`, `share of plays, ${fmtInt0(plays)} plays`);
  const haveDepth = !!depth && depth.coverage >= 0.2;
  const depthAx = ax('depth', haveDepth, haveDepth && depth!.avg >= cut.depth, ['D', 'S'], ['Deep-cut', 'Spotlight'], depth?.avg ?? 0, cut.depth,
    haveDepth ? vs(mine.depth, `your hours went to artists averaging ≈ ${fmtListeners(listenersAt(depth!.avg))} Last.fm listeners`, fmtListeners(listenersAt(cut.depth))) : `popularity known for only ${pct(depth?.coverage ?? 0)} of hours — needs 20%`,
    `hours-weighted Last.fm popularity, ${pct(depth?.coverage ?? 0)} of hours covered`);
  const loyalty = ax('loyalty', review.artists >= 5, topShare >= cut.top5, ['F', 'W'], ['Faithful', 'Wandering'], topShare, cut.top5,
    review.artists >= 5 ? vs(mine.top5, `top 5 artists = ${pct(topShare)} of hours`, pct(cut.top5)) : `only ${review.artists} artists — too few to call`, `share of hours, ${fmtInt0(review.artists)} artists`);
  const sessions = attention?.sessions ?? (attention ? 1e9 : 0);
  const al = attention?.albumShare ?? 0;
  const form = ax('form', sessions >= 10, al >= cut.album, ['A', 'M'], ['Album', 'Mixtape'], al, cut.album,
    sessions >= 10 ? vs(mine.album, `${pct(al)} of sessions were album rides or deep dives`, pct(cut.album)) : `${sessions} sessions of 3+ tracks — needs 10`, `share of sessions, ${fmtInt0(sessions)} sessions`);
  const axes = [time, depthAx, loyalty, form];
  const code = axes.map((a) => a.letter).join('');
  const unread = axes.filter((a) => !a.known);
  const [name, line] = unread.length ? ['Not fully pressed', `Not enough evidence yet for ${unread.map((a) => a.id === 'time' ? 'time of day' : a.id === 'form' ? 'albums vs mixtapes' : a.id).join(' or ')} — those letters read “?”.`] : MATRIX_NAMES[code] ?? ['The Listener', ''];
  return { code, name, line, axes, personal: cut.personal && axes.some((a, i) => a.known && [mine.late, mine.depth, mine.top5, mine.album][i]) };
}
const fmtInt0 = (n: number) => (n >= 1e9 ? '?' : n.toLocaleString('en-US'));

async function yearOverYear(p: Period, now: { review: YearReview; depth: PressingDepth | null; atlas: PressingAtlas | null; topShare: number; attention: PressingAttention | null; matrix: Matrix }, cut: Cutoffs): Promise<{ now: YoySide; then: YoySide } | null> {
  const prev = previousPeriod(p);
  const R = `played_at >= DATE '${prev.from}' AND played_at < DATE '${prev.to}'`, W = `WHERE ${R} ${playsWhere()}`;
  const review = await periodReview(prev, 3);
  if (review.hours < 10) return null;
  const [depth, atlas, ts, attention] = await Promise.all([safe(() => periodDepth(W)), safe(() => periodAtlas(R, W)), safe(() => topShare(W)), safe(() => periodAttention(prev))]);
  const m = matrixFor({ review, depth, topShare: ts ?? 0, attention }, cut);
  const side = (r: YearReview, d: PressingDepth | null, a: PressingAtlas | null, mx: Matrix, label: string): YoySide => ({ label, hours: r.hours, artists: r.artists, newArtists: r.newArtists, topArtist: r.topArtists[0]?.artist ?? null, listeners: d && d.coverage >= 0.2 ? listenersAt(d.avg) : null, countries: a?.countries ?? null, code: mx.code, name: mx.name });
  return { now: side(now.review, now.depth, now.atlas, now.matrix, p.label), then: side(review, depth, atlas, m, prev.label) };
}
