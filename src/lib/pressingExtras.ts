/**
 * The Pressing v2.2 — the sections that need your whole history: year over year, patient zero, the comeback,
 * heard in the wild, the forecast for next year, the roast back cover, per-card playlists, and personal cutoffs
 * (each matrix letter read against your own other years instead of a fixed number).
 */
import { query, num, str } from './db';
import { playsWhere } from './filter';
import type { TrackRow } from './types';
import type { Period } from './insightQueries';
import { fronts, type Front } from './forecastQueries';
import { roastReceipts, type Receipt, type Period as RoastPeriod } from './roastQueries';
import { weatherPlace } from './weather';
import { countryName } from './originQueries';

export type PatientZero = { scene: string; label: string; day: string; track: string; artist: string; trackId: string | null; hours: number };
export type Comeback = { artist: string; artistId: string; gapDays: number; lastBefore: string; returned: string; plays: number };
export type WildYear = { captures: number; songs: number; neverStreamed: number; kept: { track: string; artist: string; heard: string; plays: number; trackId: string | null }[] };
export type Outlook = { warm: Front[]; cold: Front[]; asOf: string };
export type Roast = { lines: Receipt[] };
export type AxisValues = { late: number; depth: number | null; top5: number; album: number | null };
export type Baseline = { years: number; values: AxisValues[]; median: AxisValues };

const TRACK_COLS = `p.track_id AS trackId, arg_max(p.track_name, p.played_at) AS track, arg_max(p.artist_id, p.played_at) AS artistId, arg_max(p.artist_name, p.played_at) AS artist,
  COUNT(*) AS plays, SUM(p.ms_played) / 3600000.0 AS hours, AVG(CASE WHEN p.was_skipped THEN 1.0 ELSE 0 END) AS skipRate`;
const toTracks = (rows: Record<string, unknown>[]): TrackRow[] => rows.filter((r) => r.trackId).map((r) => ({ trackId: String(r.trackId), track: String(r.track ?? ''), artistId: str(r.artistId), artist: String(r.artist ?? ''), plays: num(r.plays), hours: num(r.hours), skipRate: num(r.skipRate) }));
const Wp = (W: string) => W.replace(/played_at/g, 'p.played_at');

/** The same span immediately before (a year → the year before; "last 365 days" → the 365 before that). */
export function previousPeriod(p: Period): Period {
  const from = new Date(p.from + 'T00:00:00'), to = new Date(p.to + 'T00:00:00');
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  if (/^\d{4}$/.test(p.label)) { const y = Number(p.label) - 1; return { ...p, label: String(y), from: `${y}-01-01`, to: `${y + 1}-01-01` }; }
  const span = to.getTime() - from.getTime(); const pf = new Date(from.getTime() - span);
  return { ...p, label: 'the period before', from: iso(pf), to: p.from };
}

export async function patientZero(R: string, W: string): Promise<PatientZero[]> {
  const rows = await query(`
    WITH sc AS (SELECT artist_id, arg_max(scene, weight) AS scene FROM artist_scene GROUP BY 1),
         firsts AS (SELECT sc.scene, MIN(p.played_at) AS first_at FROM plays_resolved p JOIN sc USING (artist_id) WHERE 1=1 ${playsWhere('p')} GROUP BY 1),
         fresh AS (SELECT * FROM firsts WHERE ${R.replace(/played_at/g, 'first_at')}),
         hrs AS (SELECT sc.scene, SUM(p.ms_played) / 3600000.0 AS h FROM plays_resolved p JOIN sc USING (artist_id) ${Wp(W)} GROUP BY 1)
    SELECT f.scene, COALESCE(sf.label, f.scene) AS label, CAST(CAST(f.first_at AS DATE) AS VARCHAR) AS day, h.h,
           (SELECT struct_pack(t := p.track_name, a := p.artist_name, id := p.track_id) FROM plays_resolved p JOIN sc USING (artist_id) WHERE sc.scene = f.scene AND p.played_at = f.first_at LIMIT 1) AS first
    FROM fresh f JOIN hrs h USING (scene) LEFT JOIN scene_families sf ON sf.scene = f.scene WHERE COALESCE(sf.hidden, FALSE) = FALSE AND h.h >= 1
    ORDER BY h.h DESC LIMIT 4`);
  return rows.map((r) => { const f = r.first as { t: string; a: string; id: string | null } | null; return { scene: String(r.scene), label: String(r.label), day: String(r.day), hours: num(r.h), track: String(f?.t ?? '—'), artist: String(f?.a ?? ''), trackId: f?.id ?? null }; });
}

/** The artist you came back to after the longest silence, with the return inside this period and ≥ 5 plays after it. */
export async function comeback(p: Period): Promise<Comeback | null> {
  const [r] = await query(`
    WITH x AS (SELECT artist_id, artist_name, played_at, LAG(played_at) OVER (PARTITION BY artist_id ORDER BY played_at) AS prev FROM plays_resolved p WHERE artist_id IS NOT NULL ${playsWhere('p')}),
         gaps AS (SELECT artist_id, arg_max(artist_name, played_at) AS name, played_at AS back, prev, date_diff('day', prev, played_at) AS gap FROM x
                  WHERE prev IS NOT NULL AND played_at >= DATE '${p.from}' AND played_at < DATE '${p.to}' GROUP BY artist_id, played_at, prev)
    SELECT g.artist_id, g.name, g.gap, CAST(CAST(g.prev AS DATE) AS VARCHAR) AS prev, CAST(CAST(g.back AS DATE) AS VARCHAR) AS back,
           (SELECT COUNT(*) FROM plays_resolved q WHERE q.artist_id = g.artist_id AND q.played_at >= g.back AND q.played_at < DATE '${p.to}') AS after
    FROM gaps g WHERE g.gap >= 180 ORDER BY (after >= 5) DESC, g.gap DESC LIMIT 1`);
  if (!r || num(r.after) < 5) return null;
  return { artist: String(r.name), artistId: String(r.artist_id), gapDays: num(r.gap), lastBefore: String(r.prev), returned: String(r.back), plays: num(r.after) };
}

export async function wildYear(p: Period): Promise<WildYear | null> {
  const R = `heard_at >= DATE '${p.from}' AND heard_at < DATE '${p.to}'`;
  const [o] = await query(`
    WITH owned AS (SELECT lower(trim(regexp_replace(regexp_replace(track_name, '\\s*[\\(\\[].*$', ''), '\\s+-\\s+.*$', ''))) AS track_key, lower(trim(artist_name)) AS artist_key FROM plays_resolved GROUP BY 1, 2),
         w AS (SELECT * FROM wild_plays WHERE ${R})
    SELECT COUNT(*) AS c, COUNT(DISTINCT (w.track_key, w.artist_key)) AS s,
           COUNT(DISTINCT (w.track_key, w.artist_key)) FILTER (WHERE NOT EXISTS (SELECT 1 FROM owned o WHERE o.track_key = w.track_key AND o.artist_key = w.artist_key)) AS never FROM w`);
  if (!o || num(o.c) === 0) return null;
  const kept = await query(`
    WITH w AS (SELECT track_key, artist_key, arg_min(track_name, heard_at) AS t, arg_min(artist_name, heard_at) AS a, MIN(heard_at) AS heard FROM wild_plays WHERE ${R} GROUP BY 1, 2),
         pl AS (SELECT lower(trim(regexp_replace(regexp_replace(track_name, '\\s*[\\(\\[].*$', ''), '\\s+-\\s+.*$', ''))) AS track_key, lower(trim(artist_name)) AS artist_key, played_at, track_id FROM plays_resolved)
    SELECT w.t, w.a, CAST(CAST(w.heard AS DATE) AS VARCHAR) AS heard, COUNT(pl.played_at) AS n, arg_max(pl.track_id, pl.played_at) AS id
    FROM w JOIN pl ON pl.track_key = w.track_key AND pl.artist_key = w.artist_key AND pl.played_at > w.heard AND pl.played_at < DATE '${p.to}'
    GROUP BY 1, 2, 3 HAVING n >= 3 ORDER BY n DESC LIMIT 5`);
  return { captures: num(o.c), songs: num(o.s), neverStreamed: num(o.never), kept: kept.map((r) => ({ track: String(r.t), artist: String(r.a ?? ''), heard: String(r.heard), plays: num(r.n), trackId: str(r.id) })) };
}

export async function outlook(p: Period): Promise<Outlook | null> {
  const today = new Date(); const t = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  const asOf = p.to < t ? p.to : t;
  const f = await fronts(asOf);
  return f.warm.length ? { warm: f.warm.slice(0, 4), cold: f.cold.slice(0, 2), asOf } : null;
}

export async function roast(p: Period): Promise<Roast | null> {
  const rp: RoastPeriod = { kind: /^\d{4}$/.test(p.label) ? 'year' : 'month', key: p.label, label: p.label, from: p.from, to: p.to };
  const { receipts } = await roastReceipts('medium', Number(p.from.replace(/-/g, '')) % 997, rp);
  const lines = [...receipts].sort((a, b) => b.weight - a.weight).slice(0, 3);
  return lines.length ? { lines } : null;
}

export async function southern(): Promise<boolean> {
  const place = await weatherPlace(); return !!place && place.lat < 0;
}

/** Track lists behind the cards, so any card can become a playlist. */
export async function cardPlaylists(W: string, earwormIds: string[], pz: PatientZero[], cb: Comeback | null, wild: WildYear | null): Promise<Record<string, TrackRow[]>> {
  const out: Record<string, TrackRow[]> = {};
  const ids = (xs: (string | null)[]) => xs.filter(Boolean).map((x) => `'${String(x).replace(/'/g, "''")}'`).join(',');
  const byIds = async (list: (string | null)[]) => { const s = ids(list); if (!s) return []; const rows = toTracks(await query(`SELECT ${TRACK_COLS} FROM plays_resolved p WHERE p.track_id IN (${s}) GROUP BY p.track_id`)); return list.map((id) => rows.find((r) => r.trackId === id)).filter(Boolean) as TrackRow[]; };
  out.earworms = await byIds(earwormIds);
  out.weather = toTracks(await query(`SELECT ${TRACK_COLS} FROM plays_resolved p JOIN weather_daily d ON d.date = CAST(p.played_at AS DATE) AND d.kind = 'observed' ${Wp(W)} AND d.bucket IN ('rain', 'storm') AND p.track_id IS NOT NULL GROUP BY p.track_id ORDER BY plays DESC LIMIT 30`).catch(() => []));
  const perCountry = await query(`WITH t AS (SELECT o.country, ${TRACK_COLS} FROM plays_resolved p JOIN artist_origin o USING (artist_id) ${Wp(W)} AND p.track_id IS NOT NULL AND o.country IS NOT NULL GROUP BY o.country, p.track_id)
    SELECT * FROM t QUALIFY ROW_NUMBER() OVER (PARTITION BY country ORDER BY plays DESC) = 1 ORDER BY hours DESC LIMIT 60`).catch(() => []);
  out.atlas = toTracks(perCountry).map((t, k) => ({ ...t, track: t.track, artist: `${t.artist} · ${countryName(String(perCountry[k].country))}` }));
  out.seasons = toTracks(await query(`WITH t AS (SELECT CASE WHEN month(p.played_at) IN (12,1,2) THEN 0 WHEN month(p.played_at) IN (3,4,5) THEN 1 WHEN month(p.played_at) IN (6,7,8) THEN 2 ELSE 3 END AS s, ${TRACK_COLS} FROM plays_resolved p ${Wp(W)} AND p.track_id IS NOT NULL GROUP BY 1, p.track_id)
    SELECT * FROM t QUALIFY ROW_NUMBER() OVER (PARTITION BY s ORDER BY plays DESC) <= 6 ORDER BY s, plays DESC`));
  out.patientzero = await byIds(pz.map((z) => z.trackId));
  if (cb) out.comeback = toTracks(await query(`SELECT ${TRACK_COLS} FROM plays_resolved p ${Wp(W)} AND p.artist_id = '${cb.artistId.replace(/'/g, "''")}' AND p.track_id IS NOT NULL GROUP BY p.track_id ORDER BY plays DESC LIMIT 25`));
  if (wild) out.wild = await byIds(wild.kept.map((k) => k.trackId));
  out.deepest = toTracks(await query(`SELECT ${TRACK_COLS} FROM plays_resolved p JOIN artist_obscurity o USING (artist_id) ${Wp(W)} AND p.track_id IS NOT NULL AND o.listeners < 50000 GROUP BY p.track_id ORDER BY plays DESC LIMIT 30`).catch(() => []));
  return out;
}

/** Each axis, for every full calendar year of the record except `exclude` — the "you, usually" baseline. */
export async function baseline(excludeLabel: string): Promise<Baseline | null> {
  const P = playsWhere('p');
  const rows = await query(`
    WITH y AS (SELECT year(played_at) AS yr, COUNT(*) AS plays, SUM(ms_played) AS ms, COUNT(*) FILTER (WHERE hour(played_at) >= 23 OR hour(played_at) < 4) AS late FROM plays_resolved p WHERE 1=1 ${P} GROUP BY 1),
         a AS (SELECT year(played_at) AS yr, artist_id, SUM(ms_played) AS ms FROM plays_resolved p WHERE artist_id IS NOT NULL ${P} GROUP BY 1, 2),
         top AS (SELECT yr, SUM(ms) FILTER (WHERE rn <= 5) * 1.0 / SUM(ms) AS top5 FROM (SELECT *, ROW_NUMBER() OVER (PARTITION BY yr ORDER BY ms DESC) AS rn FROM a) GROUP BY 1),
         d AS (SELECT a.yr, SUM(a.ms * o.obscurity) / NULLIF(SUM(a.ms), 0) AS depth, SUM(a.ms) FILTER (WHERE o.obscurity IS NOT NULL) * 1.0 / NULLIF((SELECT ms FROM y WHERE y.yr = a.yr), 0) AS cov FROM a LEFT JOIN artist_obscurity o USING (artist_id) WHERE o.obscurity IS NOT NULL GROUP BY 1),
         s AS (SELECT year(start_at) AS yr, COUNT(*) FILTER (WHERE session_shape IN ('album_ride', 'deep_dive')) * 1.0 / COUNT(*) AS album, COUNT(*) AS n FROM sessions WHERE track_count >= 3 GROUP BY 1)
    SELECT y.yr, y.late * 1.0 / y.plays AS late, top.top5, d.depth, d.cov, s.album, s.n AS sn FROM y JOIN top USING (yr) LEFT JOIN d USING (yr) LEFT JOIN s USING (yr)
    WHERE y.yr < year(current_date) AND y.ms >= 50 * 3600000 ORDER BY 1`);
  const vals = rows.filter((r) => String(r.yr) !== excludeLabel).map((r) => ({ late: num(r.late), top5: num(r.top5), album: num(r.sn) >= 10 ? num(r.album) : null, depth: num(r.cov) >= 0.2 ? num(r.depth) : null }));
  if (vals.length < 2) return null;
  const med = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const depths = vals.map((v) => v.depth).filter((d): d is number => d != null);
  const albums = vals.map((v) => v.album).filter((d): d is number => d != null);
  return { years: vals.length, values: vals, median: { late: med(vals.map((v) => v.late)), top5: med(vals.map((v) => v.top5)), album: albums.length >= 2 ? med(albums) : null, depth: depths.length >= 2 ? med(depths) : null } };
}
