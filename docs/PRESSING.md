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

## v2.2

**New cards**

| Card | Source | Shown when |
|---|---|---|
| Patient zero | first play of each scene that is new this period, plus the track that started it | a new scene with ≥ 1 h |
| The comeback | longest gap (≥ 180 days) before an artist returned in this period | ≥ 5 plays after the return |
| Heard in the wild | `wild_plays` in the period; captured songs you streamed 3+ times afterwards | any captures |
| Then vs now | the same span just before (a year, or e.g. the 365 days before); matrix code, hours, artists, depth, countries | the earlier span has ≥ 10 h |
| Bonus track: forecast | `fronts()` as of the period end: warm and cold fronts | any warm front |
| Back cover: roast | `roastReceipts('medium')` for the period, top 3 lines | **off by default**; tick it under Arrange cards |
| Duet | a friend's code file (see below) | after you import one |

**Cutoffs, "vs my years" (the default).** Each matrix letter is compared with the median of your own other full calendar years, each with ≥ 50 h of listening. You need at least 2 such years; otherwise the fixed cutoffs apply. Toggle at the top right. The receipts say "your usual is …".

**Sharing**
- **Playlist from this card:** Top tracks, Earworms, Seasons, The deep end (artists under 50k listeners), Atlas (one song per country), Weather (rainy days), Patient zero, Comeback and Wild each carry a track list (`Pressing.playlists`).
- **Square cards (1080²):** single-fact cards for feeds (`buildSquares`).
- **Make video** (`pressingVideo.ts`): MediaRecorder, MP4/H.264 where the engine supports it (WebView2 and Chromium do), otherwise WebM. About 3.7 s per card, recorded in real time.
- **Arrange cards:** show, hide and reorder cards; this applies to the story, the video and the exports. Saved in localStorage.
- **Compare codes with a friend** (`pressingFriend.ts`): *Export my code* writes JSON containing the code, its four numbers, top 100 artists by hours, countries and scenes (no plays). *Import* validates and clips the file, then builds the duet card:
  - how in sync you are (cosine of artist-hours), shared letters, artists and countries
  - recommendations both ways
- **HTML Explore tab:** a hoverable world map, the 24-hour clock, and "mixtapes from the cards" with links to Spotify.

**Other changes**
- **Monthly:** the Monthly… picker covers the last 12 months. *Then vs now* becomes "vs last month".
- **Southern hemisphere:** seasons flip when the weather location is south of the equator.

## v2.3 — after the Astra review

**Trust fixes**
- **Heard in the wild** stops counting streams at the end of the period. A 2026 play can no longer change the 2025 story.
- **Matrix code:** a letter reads **`?`** when its evidence is missing. The thresholds are:
  - **N/L:** < 50 plays
  - **D/S:** < 20 % of hours with popularity data. It never falls back to "new artists".
  - **F/W:** < 5 artists
  - **A/M:** < 10 sessions. Missing sessions are never treated as 0 %.
- **Codes with a `?`** are named "Not fully pressed". The catalogue writes the `?` as `X`.
- **"Your usual"** is printed only for axes that have their own baseline (2+ other years with that evidence). Every other axis prints "fixed cutoff".
- **Every axis carries a `basis`:** what the value was measured on, and its coverage.

**Wording**
- **D/S** is now *Deep-cut / Spotlight* (it was Deep/Surface). Neutral one-liners for LSFA, LSFM and NSFA.
- **Attention** now says "within 2 h of a tap" (the attended flag means an interaction in the previous 2 hours), not "in the room".
- **Seasons:** hours read "… that winter".
- **First in your archive** replaces Patient zero.
- **Duet:** labelled "similarity among our top 100 artists".
- **Discoveries:** an empty column is hidden. Artists first heard in the last 90 days are marked too new to call.
- **The deep end** leads with a named artist and plays. The weighted average moves to the receipt.
- **Awards** that re-crown the headliner or the top track are dropped.

**Repeat rule.** A card that would only repeat what an earlier one said is left out:
- the Eras card, when one era covers 45+ weeks
- Seasons, when one artist wins every season
- the rainy-day song, when it is also the top track (and Weather, when there is no pull and no song)
- Then vs now, when the code, headliner and hours (±15 %) are all unchanged

**New stories** (`pressingStories.ts`), each with a receipt:

| Card | Rule |
|---|---|
| Half the record | artists ranked by hours; how many it takes to pass 50 % (cumulative groove, with #1, #10 and the halfway artist) |
| The second listen | first plays in your whole archive inside the period that have a full 30 days to observe; "returned" = a different session within 30 days |
| One afternoon | top 3 discovery runs by size × novelty; six stops in play order. Pick which afternoon under the player |
| Returning cast | outside the top 10 by hours; most different calendar months (4+) |
| Daytime | 9 AM–6 PM sessions: discovery runs vs everything else; peak hour and the share starting after 1 PM; needs 10+ of each |
| The scene that stayed | a new-to-archive scene with the most listening days (2+ artists, 5+ days) |
| Between two scenes | the scene-family pair that most often shares sessions above expectation (5+ sessions, 2+ artists each) |
| Play it again | a new artist given one sitting (15+ min, 3+ plays) and not played again, with 30+ days for a return to have happened |
| The other N% | closing card: leaves out the top artist (top 5 if #1 has ≥ 5 %); one most-played song per artist, a month at a time; becomes a playlist |

**Receipts.** Every card has one: the rule, the numbers and the coverage. Flip the card with **Receipt** under the player or the **R** key. The HTML story has a receipt button too.

**Cut your own sleeve.** Choose one claim (`sleeveClaims`), a song and a note of up to 140 characters. Your sleeve replaces the default one in exports.

**Three-record swap** (`pressingFriend.ts` + `pressingSwap.ts`):
- Export three songs, each with a "play this if…" line.
- Importing a friend's three checks every pick against your whole archive (Spotify id, then normalised title and artist) and reports one of: played before, artist known, or new to you.
- The swap gets its own card and a playlist.
