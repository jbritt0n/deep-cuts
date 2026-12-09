# The Pressing — Year in Review v2

`/review/pressing` (any period the In Review page takes: `?year=`, `?month=`, `?days=`, `?from=&to=`, `?week=`). Opened from **▶ Play The Pressing** on In Review.

Your period pressed to vinyl: a tap-through story. **Side A** covers what you played. **Side B** covers what only Deep Cuts knows. A **run-out groove** holds your matrix code, and a **sleeve** sums it all up.

| Card | Source | Shown when |
|---|---|---|
| A1 Cover · A2 Headliner · A3 Tracks · A4 Record · A6 Clock | `periodReview` | always (if any plays) |
| A2 Ensemble cast (replaces Headliner) | `periodReview` | top artist < 3 % of hours and ≥ 200 artists |
| Earworms | runs of the same track back-to-back; days with 3+ plays of one song | any loop |
| A5 Eras | `eras()` clipped to the period | an era overlaps |
| Four seasons | top artist/song per meteorological season (N. hemisphere) | ≥ 3 seasons with plays |
| B · The deep end | `artist_obscurity`, read as "listeners of your average artist" | ≥ 20 % of hours have popularity |
| B · Atlas + world heatmap | `artist_origin`, names via `countryName(ISO)`; map from `src/assets/world-110m.json`, log-scaled | any origin known |
| B · Scenes | `artist_scene` + `scene_families` | any scene |
| B · Attention | `plays_resolved.attended` (ignores the attentive lens), `sessions` | any sessions |
| B · The streak | consecutive listening days, biggest day, longest session | streak ≥ 3 days |
| B · Sound | `track_features` | ≥ 15 % of hours have features |
| B · Weather | `rangeWeather` + rainy-day song | weather is set up |
| B · Words | `track_lyric_keywords`, ranked by lift vs your all-time listening (raw weight when the period is ≥ 80 % of the record) | ≥ 4 words |
| B · Discoveries · Superlatives | `periodReview`, `awards()` | data exists |
| RO Matrix code | four axes, every threshold printed as a receipt | always |

**Matrix code.** There are four letters, giving 16 named types (`MATRIX_NAMES`):
- **N/L**: Nocturnal or Daylight. Nocturnal means 10 % or more of plays fall between 11 PM and 4 AM.
- **D/S**: Deep or Surface. Deep means your average artist has about 400k listeners or fewer. With no popularity data, Deep instead means 35 % or more of your artists are new to you.
- **F/W**: Faithful or Wandering. Faithful means your top 5 artists take 15 % or more of your hours.
- **A/M**: Album or Mixtape. Album means 15 % or more of your sessions are album rides or deep dives.

**Outputs.** Every card is drawn on a canvas in the current skin (`pressingCards.ts`). The in-app player, the PNGs and the HTML all show those same pixels.
- Story cards are 1080×1920 and the sleeve is 1080×1350. You can save one card or save all of them into a folder.
- **Export as HTML** (`pressingHtml.ts`) is one offline file of about 2–3 MB. It has three views:
  - Story: tap to advance, hold to pause, arrow keys work.
  - Contact sheet: download any card from here.
  - Liner notes: every number as selectable text.
- Album art is drawn when its host allows CORS. If the canvas is tainted, the card is redrawn without the art.

Tests: `src/lib/__tests__/pressing.test.ts`. Smoke test: `npx tsx scripts/smoke-pressing.ts` (needs the dev-server running).

**v2.1** fixes these bugs:
- Atlas showed a MusicBrainz area ("London") or `null` as a country name. Names now come from the ISO code, the same as on the Atlas page.
- Matrix letters overlapped.
- Cutoffs retuned after a real record came out as L·S·W·M on every axis.
