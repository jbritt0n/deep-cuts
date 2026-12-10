import { describe, expect, it } from 'vitest';
import { MATRIX_NAMES, fmtListeners, listenersAt, matrixFor } from '../pressingQueries';
import { esc } from '../pressingHtml';

const base = { review: { lateShare: 0.05, newArtists: 10, artists: 100 }, depth: { avg: 0.1, coverage: 0.9 }, topShare: 0.1, attention: { albumShare: 0.05 } };

describe('matrix code', () => {
  it('names all 16 types', () => { expect(Object.keys(MATRIX_NAMES)).toHaveLength(16); });
  it('reads each axis against its threshold', () => {
    expect(matrixFor(base).code).toBe('LSWM');
    expect(matrixFor({ review: { lateShare: 0.2, newArtists: 10, artists: 100 }, depth: { avg: 0.5, coverage: 0.9 }, topShare: 0.6, attention: { albumShare: 0.4 } }).code).toBe('NDFA');
  });
  it('never swaps in another metric: missing popularity reads "?" and says why', () => {
    const m = matrixFor({ ...base, depth: null, review: { lateShare: 0.05, newArtists: 50, artists: 100 } });
    expect(m.axes[1].letter).toBe('?'); expect(m.axes[1].receipt).toMatch(/needs 20%/); expect(m.name).toBe('Not fully pressed');
  });
  it('missing sessions are "?", not a confident Mixtape', () => {
    expect(matrixFor({ ...base, attention: null }).axes[3].letter).toBe('?');
    expect(matrixFor({ ...base, attention: { albumShare: 0, sessions: 4 } }).axes[3].letter).toBe('?');
    expect(matrixFor({ ...base, attention: { albumShare: 0, sessions: 40 } }).axes[3].letter).toBe('M');
  });
  it('every code maps to a name', () => { const m = matrixFor(base); expect(m.name).not.toBe('The Listener'); expect(m.axes).toHaveLength(4); });
});
describe('helpers', () => {
  it('inverts obscurity into listeners', () => { expect(listenersAt(0)).toBe(1e7); expect(fmtListeners(listenersAt(1 - 5 / 7))).toBe('100k'); });
  it('escapes html', () => { expect(esc(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;'); });
});

describe('v2.1 retune', () => {
  it('a wide, daytime, ~280k-listener shuffler (the real record that prompted it) reads Deep, not Surface', () => {
    // 281k listeners ≈ obscurity 0.222; top-5 = 4 %; 8 % album sessions; 6 % late
    const m = matrixFor({ review: { lateShare: 0.06, newArtists: 1534, artists: 3972 }, depth: { avg: 0.222, coverage: 0.8 }, topShare: 0.04, attention: { albumShare: 0.08 } });
    expect(m.code).toBe('LDWM');
  });
  it('15 % top-5 share is now Faithful', () => { expect(matrixFor({ ...base, topShare: 0.16 }).axes[2].letter).toBe('F'); });
});
import { countryName } from '../originQueries';
describe('atlas names', () => {
  it('names countries from the ISO code, never the stored MusicBrainz area', () => { expect(countryName('GB', 'London')).toBe('United Kingdom'); expect(countryName('TR', null)).toMatch(/T(ü|u)rk/); });
});
import { cutoffsFor, FIXED_CUTOFFS } from '../pressingQueries';
import { previousPeriod } from '../pressingExtras';
import { duet, parseFriendCard, type FriendCard } from '../pressingFriend';

describe('v2.2 personal cutoffs', () => {
  const base = { years: 3, values: [], median: { late: 0.05, top5: 0.06, album: 0.1 as number | null, depth: 0.25 as number | null } };
  it('uses your own medians when there are ≥ 2 other years', () => { const c = cutoffsFor('personal', base); expect(c.personal).toBe(true); expect(c.top5).toBe(0.06); });
  it('falls back to fixed without a baseline, or when asked', () => { expect(cutoffsFor('personal', null)).toEqual(FIXED_CUTOFFS); expect(cutoffsFor('fixed', base)).toEqual(FIXED_CUTOFFS); });
  it('reads a wide listener against themself: 4 % top-5 vs a usual 6 % is still Wandering, 8 % is Faithful', () => {
    const cut = cutoffsFor('personal', base);
    const r = { lateShare: 0.06, newArtists: 1, artists: 10 };
    expect(matrixFor({ review: r, depth: null, topShare: 0.04, attention: null }, cut).axes[2].letter).toBe('W');
    const m = matrixFor({ review: r, depth: null, topShare: 0.08, attention: null }, cut);
    expect(m.axes[2].letter).toBe('F'); expect(m.axes[2].receipt).toMatch(/your usual \(median of 3 other years\) is 6%/);
  });
  it('an axis without its own baseline says "fixed cutoff", never "your usual"', () => {
    const cut = cutoffsFor('personal', { years: 3, values: [], median: { late: 0.05, top5: 0.06, album: null, depth: null } });
    const m = matrixFor({ review: { lateShare: 0.06, artists: 100 }, depth: { avg: 0.3, coverage: 0.9 }, topShare: 0.1, attention: { albumShare: 0.3, sessions: 50 } }, cut);
    expect(m.axes[1].receipt).toMatch(/fixed cutoff/); expect(m.axes[3].receipt).toMatch(/fixed cutoff/); expect(m.axes[0].receipt).toMatch(/your usual/);
  });
});

describe('v2.2 previous period', () => {
  it('a year → the year before', () => { expect(previousPeriod({ label: '2025', from: '2025-01-01', to: '2026-01-01' } as never)).toMatchObject({ label: '2024', from: '2024-01-01', to: '2025-01-01' }); });
  it('a rolling span → the same span before it', () => { expect(previousPeriod({ label: 'Last 30 days', from: '2026-11-09', to: '2026-12-09' } as never)).toMatchObject({ from: '2026-10-10', to: '2026-11-09' }); });
});

describe('v2.2 friend duet', () => {
  const card = (who: string, code: string, artists: [string, number][]): FriendCard => ({ v: 1, app: 'deep-cuts-pressing', who, label: '2025', catalogue: 'DC', code, name: 'x', axes: [], hours: 100, artists: 10, topArtists: artists.map(([name, hours]) => ({ name, hours })), deepest: [], countries: [{ cc: 'GB', name: 'United Kingdom', hours: 1 }], scenes: [] });
  it('identical tastes are 100 % in sync; names match loosely ("The Cure" ≈ "Cure")', () => {
    const a = card('A', 'LDWM', [['The Cure', 10], ['Björk', 5]]), b = card('B', 'LDWA', [['Cure', 10], ['Bjork', 5]]);
    const d = duet(a, b); expect(d.overlap).toBeCloseTo(1); expect(d.shared).toHaveLength(2); expect(d.sameLetters).toBe(3);
  });
  it('disjoint tastes are 0 % and swap recommendations', () => {
    const d = duet(card('A', 'LDWM', [['X', 1]]), card('B', 'NSFA', [['Y', 1]]));
    expect(d.overlap).toBe(0); expect(d.recommendToThem).toEqual(['X']); expect(d.recommendToMe).toEqual(['Y']);
  });
  it('rejects files that are not code files, and clips what it keeps', () => {
    expect(() => parseFriendCard('{"hello":1}')).toThrow(); expect(() => parseFriendCard('not json')).toThrow();
    const f = parseFriendCard(JSON.stringify({ ...card('<script>'.repeat(20), 'ldwmx', [['A', 1]]), v: 1 }));
    expect(f.code).toBe('LDWM'); expect(f.who.length).toBeLessThanOrEqual(40);
  });
});
import { parseSwap, swapFile } from '../pressingFriend';
describe('v2.3 swap file', () => {
  it('round-trips three picks and clips notes', () => {
    const f = swapFile('Jo', '2025', [1, 2, 3, 4].map((k) => ({ trackId: `t${k}`, track: `T${k}`, artist: 'A', note: 'x'.repeat(300) })));
    const back = parseSwap(JSON.stringify(f)); expect(back.picks).toHaveLength(3); expect(back.picks[0].note).toHaveLength(140);
  });
  it('rejects other files', () => { expect(() => parseSwap(JSON.stringify({ app: 'deep-cuts-pressing', v: 1 }))).toThrow(); });
});
