import React, { useEffect, useMemo, useRef, useState } from 'react';
import { lastEventPref, loadEvent } from '../lib/ftcscout.js';
import { normLabel } from '../lib/stream.js';
import { useFtcEvent } from './FtcScoutInfo.jsx';

/**
 * 📡 FTCScout canlı: yayın okumanın yanında ikinci kaynak. FTCScout API'sinden etkinliği belirli aralıklarla
 * yeniler; sıradaki maçı, yeni gelen resmi sonuçları ve puan dökümünü gösterir, yayından okunan skorları
 * resmi sonuçla karşılaştırır ve yanlış okunanları tek dokunuşla düzeltir.
 */
const LS = { on: 'bb2.ftclive.on', every: 'bb2.ftclive.every' };
const lsGet = (k, d) => {
  try {
    const v = JSON.parse(localStorage.getItem(k));
    return v ?? d;
  } catch {
    return d;
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* depolama yok */ }
};
const same = (a, b) => normLabel(a) === normLabel(b) || String(a).toUpperCase() === String(b).toUpperCase();
const hhmm = (iso) => {
  try {
    return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};
const defaultSeason = () => {
  const d = new Date();
  return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1; // sezon Eylül'de başlar
};

function Side({ s, color, win, myTeam }) {
  return (
    <div className={`grid gap-0.5 rounded-xl p-2 ${color === 'red' ? 'bg-red-alliance/15' : 'bg-blue-alliance/15'} ${win ? 'ring-2 ring-ok' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="truncate text-xs">
          {s.teams.map((t) => (
            <span key={t} className={t === String(myTeam) ? 'font-black underline' : ''}>#{t} </span>
          ))}
        </span>
        <b className={`text-2xl tabular-nums ${color === 'red' ? 'text-red-alliance' : 'text-blue-alliance'}`}>{s.score ?? '–'}</b>
      </div>
      {s.score != null && (
        <div className="text-[11px] text-muted">
          Oto {s.auto ?? '–'} · TeleOp {s.tele ?? '–'} · ceza +{s.pen ?? 0}
          {s.bonusRp?.length ? ` · ${s.bonusRp.length} bonus RP` : ''}
        </div>
      )}
    </div>
  );
}

export default function FtcLive({ streamRecs = [], onPush, flash, myTeam }) {
  const ftc = useFtcEvent();
  const ev = ftc.ev;
  const [on, setOn] = useState(() => lsGet(LS.on, false));
  const [every, setEvery] = useState(() => lsGet(LS.every, 60));
  const [code, setCode] = useState(ev?.code || '');
  const [season, setSeason] = useState(() => lastEventPref().season || defaultSeason());
  const [feed, setFeed] = useState([]);
  const [lastPoll, setLastPoll] = useState(null);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [, tick] = useState(0);
  const known = useRef(null);

  useEffect(() => lsSet(LS.on, on), [on]);
  useEffect(() => lsSet(LS.every, every), [every]);
  useEffect(() => {
    if (ev?.code && !code) setCode(ev.code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.code]);

  // Yeni gelen resmi sonuçları yakala (önceki yoklamada oynanmamış, şimdi oynanmış)
  useEffect(() => {
    if (!ev?.matches) return;
    const played = new Set(ev.matches.filter((m) => m.played && m.red.score != null).map((m) => m.key));
    if (known.current && known.current.code === ev.code) {
      const fresh = ev.matches.filter((m) => played.has(m.key) && !known.current.set.has(m.key));
      if (fresh.length) {
        const at = new Date().toISOString();
        setFeed((f) => [...fresh.map((m) => ({ m, at })), ...f].slice(0, 20));
        const mine = fresh.find((m) => myTeam && [...m.red.teams, ...m.blue.teams].includes(String(myTeam)));
        flash?.(mine ? `📡 ${mine.label} resmi sonuç: ${mine.red.score}–${mine.blue.score}` : `📡 ${fresh.length} yeni resmi sonuç`);
      }
    }
    known.current = { code: ev.code, set: played };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev]);

  async function poll(c = ev?.code, s = ev?.season || season) {
    if (!c) return;
    setBusy(true);
    try {
      await loadEvent(s, c); // tüm FTCScout bileşenlerine 'bb-ftc-event' ile yayılır
      try {
        localStorage.setItem('bb2.event.last', JSON.stringify({ season: s, code: String(c).toUpperCase() }));
      } catch { /* yok */ }
      setLastPoll(new Date().toISOString());
      setErr('');
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!on || !ev?.code) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) poll();
    }, every * 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, every, ev?.code]);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);

  const matches = ev?.matches || [];
  const playedList = matches.filter((m) => m.played && m.red.score != null);
  const next = matches.find((m) => !m.played);
  const nextMine = myTeam ? matches.find((m) => !m.played && [...m.red.teams, ...m.blue.teams].includes(String(myTeam))) : null;
  const recent = [...playedList].sort((a, b) => (b.time || '').localeCompare(a.time || '')).slice(0, 8);
  const stats = useMemo(() => {
    const sc = playedList.flatMap((m) => [m.red.score, m.blue.score]).filter((x) => x != null);
    return {
      played: playedList.length,
      total: matches.length,
      avg: sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null,
      best: sc.length ? Math.max(...sc) : null,
    };
  }, [ev]); // eslint-disable-line react-hooks/exhaustive-deps

  // Yayından okunanlarla karşılaştırma
  const streams = streamRecs.filter((r) => r.stream && !r.deleted);
  const compare = streams
    .map((r) => {
      const off = playedList.find((m) => same(m.label, r.stream.label));
      return off ? { r, off, ok: off.red.score === r.stream.red && off.blue.score === r.stream.blue } : null;
    })
    .filter(Boolean);
  const wrong = compare.filter((c) => !c.ok);
  const fixAll = async () => {
    const nowIso = new Date().toISOString();
    for (const { r, off } of wrong) {
      await onPush({ ...r, updatedAt: nowIso, stream: { ...r.stream, red: off.red.score, blue: off.blue.score, redTeams: off.red.teams, blueTeams: off.blue.teams, how: `FTCScout ile düzeltildi (okunan ${r.stream.red}–${r.stream.blue})`, at: nowIso } });
    }
    flash?.(`${wrong.length} yayın sonucu resmi sonuçla düzeltildi`);
  };

  const until = (iso) => {
    if (!iso) return null;
    const s = Math.round((Date.parse(iso) - Date.now()) / 1000);
    if (s <= 0) return 'şimdi';
    const m = Math.floor(s / 60);
    return m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk` : `${m}:${String(s % 60).padStart(2, '0')}`;
  };
  const ago = lastPoll ? Math.round((Date.now() - Date.parse(lastPoll)) / 1000) : null;

  return (
    <section className="card grid gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold">📡 FTCScout canlı</h2>
        {on && ev?.code && <span className="flex items-center gap-1 text-xs font-bold text-bad"><span className="h-2 w-2 animate-pulse rounded-full bg-bad" />CANLI</span>}
      </div>
      <p className="-mt-2 text-sm text-muted">Yayın okumanın yanında ikinci kaynak: resmi skorlar FTCScout’tan gelir (yayın ya da bilgisayar gerekmez, telefonda da çalışır). Hakem sonucu girdikten genelde birkaç dakika sonra görünür.</p>
      <div className="grid grid-cols-[72px_1fr_auto] gap-2">
        <input className="input" inputMode="numeric" value={season} onChange={(e) => setSeason(Number(e.target.value.replace(/\D/g, '')) || '')} aria-label="Sezon" />
        <input className="input uppercase" placeholder="Etkinlik kodu (örn. TREYQ1)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} aria-label="FTCScout etkinlik kodu" />
        <button type="button" className="btn-primary px-3" disabled={!code || busy} onClick={() => poll(code, season)}>{busy ? '⏳' : 'Getir'}</button>
      </div>
      {ev?.code && (
        <a className="btn-ghost min-h-[40px] justify-self-start px-3 text-sm" href={`https://ftcscout.org/events/${ev.season}/${ev.code}/matches`} target="_blank" rel="noopener noreferrer">
          ↗ FTCScout’ta aç
        </a>
      )}
      {ev?.code && <p className="text-sm"><b>{ev.code}</b>{ev.name ? ` · ${ev.name}` : ''} · {stats.played}/{stats.total} maç oynandı{stats.avg != null ? ` · ort. ${stats.avg} · en yüksek ${stats.best}` : ''}</p>}
      {err && <p className="rounded-xl bg-bad/15 p-2 text-sm text-bad">{err}</p>}
      <div className="grid grid-cols-[1fr_auto] items-center gap-2">
        <label className="flex items-center gap-2 font-semibold">
          <input type="checkbox" className="h-6 w-6" checked={on} onChange={(e) => (setOn(e.target.checked), e.target.checked && poll())} disabled={!ev?.code} />
          Canlı takip (otomatik yenile)
        </label>
        <select className="input min-h-[40px] w-auto py-1 text-sm" value={every} onChange={(e) => setEvery(Number(e.target.value))} aria-label="Yenileme aralığı">
          <option value={30}>30 sn</option>
          <option value={60}>1 dk</option>
          <option value={120}>2 dk</option>
        </select>
      </div>
      {ev?.code && <p className="-mt-1 text-[11px] text-muted">{lastPoll ? `Son yenileme ${ago < 60 ? `${ago} sn` : `${Math.round(ago / 60)} dk`} önce` : ev.fetchedAt ? `Son veri ${hhmm(ev.fetchedAt)}` : ''}{on ? ` · ${every} sn’de bir` : ''}</p>}

      {next && (
        <div className="grid gap-1 rounded-2xl border-2 border-accent p-2">
          <div className="flex items-center justify-between text-sm">
            <b>⏭ Sıradaki: {next.label}</b>
            <span className="tabular-nums text-muted">{next.time ? `${hhmm(next.time)} · ${until(next.time)}` : ''}</span>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Side s={next.red} color="red" myTeam={myTeam} />
            <Side s={next.blue} color="blue" myTeam={myTeam} />
          </div>
        </div>
      )}
      {nextMine && nextMine !== next && (
        <p className="rounded-xl bg-accent/10 p-2 text-sm">🐝 Bizim sıradaki maçımız: <b>{nextMine.label}</b>{nextMine.time ? ` · ${hhmm(nextMine.time)} (${until(nextMine.time)})` : ''}</p>
      )}
      {ev?.code && !next && matches.length > 0 && <p className="rounded-xl bg-ok/15 p-2 text-sm text-ok">Programdaki bütün maçlar oynandı.</p>}
      {ev?.code && !matches.length && <p className="rounded-xl bg-raised p-2 text-sm text-muted">FTCScout’ta bu etkinliğin maç programı henüz yok. Canlı takip açıkken yayınlanınca kendiliğinden gelir.</p>}

      {feed.length > 0 && (
        <div className="grid gap-1">
          <span className="text-sm font-bold">🆕 Yeni gelen sonuçlar</span>
          {feed.map(({ m, at }) => (
            <div key={`${m.key}-${at}`} className="flex items-baseline gap-2 rounded-lg bg-ok/10 p-2 text-sm">
              <b>{m.label}</b>
              <span><b className="text-red-alliance">{m.red.score}</b> – <b className="text-blue-alliance">{m.blue.score}</b></span>
              <span className="ml-auto text-[11px] text-muted">{hhmm(at)}</span>
            </div>
          ))}
        </div>
      )}

      {recent.length > 0 && (
        <details className="rounded-xl bg-raised/50 p-2" open={!feed.length}>
          <summary className="cursor-pointer select-none text-sm font-bold">🏁 Son resmi sonuçlar</summary>
          <div className="mt-2 grid gap-2">
            {recent.map((m) => (
              <div key={m.key} className="grid gap-1">
                <div className="flex justify-between text-xs text-muted"><b className="text-fg">{m.label}</b><span>{hhmm(m.time)}</span></div>
                <div className="grid grid-cols-2 gap-2">
                  <Side s={m.red} color="red" win={m.red.score > m.blue.score} myTeam={myTeam} />
                  <Side s={m.blue} color="blue" win={m.blue.score > m.red.score} myTeam={myTeam} />
                </div>
              </div>
            ))}
          </div>
        </details>
      )}

      {compare.length > 0 && (
        <div className="grid gap-1 rounded-xl bg-raised/50 p-2">
          <span className="text-sm font-bold">📺 ↔ 📡 Yayın okuması ile resmi sonuç</span>
          <p className="text-sm">{compare.length - wrong.length}/{compare.length} maç aynı{wrong.length ? `, ${wrong.length} farklı` : ' ✓'}</p>
          {wrong.map(({ r, off }) => (
            <p key={r.id} className="text-xs text-warn">⚠ {r.stream.label}: okunan {r.stream.red}–{r.stream.blue}, resmi {off.red.score}–{off.blue.score}</p>
          ))}
          {wrong.length > 0 && <button type="button" className="btn-ghost min-h-[44px] text-sm" onClick={fixAll}>🔁 Farklı olanları resmi sonuçla düzelt</button>}
        </div>
      )}
    </section>
  );
}
