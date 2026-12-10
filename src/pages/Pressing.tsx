import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { periodCustom, periodForMonth, periodForWeek, periodForYear, periodLastDays, type Period } from '@/lib/insightQueries';
import { pressing } from '@/lib/pressingQueries';
import { buildCards, buildSquares, cardFileName, customSleeve, ensureFonts, loadArt, renderCard, sleeveClaims, type CardSpec, type SleeveChoice } from '@/lib/pressingCards';
import { pressingHtml, type EmbeddedCard } from '@/lib/pressingHtml';
import { duet, duetCard, friendCardFrom, parseFriendCard, parseSwap, swapCard, swapFile, type FriendCard, type SwapFile, type SwapPick } from '@/lib/pressingFriend';
import { matchSwap } from '@/lib/pressingSwap';
import { recordStory, videoMime } from '@/lib/pressingVideo';
import { useAsync, useFilter } from '@/lib/hooks';
import { fmtInt } from '@/lib/format';
import { ErrorBox, Loading } from '@/components/Card';
import { MakePlaylistButton } from '@/components/PlaylistMaker';
import { inTauri, invoke } from '@/lib/bridge';

type Rendered = { spec: CardSpec; url: string; file: string };
type Layout = { order: string[]; hidden: string[]; shown?: string[] };
const DUR = 6500;
const LS = { layout: 'pressing.layout', cutoffs: 'pressing.cutoffs', who: 'pressing.who', friend: 'pressing.friend', sleeve: 'pressing.sleeve', swap: 'pressing.swap' };
const ls = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* storage off */ } } };
const dataToB64 = (url: string) => url.split(',')[1];
const blobToB64 = (b: Blob) => new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result).split(',')[1]); fr.readAsDataURL(b); });
const slug = (s: string) => s.replace(/[^a-z0-9]+/gi, '-').toLowerCase();

/** Save a file: native dialog in the app, a download in the browser build. */
async function saveFile(name: string, data: { b64?: string; text?: string; blob?: Blob }, ext: string): Promise<string | null> {
  if (!inTauri) { const a = document.createElement('a'); a.href = data.blob ? URL.createObjectURL(data.blob) : data.text != null ? URL.createObjectURL(new Blob([data.text])) : `data:application/octet-stream;base64,${data.b64}`; a.download = name; a.click(); return name; }
  const { save } = await import('@tauri-apps/plugin-dialog');
  const path = await save({ defaultPath: name, filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
  if (!path) return null;
  if (data.text != null) await invoke('save_text_file', { path, contents: data.text });
  else await invoke('save_binary_file', { path, base64: data.b64 ?? await blobToB64(data.blob!) });
  return path;
}

/** The Pressing — Year in Review v2: a story of cards drawn from the record, shareable as PNGs, video and one HTML file. */
export function PressingPage() {
  const { filter } = useFilter();
  const [params, setParams] = useSearchParams();
  const period: Period = useMemo(() => {
    const y = params.get('year'), m = params.get('month'), d = params.get('days'), f = params.get('from'), t = params.get('to'), w = params.get('week');
    if (w) return periodForWeek(w); if (y) return periodForYear(Number(y)); if (m) return periodForMonth(m); if (f && t) return periodCustom(f, t);
    return periodLastDays(d ? Number(d) : 365);
  }, [params]);
  const [cutoffs, setCutoffs] = useState<'personal' | 'fixed'>(() => (ls.get(LS.cutoffs) === 'fixed' ? 'fixed' : 'personal'));
  const { data: p, error } = useAsync(() => pressing(period, { cutoffs }), [period, filter, cutoffs]);
  const [cards, setCards] = useState<Rendered[] | null>(null);
  const [layout, setLayout] = useState<Layout | null>(() => { try { return JSON.parse(ls.get(LS.layout) ?? 'null'); } catch { return null; } });
  const [friend, setFriend] = useState<FriendCard | null>(() => { try { const t = ls.get(LS.friend); return t ? parseFriendCard(t) : null; } catch { return null; } });
  const [duetR, setDuetR] = useState<Rendered | null>(null);
  const [who, setWho] = useState(() => ls.get(LS.who) ?? '');
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [picker, setPicker] = useState(false);
  const [flip, setFlip] = useState(false);
  const [aftPick, setAftPick] = useState(0);
  const [sleeveCh, setSleeveCh] = useState<SleeveChoice | null>(() => { try { return JSON.parse(ls.get(LS.sleeve) ?? 'null'); } catch { return null; } });
  const [mySleeve, setMySleeve] = useState<Rendered | null>(null);
  const [picks, setPicks] = useState<SwapPick[]>([]);
  const [swapIn, setSwapIn] = useState<SwapFile | null>(() => { try { const t = ls.get(LS.swap); return t ? parseSwap(t) : null; } catch { return null; } });
  const [swapR, setSwapR] = useState<Rendered | null>(null);
  const swapInput = useRef<HTMLInputElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const fileIn = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!p) return; let alive = true; setCards(null); setI(0);
    (async () => {
      await ensureFonts(); const art = await loadArt(p);
      const out = buildCards(p, { afternoon: aftPick }).map((spec, k) => { const c = renderCard(spec, art); return { spec, url: c.toDataURL('image/png'), file: cardFileName(p, spec, k) }; });
      if (alive) setCards(out);
    })();
    return () => { alive = false; };
  }, [p, aftPick]);

  // songs you can pin to your sleeve or send in a swap
  const candidates = useMemo(() => {
    if (!p) return [];
    const seen = new Set<string>(); const out: { trackId: string; track: string; artist: string }[] = [];
    for (const t of [...(p.playlists.earworms ?? []), ...p.review.topTracks, ...(p.playlists.other98 ?? []), ...(p.playlists.deepest ?? [])]) if (!seen.has(t.trackId)) { seen.add(t.trackId); out.push({ trackId: t.trackId, track: t.track, artist: t.artist }); }
    return out.slice(0, 60);
  }, [p]);
  useEffect(() => { if (candidates.length && !picks.length) { const o = p?.playlists.other98 ?? []; const base = (o.length >= 3 ? o : candidates).slice(0, 3); setPicks(base.map((t) => ({ trackId: t.trackId, track: t.track, artist: t.artist, note: '' }))); } }, [candidates, picks.length, p]);
  useEffect(() => {
    if (!p || !sleeveCh) { setMySleeve(null); return; }
    void ensureFonts().then(() => { const spec = customSleeve(p, sleeveCh, candidates); setMySleeve({ spec, url: renderCard(spec, new Map()).toDataURL('image/png'), file: `deep-cuts-pressing-${slug(p.review.label)}-my-sleeve.png` }); });
  }, [p, sleeveCh, candidates]);
  useEffect(() => {
    if (!swapIn) { setSwapR(null); return; }
    let alive = true;
    void matchSwap(swapIn).then((m) => { if (!alive) return; const spec = swapCard(swapIn, m); setSwapR({ spec, url: renderCard(spec, new Map()).toDataURL('image/png'), file: `deep-cuts-swap-from-${slug(swapIn.who)}.png` }); setSwapMatches(m); });
    return () => { alive = false; };
  }, [swapIn]);
  const [swapMatches, setSwapMatches] = useState<Awaited<ReturnType<typeof matchSwap>>>([]);

  // the duet card, whenever a friend's code is loaded
  useEffect(() => {
    if (!p || !friend) { setDuetR(null); return; }
    const me = friendCardFrom(p, who); const spec = duetCard(me, friend, duet(me, friend));
    setDuetR({ spec, url: renderCard(spec, new Map()).toDataURL('image/png'), file: `deep-cuts-pressing-duet-${slug(friend.who)}.png` });
  }, [p, friend, who]);

  // story order: your saved layout; cards it doesn't know keep their built position; optional cards start hidden
  const all = useMemo(() => {
    const base = (cards ?? []).filter((c) => c.spec.side !== 'S');
    const extra = [duetR, swapR].filter(Boolean) as Rendered[];
    if (extra.length) { const at = base.findIndex((c) => c.spec.id === 'matrix'); base.splice(at >= 0 ? at + 1 : base.length, 0, ...extra); }
    return base;
  }, [cards, duetR, swapR]);
  const ordered = useMemo(() => {
    if (!layout) return all;
    const pos = new Map(layout.order.map((id, k) => [id, k]));
    return [...all].sort((a, b) => (pos.get(a.spec.id) ?? 1e3 + all.indexOf(a)) - (pos.get(b.spec.id) ?? 1e3 + all.indexOf(b)));
  }, [all, layout]);
  const isHidden = useCallback((c: Rendered) => (c.spec.optional ? !(layout?.shown ?? []).includes(c.spec.id) : (layout?.hidden ?? []).includes(c.spec.id)), [layout]);
  const story = ordered.filter((c) => !isHidden(c));
  const sleeve = mySleeve ?? cards?.find((c) => c.spec.side === 'S');
  const go = useCallback((n: number) => setI(Math.max(0, Math.min(story.length - 1, n))), [story.length]);
  const saveLayout = (l: Layout) => { setLayout(l); ls.set(LS.layout, JSON.stringify(l)); };
  const move = (id: string, d: -1 | 1) => { const ids = ordered.map((c) => c.spec.id); const k = ids.indexOf(id); const j = k + d; if (j < 0 || j >= ids.length) return; [ids[k], ids[j]] = [ids[j], ids[k]]; saveLayout({ order: ids, hidden: layout?.hidden ?? [], shown: layout?.shown ?? [] }); };
  const toggle = (c: Rendered) => {
    const key = c.spec.optional ? 'shown' : 'hidden'; const set = new Set(layout?.[key] ?? []);
    if (set.has(c.spec.id)) set.delete(c.spec.id); else set.add(c.spec.id);
    saveLayout({ order: ordered.map((x) => x.spec.id), hidden: layout?.hidden ?? [], shown: layout?.shown ?? [], [key]: [...set] });
  };

  useEffect(() => { if (i >= story.length && story.length) setI(story.length - 1); }, [i, story.length]);
  useEffect(() => {
    if (!story.length || paused || picker || flip) return; let raf = 0; const t0 = performance.now();
    const tick = (now: number) => { const f = (now - t0) / DUR; if (bar.current) bar.current.style.width = `${Math.min(1, f) * 100}%`; if (f >= 1) { if (i < story.length - 1) setI(i + 1); return; } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [i, paused, picker, flip, story.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement)?.tagName)) return; if (e.key === 'ArrowRight') { setFlip(false); go(i + 1); } if (e.key === 'ArrowLeft') { setFlip(false); go(i - 1); } if (e.key === 'r') setFlip((v) => !v); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [go, i]);

  const run = async (label: string, fn: () => Promise<string | null | void>) => { setBusy(label); setNote(null); try { const r = await fn(); if (r) setNote(r); } catch (e) { setNote(String((e as Error)?.message ?? e)); } finally { setBusy(null); } };
  const savePng = (c: Rendered) => run('png', async () => { const path = await saveFile(c.file, { b64: dataToB64(c.url) }, 'png'); return path ? `Saved ${path}` : null; });
  const saveMany = (list: { file: string; url: string }[], what: string) => run('all', async () => {
    if (!inTauri) { for (const c of list) { const a = document.createElement('a'); a.href = c.url; a.download = c.file; a.click(); await new Promise((r) => setTimeout(r, 250)); } return `${list.length} ${what} downloaded.`; }
    const { open } = await import('@tauri-apps/plugin-dialog');
    const dir = await open({ directory: true, title: `Save ${what} into…` }); if (typeof dir !== 'string') return null;
    const sep = dir.includes('\\') ? '\\' : '/';
    for (const c of list) await invoke('save_binary_file', { path: `${dir}${sep}${c.file}`, base64: dataToB64(c.url) });
    return `Saved ${list.length} ${what} to ${dir}`;
  });
  const saveSquares = async () => {
    if (!p) return; await ensureFonts();
    const list = buildSquares(p).map((spec, k) => ({ file: `deep-cuts-pressing-${slug(p.review.label)}-square-${String(k + 1).padStart(2, '0')}-${spec.id.slice(3)}.png`, url: renderCard(spec, new Map()).toDataURL('image/png') }));
    await saveMany(list, 'square cards');
  };
  const saveHtml = () => run('html', async () => {
    if (!p) return null;
    const list = [...story, ...(sleeve ? [sleeve] : [])];
    const embedded: EmbeddedCard[] = await Promise.all(list.map(async (c) => {
      const img = new Image(); img.src = c.url; await img.decode();
      const cv = document.createElement('canvas'); cv.width = c.spec.w; cv.height = c.spec.h; cv.getContext('2d')!.drawImage(img, 0, 0);
      return { id: c.spec.id, title: c.spec.title, side: c.spec.side, file: c.file, dataUrl: cv.toDataURL('image/jpeg', 0.8), w: c.spec.w, h: c.spec.h, receipt: c.spec.receipt };
    }));
    const path = await saveFile(`deep-cuts-the-pressing-${slug(p.review.label)}.html`, { text: pressingHtml(p, embedded) }, 'html');
    return path ? `Saved ${path} — opens offline in any browser, on any phone.` : null;
  });
  const saveVideo = () => run('video', async () => {
    if (!p) return null;
    const res = await recordStory(story.map((c) => c.url), (f) => setBusy(`video ${Math.round(f * 100)}%`));
    const path = await saveFile(`deep-cuts-the-pressing-${slug(p.review.label)}.${res.ext}`, { blob: res.blob }, res.ext);
    return path ? `Saved ${path}${res.ext === 'webm' ? ' (WebM — this system can’t record MP4)' : ''}` : null;
  });
  const exportCode = () => run('code', async () => {
    if (!p) return null; ls.set(LS.who, who);
    const path = await saveFile(`${slug(who || 'my')}-deep-cuts-code-${slug(p.review.label)}.json`, { text: JSON.stringify(friendCardFrom(p, who), null, 1) }, 'json');
    return path ? `Saved ${path} — send it to a friend with Deep Cuts; they import it here.` : null;
  });
  const importCode = async (f: File | undefined) => {
    if (!f) return;
    try { const t = await f.text(); const fc = parseFriendCard(t); setFriend(fc); ls.set(LS.friend, t); setNote(`Loaded ${fc.who}’s code (${fc.code}). Your duet card is right after your matrix code.`); } catch (e) { setNote(String((e as Error).message)); }
  };

  const exportSwap = () => run('swap', async () => {
    if (!p) return null; ls.set(LS.who, who);
    const path = await saveFile(`${slug(who || 'my')}-three-records.json`, { text: JSON.stringify(swapFile(who, p.review.label, picks), null, 1) }, 'json');
    return path ? `Saved ${path} — your friend imports it under “Three-record swap”.` : null;
  });
  const importSwap = async (f: File | undefined) => {
    if (!f) return;
    try { const t = await f.text(); const sw = parseSwap(t); setSwapIn(sw); ls.set(LS.swap, t); setNote(`Loaded three records from ${sw.who} — checked against your whole archive. Their card follows your matrix code.`); } catch (e) { setNote(String((e as Error).message)); }
  };
  const setSleeve = (c: SleeveChoice | null) => { setSleeveCh(c); ls.set(LS.sleeve, JSON.stringify(c)); };

  if (error) return <ErrorBox message={error} />;
  const pill = (active: boolean) => `num rounded-full px-3 py-1.5 text-xs ${active ? 'bg-amber text-ink' : 'border border-line text-dust hover:text-cream'}`;
  const btn = 'rounded-full border border-line px-4 py-2 text-sm text-dust hover:text-cream disabled:opacity-40';
  const selYear = params.get('year') ? Number(params.get('year')) : null, selMonth = params.get('month');
  const months = Array.from({ length: 12 }, (_, k) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - k); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; });
  const backQs = params.toString();
  const cur = story[i];
  const curPl = cur?.spec.playlist && p ? p.playlists[cur.spec.playlist] : null;
  const vm = videoMime();

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/review${backQs ? `?${backQs}` : ''}`} className="mr-2 text-sm text-dust hover:text-cream">← In Review</Link>
        <button onClick={() => setParams({})} className={pill(!params.toString())}>Last 12 months</button>
        {(p?.review.yearsAvailable ?? []).map((yy) => <button key={yy} onClick={() => setParams({ year: String(yy) })} className={pill(selYear === yy)}>{yy}</button>)}
        <select value={selMonth ?? ''} onChange={(e) => (e.target.value ? setParams({ month: e.target.value }) : setParams({}))} className={`${pill(!!selMonth)} bg-ink`} aria-label="Monthly pressing">
          <option value="">Monthly…</option>
          {months.map((m) => <option key={m} value={m}>{new Date(m + '-15').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</option>)}
        </select>
        <span className="ml-auto flex items-center gap-1 text-xs text-dust" title="vs my years: each letter is read against your own other full years. Fixed: the same cutoffs for everyone.">
          Cutoffs
          {(['personal', 'fixed'] as const).map((m) => <button key={m} onClick={() => { setCutoffs(m); ls.set(LS.cutoffs, m); }} className={pill(cutoffs === m)}>{m === 'personal' ? 'vs my years' : 'fixed'}</button>)}
        </span>
      </div>

      {!p || !cards ? <div className="mt-10"><Loading /><p className="mt-2 text-center text-xs text-dust">Pressing the record…</p></div> : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,420px)_1fr]">
          <div>
            <div className="relative mx-auto aspect-[9/16] w-full max-w-[420px] select-none overflow-hidden rounded-2xl border border-line shadow-glow"
                 onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}>
              <img src={cur?.url} alt={cur?.spec.title} className="h-full w-full object-cover" draggable={false} />
              <div className="absolute inset-x-3 top-2 flex gap-1">
                {story.map((c, k) => <span key={c.spec.id} className="h-[3px] flex-1 overflow-hidden rounded" style={{ background: 'rgba(255,255,255,0.28)' }}><span ref={k === i ? bar : undefined} className="block h-full bg-cream" style={{ width: k < i ? '100%' : '0%' }} /></span>)}
              </div>
              <button aria-label="Previous card" onClick={() => go(i - 1)} className="absolute inset-y-0 left-0 w-1/3" />
              <button aria-label="Next card" onClick={() => go(i + 1)} className="absolute inset-y-0 right-0 w-2/3" />
              {paused && !flip && <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink/70 px-2 py-0.5 text-[10px] text-dust">paused</span>}
              {flip && cur && (
                <div className="absolute inset-0 z-10 overflow-auto p-6 text-left" style={{ background: "rgba(12,11,16,0.97)" }} onClick={() => setFlip(false)}>
                  <p className="num text-[11px] uppercase tracking-wider text-amber">The receipt · {cur.spec.title}</p>
                  {cur.spec.receipt ? <>
                    <ul className="mt-4 space-y-2">{cur.spec.receipt.numbers.map((x) => <li key={x} className="font-display text-2xl text-cream">{x}</li>)}</ul>
                    <p className="mt-5 text-sm leading-relaxed text-dust">{cur.spec.receipt.rule}</p>
                  </> : <p className="mt-4 text-sm text-dust">This card is the numbers on its face — nothing hidden behind it.</p>}
                  <p className="mt-6 text-[11px] text-dust/70">tap to flip back · R</p>
                </div>)}
            </div>
            <div className="mx-auto mt-3 flex max-w-[420px] flex-wrap items-center justify-center gap-2">
              {cur && <button onClick={() => savePng(cur)} className="rounded-full bg-amber px-4 py-2 text-sm font-medium text-ink">Save this card</button>}
              {cur && <button onClick={() => setFlip((v) => !v)} className={btn} title="Show what this card is based on (R)">{flip ? 'Card' : 'Receipt'}</button>}
              {cur?.spec.id === 'afternoon' && p.afternoons.length > 1 && (
                <select value={aftPick} onChange={(e) => setAftPick(Number(e.target.value))} className="rounded-full border border-line bg-ink px-3 py-2 text-sm text-dust" aria-label="Which afternoon">
                  {p.afternoons.map((a, k) => <option key={k} value={k}>{new Date(a.day + 'T12:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} {a.start} · {a.tracks.length} songs</option>)}
                </select>)}
              {curPl && curPl.length > 0 && <MakePlaylistButton name={`${cur!.spec.title} · The Pressing ${p.review.label}`} tracks={curPl} kind="insight" description={`From The Pressing (${p.review.label}) — the “${cur!.spec.title}” card. Made with Deep Cuts.`} note={`pressing-card:${cur!.spec.id}:${p.review.period.from}`} label="Playlist from this card" />}
            </div>
          </div>

          <div>
            <p className="text-sm text-dust">The Pressing · {p.review.label} · <span className="num">{p.catalogue}</span></p>
            <h1 className="mt-1 font-display text-5xl leading-tight">{p.matrix.name}</h1>
            <p className="mt-2 max-w-xl text-dust">{p.matrix.line}</p>
            <p className="mt-1 text-xs text-dust/70">{p.matrix.personal ? `Each letter is read against your own ${p.baseline?.years} other full years.` : cutoffs === 'personal' ? 'Fixed cutoffs — reading you against your own years needs at least two other full years of listening.' : 'Fixed cutoffs, the same for everyone.'}</p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {p.matrix.axes.map((a) => <li key={a.id} className="rounded-xl border border-line bg-ink/40 p-3"><p className="text-xs text-dust"><span className="num mr-2 text-lg text-amber">{a.letter}</span>{a.word} <span className="text-dust/60">(not {a.other})</span></p><p className="num mt-1 text-[11px] text-dust">{a.receipt}</p></li>)}
            </ul>

            <div className="mt-5 flex flex-wrap items-center gap-2">
              {sleeve && <button onClick={() => savePng(sleeve)} className={btn}>Save sleeve (feed size)</button>}
              <button disabled={!!busy} onClick={() => saveMany([...story, ...(sleeve ? [sleeve] : [])], 'cards')} className={btn}>Save all {story.length + (sleeve ? 1 : 0)} cards</button>
              <button disabled={!!busy} onClick={() => void saveSquares()} className={btn}>Square cards (1080²)</button>
              <button disabled={!!busy || !vm} onClick={saveVideo} className={btn} title={vm ? `Records a ${Math.round(story.length * 3.7)}-second ${vm.ext.toUpperCase()} in real time` : 'Video recording isn’t available here'}>{busy?.startsWith('video') ? `Recording… ${busy.slice(6)}` : 'Make video'}</button>
              <button disabled={!!busy} onClick={saveHtml} className={btn}>Export as HTML</button>
              <MakePlaylistButton name={`The Pressing · ${p.review.label}`} tracks={p.review.topTracks} kind="insight" description={`${fmtInt(p.review.hours)} hours · ${p.matrix.code} ${p.matrix.name}. Pressed with Deep Cuts.`} note={`pressing:${p.review.period.from}:${p.review.period.to}`} poolRange={[p.review.period.from, p.review.period.to]} />
              <button onClick={() => setPicker((v) => !v)} className={btn}>{picker ? 'Done arranging' : 'Arrange cards'}</button>
            </div>
            {note && <p className="mt-2 text-xs text-moss">{note}</p>}

            {picker && (
              <div className="mt-4 rounded-2xl border border-line bg-ink/40 p-3">
                <p className="mb-2 text-xs text-dust">Pick and order the cards your story, video and exports use. The roast stays off unless you tick it.</p>
                <ol className="grid gap-1 sm:grid-cols-2">
                  {ordered.map((c) => (
                    <li key={c.spec.id} className={`flex items-center gap-2 rounded-lg px-2 py-1 text-sm ${isHidden(c) ? 'text-dust/50' : 'text-cream'}`}>
                      <input type="checkbox" checked={!isHidden(c)} onChange={() => toggle(c)} aria-label={`Show ${c.spec.title}`} />
                      <img src={c.url} alt="" className="h-8 w-[18px] rounded-sm object-cover" />
                      <span className="flex-1 truncate">{c.spec.title}</span>
                      <button onClick={() => move(c.spec.id, -1)} className="px-1 text-dust hover:text-cream" aria-label={`Move ${c.spec.title} up`}>↑</button>
                      <button onClick={() => move(c.spec.id, 1)} className="px-1 text-dust hover:text-cream" aria-label={`Move ${c.spec.title} down`}>↓</button>
                    </li>))}
                </ol>
                <button onClick={() => { setLayout(null); ls.set(LS.layout, 'null'); }} className="mt-2 text-xs text-dust hover:text-cream">Reset to default</button>
              </div>
            )}

            <div className="mt-5 rounded-2xl border border-line p-4">
              <p className="text-sm text-cream">Compare codes with a friend</p>
              <p className="mt-1 text-xs text-dust">Your code file holds only your code, its four numbers, your top 100 artists by hours, countries and scenes — no plays, no history.</p>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <input value={who} onChange={(e) => setWho(e.target.value)} onBlur={() => ls.set(LS.who, who)} placeholder="Your name on the card" className="rounded-full border border-line bg-transparent px-3 py-1.5 text-sm text-cream placeholder:text-dust/60" maxLength={40} />
                <button onClick={exportCode} className={btn}>Export my code</button>
                <button onClick={() => fileIn.current?.click()} className={btn}>Import a friend’s code</button>
                {friend && <button onClick={() => { setFriend(null); ls.set(LS.friend, ''); }} className="text-xs text-dust hover:text-cream">Remove {friend.who}</button>}
                <input ref={fileIn} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { void importCode(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-line p-4">
              <p className="text-sm text-cream">Cut your own sleeve</p>
              <p className="mt-1 text-xs text-dust">Pick the one sentence that was your year, a song, and a note in your own words. It replaces the default sleeve everywhere.</p>
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_auto]">
                <div className="grid gap-2">
                  <select value={sleeveCh?.claim ?? ''} onChange={(e) => setSleeve(e.target.value ? { claim: e.target.value, trackId: sleeveCh?.trackId ?? candidates[0]?.trackId ?? null, note: sleeveCh?.note ?? '' } : null)} className="rounded-lg border border-line bg-ink px-3 py-2 text-sm text-cream" aria-label="Claim">
                    <option value="">Default sleeve</option>
                    {sleeveClaims(p).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                  {sleeveCh && <>
                    <select value={sleeveCh.trackId ?? ''} onChange={(e) => setSleeve({ ...sleeveCh, trackId: e.target.value || null })} className="rounded-lg border border-line bg-ink px-3 py-2 text-sm text-cream" aria-label="Song">
                      <option value="">No song</option>
                      {candidates.map((t) => <option key={t.trackId} value={t.trackId}>{t.track} — {t.artist}</option>)}
                    </select>
                    <textarea value={sleeveCh.note} maxLength={140} onChange={(e) => setSleeve({ ...sleeveCh, note: e.target.value })} placeholder="A line in your own words, e.g. “I kept coming back to this bassline.”" className="h-16 rounded-lg border border-line bg-transparent px-3 py-2 text-sm text-cream placeholder:text-dust/60" />
                  </>}
                </div>
                {mySleeve && <button onClick={() => savePng(mySleeve)} title="Save my sleeve" className="w-28 overflow-hidden rounded-lg border border-amber"><img src={mySleeve.url} alt="My sleeve preview" className="block w-full" /></button>}
              </div>
            </div>

            <div className="mt-5 rounded-2xl border border-line p-4">
              <p className="text-sm text-cream">Three-record swap</p>
              <p className="mt-1 text-xs text-dust">Send three songs with a “play this if…” line. Their Deep Cuts checks each one against their whole archive — no accounts, no libraries exchanged.</p>
              <div className="mt-3 grid gap-2">
                {picks.map((pk, k) => (
                  <div key={k} className="grid gap-2 sm:grid-cols-[1fr_1fr]">
                    <select value={pk.trackId ?? ''} onChange={(e) => { const t = candidates.find((x) => x.trackId === e.target.value); if (t) setPicks(picks.map((x, j) => (j === k ? { ...x, trackId: t.trackId, track: t.track, artist: t.artist } : x))); }} className="rounded-lg border border-line bg-ink px-3 py-2 text-sm text-cream" aria-label={`Pick ${k + 1}`}>
                      {candidates.map((t) => <option key={t.trackId} value={t.trackId}>{t.track} — {t.artist}</option>)}
                    </select>
                    <input value={pk.note} maxLength={140} onChange={(e) => setPicks(picks.map((x, j) => (j === k ? { ...x, note: e.target.value } : x)))} placeholder="Play this if…" className="rounded-lg border border-line bg-transparent px-3 py-2 text-sm text-cream placeholder:text-dust/60" />
                  </div>))}
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button onClick={exportSwap} className={btn}>Export my three</button>
                <button onClick={() => swapInput.current?.click()} className={btn}>Import a friend’s three</button>
                {swapIn && <button onClick={() => { setSwapIn(null); ls.set(LS.swap, ''); }} className="text-xs text-dust hover:text-cream">Remove {swapIn.who}’s</button>}
                {swapMatches.filter((m) => m.trackId).length > 0 && <MakePlaylistButton name={`Three from ${swapIn?.who}`} tracks={swapMatches.filter((m) => m.trackId).map((m) => ({ trackId: m.trackId!, track: m.track, artistId: null, artist: m.artist, plays: 0, hours: 0, skipRate: 0 }))} kind="insight" description={`A three-record swap from ${swapIn?.who}. Made with Deep Cuts.`} label="Playlist of their three" />}
                <input ref={swapInput} type="file" accept=".json,application/json" className="hidden" onChange={(e) => { void importSwap(e.target.files?.[0]); e.target.value = ''; }} />
              </div>
            </div>

            <p className="mt-6 text-xs text-dust">Side A is what you played. Side B is what only your record knows. Cards appear only when the data behind them exists. Drawn in your current skin.</p>
            <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-8">
              {[...story, ...(sleeve ? [sleeve] : [])].map((c) => { const k = story.indexOf(c); return (
                <button key={c.spec.id} onClick={() => (k >= 0 ? setI(k) : savePng(c))} title={c.spec.title}
                        className={`overflow-hidden rounded-lg border ${k === i ? 'border-amber' : 'border-line opacity-70 hover:opacity-100'}`}>
                  <img src={c.url} alt="" className="block w-full" />
                </button>); })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
