(globalThis as unknown as { window: object }).window = {};
import { pressing } from '../src/lib/pressingQueries';
import { periodForYear, periodLastDays } from '../src/lib/insightQueries';
import { setActiveFilter } from '../src/lib/filter';
import { primeSettings } from '../src/lib/settings';
setActiveFilter({ attentiveOnly: true, fromYear: null, toYear: null }); primeSettings({});
for (const p of [periodForYear(2025), periodLastDays(365), periodForYear(2026)]) {
  const t0 = performance.now(); const x = await pressing(p);
  console.log(`✓ pressing ${p.label} ${(performance.now() - t0).toFixed(0)} ms · ${x.catalogue} ${x.matrix.name}`);
  console.log(JSON.stringify({ hours: x.review.hours, earworms: x.earworms, streak: x.streak, seasons: x.seasons, words: x.words, atlasNew: x.atlas?.newCountries }).slice(0, 2500));
}
console.log('pressing smoke OK');
