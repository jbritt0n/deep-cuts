import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { periodCustom, periodForMonth, periodForWeek, periodForYear, periodLastDays, type Period } from '@/lib/insightQueries';
import { pressing } from '@/lib/pressingQueries';
import { buildCards, cardFileName, ensureFonts, loadArt, renderCard, type CardSpec } from '@/lib/pressingCards';
import { pressingHtml, type EmbeddedCard } from '@/lib/pressingHtml';
import { useAsync, useFilter } from '@/lib/hooks';
import { fmtInt } from '@/lib/format';
import { ErrorBox, Loading } from '@/components/Card';
import { MakePlaylistButton } from '@/components/PlaylistMaker';
import { inTauri, invoke } from '@/lib/bridge';

type Rendered = { spec: CardSpec; url: string; file: string };
const DUR = 6500;

/** The Pressing — Year in Review v2: a story of cards drawn from the record, shareable as PNGs and one HTML file. */
export function PressingPage() {
  const { filter } = useFilter();
  const [params, setParams] = useSearchParams();
  const period: Period = useMemo(() => {
    const y = params.get('year'), m = params.get('month'), d = params.get('days'), f = params.get('from'), t = params.get('to'), w = params.get('week');
    if (w) return periodForWeek(w); if (y) return periodForYear(Number(y)); if (m) return periodForMonth(m); if (f && t) return periodCustom(f, t);
    return periodLastDays(d ? Number(d) : 365);
  }, [params]);
  const { data: p, error } = useAsync(() => pressing(period), [period, filter]);
  const [cards, setCards] = useState<Rendered[] | null>(null);
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bar = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    if (!p) return; let alive = true; setCards(null); setI(0);
    (async () => {
      await ensureFonts(); const art = await loadArt(p);
      const out = buildCards(p).map((spec, k) => { const c = renderCard(spec, art); return { spec, url: c.toDataURL('image/png'), file: cardFileName(p, spec, k) }; });
      if (alive) setCards(out);
    })();
    return () => { alive = false; };
  }, [p]);

  const story = cards?.filter((c) => c.spec.side !== 'S') ?? [];
  const sleeve = cards?.find((c) => c.spec.side === 'S');
  const go = useCallback((n: number) => setI((cur) => Math.max(0, Math.min(story.length - 1, typeof n === 'number' ? n : cur))), [story.length]);

  // autoplay with a progress bar; holding the card pauses it
  useEffect(() => {
    if (!story.length || paused) return; let raf = 0; const t0 = performance.now();
    const tick = (now: number) => { const f = (now - t0) / DUR; if (bar.current) bar.current.style.width = `${Math.min(1, f) * 100}%`; if (f >= 1) { if (i < story.length - 1) setI(i + 1); return; } raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [i, paused, story.length]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if ((e.target as HTMLElement)?.tagName === 'INPUT') return; if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  }, [go, i]);

  const savePng = async (c: Rendered) => {
    if (!inTauri) { const a = document.createElement('a'); a.href = c.url; a.download = c.file; a.click(); return; }
    const { save } = await import('@tauri-apps/plugin-dialog');
    const path = await save({ defaultPath: c.file, filters: [{ name: 'PNG', extensions: ['png'] }] });
    if (path) { await invoke('save_binary_file', { path, base64: c.url.split(',')[1] }); setNote(`Saved ${path}`); }
  };
  const saveAll = async () => {
    if (!cards) return; setBusy(true);
    try {
      if (!inTauri) { for (const c of cards) { const a = document.createElement('a'); a.href = c.url; a.download = c.file; a.click(); await new Promise((r) => setTimeout(r, 250)); } setNote(`${cards.length} cards downloaded.`); return; }
      const { open } = await import('@tauri-apps/plugin-dialog');
      const dir = await open({ directory: true, title: 'Save every card into…' });
      if (typeof dir !== 'string') return;
      const sep = dir.includes('\\') ? '\\' : '/';
      for (const c of cards) await invoke('save_binary_file', { path: `${dir}${sep}${c.file}`, base64: c.url.split(',')[1] });
      setNote(`Saved ${cards.length} cards to ${dir}`);
    } catch (e) { setNote(String((e as Error)?.message ?? e)); } finally { setBusy(false); }
  };
  const saveHtml = async () => {
    if (!p || !cards) return; setBusy(true);
    try {
      // JPEG, each card embedded once, keeps the file small enough to message; full-quality PNGs come from Save all
      const embedded: EmbeddedCard[] = await Promise.all(cards.map(async (c) => {
        const img = new Image(); img.src = c.url; await img.decode();
        const cv = document.createElement('canvas'); cv.width = c.spec.w; cv.height = c.spec.h; cv.getContext('2d')!.drawImage(img, 0, 0);
        return { id: c.spec.id, title: c.spec.title, side: c.spec.side, file: c.file, dataUrl: cv.toDataURL('image/jpeg', 0.8), w: c.spec.w, h: c.spec.h };
      }));
      const html = pressingHtml(p, embedded), name = `deep-cuts-the-pressing-${p.review.label.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.html`;
      if (!inTauri) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([html], { type: 'text/html' })); a.download = name; a.click(); return; }
      const { save } = await import('@tauri-apps/plugin-dialog');
      const path = await save({ defaultPath: name, filters: [{ name: 'HTML', extensions: ['html'] }] });
      if (path) { await invoke('save_text_file', { path, contents: html }); setNote(`Saved ${path} — opens offline in any browser, on any phone.`); }
    } finally { setBusy(false); }
  };

  if (error) return <ErrorBox message={error} />;
  const pill = (active: boolean) => `num rounded-full px-3 py-1.5 text-xs ${active ? 'bg-amber text-ink' : 'border border-line text-dust hover:text-cream'}`;
  const selYear = params.get('year') ? Number(params.get('year')) : null;
  const backQs = params.toString();

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={`/review${backQs ? `?${backQs}` : ''}`} className="mr-2 text-sm text-dust hover:text-cream">← In Review</Link>
        <button onClick={() => setParams({})} className={pill(!selYear && !params.toString())}>Last 12 months</button>
        {(p?.review.yearsAvailable ?? []).map((yy) => <button key={yy} onClick={() => setParams({ year: String(yy) })} className={pill(selYear === yy)}>{yy}</button>)}
      </div>

      {!p || !cards ? <div className="mt-10"><Loading /><p className="mt-2 text-center text-xs text-dust">Pressing the record…</p></div> : (
        <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,420px)_1fr]">
          {/* the player */}
          <div className="relative mx-auto aspect-[9/16] w-full max-w-[420px] select-none overflow-hidden rounded-2xl border border-line shadow-glow"
               onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}>
            <img src={story[i]?.url} alt={story[i]?.spec.title} className="h-full w-full object-cover" draggable={false} />
            <div className="absolute inset-x-3 top-2 flex gap-1">
              {story.map((c, k) => <span key={c.spec.id} className="h-[3px] flex-1 overflow-hidden rounded" style={{ background: 'rgba(255,255,255,0.28)' }}><span ref={k === i ? bar : undefined} className="block h-full bg-cream" style={{ width: k < i ? '100%' : '0%' }} /></span>)}
            </div>
            <button aria-label="Previous card" onClick={() => go(i - 1)} className="absolute inset-y-0 left-0 w-1/3" />
            <button aria-label="Next card" onClick={() => go(i + 1)} className="absolute inset-y-0 right-0 w-2/3" />
            {paused && <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-ink/70 px-2 py-0.5 text-[10px] text-dust">paused</span>}
          </div>

          {/* the sleeve: actions, receipts, contact sheet */}
          <div>
            <p className="text-sm text-dust">The Pressing · {p.review.label} · <span className="num">{p.catalogue}</span></p>
            <h1 className="mt-1 font-display text-5xl leading-tight">{p.matrix.name}</h1>
            <p className="mt-2 max-w-xl text-dust">{p.matrix.line}</p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {p.matrix.axes.map((a) => <li key={a.id} className="rounded-xl border border-line bg-ink/40 p-3"><p className="text-xs text-dust"><span className="num mr-2 text-lg text-amber">{a.letter}</span>{a.word} <span className="text-dust/60">(not {a.other})</span></p><p className="num mt-1 text-[11px] text-dust">{a.receipt}</p></li>)}
            </ul>
            <div className="mt-5 flex flex-wrap items-center gap-2">
              <button onClick={() => story[i] && savePng(story[i])} className="rounded-full bg-amber px-4 py-2 text-sm font-medium text-ink">Save this card</button>
              {sleeve && <button onClick={() => savePng(sleeve)} className="rounded-full border border-line px-4 py-2 text-sm text-dust hover:text-cream">Save sleeve (feed size)</button>}
              <button disabled={busy} onClick={saveAll} className="rounded-full border border-line px-4 py-2 text-sm text-dust hover:text-cream disabled:opacity-40">Save all {cards.length} cards</button>
              <button disabled={busy} onClick={saveHtml} className="rounded-full border border-line px-4 py-2 text-sm text-dust hover:text-cream disabled:opacity-40">Export as HTML</button>
              <MakePlaylistButton name={`The Pressing · ${p.review.label}`} tracks={p.review.topTracks} kind="insight" description={`${fmtInt(p.review.hours)} hours · ${p.matrix.code} ${p.matrix.name}. Pressed with Deep Cuts.`} note={`pressing:${p.review.period.from}:${p.review.period.to}`} poolRange={[p.review.period.from, p.review.period.to]} />
            </div>
            {note && <p className="mt-2 text-xs text-moss">{note}</p>}
            <p className="mt-6 text-xs text-dust">Side A is what you played. Side B is what only your record knows. Cards appear only when the data behind them exists — enrich more and the record gets longer. Drawn in your current skin.</p>
            <div className="mt-3 grid grid-cols-4 gap-2 sm:grid-cols-6 xl:grid-cols-8">
              {cards.map((c) => { const k = story.indexOf(c); return (
                <button key={c.spec.id} onClick={() => (k >= 0 ? setI(k) : savePng(c))} title={`${c.spec.side === 'S' ? 'Sleeve' : c.spec.side === 'R' ? 'Run-out' : c.spec.side} · ${c.spec.title}`}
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
