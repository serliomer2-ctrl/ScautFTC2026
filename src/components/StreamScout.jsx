import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useFtcEvent } from './FtcScoutInfo.jsx';
import { AI_MODELS, aiCall, aiToRecords, approvedCopy, costOf, grabFrame, parseStreamLink, pickEven, thumb, thumbDiff } from '../lib/streamAi.js';

/**
 * 📺 Canlı yayından otomatik maç kaydı (yapay zekâ).
 * Yayın linki uygulamada açılır; "Okumayı başlat" ile bu sekmenin görüntüsü (yalnızca oynatıcı kısmı) alınır.
 * Birkaç saniyede bir kare Claude'a gönderilir: skor bandı okunur, maç bitince maç boyunca toplanan
 * karelerle robot bazlı tahmini kayıt çıkarılır. Tahminler onaylanana kadar istatistiğe karışmaz.
 */
const LS = { link: 'bb2.stream.link', model: 'bb2.stream.model', every: 'bb2.stream.every', done: 'bb2.stream.done', cost: 'bb2.stream.cost' };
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
const usd = (v) => `$${v < 0.1 ? v.toFixed(3) : v.toFixed(2)}`;
const canCapture = () => !!navigator.mediaDevices?.getDisplayMedia;
const normLabel = (s) => String(s || '').toUpperCase().replace(/\s+/g, '').replace(/^QUAL(IFICATION)?|^QM/, 'Q');

export function StreamScout({ aiRecords, records, onPush, flash }) {
  const ftc = useFtcEvent();
  const [link, setLink] = useState(() => lsGet(LS.link, ''));
  const stream = useMemo(() => parseStreamLink(link), [link]);
  const [model, setModel] = useState(() => lsGet(LS.model, 'opus'));
  const [every, setEvery] = useState(() => lsGet(LS.every, 8));
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState('');
  const [log, setLog] = useState([]);
  const [cost, setCost] = useState(() => lsGet(LS.cost, { day: '', usd: 0, calls: 0 }));
  const [cropInfo, setCropInfo] = useState('');
  const playerRef = useRef(null);
  const videoRef = useRef(null);
  const trackRef = useRef(null);
  const cropRef = useRef(null);
  const busy = useRef(false);
  const st = useRef({ cur: null, lastThumb: null, skipped: 0 });
  const cfg = useRef({});
  cfg.current = { model, ev: ftc.ev };

  useEffect(() => lsSet(LS.link, link), [link]);
  useEffect(() => lsSet(LS.model, model), [model]);
  useEffect(() => lsSet(LS.every, every), [every]);
  useEffect(() => () => stop(), []); // sayfadan çıkınca yakalamayı kapat

  const addLog = (t, tone = '') => setLog((l) => [{ t, tone, at: new Date().toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }) }, ...l].slice(0, 30));
  const spend = (usage, m) => {
    const c = costOf(m, usage);
    setCost((p) => {
      const day = new Date().toISOString().slice(0, 10);
      const n = p.day === day ? { day, usd: p.usd + c, calls: p.calls + 1 } : { day, usd: c, calls: 1 };
      lsSet(LS.cost, n);
      return n;
    });
  };
  const doneSet = () => new Set(lsGet(LS.done, []));
  const markDone = (key) => lsSet(LS.done, [...doneSet(), key].slice(-300));

  async function start() {
    if (!canCapture()) return flash('Bu cihaz ekran yakalamayı desteklemiyor – bilgisayarda Chrome ya da Edge kullanın', 'error');
    let media;
    try {
      media = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' });
    } catch {
      return flash('Ekran paylaşımı iptal edildi', 'error');
    }
    const track = media.getVideoTracks()[0];
    trackRef.current = track;
    track.addEventListener('ended', () => stop());
    cropRef.current = null;
    let how = 'tüm paylaşılan görüntü';
    // Bu sekme paylaşıldıysa yalnızca oynatıcıyı kırp (Chrome Region Capture); olmazsa elle hesapla
    if (playerRef.current && window.CropTarget && track.cropTo) {
      try {
        await track.cropTo(await window.CropTarget.fromElement(playerRef.current));
        how = 'yalnızca oynatıcı (bölge yakalama)';
      } catch {
        /* başka sekme/pencere paylaşıldı → tüm görüntü */
      }
    }
    const v = videoRef.current;
    v.srcObject = media;
    await v.play().catch(() => {});
    await new Promise((r) => setTimeout(r, 600));
    if (how.startsWith('tüm') && playerRef.current && v.videoWidth) {
      const ratio = v.videoWidth / window.innerWidth;
      const sameTab = Math.abs(v.videoWidth / v.videoHeight - window.innerWidth / window.innerHeight) < 0.03;
      if (sameTab) {
        cropRef.current = { manual: true, ratio };
        how = 'oynatıcı alanı (oynatıcı ekranda görünür kalsın)';
      }
    }
    setCropInfo(how);
    st.current = { cur: null, lastThumb: null, skipped: 0 };
    setRunning(true);
    addLog(`Okuma başladı – ${how}`);
  }

  /** Elle kırpmada oynatıcının o anki ekran konumu (sayfa kaydırılsa da doğru alan) */
  const crop = () => {
    const c = cropRef.current;
    if (!c?.manual) return c;
    const b = playerRef.current?.getBoundingClientRect();
    if (!b) return null;
    return { x: Math.max(0, b.left * c.ratio), y: Math.max(0, b.top * c.ratio), w: Math.min(b.width, window.innerWidth - b.left) * c.ratio, h: Math.min(b.height, window.innerHeight - Math.max(0, b.top)) * c.ratio };
  };

  function stop() {
    trackRef.current?.stop();
    trackRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setRunning(false);
  }

  // Ana döngü
  useEffect(() => {
    if (!running) return undefined;
    const t = setInterval(tick, Math.max(5, every) * 1000);
    tick();
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, every]);

  async function tick(force = false) {
    const v = videoRef.current;
    if (busy.current || !v?.videoWidth) return;
    const s = st.current;
    const cr = crop();
    const th = thumb(v, cr);
    const still = thumbDiff(th, s.lastThumb) < 2.5;
    // Maç dışında görüntü değişmiyorsa (bekleme ekranı) her seferinde sormayalım
    if (!force && still && !s.cur?.live && s.skipped < 6) {
      s.skipped++;
      return;
    }
    s.skipped = 0;
    s.lastThumb = th;
    const img = grabFrame(v, cr, 640, 0.6);
    if (!img) return;
    busy.current = true;
    const m = cfg.current.model;
    try {
      setStatus('Kare okunuyor…');
      const { result: r, usage } = await aiCall('score', m, [img]);
      spend(usage, m);
      await onScore(r, img);
      setStatus(r.screen === 'match_live' ? `${r.match_label || '?'} · ${r.phase} · ${r.timer || ''} · K ${r.red.score ?? '?'} – M ${r.blue.score ?? '?'}` : r.screen === 'match_results' ? `${r.match_label || '?'} sonuç ekranı` : 'Maç oynanmıyor');
    } catch (e) {
      if (e.usage) spend(e.usage, m);
      setStatus(`Hata: ${e.message}`);
      addLog(e.message, 'bad');
      if ([400, 402, 403, 413, 429, 501].includes(e.status) || /anahtar/i.test(e.message)) {
        stop();
        addLog('Okuma durduruldu – sorunu giderip yeniden başlatın', 'warn');
      }
    } finally {
      busy.current = false;
    }
  }

  async function onScore(r, img) {
    const s = st.current;
    const label = normLabel(r.match_label);
    const now = Date.now();
    if (r.screen === 'match_live') {
      if (label && s.cur?.label !== label) {
        if (s.cur?.live) await finalize(s.cur, null); // sonuç ekranı kaçırıldıysa elimizdekiyle bitir
        s.cur = { label, start: now, frames: [], live: true, red: r.red, blue: r.blue };
        addLog(`${label} başladı`);
      }
      if (!s.cur) return;
      s.cur.red = r.red.score != null || r.red.teams.length ? r.red : s.cur.red;
      s.cur.blue = r.blue.score != null || r.blue.teams.length ? r.blue : s.cur.blue;
      const last = s.cur.frames[s.cur.frames.length - 1];
      if (!last || now - last.t > 9000) {
        s.cur.frames.push({ t: now, img, phase: r.phase, timer: r.timer });
        if (s.cur.frames.length > 24) s.cur.frames = s.cur.frames.filter((_, i) => i % 2 === 0);
      }
    } else if (r.screen === 'match_results') {
      const lab = label || s.cur?.label;
      if (!lab) return;
      const cur = s.cur?.label === lab ? s.cur : { label: lab, frames: [], red: r.red, blue: r.blue };
      if (r.red.score != null) cur.red = r.red;
      if (r.blue.score != null) cur.blue = r.blue;
      await finalize(cur, img);
      s.cur = null;
    }
  }

  async function finalize(cur, resultImg) {
    const ev = cfg.current.ev;
    const key = `${ev?.code || '-'}:${cur.label}`;
    if (doneSet().has(key)) return;
    markDone(key);
    const sched = ev?.matches?.find((m) => normLabel(m.label) === cur.label);
    const red = sched?.red.teams.length ? sched.red.teams : (cur.red?.teams || []).map(String);
    const blue = sched?.blue.teams.length ? sched.blue.teams : (cur.blue?.teams || []).map(String);
    const redScore = cur.red?.score ?? null;
    const blueScore = cur.blue?.score ?? null;
    addLog(`${cur.label} bitti: K ${redScore ?? '?'} – M ${blueScore ?? '?'}`, 'ok');
    if (!red.length && !blue.length) return addLog(`${cur.label}: takım numaraları bulunamadı (FTCScout programını yükleyin)`, 'bad');
    const frames = pickEven(cur.frames, resultImg ? 9 : 10);
    if (frames.length < 3) return addLog(`${cur.label}: yeterli kare yok (maçın ortasında başlatıldı) – robot tahmini yapılmadı`, 'warn');
    const images = [...frames.map((f) => f.img), ...(resultImg ? [resultImg] : [])];
    const times = frames.map((f) => f.timer || f.phase || '');
    const m = cfg.current.model;
    try {
      setStatus(`${cur.label} robot analizi…`);
      const { result, usage, model: used } = await aiCall('match', m, images, { label: cur.label, red, blue, redScore, blueScore, times });
      spend(usage, m);
      const recs = aiToRecords(result, { label: cur.label, red, blue, redScore, blueScore, model: used, roomId: '' });
      for (const rec of recs) await onPush(rec);
      addLog(`${cur.label}: ${recs.length} robot için tahmini kayıt hazır – aşağıda onaylayın`, 'ok');
    } catch (e) {
      if (e.usage) spend(e.usage, m);
      addLog(`${cur.label} analiz edilemedi: ${e.message}`, 'bad');
    }
  }

  // ---- inceleme ----
  const pending = useMemo(() => aiRecords.filter((r) => r.ai?.status === 'pending' && !r.deleted), [aiRecords]);
  const groups = useMemo(() => {
    const g = new Map();
    for (const r of pending) {
      const k = r.ai.label;
      if (!g.has(k)) g.set(k, []);
      g.get(k).push(r);
    }
    return [...g.entries()].sort((a, b) => (b[1][0].ai.at || '').localeCompare(a[1][0].ai.at || ''));
  }, [pending]);
  const human = (r) => records.find((x) => String(x.match.teamNumber) === String(r.match.teamNumber) && String(x.match.matchNumber) === String(r.match.matchNumber));

  async function approve(list) {
    let n = 0;
    let skip = 0;
    for (const r of list) {
      const now = new Date().toISOString();
      if (human(r)) skip++;
      else {
        await onPush(approvedCopy(r));
        n++;
      }
      await onPush({ ...r, ai: { ...r.ai, status: human(r) ? 'skipped' : 'approved' }, updatedAt: now });
    }
    flash(`${n} kayıt eklendi${skip ? ` · ${skip} tanesi zaten gözlemciler tarafından girilmiş (onlarınki kaldı)` : ''}`);
  }
  async function discard(list) {
    for (const r of list) await onPush({ ...r, ai: { ...r.ai, status: 'rejected' }, updatedAt: new Date().toISOString() });
  }

  const ENDL = { done: 'Flower ✓', failed: 'Flower ✗', not_attempted: 'Flower yok' };
  const CONF = { high: '🟢 yüksek', medium: '🟡 orta', low: '🔴 düşük' };
  return (
    <div className="grid gap-3">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📺 Canlı Yayından Otomatik Kayıt</h2>
        <p className="text-sm text-muted">
          Yayın linkini yapıştırın, oynatıcı burada açılır. “Okumayı başlat” deyip tarayıcının sorduğu pencerede <b>bu sekmeyi</b> paylaşın. Birkaç saniyede bir kare yapay zekâya (Claude) gönderilir: skor okunur, maç bitince robot başına tahmini kayıt çıkar. Tahminler siz onaylayana kadar istatistiğe karışmaz.
        </p>
        <input className="input" placeholder="YouTube ya da Twitch yayın linki" value={link} onChange={(e) => setLink(e.target.value)} inputMode="url" />
        {link && !stream && <p className="text-sm text-bad">Link tanınmadı (youtube.com/watch?v=…, youtu.be/…, youtube.com/live/… ya da twitch.tv/kanal).</p>}
        {stream && (
          <div ref={playerRef} className="relative w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: '16 / 9' }}>
            <iframe title="Canlı yayın" src={stream.embed} className="absolute inset-0 h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
          </div>
        )}
        <div className="grid grid-cols-2 gap-2 text-sm">
          <label className="grid gap-1">
            <span className="font-bold">Model</span>
            <select className="input" value={model} onChange={(e) => setModel(e.target.value)} disabled={running}>
              {AI_MODELS.map((m) => (
                <option key={m.key} value={m.key}>{m.label}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1">
            <span className="font-bold">Okuma aralığı</span>
            <select className="input" value={every} onChange={(e) => setEvery(+e.target.value)}>
              {[5, 8, 12, 20].map((s) => (
                <option key={s} value={s}>{s} sn</option>
              ))}
            </select>
          </label>
        </div>
        {!canCapture() && <p className="rounded-xl bg-warn/15 p-2 text-sm">Bu cihaz ekran yakalamayı desteklemiyor (telefonlar). Bilgisayarda Chrome ya da Edge ile açın; kayıtlar senkronla herkese gider.</p>}
        <div className="grid grid-cols-2 gap-2">
          {running ? (
            <button className="btn-danger min-h-[52px]" onClick={stop}>⏹ Durdur</button>
          ) : (
            <button className="btn-primary min-h-[52px]" onClick={start} disabled={!stream || !canCapture()}>▶ Okumayı başlat</button>
          )}
          <button className="btn-ghost min-h-[52px]" onClick={() => tick(true)} disabled={!running}>🔍 Şimdi oku</button>
        </div>
        <video ref={videoRef} muted playsInline className="hidden" />
        <div className="rounded-xl bg-raised p-2 text-sm">
          <div><b>Durum:</b> {running ? status || 'Bekleniyor…' : 'Kapalı'}{running && cropInfo ? ` · ${cropInfo}` : ''}</div>
          <div className="text-xs text-muted">
            Bugün: {cost.day === new Date().toISOString().slice(0, 10) ? `${cost.calls} istek · yaklaşık ${usd(cost.usd)}` : '0 istek'} · Program: {ftc.ev ? `${ftc.ev.code} (takımlar buradan)` : 'yüklü değil – takımlar yayından okunur'}
          </div>
        </div>
        {log.length > 0 && (
          <ul className="grid max-h-48 gap-0.5 overflow-auto text-xs">
            {log.map((l, i) => (
              <li key={i} className={l.tone === 'bad' ? 'text-bad' : l.tone === 'ok' ? 'text-ok' : l.tone === 'warn' ? 'text-warn' : 'text-muted'}>
                {l.at} · {l.t}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">🤖 Onay bekleyen tahminler {pending.length ? `(${pending.length})` : ''}</h2>
        {!groups.length && <p className="text-sm text-muted">Henüz yok. Maç bitince burada görünür.</p>}
        {groups.map(([label, list]) => {
          const a = list[0].ai;
          return (
            <div key={label} className="grid gap-2 rounded-xl border-2 border-line p-2">
              <div className="flex flex-wrap items-baseline gap-2">
                <b className="text-lg">{label}</b>
                <span className="text-sm">K {a.redScore ?? '?'} – M {a.blueScore ?? '?'}</span>
                <span className="ml-auto text-[11px] text-muted">{a.model}</span>
              </div>
              {a.summary && <p className="text-sm text-muted">{a.summary}</p>}
              {list
                .sort((x, y) => (x.match.alliance || '').localeCompare(y.match.alliance || ''))
                .map((r) => (
                  <div key={r.id} className={`rounded-lg border-l-4 bg-raised p-2 text-sm ${r.match.alliance === 'red' ? 'border-red-500' : 'border-blue-500'}`}>
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <b>#{r.match.teamNumber}</b>
                      <span>Oto {r.auto.hasAuto ? `${r.auto.tipCount}${r.auto.success ? ` (${{ success: 'başarılı', partial: 'kısmen', fail: 'başarısız' }[r.auto.success]})` : ''}` : r.auto.hasAuto === false ? 'yok' : '?'}</span>
                      <span>· TeleOp {r.teleop.tipCount}</span>
                      <span>· {ENDL[r.endgame.flowerResult] || 'Flower ?'}</span>
                      {r.tags?.includes('Savunma') && <span>· savunma</span>}
                      <span className="ml-auto text-xs">{CONF[r.ai.confidence] || ''}</span>
                    </div>
                    {r.match.notes && <div className="text-xs text-muted">{r.match.notes}</div>}
                    {human(r) && <div className="text-xs text-warn">Gözlemci kaydı zaten var – onaylansa da onunki kalır</div>}
                    <div className="mt-1 flex gap-2">
                      <button className="btn-ghost min-h-[36px] px-3 text-xs" onClick={() => approve([r])}>✓ Ekle</button>
                      <button className="btn-ghost min-h-[36px] px-3 text-xs" onClick={() => discard([r])}>✕ At</button>
                    </div>
                  </div>
                ))}
              <div className="grid grid-cols-2 gap-2">
                <button className="btn-primary min-h-[44px]" onClick={() => approve(list)}>✓ Hepsini ekle</button>
                <button className="btn-ghost min-h-[44px]" onClick={() => discard(list)}>✕ Hepsini at</button>
              </div>
            </div>
          );
        })}
        <p className="text-[11px] text-muted">Yapay zekâ seyrek karelerden tahmin yapar; özellikle kim kaç parça attı kısmı yanılabilir. Eklenen kayıtlar “🤖 Yapay zekâ” etiketi ve “Yapay zekâ (yayın)” gözlemci adıyla görünür; istediğiniz zaman düzenleyebilir ya da silebilirsiniz.</p>
      </section>
    </div>
  );
}
