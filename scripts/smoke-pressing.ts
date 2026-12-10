(globalThis as unknown as { window: object }).window = {};
import { pressing } from '../src/lib/pressingQueries';
import { periodForMonth, periodForYear, periodLastDays } from '../src/lib/insightQueries';
import { setActiveFilter } from '../src/lib/filter';
import { primeSettings } from '../src/lib/settings';
setActiveFilter({ attentiveOnly: true, fromYear: null, toYear: null }); primeSettings({});
for (const p of [periodForYear(2025), periodLastDays(365), periodForYear(2026), periodForMonth('2025-07')]) {
  const t0 = performance.now(); const x = await pressing(p);
  console.log(`✓ pressing ${p.label} ${(performance.now() - t0).toFixed(0)} ms · ${x.catalogue} ${x.matrix.name}`);
  console.log(JSON.stringify({ hours: x.review.hours, yoy: x.yoy, pz: x.patientZero, cb: x.comeback, wild: x.wild, outlook: x.outlook && { warm: x.outlook.warm.map((f) => f.label + " " + f.ratio.toFixed(1)) }, roast: x.roast?.lines.map((l) => l.line), base: x.baseline?.median, matrix: x.matrix.axes.map((a) => a.receipt), pl: Object.fromEntries(Object.entries(x.playlists).map(([k, v]) => [k, v.length])) }).slice(0, 3500));
}
console.log('pressing smoke OK');
