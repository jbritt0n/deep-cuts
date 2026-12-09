import { describe, expect, it } from 'vitest';
import { MATRIX_NAMES, fmtListeners, listenersAt, matrixFor } from '../pressingQueries';
import { esc } from '../pressingHtml';

const base = { review: { lateShare: 0.05, newArtists: 10, artists: 100 }, depth: { avg: 0.1, coverage: 0.9 }, topShare: 0.2, attention: { albumShare: 0.05 } };

describe('matrix code', () => {
  it('names all 16 types', () => { expect(Object.keys(MATRIX_NAMES)).toHaveLength(16); });
  it('reads each axis against its threshold', () => {
    expect(matrixFor(base).code).toBe('LSWM');
    expect(matrixFor({ review: { lateShare: 0.2, newArtists: 10, artists: 100 }, depth: { avg: 0.5, coverage: 0.9 }, topShare: 0.6, attention: { albumShare: 0.4 } }).code).toBe('NDFA');
  });
  it('falls back to novelty when popularity is missing, and says so', () => {
    const m = matrixFor({ ...base, depth: null, review: { lateShare: 0.05, newArtists: 50, artists: 100 } });
    expect(m.axes[1].letter).toBe('D'); expect(m.axes[1].receipt).toMatch(/no popularity data/);
  });
  it('every code maps to a name', () => { const m = matrixFor(base); expect(m.name).not.toBe('The Listener'); expect(m.axes).toHaveLength(4); });
});
describe('helpers', () => {
  it('inverts obscurity into listeners', () => { expect(listenersAt(0)).toBe(1e7); expect(fmtListeners(listenersAt(1 - 5 / 7))).toBe('100k'); });
  it('escapes html', () => { expect(esc(`<a href="x">'&`)).toBe('&lt;a href=&quot;x&quot;&gt;&#39;&amp;'); });
});
