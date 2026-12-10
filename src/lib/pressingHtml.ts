/**
 * The Pressing as one self-contained HTML file: a tap-through story of the very cards the app drew (embedded as
 * images, so it looks identical anywhere and works offline), a contact-sheet view with a download link on every
 * card, and liner notes — the same numbers as text, selectable and searchable. No scripts or fonts from anywhere.
 */
import { C } from './theme';
import { SHAPE_LABELS, fmtHours, fmtInt } from './format';
import { fmtListeners, listenersAt, type Pressing } from './pressingQueries';
import { countryName } from './originQueries';
import world from '@/assets/world-110m.json';

const WORLD = world as { width: number; height: number; sphere: string; paths: Record<string, string> };

/** Live, hoverable versions of the map and the clock — the parts of the story that reward poking at. */
function explore(p: Pressing): string {
  const parts: string[] = [];
  if (p.atlas) {
    const hours = new Map(p.atlas.all.map((c) => [c.country, c.hours])); const total = p.atlas.all.reduce((s, c) => s + c.hours, 0) || 1;
    const maxL = Math.log1p(Math.max(...p.atlas.all.map((c) => c.hours), 1));
    const paths = Object.entries(WORLD.paths).map(([cc, d]) => { const h = hours.get(cc); const o = h ? (0.22 + 0.78 * Math.log1p(h) / maxL).toFixed(2) : '0';
      return `<path d="${d}" class="${h ? 'on' : ''}" style="${h ? `fill-opacity:${o}` : ''}"><title>${esc(countryName(cc))}${h ? ` — ${fmtHours(h)} · ${pct(h / total)}` : ' — nothing yet'}</title></path>`; }).join('');
    parts.push(`<section class="ex"><h3>Atlas — ${p.atlas.countries} countries · hover a country</h3><svg viewBox="0 0 ${WORLD.width} ${WORLD.height}" class="map"><path d="${WORLD.sphere}" class="sea"/>${paths}</svg></section>`);
  }
  const max = Math.max(...p.review.clock.map((c) => c.hours), 0.01);
  const hr = (h: number) => (h === 0 ? '12 AM' : h === 12 ? '12 PM' : h < 12 ? `${h} AM` : `${h - 12} PM`);
  parts.push(`<section class="ex"><h3>Your clock · hover an hour</h3><div class="clock">${p.review.clock.map((c) => `<i title="${hr(c.hour)} — ${fmtHours(c.hours)}" class="${c.hour >= 23 || c.hour < 4 ? 'late' : ''}" style="height:${Math.max(2, (c.hours / max) * 100).toFixed(1)}%"></i>`).join('')}</div><div class="ticks"><span>12 AM</span><span>6 AM</span><span>12 PM</span><span>6 PM</span><span>11 PM</span></div></section>`);
  const lists = Object.entries({ [`The other ${p.other98 ? Math.round(p.other98.share * 100) : 98}%`]: p.playlists.other98, 'Top tracks': p.playlists.tracks, Earworms: p.playlists.earworms, 'One song per country': p.playlists.atlas, 'Rainy days': p.playlists.weather, 'Deepest cuts': p.playlists.deepest }).filter(([, v]) => v?.length);
  if (lists.length) parts.push(`<section class="ex"><h3>Mixtapes from the cards · click a song to open it in Spotify</h3><div class="mix">${lists.map(([k, v]) => `<div><h4>${esc(k)}</h4><ol>${v!.filter((t) => !t.trackId.startsWith('local:')).slice(0, 15).map((t) => `<li><a href="https://open.spotify.com/track/${esc(t.trackId.replace(/^spotify:track:/, ''))}" target="_blank" rel="noopener">${esc(t.track)}</a> <span>${esc(t.artist)}</span></li>`).join('')}</ol></div>`).join('')}</div></section>`);
  return parts.join('');
}

export type EmbeddedCard = { id: string; title: string; side: string; file: string; dataUrl: string; w: number; h: number; receipt?: { rule: string; numbers: string[] } };

export const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const pct = (x: number) => `${Math.round(x * 100)}%`;

export function linerNotes(p: Pressing): { h: string; items: string[] }[] {
  const y = p.review, out: { h: string; items: string[] }[] = [];
  out.push({ h: 'The numbers', items: [`${fmtInt(y.hours)} hours · ${fmtInt(y.plays)} plays`, `${fmtInt(y.artists)} artists (${fmtInt(y.newArtists)} new) · ${fmtInt(y.tracks)} tracks`, `Listened on ${fmtInt(y.days)} of ${fmtInt(y.spanDays)} days · skipped ${pct(y.skipRate)}`] });
  if (y.topArtists.length) out.push({ h: 'Top artists', items: y.topArtists.map((a) => `${a.artist} — ${fmtHours(a.hours)}, ${fmtInt(a.plays)} plays`) });
  if (y.topTracks.length) out.push({ h: 'Top tracks', items: y.topTracks.map((t) => `${t.track} — ${t.artist} · ${t.plays}×`) });
  if (y.topAlbums.length) out.push({ h: 'Top albums', items: y.topAlbums.map((a) => `${a.album} — ${a.artist} · ${fmtHours(a.hours)}`) });
  if (p.half) out.push({ h: 'Half the record', items: [`${fmtInt(p.half.n)} of ${fmtInt(p.half.artists)} artists filled half your hours`, `#1 ${p.half.first}${p.half.tenth ? ` · #10 ${p.half.tenth}` : ''} · halfway: ${p.half.crosser}`] });
  if (p.second) out.push({ h: 'The second listen', items: [`${fmtInt(p.second.returned)} of ${fmtInt(p.second.eligible)} first-time artists got another session within 30 days`, ...(p.second.example ? [`Most returned to: ${p.second.example.artist} (${p.second.example.sessions} sessions)`] : []), p.second.receipt.rule] });
  if (p.cast) out.push({ h: 'Returning cast', items: p.cast.members.map((m) => `${m.artist} — ${m.months} of ${p.cast!.monthsListened} months, ${fmtHours(m.hours)}`) });
  if (p.afternoons[0]) out.push({ h: `One afternoon — ${p.afternoons[0].day} ${p.afternoons[0].start}`, items: p.afternoons[0].tracks.map((t) => `${t.at} ${t.track} — ${t.artist}${t.isNew ? ' (new to you)' : ''}`) });
  if (p.daytime) out.push({ h: 'Daytime', items: [`Discovery runs peak at ${p.daytime.discoveryPeak}:00 (${p.daytime.discoverySessions} sessions); everything else at ${p.daytime.familiarPeak}:00 (${p.daytime.familiarSessions})`] });
  if (p.stayed) out.push({ h: 'The scene that stayed', items: [`${p.stayed.label}: first in your archive ${p.stayed.first.day} with “${p.stayed.first.track}” — ${p.stayed.first.artist}`, `${p.stayed.days} days · ${p.stayed.artists} artists · ${p.stayed.months} months · last ${p.stayed.last}`] });
  if (p.between) out.push({ h: 'Between two scenes', items: [`${p.between.a} + ${p.between.b}: ${p.between.sessions} sessions, ${p.between.lift.toFixed(1)}× expected`] });
  if (p.forgotten) out.push({ h: 'The almost-forgotten single', items: [`${p.forgotten.artist} — ${Math.round(p.forgotten.minutes)} min on ${p.forgotten.day}, never again. Start with “${p.forgotten.track}”.`] });
  if (p.other98) out.push({ h: `The other ${Math.round(p.other98.share * 100)}%`, items: p.other98.tracks.slice(0, 12).map((t) => `${t.track} — ${t.artist}`) });
  if (p.earworms.length) out.push({ h: 'Earworms', items: p.earworms.map((e) => `${e.track} — ${e.artist} · 3+ plays in a day on ${e.loopDays} days, ${e.bestRun} in a row`) });
  if (p.seasons.length) out.push({ h: 'Four seasons', items: p.seasons.filter((x) => x.artist).map((x) => `${x.name}: ${x.artist}${x.track ? ` · “${x.track}”` : ''} (${fmtHours(x.hours)})`) });
  if (p.streak) out.push({ h: 'The streak', items: [`${p.streak.days} days in a row (${p.streak.from} → ${p.streak.to})`, ...(p.streak.bigDay ? [`Biggest day: ${p.streak.bigDay.day}, ${fmtHours(p.streak.bigDay.hours)}${p.streak.bigDay.artist ? `, mostly ${p.streak.bigDay.artist}` : ''}`] : []), ...(p.streak.longestSession ? [`Longest session: ${Math.round(p.streak.longestSession.minutes)} min, ${p.streak.longestSession.tracks} tracks (${p.streak.longestSession.day})`] : [])] });
  if (p.eras.length) out.push({ h: 'Eras', items: p.eras.map((e) => `${e.name} (${e.start} → ${e.inProgress ? 'now' : e.end}, ${e.weeks} weeks)`) });
  if (p.depth) out.push({ h: 'The deep end', items: [`Average artist ≈ ${fmtListeners(listenersAt(p.depth.avg))} listeners (all-time ≈ ${fmtListeners(listenersAt(p.depth.allTime))})`, ...(p.depth.deepest ? [`Deepest cut: ${p.depth.deepest.artist} — ${fmtListeners(p.depth.deepest.listeners)} listeners, ${p.depth.deepest.plays} plays`] : []), `${pct(p.depth.underground)} of hours on artists under 50k listeners`] });
  if (p.atlas) out.push({ h: `Atlas — ${p.atlas.countries} countries`, items: [...p.atlas.top.map((c) => `${c.name} — ${pct(c.share)}`), ...(p.atlas.newCount ? [`New (${p.atlas.newCount}): ${p.atlas.newCountries.join(', ')}${p.atlas.newCount > p.atlas.newCountries.length ? ', …' : ''}`] : [])] });
  if (p.scenes) out.push({ h: 'Scenes', items: [...p.scenes.top.map((s) => `${s.label} — ${pct(s.share)}`), ...(p.scenes.newScene ? [`New: ${p.scenes.newScene}`] : [])] });
  if (p.attention) out.push({ h: 'Attention', items: [`${pct(p.attention.attended)} heard with you in the room (${fmtInt(p.attention.attendedHours)} h)`, `${fmtInt(p.attention.sessions)} sessions${p.attention.topShape ? ` · signature: ${SHAPE_LABELS[p.attention.topShape]?.label ?? p.attention.topShape}` : ''}`] });
  if (p.sound) out.push({ h: 'Sound', items: [`Average tempo ${Math.round(p.sound.bpm)} BPM`, ...(p.sound.energy != null ? [`Energy ${pct(p.sound.energy)}`] : []), `Minor key ${pct(p.sound.minor)}`, ...(p.sound.fastest ? [`Fastest: ${p.sound.fastest.track} — ${p.sound.fastest.artist} (${p.sound.fastest.bpm})`] : [])] });
  if (p.weather) out.push({ h: 'Weather', items: [...(p.weather.lift >= 1.15 ? [`${p.weather.label} days: ${p.weather.lift.toFixed(1)}× your usual share`] : []), ...(p.weather.rainSong ? [`Rainy-day song: ${p.weather.rainSong.track} — ${p.weather.rainSong.artist}`] : [])] });
  if (p.words) out.push({ h: p.words.distinctive ? 'Words (sung more than usual)' : 'Words', items: [p.words.words.map((w) => w.text).join(' · ')] });
  if (y.keptDiscoveries.length || y.droppedDiscoveries.length) out.push({ h: 'Discoveries', items: [`Stuck: ${y.keptDiscoveries.map((d) => d.artist).join(', ') || '—'}`, `Faded: ${y.droppedDiscoveries.map((d) => d.artist).join(', ') || '—'}`] });
  if (p.awards.length) out.push({ h: 'Superlatives', items: p.awards.map((a) => `${a.title}: ${a.winner!.name} — ${a.winner!.stat}`) });
  if (p.yoy) out.push({ h: `${p.yoy.then.label} → ${p.yoy.now.label}`, items: [`${p.yoy.then.code} ${p.yoy.then.name} → ${p.yoy.now.code} ${p.yoy.now.name}`, `Hours ${fmtInt(p.yoy.then.hours)} → ${fmtInt(p.yoy.now.hours)} · artists ${fmtInt(p.yoy.then.artists)} → ${fmtInt(p.yoy.now.artists)}`, `Headliner ${p.yoy.then.topArtist ?? '—'} → ${p.yoy.now.topArtist ?? '—'}`] });
  if (p.patientZero.length) out.push({ h: 'Patient zero', items: p.patientZero.map((z) => `${z.label}: “${z.track}” — ${z.artist}, ${z.day}`) });
  if (p.comeback) out.push({ h: 'The comeback', items: [`${p.comeback.artist} — back on ${p.comeback.returned} after ${fmtInt(p.comeback.gapDays)} days; ${p.comeback.plays} plays since`] });
  if (p.wild) out.push({ h: 'Heard in the wild', items: [`${fmtInt(p.wild.captures)} captures · ${fmtInt(p.wild.songs)} songs · ${fmtInt(p.wild.neverStreamed)} never streamed`, ...p.wild.kept.map((k) => `${k.track} — ${k.artist}: caught ${k.heard}, ${k.plays} plays since`)] });
  if (p.outlook) out.push({ h: 'Forecast: rising', items: p.outlook.warm.map((f) => `${f.label} (${f.kind}) — ${f.ratio.toFixed(1)}× your recent share`) });
  out.push({ h: `Matrix code ${p.matrix.code} — ${p.matrix.name}`, items: [p.matrix.line, ...(p.matrix.personal ? [`Read against your own ${p.baseline?.years ?? ''} other years`] : []), ...p.matrix.axes.map((a) => `${a.letter} ${a.word}: ${a.receipt}`)] });
  return out.filter((s) => s.items.length);
}

export function pressingHtml(p: Pressing, cards: EmbeddedCard[]): string {
  const story = cards.filter((c) => c.side !== 'S');
  const notes = linerNotes(p).map((s) => `<section><h3>${esc(s.h)}</h3><ul>${s.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></section>`).join('');
  const data = JSON.stringify(story.map((c) => ({ t: c.title, s: c.side, f: c.file, r: c.receipt ?? null }))).replace(/</g, '\\u003c');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>The Pressing · ${esc(p.review.label)}</title>
<meta name="description" content="${esc(`${fmtInt(p.review.hours)} hours, ${p.matrix.code} — ${p.matrix.name}. Made with Deep Cuts.`)}">
<style>
:root{--ink:${C.ink};--surface:${C.surface};--line:${C.line};--cream:${C.cream};--dust:${C.dust};--amber:${C.amber}}
*{box-sizing:border-box}html,body{margin:0;background:var(--ink);color:var(--cream);font:16px/1.5 Georgia,serif}
header{display:flex;gap:12px;align-items:center;justify-content:space-between;max-width:1100px;margin:0 auto;padding:18px 20px;font:13px ui-monospace,monospace;color:var(--dust)}
header b{color:var(--amber);font-weight:400}
nav button{background:none;border:1px solid var(--line);color:var(--dust);border-radius:999px;padding:6px 14px;font:inherit;cursor:pointer}
nav button[aria-pressed=true]{background:var(--amber);color:var(--ink);border-color:var(--amber)}
#story{position:relative;margin:0 auto;height:calc(100vh - 76px);height:calc(100dvh - 76px);aspect-ratio:9/16;max-width:100vw;user-select:none;-webkit-user-select:none}
#story img{width:100%;height:100%;object-fit:contain;border-radius:18px;display:block}
.bars{position:absolute;top:10px;left:14px;right:14px;display:flex;gap:4px;z-index:2}
.bars i{flex:1;height:3px;border-radius:2px;background:rgba(255,255,255,.25);overflow:hidden}.bars i b{display:block;height:100%;width:0;background:var(--cream)}
.tap{position:absolute;top:0;bottom:0;width:35%;z-index:1;cursor:pointer}.tap.l{left:0}.tap.r{right:0;width:65%}
.rc{position:absolute;bottom:14px;left:14px;z-index:3;background:rgba(0,0,0,.45);color:#fff;border:0;border-radius:999px;padding:8px 14px;font:12px ui-monospace,monospace;cursor:pointer}.rcp{position:absolute;inset:0;z-index:4;background:rgba(10,10,14,.95);border-radius:18px;padding:28px;overflow:auto;cursor:pointer}.rcp h4{font:12px ui-monospace,monospace;color:var(--amber);text-transform:uppercase;letter-spacing:.06em;margin:0 0 14px}.rcp li{font-size:24px;list-style:none;margin:6px 0}.rcp ul{padding:0}.rcp p{color:var(--dust)}
.dl{position:absolute;bottom:14px;right:14px;z-index:3;background:rgba(0,0,0,.45);color:#fff;border-radius:999px;padding:8px 14px;font:12px ui-monospace,monospace;text-decoration:none}
#sheet,#notes{max-width:1100px;margin:0 auto;padding:0 20px 60px}
#sheet .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:16px}
#sheet figure{margin:0}#sheet img{width:100%;border-radius:12px;border:1px solid var(--line)}
#sheet figcaption{display:flex;justify-content:space-between;font:12px ui-monospace,monospace;color:var(--dust);margin-top:6px}#sheet a{color:var(--amber)}
#notes{columns:2 320px;column-gap:40px}#notes section{break-inside:avoid;margin-bottom:28px}
#notes h3{font:400 13px ui-monospace,monospace;color:var(--amber);letter-spacing:.06em;text-transform:uppercase;margin:0 0 8px}
#notes ul{margin:0;padding:0;list-style:none}#notes li{padding:4px 0;border-bottom:1px solid var(--line)}
footer{text-align:center;color:var(--dust);font:12px ui-monospace,monospace;padding:30px}
#explore{max-width:1100px;margin:0 auto;padding:0 20px 60px}.ex{margin-bottom:40px}.ex h3{font:400 13px ui-monospace,monospace;color:var(--amber);letter-spacing:.06em;text-transform:uppercase}
.map{width:100%;height:auto}.map path{fill:var(--cream);fill-opacity:.07;stroke:var(--ink);stroke-width:.5}.map path.on{fill:var(--amber)}.map path:hover{stroke:var(--cream);stroke-width:1.2}.map .sea{fill:var(--cream);fill-opacity:.03;stroke:none}
.clock{display:flex;align-items:flex-end;gap:4px;height:220px}.clock i{flex:1;background:var(--amber);border-radius:4px 4px 0 0;opacity:.85}.clock i.late{background:#9b8cff}.clock i:hover{opacity:1;outline:1px solid var(--cream)}
.ticks{display:flex;justify-content:space-between;font:11px ui-monospace,monospace;color:var(--dust);margin-top:6px}
.mix{display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:24px}.mix h4{margin:0 0 6px;font-weight:400}.mix ol{margin:0;padding-left:22px}.mix li{padding:3px 0}.mix a{color:var(--cream)}.mix span{color:var(--dust);font-size:13px}
[hidden]{display:none!important}
</style></head><body>
<header><span>THE PRESSING · <b>${esc(p.review.label)}</b> · ${esc(p.catalogue)}</span>
<nav><button data-v="story" aria-pressed="true">Story</button> <button data-v="sheet" aria-pressed="false">Contact sheet</button> <button data-v="explore" aria-pressed="false">Explore</button> <button data-v="notes" aria-pressed="false">Liner notes</button></nav></header>
<main>
<div id="story" aria-live="polite"><div class="bars">${story.map(() => '<i><b></b></i>').join('')}</div>
<div class="tap l" aria-label="Previous"></div><div class="tap r" aria-label="Next"></div>
<img id="cur" alt=""><a class="dl" id="dl" download>save card ↓</a><button class="rc" id="rc" title="What is this based on? (R)">receipt</button><div class="rcp" id="rcp" hidden></div></div>
<div id="sheet" hidden><div class="grid">${cards.map((c, k) => `<figure><img data-k="${k}" alt="${esc(c.title)}"><figcaption><span>${esc(c.side === 'S' ? 'Sleeve' : c.side === 'R' ? 'Run-out' : c.side)} · ${esc(c.title)}</span><a data-k="${k}" download="${esc(c.file.replace(/\.png$/, '.jpg'))}">save ↓</a></figcaption></figure>`).join('')}</div></div>
<div id="explore" hidden>${explore(p)}</div>
<div id="notes" hidden>${notes}</div>
</main>
<footer>Made with Deep Cuts · computed on your own computer from your own listening · ${new Date().toISOString().slice(0, 10)}</footer>
<script>
(function(){var S=${data};var ALL=[${cards.map((c) => JSON.stringify(c.dataUrl)).join(',')}];var src=${JSON.stringify(cards.map((c, k) => (c.side !== 'S' ? k : -1)).filter((k) => k >= 0))}.map(function(k){return ALL[k]});
[].forEach.call(document.querySelectorAll('#sheet [data-k]'),function(e){var u=ALL[+e.dataset.k];if(e.tagName==='IMG')e.src=u;else e.href=u;});
var i=0,t0=0,dur=6500,paused=false,raf=0,img=document.getElementById('cur'),dl=document.getElementById('dl'),bars=[].slice.call(document.querySelectorAll('.bars b'));
var rcp=document.getElementById('rcp');function esc(x){return String(x).replace(/[&<>]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;'}[c]})}
function receipt(on){if(!on){rcp.hidden=true;paused=false;return}var r=S[i].r;rcp.innerHTML='<h4>The receipt · '+esc(S[i].t)+'</h4>'+(r?'<ul>'+r.numbers.map(function(x){return'<li>'+esc(x)+'</li>'}).join('')+'</ul><p>'+esc(r.rule)+'</p>':'<p>This card is the numbers on its face.</p>');rcp.hidden=false;paused=true}
document.getElementById('rc').onclick=function(e){e.stopPropagation();receipt(rcp.hidden)};rcp.onclick=function(){receipt(false)};
function show(n){receipt(false);i=Math.max(0,Math.min(S.length-1,n));img.src=src[i];img.alt=S[i].t;dl.href=src[i];dl.download=S[i].f.replace(/\.png$/,'.jpg');bars.forEach(function(b,k){b.style.width=k<i?'100%':'0'});t0=performance.now();}
function tick(now){if(!paused&&!document.getElementById('story').hidden){var f=(now-t0)/dur;if(f>=1){if(i<S.length-1)show(i+1);else f=1;}bars[i].style.width=Math.min(100,f*100)+'%';}else t0=now-(parseFloat(bars[i].style.width)||0)/100*dur;raf=requestAnimationFrame(tick);}
document.querySelector('.tap.l').onclick=function(){show(i-1)};document.querySelector('.tap.r').onclick=function(){show(i+1)};
var st=document.getElementById('story');st.addEventListener('pointerdown',function(){paused=true});['pointerup','pointerleave','pointercancel'].forEach(function(e){st.addEventListener(e,function(){paused=false})});
document.addEventListener('keydown',function(e){if(e.key==='ArrowRight'||e.key===' '){e.preventDefault();show(i+1)}if(e.key==='ArrowLeft')show(i-1);if(e.key==='r'||e.key==='R')receipt(rcp.hidden)});
[].forEach.call(document.querySelectorAll('nav button'),function(b){b.onclick=function(){['story','sheet','explore','notes'].forEach(function(v){document.getElementById(v).hidden=v!==b.dataset.v});[].forEach.call(document.querySelectorAll('nav button'),function(x){x.setAttribute('aria-pressed',String(x===b))});if(b.dataset.v==='story')show(i);}});
show(0);raf=requestAnimationFrame(tick);})();
</script></body></html>`;
}
