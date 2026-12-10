/**
 * The Pressing v2.3 — stories a ranking can't tell (from the Astra review): half the record, the second listen,
 * one afternoon, the other 98 %, the returning cast, the scene that stayed, between two scenes, a different kind
 * of daytime, and the almost-forgotten single. Every result carries its own receipt (numerator, denominator,
 * coverage, rule) so the card can flip to show it.
 */
import { query, num, str } from './db';
import { playsWhere } from './filter';
import type { TrackRow } from './types';
import type { Period } from './insightQueries';

export type Receipt = { rule: string; numbers: string[] };
export type HalfRecord = { n: number; artists: number; curve: number[]; first: string; tenth: string | null; crosser: string; coverage: number; receipt: Receipt };
export type SecondListen = { eligible: number; returned: number; example: { artist: string; track: string | null; sessions: number } | null; receipt: Receipt };
export type RunTrack = { track: string; artist: string; at: string; isNew: boolean; trackId: string | null };
export type Afternoon = { day: string; start: string; minutes: number; tracks: RunTrack[]; newArtists: number };
export type Other98 = { share: number; excluded: string[]; tracks: TrackRow[]; receipt: Receipt };
export type CastMember = { artist: string; months: number; hours: number };
export type ReturningCast = { members: CastMember[]; monthsListened: number; receipt: Receipt };
export type SceneStayed = { label: string; first: { day: string; track: string; artist: string }; artists: number; days: number; months: number; last: string; receipt: Receipt };
export type BetweenScenes = { a: string; b: string; sessions: number; lift: number; example: { a: string; b: string; day: string } | null; receipt: Receipt };
export type Daytime = { discoveryPeak: number; familiarPeak: number; discoverySessions: number; familiarSessions: number; discoveryShareAfternoon: number; familiarShareAfternoon: number; receipt: Receipt };
export type ForgottenSingle = { artist: string; track: string; trackId: string | null; minutes: number; tracks: number; day: string; receipt: Receipt };

const Wp = (W: string) => W.replace(/played_at/g, 'p.played_at');
const pct = (x: number) => `${Math.round(x * 100)}%`;
const esc = (s: string) => s.replace(/'/g, "''");

/** How many artists it took to fill half the period's hours — the long tail as one number. */
export async function halfRecord(W: string): Promise<HalfRecord | null> {
  const rows = await query(`SELECT arg_max(artist_name, played_at) AS n, SUM(ms_played) AS ms FROM plays_resolved ${W} AND artist_id IS NOT NULL GROUP BY artist_id ORDER BY ms DESC`);
  const [c] = await query(`SELECT SUM(ms_played) FILTER (WHERE artist_id IS NOT NULL) * 1.0 / NULLIF(SUM(ms_played), 0) AS c FROM plays_resolved ${W}`);
  if (rows.length < 3) return null;
  const total = rows.reduce((s, r) => s + num(r.ms), 0); let acc = 0, n = 0;
  const cum = rows.map((r) => (acc += num(r.ms)) / total);
  n = cum.findIndex((x) => x >= 0.5) + 1;
  // 60 points along the artist rank, sampled on a square-root scale so the head and the tail both show
  const curve = Array.from({ length: 60 }, (_, k) => cum[Math.min(rows.length - 1, Math.round(((k / 59) ** 2) * (rows.length - 1)))]);
  return { n, artists: rows.length, curve, first: String(rows[0].n), tenth: rows[9] ? String(rows[9].n) : null, crosser: String(rows[n - 1].n), coverage: num(c?.c),
    receipt: { rule: 'Artists ranked by hours played in the period; count until their running total passes half of all hours with a known artist.', numbers: [`${rows.length.toLocaleString()} artists`, `${n.toLocaleString()} fill 50%`, `${pct(num(c?.c))} of hours have a known artist`] } };
}

/** Of the artists you heard for the first time ever this period, how many got a different session within 30 days. */
export async function secondListen(p: Period): Promise<SecondListen | null> {
  const today = new Date().toISOString().slice(0, 10);
  const cutoff = [p.to, today].sort()[0];
  const [r] = await query(`
    WITH firsts AS (SELECT p.artist_id, MIN(p.played_at) AS first_at FROM plays_resolved p WHERE p.artist_id IS NOT NULL ${playsWhere('p')} GROUP BY 1),
         cohort AS (SELECT * FROM firsts WHERE first_at >= DATE '${p.from}' AND first_at < DATE '${p.to}' AND first_at + INTERVAL 30 DAY <= DATE '${cutoff}'),
         firstSession AS (SELECT c.artist_id, c.first_at, arg_min(ps.session_id, p.played_at) AS sid FROM cohort c JOIN plays_resolved p ON p.artist_id = c.artist_id AND p.played_at = c.first_at JOIN play_sessions ps ON ps.play_id = p.play_id GROUP BY 1, 2),
         later AS (SELECT f.artist_id, COUNT(DISTINCT ps.session_id) AS s FROM firstSession f JOIN plays_resolved p ON p.artist_id = f.artist_id AND p.played_at > f.first_at AND p.played_at <= f.first_at + INTERVAL 30 DAY
                   JOIN play_sessions ps ON ps.play_id = p.play_id WHERE ps.session_id <> f.sid GROUP BY 1)
    SELECT (SELECT COUNT(*) FROM cohort) AS eligible, (SELECT COUNT(*) FROM later) AS returned,
           (SELECT struct_pack(id := l.artist_id, s := l.s) FROM later l ORDER BY l.s DESC LIMIT 1) AS ex,
           (SELECT COUNT(*) FROM firsts WHERE first_at >= DATE '${p.from}' AND first_at < DATE '${p.to}') AS all_new`);
  const eligible = num(r?.eligible); if (eligible < 5) return null;
  const ex = r?.ex as { id: string; s: number } | null;
  let example: SecondListen['example'] = null;
  if (ex) { const [a] = await query(`SELECT arg_max(artist_name, played_at) AS a, arg_max(track_name, played_at) AS t FROM plays_resolved WHERE artist_id = '${esc(ex.id)}'`); example = { artist: String(a?.a ?? ''), track: str(a?.t), sessions: num(ex.s) }; }
  const allNew = num(r?.all_new);
  return { eligible, returned: num(r?.returned), example,
    receipt: { rule: 'Artists whose first play in your whole archive fell in this period, and who had a full 30 days afterwards to observe (so the last month of the period is left out). “Returned” = played again in a different session within 30 days.', numbers: [`${allNew.toLocaleString()} first-time artists`, `${eligible.toLocaleString()} with 30 days to observe`, `${num(r?.returned).toLocaleString()} returned`] } };
}

/** Up to three discovery runs worth replaying, most new artists first, each in the order it happened. */
export async function afternoons(p: Period): Promise<Afternoon[]> {
  const ss = await query(`SELECT CAST(session_id AS VARCHAR) AS id, CAST(CAST(start_at AS DATE) AS VARCHAR) AS d, strftime(start_at, '%H:%M') AS t, date_diff('minute', start_at, end_at) AS m, track_count AS n
    FROM sessions WHERE session_shape = 'discovery_run' AND start_at >= DATE '${p.from}' AND start_at < DATE '${p.to}' AND track_count BETWEEN 6 AND 80 ORDER BY track_count * novelty_rate DESC NULLS LAST LIMIT 3`).catch(() => []);
  const out: Afternoon[] = [];
  for (const s of ss) {
    const tr = await query(`
      WITH f AS (SELECT artist_id, MIN(played_at) AS first_at FROM plays_resolved WHERE artist_id IS NOT NULL GROUP BY 1)
      SELECT p.track_name AS t, p.artist_name AS a, strftime(p.played_at, '%H:%M') AS at, p.track_id AS id, (f.first_at >= p.played_at - INTERVAL 1 MINUTE) AS fresh
      FROM play_sessions ps JOIN plays_resolved p ON p.play_id = ps.play_id LEFT JOIN f ON f.artist_id = p.artist_id
      WHERE ps.session_id = CAST('${esc(String(s.id))}' AS UUID) ORDER BY ps.position_in_session`);
    const tracks = tr.map((r) => ({ track: String(r.t ?? ''), artist: String(r.a ?? ''), at: String(r.at), isNew: !!r.fresh, trackId: str(r.id) }));
    out.push({ day: String(s.d), start: String(s.t), minutes: num(s.m), tracks, newArtists: new Set(tracks.filter((t) => t.isNew).map((t) => t.artist)).size });
  }
  return out;
}

/** A sampler from outside the head: one most-played track per artist, round-robin across months. */
export async function other98(W: string, topShare1: number): Promise<Other98 | null> {
  const head = topShare1 < 0.05 ? 1 : 5;
  const top = await query(`SELECT artist_id, arg_max(artist_name, played_at) AS n, SUM(ms_played) AS ms FROM plays_resolved ${W} AND artist_id IS NOT NULL GROUP BY 1 ORDER BY ms DESC LIMIT ${head}`);
  const [tot] = await query(`SELECT SUM(ms_played) AS ms FROM plays_resolved ${W} AND artist_id IS NOT NULL`);
  const ex = top.map((r) => `'${esc(String(r.artist_id))}'`).join(',') || "''";
  const share = 1 - top.reduce((s, r) => s + num(r.ms), 0) / Math.max(1, num(tot?.ms));
  const rows = await query(`
    WITH t AS (SELECT p.track_id AS trackId, arg_max(p.track_name, p.played_at) AS track, p.artist_id AS artistId, arg_max(p.artist_name, p.played_at) AS artist, COUNT(*) AS plays, SUM(p.ms_played)/3600000.0 AS hours,
                      AVG(CASE WHEN p.was_skipped THEN 1.0 ELSE 0 END) AS skipRate, arg_max(month(p.played_at), p.played_at) AS mo
               FROM plays_resolved p ${Wp(W)} AND p.track_id IS NOT NULL AND p.artist_id NOT IN (${ex}) AND NOT p.track_id LIKE 'local:%' GROUP BY p.track_id, p.artist_id),
         best AS (SELECT * FROM t QUALIFY ROW_NUMBER() OVER (PARTITION BY artistId ORDER BY plays DESC, hours DESC) = 1 AND plays >= 2),
         ranked AS (SELECT *, ROW_NUMBER() OVER (PARTITION BY mo ORDER BY plays DESC) AS rk FROM best)
    SELECT * FROM ranked ORDER BY rk, mo LIMIT 30`);
  if (rows.length < 6) return null;
  const tracks: TrackRow[] = rows.map((r) => ({ trackId: String(r.trackId), track: String(r.track), artistId: str(r.artistId), artist: String(r.artist ?? ''), plays: num(r.plays), hours: num(r.hours), skipRate: num(r.skipRate) }));
  return { share, excluded: top.map((r) => String(r.n)), tracks,
    receipt: { rule: `Leaves out your top ${head === 1 ? 'artist' : `${head} artists`}; then one most-played song per artist (2+ plays), taken a month at a time so the whole period is represented. Swap any song in the playlist maker.`, numbers: [`${pct(share)} of hours outside the head`, `${tracks.length} songs`] } };
}

/** Artists heard in the most different months, leaving out the top 10 by hours — the quiet regulars. */
export async function returningCast(W: string): Promise<ReturningCast | null> {
  const rows = await query(`
    WITH a AS (SELECT artist_id, arg_max(artist_name, played_at) AS n, COUNT(DISTINCT date_trunc('month', played_at)) AS m, SUM(ms_played)/3600000.0 AS h FROM plays_resolved ${W} AND artist_id IS NOT NULL GROUP BY 1),
         r AS (SELECT *, ROW_NUMBER() OVER (ORDER BY h DESC) AS rk FROM a)
    SELECT n, m, h, (SELECT COUNT(DISTINCT date_trunc('month', played_at)) FROM plays_resolved ${W}) AS months FROM r WHERE rk > 10 AND m >= 4 ORDER BY m DESC, h ASC LIMIT 3`);
  if (!rows.length) return null;
  const months = num(rows[0].months);
  return { members: rows.map((r) => ({ artist: String(r.n), months: num(r.m), hours: num(r.h) })), monthsListened: months,
    receipt: { rule: 'Artists outside your top 10 by hours, ranked by how many different calendar months you played them (4+), fewer hours first on ties.', numbers: [`${months} months with listening`] } };
}

/** The new scene you kept returning to: first archived track, then how many days and artists followed. */
export async function sceneStayed(R: string, W: string): Promise<SceneStayed | null> {
  const [r] = await query(`
    WITH sc AS (SELECT artist_id, arg_max(scene, weight) AS scene FROM artist_scene GROUP BY 1),
         firsts AS (SELECT sc.scene, MIN(p.played_at) AS first_at FROM plays_resolved p JOIN sc USING (artist_id) WHERE 1=1 ${playsWhere('p')} GROUP BY 1),
         fresh AS (SELECT * FROM firsts WHERE ${R.replace(/played_at/g, 'first_at')}),
         life AS (SELECT sc.scene, COUNT(DISTINCT CAST(p.played_at AS DATE)) AS days, COUNT(DISTINCT p.artist_id) AS artists, COUNT(DISTINCT date_trunc('month', p.played_at)) AS months, MAX(p.played_at) AS last_at
                  FROM plays_resolved p JOIN sc USING (artist_id) ${Wp(W)} GROUP BY 1)
    SELECT f.scene, COALESCE(sf.label, f.scene) AS label, CAST(CAST(f.first_at AS DATE) AS VARCHAR) AS d, l.days, l.artists, l.months, CAST(CAST(l.last_at AS DATE) AS VARCHAR) AS last,
           (SELECT struct_pack(t := p.track_name, a := p.artist_name) FROM plays_resolved p JOIN sc USING (artist_id) WHERE sc.scene = f.scene AND p.played_at = f.first_at LIMIT 1) AS ft
    FROM fresh f JOIN life l USING (scene) LEFT JOIN scene_families sf ON sf.scene = f.scene WHERE COALESCE(sf.hidden, FALSE) = FALSE AND l.artists >= 2 AND l.days >= 5
    ORDER BY l.days DESC, l.artists DESC LIMIT 1`);
  if (!r) return null;
  const ft = r.ft as { t: string; a: string } | null;
  return { label: String(r.label), first: { day: String(r.d), track: String(ft?.t ?? '—'), artist: String(ft?.a ?? '') }, artists: num(r.artists), days: num(r.days), months: num(r.months), last: String(r.last),
    receipt: { rule: 'Scenes whose first play in your whole archive fell in this period (each artist counted under its strongest scene tag), kept by number of different days you played them; needs 2+ artists and 5+ days. A first play is the first one recorded — not proof of what started it.', numbers: [`${num(r.days)} days`, `${num(r.artists)} artists`, `${num(r.months)} months`] } };
}

/** Two scene families you kept putting in the same sessions, more than their sizes would predict. */
export async function betweenScenes(p: Period): Promise<BetweenScenes | null> {
  const rows = await query(`
    WITH sc AS (SELECT artist_id, arg_max(scene, weight) AS scene FROM artist_scene GROUP BY 1),
         sp AS (SELECT DISTINCT ps.session_id, COALESCE(sf.label, sc.scene) AS s, p.artist_id FROM plays_resolved p JOIN play_sessions ps ON ps.play_id = p.play_id JOIN sc USING (artist_id)
                LEFT JOIN scene_families sf ON sf.scene = sc.scene WHERE p.played_at >= DATE '${p.from}' AND p.played_at < DATE '${p.to}' AND COALESCE(sf.hidden, FALSE) = FALSE),
         ss AS (SELECT session_id, s FROM sp GROUP BY 1, 2),
         tot AS (SELECT COUNT(DISTINCT session_id) AS n FROM ss),
         per AS (SELECT s, COUNT(*) AS n FROM ss GROUP BY 1),
         pair AS (SELECT a.s AS a, b.s AS b, COUNT(*) AS n FROM ss a JOIN ss b ON a.session_id = b.session_id AND a.s < b.s GROUP BY 1, 2)    , scored AS (SELECT pair.a, pair.b, pair.n, pair.n * 1.0 * tot.n / (pa.n * pb.n) AS lift FROM pair JOIN per pa ON pa.s = pair.a JOIN per pb ON pb.s = pair.b CROSS JOIN tot WHERE pair.n >= 5),
         arts AS (SELECT s, COUNT(DISTINCT artist_id) AS k FROM sp GROUP BY 1)
    SELECT sc.a, sc.b, sc.n, sc.lift, xa.k AS aa, xb.k AS ba FROM scored sc JOIN arts xa ON xa.s = sc.a JOIN arts xb ON xb.s = sc.b
    ORDER BY sc.n * ln(GREATEST(sc.lift, 1.0001)) DESC LIMIT 5`);
  const r = rows.find((x) => num(x.aa) >= 2 && num(x.ba) >= 2 && num(x.lift) > 1.2);
  if (!r) return null;
  const [ex] = await query(`
    WITH sc AS (SELECT artist_id, arg_max(scene, weight) AS scene FROM artist_scene GROUP BY 1),
         x AS (SELECT ps.session_id, COALESCE(sf.label, sc.scene) AS s, p.artist_name, p.played_at FROM plays_resolved p JOIN play_sessions ps ON ps.play_id = p.play_id JOIN sc USING (artist_id) LEFT JOIN scene_families sf ON sf.scene = sc.scene
               WHERE p.played_at >= DATE '${p.from}' AND p.played_at < DATE '${p.to}')
    SELECT arg_min(artist_name, played_at) FILTER (WHERE s = '${esc(String(r.a))}') AS a, arg_min(artist_name, played_at) FILTER (WHERE s = '${esc(String(r.b))}') AS b, CAST(CAST(MIN(played_at) AS DATE) AS VARCHAR) AS d
    FROM x GROUP BY session_id HAVING COUNT(*) FILTER (WHERE s = '${esc(String(r.a))}') > 0 AND COUNT(*) FILTER (WHERE s = '${esc(String(r.b))}') > 0 ORDER BY COUNT(*) DESC LIMIT 1`);
  return { a: String(r.a), b: String(r.b), sessions: num(r.n), lift: num(r.lift), example: ex ? { a: String(ex.a), b: String(ex.b), day: String(ex.d) } : null,
    receipt: { rule: 'Sessions are tagged with every scene family among their artists (each artist under its strongest tag). A pair counts when both appear in one session; “×” compares that with what the two scenes’ own frequencies would predict. Needs 5+ shared sessions and 2+ artists in each scene. Order in a session doesn’t show what led to what.', numbers: [`${num(r.n)} shared sessions`, `${num(r.lift).toFixed(1)}× expected`] } };
}

/** Daytime (9 AM–6 PM) discovery runs vs your other daytime sessions: when in the day each one happens. */
export async function daytime(p: Period): Promise<Daytime | null> {
  const rows = await query(`SELECT (session_shape = 'discovery_run') AS disc, hour(start_at) AS h, COUNT(*) AS n FROM sessions
    WHERE start_at >= DATE '${p.from}' AND start_at < DATE '${p.to}' AND hour(start_at) BETWEEN 9 AND 17 AND track_count >= 3 GROUP BY 1, 2`);
  const side = (d: boolean) => { const r = rows.filter((x) => !!x.disc === d); const n = r.reduce((s, x) => s + num(x.n), 0); const peak = r.reduce((a, b) => (num(b.n) > num(a?.n ?? -1) ? b : a), r[0]); const pm = r.filter((x) => num(x.h) >= 13).reduce((s, x) => s + num(x.n), 0); return { n, peak: num(peak?.h), pm: n ? pm / n : 0 }; };
  const d = side(true), f = side(false);
  if (d.n < 10 || f.n < 10) return null;
  return { discoveryPeak: d.peak, familiarPeak: f.peak, discoverySessions: d.n, familiarSessions: f.n, discoveryShareAfternoon: d.pm, familiarShareAfternoon: f.pm,
    receipt: { rule: 'Sessions of 3+ tracks starting 9 AM–6 PM. Discovery runs (mostly new-to-you tracks, few skips) vs every other daytime session. Peak = the hour most of them started. Needs 10+ of each.', numbers: [`${d.n} discovery runs`, `${f.n} other sessions`] } };
}

/** A new-to-you artist you gave one long sitting and never played again before the period ended. */
export async function forgottenSingle(p: Period): Promise<ForgottenSingle | null> {
  const today = new Date().toISOString().slice(0, 10); const cutoff = [p.to, today].sort()[0];
  const [r] = await query(`
    WITH a AS (SELECT p.artist_id, arg_max(p.artist_name, p.played_at) AS n, MIN(p.played_at) AS first_at, COUNT(DISTINCT ps.session_id) AS sessions, COUNT(*) AS plays, SUM(p.ms_played) / 60000.0 AS minutes,
                      arg_max(p.track_name, p.ms_played) AS t, arg_max(p.track_id, p.ms_played) AS id
               FROM plays_resolved p JOIN play_sessions ps ON ps.play_id = p.play_id WHERE p.artist_id IS NOT NULL AND p.played_at < DATE '${cutoff}' ${playsWhere('p')} GROUP BY 1)
    SELECT n, t, id, minutes, plays, CAST(CAST(first_at AS DATE) AS VARCHAR) AS d FROM a
    WHERE sessions = 1 AND first_at >= DATE '${p.from}' AND first_at < DATE '${cutoff}' - INTERVAL 30 DAY AND minutes >= 15 AND plays >= 3 ORDER BY minutes DESC LIMIT 1`);
  if (!r) return null;
  return { artist: String(r.n), track: String(r.t ?? ''), trackId: str(r.id), minutes: num(r.minutes), tracks: num(r.plays), day: String(r.d),
    receipt: { rule: 'Artists first heard this period, played in exactly one session (15+ minutes, 3+ plays) and not again before the period ended, with at least 30 days for a return to have happened.', numbers: [`${Math.round(num(r.minutes))} min`, `${num(r.plays)} plays`, '1 session'] } };
}
