import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFtcEvent } from './FtcScoutInfo.jsx';
import { FIELDS, frameCanvas, normLabel, parseScore, parseStreamLink, parseTimer, readField, stableOf } from '../lib/stream.js';

/**
 * 📺 Canlı yayından otomatik maç sonucu kaydı – yapay zekâ yok, her şey cihazda.
 * 1) Yayın linki uygulamada açılır, "Yakalamayı başlat" ile bu sekme paylaşılır (yalnızca oynatıcı alanı okunur).
 * 2) Bir kez: kare üzerinde maç adı / kırmızı skor / mavi skor / süre bölgeleri parmakla işaretlenir.
 * 3) Birkaç saniyede bir bu bölgeler OCR ile okunur; süre 0:00 olup skor sabitlenince ya da maç adı
 *    değişince sonuç kendiliğinden kaydedilir (kind:'stream', herkese senkronlanır).
 */
const LS = { link: 'bb2.stream.link', every: 'bb2.stream.every', regions: 'bb2.stream.regions', auto: 'bb2.stream.auto', popped: 'bb2.stream.popped' };
const lsGet = (k, d) => {
  try {
    const v = localStorage.getItem(k);
    return v == null ? d : JSON.parse(v);
  } catch {
    return d;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* dolu */
  }
};
const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia;
const fmtT = (s) => (s == null ? '—' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
const sameLabel = (a, b) => String(a || '').toUpperCase() === String(b || '').toUpperCase();

export function StreamScout({ streamRecs, onPush, flash }) {
  const ftc = useFtcEvent();
  const [link, setLink] = useState(() => lsGet(LS.link, ''));
  const stream = useMemo(() => parseStreamLink(link), [link]);
  const [every, setEvery] = useState(() => lsGet(LS.every, 3));
  const [regions, setRegions] = useState(() => lsGet(LS.regions, {}));
  const [autoSave, setAutoSave] = useState(() => lsGet(LS.auto, true));
  // Yayın ayrı bir sekmede mi açık? (büyük ekranda izlemek için; okuma o sekmeden yapılır)
  const [popped, setPopped] = useState(() => lsGet(LS.popped, false));
  const [capturing, setCapturing] = useState(false);
  const [reading, setReading] = useState(false);
  const [pick, setPick] = useState(null); // işaretlenen alan
  const [snapVer, setSnapVer] = useState(0);
  const [test, setTest] = useState(null);
  const [now, setNow] = useState({ label: null, red: null, blue: null, timer: null });
  const [manual, setManual] = useState({ label: '', red: '', blue: '' });
  const [log, setLog] = useState([]);
  const [ocrState, setOcrState] = useState('');
  const playerRef = useRef(null);
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const cropRef = useRef(null);
  const snapRef = useRef(null); // son kare (canvas)
  const viewRef = useRef(null); // ekrandaki önizleme canvas'ı
  const drag = useRef(null);
  const busy = useRef(false);
  const hist = useRef({ label: [], red: [], blue: [], timer: [] });
  const cur = useRef({ label: null, sawRunning: false, saved: false });
  const cfg = useRef({});
  cfg.current = { ev: ftc.ev, regions, autoSave, streamRecs };

  useEffect(() => lsSet(LS.link, link), [link]);
  useEffect(() => lsSet(LS.every, every), [every]);
  useEffect(() => lsSet(LS.regions, regions), [regions]);
  useEffect(() => lsSet(LS.auto, autoSave), [autoSave]);
  useEffect(() => lsSet(LS.popped, popped), [popped]);
  const popOut = () => {
    if (!stream) return;
    window.open(stream.watch, 'bb-yayin', 'noopener');
    setPopped(true);
    if (capturing) stopCapture();
    flash('Yayın yeni sekmede açıldı – okumak için “Yakalamayı başlat”a basıp o sekmeyi seçin');
  };
  useEffect(() => () => stopCapture(), []);

  const addLog = (t, tone = '') => setLog((l) => [{ t, tone, at: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, ...l].slice(0, 30));
  const ready = regions.red && regions.blue;

  /* ---------- yakalama ---------- */
  async function startCapture() {
    if (!canCapture()) return flash('Bu cihaz ekran yakalamayı desteklemiyor – bilgisayarda Chrome ya da Edge kullanın', 'error');
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia(
        popped
          ? { video: { frameRate: 5, displaySurface: 'browser' }, audio: false, preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'include' }
          : { video: { frameRate: 5 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' },
      );
    } catch {
      return flash('Ekran paylaşımı iptal edildi', 'error');
    }
    const track = media.getVideoTracks()[0];
    trackRef.current = track;
    track.addEventListener('ended', () => stopCapture());
    cropRef.current = null;
    let how = popped ? 'yayın sekmesi' : 'tüm paylaşılan görüntü';
    if (!popped && playerRef.current && window.CropTarget && track.cropTo) {
      try {
        await track.cropTo(await window.CropTarget.fromElement(playerRef.current));
        how = 'yalnızca oynatıcı';
      } catch {
        /* başka sekme paylaşıldı → tüm görüntü */
      }
    }
    const v = videoRef.current;
    v.srcObject = media;
    await v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
    if (!popped && how.startsWith('tüm') && playerRef.current && v.videoWidth) {
      const sameTab = Math.abs(v.videoWidth / v.videoHeight - window.innerWidth / window.innerHeight) < 0.03;
      if (sameTab) {
        cropRef.current = { manual: true, ratio: v.videoWidth / window.innerWidth };
        how = 'oynatıcı alanı (oynatıcı ekranda görünür kalsın)';
      }
    }
    setCapturing(true);
    addLog(`Yakalama başladı – ${how}`);
    snap();
  }
  function stopCapture() {
    trackRef.current?.stop();
    trackRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setCapturing(false);
    setReading(false);
  }
  const crop = () => {
    const c = cropRef.current;
    if (!c?.manual) return c;
    const b = playerRef.current?.getBoundingClientRect();
    if (!b) return null;
    return { x: Math.max(0, b.left * c.ratio), y: Math.max(0, b.top * c.ratio), w: Math.min(b.width, window.innerWidth - b.left) * c.ratio, h: Math.min(b.height, window.innerHeight - Math.max(0, b.top)) * c.ratio };
  };
  function snap() {
    const f = frameCanvas(videoRef.current, crop());
    if (f) {
      snapRef.current = f;
      setSnapVer((x) => x + 1);
    }
    return f;
  }

  /* ---------- bölge işaretleme ---------- */
  useEffect(() => {
    const cv = viewRef.current;
    const f = snapRef.current;
    if (!cv || !f) return;
    cv.width = f.width;
    cv.height = f.height;
    const g = cv.getContext('2d');
    g.drawImage(f, 0, 0);
    const lw = Math.max(2, f.width / 300);
    for (const fd of FIELDS) {
      const r = regions[fd.key];
      if (!r) continue;
      g.strokeStyle = fd.color;
      g.lineWidth = lw;
      g.strokeRect(r.x * f.width, r.y * f.height, r.w * f.width, r.h * f.height);
      g.fillStyle = fd.color;
      g.font = `${Math.max(12, f.width / 60)}px sans-serif`;
      g.fillText(fd.name, r.x * f.width, Math.max(12, r.y * f.height - 4));
    }
    if (drag.current?.r) {
      const r = drag.current.r;
      g.setLineDash([6, 4]);
      g.strokeStyle = '#fff';
      g.strokeRect(r.x * f.width, r.y * f.height, r.w * f.width, r.h * f.height);
      g.setLineDash([]);
    }
  }, [snapVer, regions]);

  const rel = (e) => {
    const b = viewRef.current.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - b.left) / b.width)), y: Math.min(1, Math.max(0, (e.clientY - b.top) / b.height)) };
  };
  const onDown = (e) => {
    if (!pick) return;
    e.preventDefault();
    viewRef.current.setPointerCapture?.(e.pointerId);
    drag.current = { a: rel(e), r: null };
  };
  const onMove = (e) => {
    if (!drag.current) return;
    const a = drag.current.a;
    const b = rel(e);
    drag.current.r = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) };
    setSnapVer((x) => x + 1);
  };
  const onUp = () => {
    const r = drag.current?.r;
    drag.current = null;
    if (r && r.w > 0.005 && r.h > 0.005 && pick) {
      setRegions((p) => ({ ...p, [pick]: r }));
      const next = FIELDS[FIELDS.findIndex((f) => f.key === pick) + 1];
      setPick(next && !regions[next.key] ? next.key : null);
    }
    setSnapVer((x) => x + 1);
  };

  /* ---------- okuma ---------- */
  async function readAll(frame) {
    const out = {};
    for (const fd of FIELDS) {
      const r = cfg.current.regions[fd.key];
      if (!r) continue;
      out[fd.key] = await readField(frame, r, fd.key);
    }
    return out;
  }
  async function runTest() {
    const f = snap();
    if (!f) return;
    setOcrState('Okunuyor… (ilk seferde OCR dosyaları indirilir)');
    try {
      const res = await readAll(f);
      setTest(
        Object.entries(res).map(([k, v]) => ({
          k,
          raw: v.text,
          conf: Math.round(v.conf),
          val: k === 'label' ? normLabel(v.text) : k === 'timer' ? fmtT(parseTimer(v.text)) : parseScore(v.text),
          img: v.image.toDataURL(),
        })),
      );
      setOcrState('');
    } catch (e) {
      setOcrState(`OCR yüklenemedi: ${e.message || e} (ilk kullanımda internet gerekir)`);
    }
  }

  useEffect(() => {
    if (!reading) return undefined;
    const t = setInterval(tick, Math.max(2, every) * 1000);
    tick();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reading, every]);

  async function tick() {
    if (busy.current) return;
    const f = snap();
    if (!f) return;
    busy.current = true;
    try {
      const res = await readAll(f);
      const h = hist.current;
      const push = (k, v) => {
        h[k].push(v);
        if (h[k].length > 6) h[k].shift();
      };
      push('label', res.label ? normLabel(res.label.text) : null);
      push('red', res.red ? parseScore(res.red.text) : null);
      push('blue', res.blue ? parseScore(res.blue.text) : null);
      push('timer', res.timer ? parseTimer(res.timer.text) : null);
      const lastTimer = h.timer[h.timer.length - 1];
      // Süre her saniye değişir: canlı gösterim için son okuma, bitiş için "0:00 sabit"
      const s = { label: stableOf(h.label), red: stableOf(h.red), blue: stableOf(h.blue), timer: lastTimer ?? null, ended: stableOf(h.timer) === 0 };
      const last = (k) => h[k][h[k].length - 1];
      setNow({ ...s, red: last('red') ?? s.red, blue: last('blue') ?? s.blue });
      setOcrState('');
      await onReading(s);
    } catch (e) {
      setOcrState(`OCR hatası: ${e.message || e}`);
    } finally {
      busy.current = false;
    }
  }

  async function onReading(s) {
    const c = cur.current;
    // Maç adı değişti → önceki maç kaydedilmediyse son sabit skorla kaydet
    if (s.label && c.label && !sameLabel(s.label, c.label)) {
      if (!c.saved && c.red != null && c.blue != null && (c.sawRunning || c.red + c.blue > 0) && cfg.current.autoSave) await save(c.label, c.red, c.blue, 'otomatik (maç adı değişti)');
      cur.current = { label: s.label, sawRunning: false, saved: false };
      addLog(`${s.label} algılandı`);
    } else if (s.label && !c.label) {
      c.label = s.label;
      addLog(`${s.label} algılandı`);
    }
    const cc = cur.current;
    if (s.red != null) cc.red = s.red;
    if (s.blue != null) cc.blue = s.blue;
    if (s.timer != null && s.timer > 0) {
      cc.sawRunning = true;
      cc.saved = false;
    }
    if (!cfg.current.regions.timer && (s.red || s.blue)) cc.sawRunning = true;
    // Süre 0:00'a indi ve skorlar sabit → maç bitti
    if (cfg.current.regions.timer && s.ended && (cc.sawRunning || s.red + s.blue > 0) && !cc.saved && s.red != null && s.blue != null) {
      const label = cc.label || nextScheduled();
      if (!label) return addLog('Maç bitti ama maç adı okunamadı – aşağıdan elle kaydedin', 'warn');
      if (cfg.current.autoSave) {
        // skor tablosu son saniyelerde güncellenebilir: iki okuma daha bekle
        cc.endReads = (cc.endReads || 0) + 1;
        if (cc.endReads >= 3) {
          await save(label, s.red, s.blue, 'otomatik (süre bitti)');
          cc.saved = true;
          cc.sawRunning = false;
          cc.endReads = 0;
        }
      }
    }
  }
  const nextScheduled = () => {
    const ev = cfg.current.ev;
    if (!ev) return null;
    const done = new Set((cfg.current.streamRecs || []).map((r) => r.stream?.label));
    return ev.matches.find((m) => !m.played && !done.has(m.label))?.label || null;
  };

  async function save(label, red, blue, how) {
    const ev = cfg.current.ev;
    const L = normLabel(label) || String(label).toUpperCase().trim();
    if (!L) return;
    const sched = ev?.matches?.find((m) => sameLabel(m.label, L));
    const nowIso = new Date().toISOString();
    const id = `st-${ev?.code || 'x'}-${L}`.replace(/[^\w-]/g, '_').slice(0, 64);
    const prev = (cfg.current.streamRecs || []).find((r) => r.id === id);
    await onPush({
      id,
      kind: 'stream',
      createdAt: prev?.createdAt || nowIso,
      updatedAt: nowIso,
      stream: {
        label: L,
        red: Number(red),
        blue: Number(blue),
        redTeams: sched?.red.teams || [],
        blueTeams: sched?.blue.teams || [],
        event: ev?.code || null,
        how,
        at: nowIso,
      },
    });
    addLog(`${L} kaydedildi: K ${red} – M ${blue} (${how})`, 'ok');
  }
  async function remove(r) {
    if (!confirm(`${r.stream.label} yayın sonucu silinsin mi?`)) return;
    await onPush({ id: r.id, deleted: true, updatedAt: new Date().toISOString() });
  }

  const results = useMemo(
    () => (streamRecs || []).filter((r) => r.stream && !r.deleted).sort((a, b) => (b.stream.at || '').localeCompare(a.stream.at || '')),
    [streamRecs],
  );
  const official = (L) => ftc.ev?.matches?.find((m) => sameLabel(m.label, L) && m.played && m.red.score != null);

  return (
    <div className="grid gap-3">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📺 Canlı Yayından Maç Sonucu</h2>
        <p className="text-sm text-muted">
          Yapay zekâ kullanılmaz; yayındaki skor tablosu bu cihazda yazı tanıma (OCR) ile okunur, internet sadece yayın ve ilk kurulum için gerekir. Maç bitince sonuç kendiliğinden kaydedilir ve herkese senkronlanır. Robotların maç içi hareketleri yine gözlemcilerden gelir.
        </p>
        <input className="input" placeholder="YouTube ya da Twitch yayın linki" value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" />
        {link && !stream && <p className="text-sm text-bad">Link tanınmadı (youtube.com/watch?v=…, youtu.be/…, youtube.com/live/… ya da twitch.tv/kanal).</p>}
        {stream && (
          <div className="flex flex-wrap gap-2">
            {popped ? (
              <>
                <p className="min-w-0 flex-1 rounded-xl bg-raised p-2 text-sm">↗ Yayın ayrı bir sekmede açık. Okumak için “Yakalamayı başlat”a basın ve açılan pencerede <b>yayın sekmesini</b> seçin.</p>
                <button type="button" className="btn-ghost min-h-[44px] px-3 text-sm" onClick={() => window.open(stream.watch, 'bb-yayin', 'noopener')}>Sekmeyi tekrar aç</button>
                <button type="button" className="btn-ghost min-h-[44px] px-3 text-sm" onClick={() => (capturing && stopCapture(), setPopped(false))}>⤓ Buraya geri al</button>
              </>
            ) : (
              <button type="button" className="btn-ghost min-h-[44px] px-3 text-sm" onClick={popOut}>↗ Yayını yeni sekmede aç</button>
            )}
          </div>
        )}
        {stream && !popped && (
          <div ref={playerRef} className="relative w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: '16 / 9' }}>
            <iframe title="Canlı yayın" src={stream.embed} className="absolute inset-0 h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          </div>
        )}
        {!canCapture() && <p className="rounded-xl bg-warn/15 p-2 text-sm">Bu cihaz ekran yakalamayı desteklemiyor (telefonlar). Bilgisayarda Chrome ya da Edge ile açın; sonuçlar senkronla herkese gider.</p>}
        {capturing ? (
          <button className="btn-danger min-h-[52px]" onClick={stopCapture}>⏹ Yakalamayı durdur</button>
        ) : (
          <button className="btn-primary min-h-[52px]" onClick={startCapture} disabled={!stream || !canCapture()}>{popped ? '▶ Yakalamayı başlat (yayın sekmesini seçin)' : '▶ Yakalamayı başlat (bu sekmeyi paylaşın)'}</button>
        )}
        <video ref={videoRef} muted playsInline className="hidden" />
      </section>

      {capturing && (
        <section className="card grid gap-3">
          <h2 className="text-lg font-bold">① Skor bölgelerini işaretleyin</h2>
          <p className="text-sm text-muted">Bir alan seçin, sonra karede o yazının etrafına parmağınızla/fareyle kutu çizin. Kutu yazıyı sıkıca sarsın. Bir kez yapılır, bu cihazda hatırlanır.</p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {FIELDS.map((f) => (
              <button
                key={f.key}
                className={`min-h-[44px] rounded-xl border-2 px-2 text-sm font-bold ${pick === f.key ? 'bg-raised' : ''}`}
                style={{ borderColor: f.color }}
                onClick={() => setPick(f.key)}
              >
                {regions[f.key] ? '✓ ' : ''}
                {f.name}
                {f.optional ? ' (isteğe bağlı)' : ''}
              </button>
            ))}
          </div>
          <canvas
            ref={viewRef}
            className={`w-full rounded-xl bg-black ${pick ? 'cursor-crosshair' : ''}`}
            style={{ touchAction: pick ? 'none' : 'auto' }}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
          />
          {pick && <p className="text-sm font-bold text-warn">Şimdi “{FIELDS.find((f) => f.key === pick).name}” etrafına kutu çizin</p>}
          <div className="grid grid-cols-3 gap-2">
            <button className="btn-ghost min-h-[44px] text-sm" onClick={snap}>📸 Kareyi yenile</button>
            <button className="btn-ghost min-h-[44px] text-sm" onClick={runTest} disabled={!ready}>🔍 Test oku</button>
            <button className="btn-ghost min-h-[44px] text-sm" onClick={() => confirm('Tüm bölgeler silinsin mi?') && setRegions({})}>Sıfırla</button>
          </div>
          {test && (
            <div className="grid gap-1 text-sm">
              {test.map((t) => (
                <div key={t.k} className="flex items-center gap-2 rounded-lg bg-raised p-1.5">
                  <img src={t.img} alt="" className="h-8 max-w-[120px] rounded bg-white object-contain" />
                  <span className="font-bold">{FIELDS.find((f) => f.key === t.k).name}:</span>
                  <span>{t.val ?? <span className="text-bad">okunamadı</span>}</span>
                  <span className="ml-auto text-xs text-muted">“{t.raw}” · %{t.conf}</span>
                </div>
              ))}
              <p className="text-xs text-muted">Yanlış okunuyorsa kutuyu yazıya daha sıkı çizin ya da kareyi büyütmek için oynatıcıyı tam genişlikte tutun.</p>
            </div>
          )}
          {ocrState && <p className="text-sm text-warn">{ocrState}</p>}
        </section>
      )}

      {capturing && (
        <section className="card grid gap-3">
          <h2 className="text-lg font-bold">② Otomatik okuma</h2>
          <div className="grid grid-cols-2 gap-2 text-sm">
            <label className="grid gap-1">
              <span className="font-bold">Okuma aralığı</span>
              <select className="input" value={every} onChange={(e) => setEvery(+e.target.value)}>
                {[2, 3, 5, 8].map((s) => (
                  <option key={s} value={s}>{s} sn</option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2 pt-6">
              <input type="checkbox" className="h-5 w-5" checked={autoSave} onChange={(e) => setAutoSave(e.target.checked)} /> Maç bitince otomatik kaydet
            </label>
          </div>
          {!regions.timer && <p className="text-xs text-muted">Süre bölgesi işaretlenmediği için maç sonu, maç adı değişince anlaşılır (ya da elle kaydedin).</p>}
          {reading ? (
            <button className="btn-danger min-h-[52px]" onClick={() => setReading(false)}>⏸ Okumayı durdur</button>
          ) : (
            <button className="btn-primary min-h-[52px]" onClick={() => setReading(true)} disabled={!ready}>▶ Okumayı başlat</button>
          )}
          <div className="grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-raised p-2"><div className="text-[11px] text-muted">Maç</div><div className="text-xl font-black">{now.label || '—'}</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-[11px] text-muted">Kırmızı</div><div className="text-xl font-black text-red-alliance">{now.red ?? '—'}</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-[11px] text-muted">Mavi</div><div className="text-xl font-black text-blue-alliance">{now.blue ?? '—'}</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-[11px] text-muted">Süre</div><div className="text-xl font-black">{fmtT(now.timer)}</div></div>
          </div>
          <div className="grid grid-cols-[1fr_70px_70px_auto] gap-2">
            <input className="input" placeholder={now.label || nextScheduled() || 'Maç (Q12)'} value={manual.label} onChange={(e) => setManual({ ...manual, label: e.target.value })} />
            <input className="input" inputMode="numeric" placeholder={now.red ?? 'K'} value={manual.red} onChange={(e) => setManual({ ...manual, red: e.target.value })} />
            <input className="input" inputMode="numeric" placeholder={now.blue ?? 'M'} value={manual.blue} onChange={(e) => setManual({ ...manual, blue: e.target.value })} />
            <button
              className="btn-ghost px-3 text-sm"
              onClick={async () => {
                const L = manual.label || now.label || nextScheduled();
                const r = manual.red !== '' ? manual.red : now.red;
                const b = manual.blue !== '' ? manual.blue : now.blue;
                if (!L || r == null || b == null || isNaN(Number(r)) || isNaN(Number(b))) return flash('Maç adı ve iki skor gerekli', 'error');
                await save(L, r, b, 'elle');
                cur.current.saved = true;
                setManual({ label: '', red: '', blue: '' });
              }}
            >
              ✓ Kaydet
            </button>
          </div>
          {log.length > 0 && (
            <ul className="grid max-h-40 gap-0.5 overflow-auto text-xs">
              {log.map((l, i) => (
                <li key={i} className={l.tone === 'bad' ? 'text-bad' : l.tone === 'ok' ? 'text-ok' : l.tone === 'warn' ? 'text-warn' : 'text-muted'}>
                  {l.at} · {l.t}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <section className="card grid gap-2">
        <h2 className="text-lg font-bold">📋 Yayından okunan sonuçlar {results.length ? `(${results.length})` : ''}</h2>
        {!results.length && <p className="text-sm text-muted">Henüz yok.</p>}
        {results.map((r) => {
          const s = r.stream;
          const off = official(s.label);
          const match = off && off.red.score === s.red && off.blue.score === s.blue;
          return (
            <div key={r.id} className="flex flex-wrap items-baseline gap-x-2 rounded-lg bg-raised p-2 text-sm">
              <b>{s.label}</b>
              <span>
                <span className="font-bold text-red-alliance">{s.red}</span> – <span className="font-bold text-blue-alliance">{s.blue}</span>
              </span>
              {(s.redTeams.length > 0 || s.blueTeams.length > 0) && <span className="text-muted">#{s.redTeams.join('+')} vs #{s.blueTeams.join('+')}</span>}
              {off && (match ? <span className="text-ok">✓ resmi sonuçla aynı</span> : <span className="text-warn">⚠ resmi: {off.red.score}–{off.blue.score}</span>)}
              <span className="ml-auto text-[11px] text-muted">{s.how} · {new Date(s.at).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}</span>
              <button className="text-xs text-bad" onClick={() => remove(r)} aria-label={`${s.label} sil`}>Sil</button>
            </div>
          );
        })}
        <p className="text-[11px] text-muted">Bu sonuçlar takım profillerindeki “Resmi Maç Kaydı”nda, FTCScout’a henüz gelmemiş maçlar için “📺 yayından” olarak görünür.</p>
      </section>
    </div>
  );
}
