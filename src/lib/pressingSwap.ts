/** Matches a friend's three picks against your whole local archive (by Spotify id, then by name + artist). */
import { query, num, str } from './db';
import type { SwapFile, SwapMatch } from './pressingFriend';

const esc = (s: string) => s.replace(/'/g, "''");
const norm = (s: string) => `lower(trim(regexp_replace(regexp_replace(${s}, '\\s*[\\(\\[].*$', ''), '\\s+-\\s+.*$', '')))`;

export async function matchSwap(f: SwapFile): Promise<SwapMatch[]> {
  return Promise.all(f.picks.map(async (pk) => {
    const byId = pk.trackId ? `track_id = '${esc(pk.trackId)}' OR ` : '';
    const [r] = await query(`SELECT COUNT(*) AS n, CAST(CAST(MAX(played_at) AS DATE) AS VARCHAR) AS last FROM plays_resolved
      WHERE ${byId}(${norm('track_name')} = ${norm(`'${esc(pk.track)}'`)} AND lower(trim(artist_name)) = lower(trim('${esc(pk.artist)}')))`);
    const [a] = await query(`SELECT COUNT(*) AS n FROM plays_resolved WHERE lower(trim(artist_name)) = lower(trim('${esc(pk.artist)}'))`);
    return { ...pk, yourPlays: num(r?.n), yourLast: str(r?.last), artistPlays: num(a?.n) };
  }));
}
