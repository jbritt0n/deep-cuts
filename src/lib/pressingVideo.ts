/**
 * The Pressing as a video (1080×1920, 30 fps) for Reels/TikTok/Stories. Each card holds with a slow push-in, then
 * cross-fades into the next, with story progress bars on top. Recorded in the WebView with MediaRecorder: MP4
 * (H.264) where the engine supports it (WebView2/Chromium on Windows does), otherwise WebM. Runs in real time.
 */
export type VideoResult = { blob: Blob; ext: 'mp4' | 'webm' };

export function videoMime(): { mime: string; ext: 'mp4' | 'webm' } | null {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const [mime, ext] of [['video/mp4;codecs=avc1.640028', 'mp4'], ['video/mp4', 'mp4'], ['video/webm;codecs=vp9', 'webm'], ['video/webm', 'webm']] as const) if (MediaRecorder.isTypeSupported(mime)) return { mime, ext };
  return null;
}

export async function recordStory(urls: string[], onProgress: (f: number) => void, hold = 3.2, fade = 0.5): Promise<VideoResult> {
  const fmt = videoMime(); if (!fmt) throw new Error('This system can’t record video.');
  const imgs = await Promise.all(urls.map(async (u) => { const i = new Image(); i.src = u; await i.decode(); return i; }));
  const W = 1080, H = 1920, cv = document.createElement('canvas'); cv.width = W; cv.height = H; const g = cv.getContext('2d')!;
  const stream = cv.captureStream(30);
  const rec = new MediaRecorder(stream, { mimeType: fmt.mime, videoBitsPerSecond: 8_000_000 });
  const chunks: Blob[] = []; rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
  const done = new Promise<void>((r) => { rec.onstop = () => r(); });
  const per = hold + fade, total = imgs.length * per + 0.6;
  const drawCard = (img: HTMLImageElement, t: number, a: number) => { const z = 1 + 0.04 * t; g.globalAlpha = a; g.drawImage(img, (W - W * z) / 2, (H - H * z) / 2, W * z, H * z); g.globalAlpha = 1; };
  rec.start(250);
  await new Promise<void>((resolve) => {
    const t0 = performance.now();
    const frame = () => {
      const s = (performance.now() - t0) / 1000; const k = Math.min(imgs.length - 1, Math.floor(s / per)); const local = s - k * per;
      g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
      drawCard(imgs[k], local / per, 1);
      if (local > hold && k < imgs.length - 1) drawCard(imgs[k + 1], 0, (local - hold) / fade);
      // progress bars
      const bw = (W - 60 - (imgs.length - 1) * 6) / imgs.length;
      imgs.forEach((_, i) => { const x = 30 + i * (bw + 6); g.fillStyle = 'rgba(255,255,255,0.28)'; g.fillRect(x, 24, bw, 6); g.fillStyle = '#fff'; g.fillRect(x, 24, bw * (i < k ? 1 : i === k ? Math.min(1, local / per) : 0), 6); });
      onProgress(Math.min(1, s / total));
      if (s < total) requestAnimationFrame(frame); else resolve();
    };
    requestAnimationFrame(frame);
  });
  rec.stop(); await done; stream.getTracks().forEach((t) => t.stop());
  return { blob: new Blob(chunks, { type: fmt.mime.split(';')[0] }), ext: fmt.ext };
}
