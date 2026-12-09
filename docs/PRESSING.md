# The Pressing — Year in Review v2

`/review/pressing` (any period the In Review page takes: `?year=`, `?month=`, `?days=`, `?from=&to=`, `?week=`). Opened from **▶ Play The Pressing** on In Review.

Your period pressed to vinyl: a tap-through story. **Side A** covers what you played. **Side B** covers what only Deep Cuts knows. A **run-out groove** holds your matrix code, and a **sleeve** sums it all up.

| Card | Source | Shown when |
|---|---|---|
| A1 Cover · A2 Headliner · A3 Tracks · A4 Record · A6 Clock | `periodReview` | always (if any plays) |
| A5 Eras | `eras()` clipped to the period | an era overlaps |
| B · The deep end | `artist_obscurity`, read as "listeners of your average artist" | ≥ 20 % of hours have popularity |
| B · Atlas | `artist_origin` | any origin known |
| B · Scenes | `artist_scene` + `scene_families` | any scene |
| B · Attention | `plays_resolved.attended` (ignores the attentive lens), `sessions` | any sessions |
| B · Sound | `track_features` | ≥ 15 % of hours have features |
| B · Weather | `rangeWeather` + rainy-day song | weather is set up |
| B · Words | `track_lyric_keywords` (keywords only) | ≥ 4 words |
| B · Discoveries · Superlatives | `periodReview`, `awards()` | data exists |
| RO Matrix code | four axes, every threshold printed as a receipt | always |

**Matrix code.** There are four letters, giving 16 named types (`MATRIX_NAMES`):
- **N/L**: Nocturnal or Daylight. Nocturnal means 12 % or more of plays fall between 11 PM and 4 AM.
- **D/S**: Deep or Surface. Deep means your average artist has 180k listeners or fewer. With no popularity data, Deep instead means 35 % or more of your artists are new to you.
- **F/W**: Faithful or Wandering. Faithful means your top 5 artists take 35 % or more of your hours.
- **A/M**: Album or Mixtape. Album means 20 % or more of your sessions are album rides or deep dives.

**Outputs.** Every card is drawn on a canvas in the current skin (`pressingCards.ts`). The in-app player, the PNGs and the HTML all show those same pixels.
- Story cards are 1080×1920 and the sleeve is 1080×1350. You can save one card or save all of them into a folder.
- **Export as HTML** (`pressingHtml.ts`) is one offline file of about 2–3 MB. It has three views:
  - Story: tap to advance, hold to pause, arrow keys work.
  - Contact sheet: download any card from here.
  - Liner notes: every number as selectable text.
- Album art is drawn when its host allows CORS. If the canvas is tainted, the card is redrawn without the art.

Tests: `src/lib/__tests__/pressing.test.ts`. Smoke test: `npx tsx scripts/smoke-pressing.ts` (needs the dev-server running).
