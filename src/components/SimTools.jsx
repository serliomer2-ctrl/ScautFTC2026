import React, { useEffect, useMemo, useRef, useState } from 'react';
import { checkRecords, draft, gauss, rng, scaleFactor, simulateRankings, teamModel, winProb } from '../lib/sim.js';
import { realPlayoffs, simulateBracket, supported } from '../lib/bracket.js';
import { FtcBadge, FtcEventBar, ftcSummary, useFtcEvent } from './FtcScoutInfo.jsx';

const f1 = (v) => (v == null || !Number.isFinite(v) ? '—' : Math.round(v * 10) / 10);
const pct = (v) => `%${Math.round((v || 0) * 100)}`;
const defaultAlliances = (n) => Math.min(8, Math.max(2, Math.floor(n / 4)));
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
  } catch { /* dolu */ }
};

/** Ortak: takım modelleri (FTCScout OPR → yoksa ölçekli scouting) */
function useModels(stats, ftc) {
  return useMemo(() => {
    const byNum = Object.fromEntries(stats.map((t) => [t.num, t]));
    const scale = scaleFactor(stats, ftc.teams);
    const cache = new Map();
    const modelOf = (n) => {
      if (!cache.has(n)) cache.set(n, teamModel(String(n), ftc.teams, byNum, scale));
      return cache.get(n);
    };
    return { byNum, scale, modelOf };
  }, [stats, ftc.teams]);
}

/* ======================= HAREKETLİ MAÇ SİMÜLATÖRÜ ======================= */
const AUTO = 30;
const TRANS = 8;
const TELE = 120;
const END = AUTO + TRANS + TELE;
const fmtClock = (t) => {
  // Maç saati: otonom 0:30'dan geri, TeleOp 2:00'dan geri
  if (t < AUTO) return { phase: 'OTONOM', clock: AUTO - t };
  if (t < AUTO + TRANS) return { phase: 'GEÇİŞ', clock: AUTO + TRANS - t };
  const left = END - t;
  return { phase: left <= 30 ? 'ENDGAME' : 'TELEOP', clock: Math.max(0, left) };
};
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function plan(models, seed) {
  const r = rng(seed);
  const robots = models.map((m, i) => {
    const red = i < 2;
    const perf = Math.max(0.25, 1 + 0.22 * gauss(r));
    const ev = [];
    const add = (pts, t0, t1) => {
      if (pts <= 0) return;
      const k = Math.max(1, Math.round(pts / 6));
      for (let j = 0; j < k; j++) ev.push({ t: t0 + r() * (t1 - t0), pts: pts / k });
    };
    add(m.auto * perf, 3, AUTO - 1);
    add(m.tele * perf, AUTO + TRANS + 2, END - 1);
    ev.sort((a, b) => a.t - b.t);
    const home = { x: red ? 0.22 : 0.78, y: i % 2 ? 0.72 : 0.28 };
    return { m, red, ev, home, perf };
  });
  return robots;
}

export function MatchAnimator({ stats, myTeam }) {
  const ftc = useFtcEvent();
  const { modelOf } = useModels(stats, ftc);
  const ev = ftc.ev;
  const mine = String(myTeam || '');
  const upcoming = (ev?.matches || []).filter((m) => !m.played);
  const myNext = upcoming.find((m) => [...m.red.teams, ...m.blue.teams].includes(mine));
  const [key, setKey] = useState(() => myNext?.key || upcoming[0]?.key || '');
  // Etkinlik sonradan yüklenirse / değişirse sıradaki maçı seç
  useEffect(() => {
    if (!ev) return;
    if (!key || !ev.matches.some((x) => x.key === key)) setKey(myNext?.key || upcoming[0]?.key || '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.code, ev?.fetchedAt]);
  const [manual, setManual] = useState({ r1: '', r2: '', b1: '', b2: '' });
  const [speed, setSpeed] = useState(8);
  const [t, setT] = useState(0);
  const [running, setRunning] = useState(false);
  const [robots, setRobots] = useState(null);
  const [many, setMany] = useState(null);
  const raf = useRef(0);
  const last = useRef(0);
  const tRef = useRef(0);

  const m = ev?.matches.find((x) => x.key === key);
  const red = m ? m.red.teams : [manual.r1, manual.r2].filter(Boolean);
  const blue = m ? m.blue.teams : [manual.b1, manual.b2].filter(Boolean);
  const ready = red.length > 0 && blue.length > 0;
  const models = [...red, ...blue].map(modelOf);

  function start() {
    if (!ready) return;
    cancelAnimationFrame(raf.current);
    setRobots(plan(models, Date.now()));
    setMany(null);
    tRef.current = 0;
    setT(0);
    setRunning(true);
    last.current = performance.now();
  }
  useEffect(() => {
    if (!running) return undefined;
    const step = (now) => {
      const dt = Math.min(0.1, (now - last.current) / 1000);
      last.current = now;
      tRef.current = Math.min(END, tRef.current + dt * speed);
      setT(tRef.current);
      if (tRef.current >= END) return setRunning(false);
      raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf.current);
  }, [running, speed]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  function simulateMany() {
    const r = rng(Date.now());
    const rm = red.map(modelOf);
    const bm = blue.map(modelOf);
    let rw = 0;
    let rs = 0;
    let bs = 0;
    const N = 1000;
    for (let i = 0; i < N; i++) {
      const R = rm.reduce((s, x) => s + Math.max(0, x.total + gauss(r) * x.sigma), 0);
      const B = bm.reduce((s, x) => s + Math.max(0, x.total + gauss(r) * x.sigma), 0);
      rs += R;
      bs += B;
      if (R > B) rw++;
    }
    setMany({ pRed: rw / N, red: rs / N, blue: bs / N, analytic: winProb(rm, bm) });
  }

  const score = (side) => (robots || []).filter((x) => x.red === (side === 'red')).reduce((s, x) => s + x.ev.filter((e) => e.t <= t).reduce((a, e) => a + e.pts, 0), 0);
  const { phase, clock } = fmtClock(t);
  const done = robots && t >= END;
  // Robot konumu: kendi yarı sahasında dolaşır, puan anında merkeze doğru atılır
  const pos = (rb, i) => {
    const wob = Math.sin(t * 0.9 + i * 2.1) * 0.08;
    const wob2 = Math.cos(t * 0.7 + i * 1.3) * 0.1;
    const lastEv = [...rb.ev].reverse().find((e) => e.t <= t);
    const push = lastEv && t - lastEv.t < 1.2 ? (1.2 - (t - lastEv.t)) / 1.2 : 0;
    const cx = rb.home.x + wob + (rb.red ? 1 : -1) * push * 0.18;
    const cy = rb.home.y + wob2;
    return { x: Math.min(0.92, Math.max(0.08, cx)), y: Math.min(0.92, Math.max(0.08, cy)), flash: push > 0.6 ? lastEv : null };
  };

  return (
    <section className="card grid gap-3">
      <h2 className="text-lg font-bold">🎬 Hareketli Maç Simülatörü</h2>
      {ev ? (
        <select className="input" value={key} onChange={(e) => setKey(e.target.value)}>
          <option value="">— Elle gir —</option>
          {[...(myNext ? [myNext] : []), ...upcoming.filter((x) => x !== myNext), ...ev.matches.filter((x) => x.played)].map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}{x.played ? ' (oynandı)' : ''} · K {x.red.teams.join('+')} vs M {x.blue.teams.join('+')}{x === myNext ? ' ★' : ''}
            </option>
          ))}
        </select>
      ) : (
        <p className="text-xs text-muted">FTCScout etkinliği yüklüyse programdan maç seçebilirsiniz (Strateji → Simül. → Turnuva Programı). Takımları elle girin:</p>
      )}
      {!m && (
        <div className="grid grid-cols-2 gap-2">
          {[['r1', 'Kırmızı 1'], ['b1', 'Mavi 1'], ['r2', 'Kırmızı 2'], ['b2', 'Mavi 2']].map(([k, l]) => (
            <input key={k} className={`input border-2 text-center font-bold ${k[0] === 'r' ? 'border-red-alliance' : 'border-blue-alliance'}`} inputMode="numeric" placeholder={l} value={manual[k]} onChange={(e) => setManual({ ...manual, [k]: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
          ))}
        </div>
      )}
      {ready && (
        <div className="grid grid-cols-2 gap-1 text-xs">
          {models.map((x, i) => (
            <div key={x.num + i} className={`rounded-lg p-1.5 ${i < red.length ? 'bg-red-alliance/15' : 'bg-blue-alliance/15'}`}>
              <b>#{x.num}</b> {x.src === 'ftc' ? '📡' : x.src === 'scout' ? '📝' : '—'} {x.src === 'none' ? 'veri yok' : `≈${f1(x.total)} p (oto ${f1(x.auto)})`}
            </div>
          ))}
        </div>
      )}
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-line bg-black">
        <img src="./field.png" alt="" className="absolute inset-0 h-full w-full object-cover opacity-60" />
        <div className="absolute inset-x-0 top-0 z-10 flex items-center justify-between bg-black/70 px-3 py-1 text-white">
          <span className="text-2xl font-black text-red-300 tabular-nums">{Math.round(score('red'))}</span>
          <span className="text-center leading-tight">
            <span className="block text-[10px] font-bold tracking-widest text-white/70">{robots ? phase : 'HAZIR'}</span>
            <span className="text-xl font-black tabular-nums">{robots ? mmss(clock) : '2:30'}</span>
          </span>
          <span className="text-2xl font-black text-blue-300 tabular-nums">{Math.round(score('blue'))}</span>
        </div>
        {(robots || []).map((rb, i) => {
          const p = pos(rb, i);
          return (
            <div key={i} className="absolute z-20 -translate-x-1/2 -translate-y-1/2 transition-[left,top] duration-100" style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}>
              <div className={`grid h-12 w-12 place-items-center rounded-lg border-2 border-white text-[11px] font-black text-white shadow-lg ${rb.red ? 'bg-red-alliance' : 'bg-blue-alliance'} ${String(rb.m.num) === mine ? 'ring-4 ring-warn' : ''}`}>
                {rb.m.num}
              </div>
              {p.flash && <div className="absolute -top-6 left-1/2 -translate-x-1/2 text-sm font-black text-warn">+{Math.round(p.flash.pts)}</div>}
            </div>
          );
        })}
        {!robots && <div className="absolute inset-0 grid place-items-center text-sm text-white/70">▶ ile başlatın</div>}
        {done && (
          <div className="absolute inset-x-0 bottom-0 z-30 bg-black/80 p-2 text-center text-lg font-black text-white">
            {Math.round(score('red')) === Math.round(score('blue')) ? 'Berabere' : score('red') > score('blue') ? '🔴 Kırmızı kazandı' : '🔵 Mavi kazandı'}
          </div>
        )}
      </div>
      <div className="grid grid-cols-[1fr_auto] gap-2">
        <button className="btn-primary" disabled={!ready} onClick={start}>{robots ? '↻ Yeniden oynat' : '▶ Maçı oynat'}</button>
        <select className="input w-24" value={speed} onChange={(e) => setSpeed(+e.target.value)} aria-label="Hız">
          {[1, 4, 8, 16].map((s) => <option key={s} value={s}>{s}×</option>)}
        </select>
      </div>
      <button className="btn-ghost" disabled={!ready} onClick={simulateMany}>🎲 1000 kez simüle et</button>
      {many && (
        <div className="grid grid-cols-2 gap-2 text-center">
          <div className="rounded-xl bg-red-alliance/20 p-2"><div className="text-2xl font-black">{pct(many.pRed)}</div><div className="text-xs">ort {Math.round(many.red)} puan</div></div>
          <div className="rounded-xl bg-blue-alliance/20 p-2"><div className="text-2xl font-black">{pct(1 - many.pRed)}</div><div className="text-xs">ort {Math.round(many.blue)} puan</div></div>
        </div>
      )}
      <p className="text-xs text-muted">Her robotun beklenen puanı FTCScout OPR'ından (📡), yoksa bizim scouting verimizden (📝, resmi ölçeğe çevrilmiş) alınır; her oynatmada robotların o günkü performansı rastgele değişir. Robot hareketleri temsilidir.</p>
    </section>
  );
}

/* ======================= FİNAL SIRALAMA TAHMİNİ ======================= */
export function FinalRanking({ stats, myTeam }) {
  const ftc = useFtcEvent();
  const { modelOf } = useModels(stats, ftc);
  const [res, setRes] = useState(null);
  const [busy, setBusy] = useState(false);
  const mine = String(myTeam || '');
  const n = ftc.ev?.teams?.length || 0;
  const K = defaultAlliances(n);
  function run() {
    setBusy(true);
    setTimeout(() => {
      setRes(simulateRankings(ftc.ev, modelOf, 2000, Date.now() & 0xffff));
      setBusy(false);
    }, 30);
  }
  const topK = (row) => row.dist.slice(1, K + 1).reduce((a, b) => a + b, 0) / (res?.iterations || 1);
  const me = res?.rows.find((r) => r.num === mine);
  return (
    <section className="card grid gap-3">
      <h2 className="text-lg font-bold">📈 Final Sıralama Tahmini</h2>
      {!ftc.ev?.teams?.some((t) => t.played != null) ? (
        <p className="text-sm text-muted">FTCScout etkinliğini yükleyin (üstteki Turnuva Programı ya da Liste/İttifak'taki FTCScout kutusu) ve “Güncelle”ye basın.</p>
      ) : (
        <>
          <button className="btn-primary" disabled={busy} onClick={run}>{busy ? '⏳ Hesaplanıyor…' : `🎲 Kalan maçları 2000 kez oynat`}</button>
          {res && (
            <>
              <p className="text-xs text-muted">{res.remaining} oynanmamış eleme maçı simüle edildi · sıralama: ortalama RP (galibiyet 3, beraberlik 1 + bonus RP), eşitlikte ortalama puan · ilk {K} = kaptan ({n} takım → {K} ittifak varsayıldı)</p>
              {res.remaining === 0 && <p className="rounded-xl bg-raised p-2 text-sm">Tüm eleme maçları oynanmış; sıralama kesinleşti.</p>}
              {me && (
                <div className="rounded-2xl border-2 border-warn p-3 text-center">
                  <div className="text-sm text-muted">#{mine} tahmini final sırası</div>
                  <div className="text-4xl font-black">{f1(me.mean)}.</div>
                  <div className="text-sm">şimdi {me.now}. · aralık {me.best}–{me.worst} · kaptan olma (ilk {K}) <b className="text-accent">{pct(topK(me))}</b> · 1. olma {pct(me.pFirst)}</div>
                </div>
              )}
              <div className="grid gap-1">
                <div className="grid grid-cols-[1fr_44px_56px_56px] gap-1 px-2 text-[11px] font-bold text-muted"><span>Takım</span><span className="text-right">Şimdi</span><span className="text-right">Tahmin</span><span className="text-right">İlk {K}</span></div>
                {res.rows.map((r) => (
                  <div key={r.num} className={`grid grid-cols-[1fr_44px_56px_56px] items-center gap-1 rounded-xl p-2 text-sm ${r.num === mine ? 'bg-warn/20 font-bold' : 'bg-raised'}`}>
                    <span>#{r.num} <span className="text-[10px] text-muted">{r.best}–{r.worst}</span></span>
                    <span className="text-right tabular-nums">{r.now}.</span>
                    <span className="text-right font-bold tabular-nums">{f1(r.mean)}</span>
                    <span className="text-right tabular-nums">{pct(topK(r))}</span>
                  </div>
                ))}
              </div>
            </>
          )}
        </>
      )}
    </section>
  );
}

/* ======================= İTTİFAK SEÇİMİ SİMÜLATÖRÜ ======================= */
const rankedOf = (teams) => [...teams].sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999)).map((t) => t.number);
function makeValue(by, teams, ftcTeams, stats, byNum, scale) {
  const maxOpr = Math.max(1e-9, ...teams.map((t) => t.opr ?? 0));
  const maxOur = Math.max(1e-9, ...stats.map((t) => t.points * scale));
  return (n) => {
    const o = ftcTeams[n]?.opr;
    const s = byNum[n] ? byNum[n].points * scale : null;
    const vo = o != null ? o / maxOpr : null;
    const vs = s != null ? s / maxOur : null;
    if (by === 'opr') return vo ?? vs ?? 0;
    if (by === 'scout') return vs ?? (vo != null ? vo * 0.8 : 0);
    return vo != null && vs != null ? 0.5 * vo + 0.5 * vs : vo ?? vs ?? 0;
  };
}
/** Seçim simülatörünün (kayıtlı ayarlar + girilen gerçek seçimler) tahmin ettiği ittifaklar */
function predictedAlliances(ev, stats, ftcTeams, byNum, scale) {
  const teams = ev?.teams || [];
  if (!teams.length) return null;
  const sv = lsGet(`bb2.draft.${ev.code}`, {});
  const d = draft({
    ranked: rankedOf(teams),
    value: makeValue(sv.by || 'mix', teams, ftcTeams, stats, byNum, scale),
    alliances: sv.alliances || defaultAlliances(teams.length),
    size: sv.size || 2,
    pickLog: sv.log || [],
  });
  return d.alliances;
}

export function DraftSim({ stats, myTeam }) {
  const ftc = useFtcEvent();
  const { byNum, scale } = useModels(stats, ftc);
  const code = ftc.ev?.code || 'none';
  const K = `bb2.draft.${code}`;
  const saved = lsGet(K, {});
  const teams = ftc.ev?.teams || [];
  const [alliances, setAlliances] = useState(saved.alliances || defaultAlliances(teams.length));
  const [size, setSize] = useState(saved.size || 2);
  const [by, setBy] = useState(saved.by || 'mix');
  const [log, setLog] = useState(saved.log || []);
  useEffect(() => {
    const s = lsGet(`bb2.draft.${code}`, {});
    setAlliances(s.alliances || defaultAlliances(teams.length));
    setSize(s.size || 2);
    setBy(s.by || 'mix');
    setLog(s.log || []);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);
  useEffect(() => {
    lsSet(K, { alliances, size, by, log });
    window.dispatchEvent(new Event('bb-draft'));
  }, [K, alliances, size, by, log]);

  const mine = String(myTeam || '');
  const ranked = rankedOf(teams);
  const value = makeValue(by, teams, ftc.teams, stats, byNum, scale);
  const d = useMemo(() => (ranked.length ? draft({ ranked, value, alliances, size, pickLog: log }) : null), [ranked.join(), alliances, size, by, log, ftc.teams, stats]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = d?.steps[d.nextIndex];
  const avail = d ? ranked.filter((n) => !d.steps.slice(0, d.nextIndex).some((s) => s.team === n) && !d.captains.slice(0, (cur?.alliance ?? 0) + 1).includes(n)) : [];
  const availSorted = [...avail].sort((a, b) => value(b) - value(a));
  const myAlliance = d?.alliances.findIndex((a) => a.includes(mine));
  const myCaptain = d && d.captains.indexOf(mine);

  function pick(n) {
    if (!cur) return;
    setLog([...log, { alliance: cur.alliance, team: n }]);
  }

  if (!teams.length)
    return (
      <div className="grid gap-3">
        <FtcEventBar ftc={ftc} />
        <div className="card text-center text-muted">İttifak seçimi için FTCScout etkinliğini yükleyin (sıralama gerekli).</div>
      </div>
    );

  return (
    <div className="grid gap-3">
      <FtcEventBar ftc={ftc} />
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">🎯 İttifak Seçimi Simülatörü</h2>
        <div className="grid grid-cols-3 gap-2 text-sm">
          <label className="grid gap-1"><span className="text-xs text-muted">İttifak sayısı</span>
            <select className="input" value={alliances} onChange={(e) => setAlliances(+e.target.value)}>{[2, 3, 4, 5, 6, 7, 8].map((x) => <option key={x}>{x}</option>)}</select>
          </label>
          <label className="grid gap-1"><span className="text-xs text-muted">Takım/ittifak</span>
            <select className="input" value={size} onChange={(e) => setSize(+e.target.value)}>{[2, 3].map((x) => <option key={x}>{x}</option>)}</select>
          </label>
          <label className="grid gap-1"><span className="text-xs text-muted">Değer</span>
            <select className="input" value={by} onChange={(e) => setBy(e.target.value)}>
              <option value="mix">Karma</option><option value="opr">📡 OPR</option><option value="scout">📝 Scouting</option>
            </select>
          </label>
        </div>
        <p className="text-xs text-muted">Kaptanlar güncel FTCScout sıralamasına göre; her kaptan sırası gelince kalan en değerli takımı seçer (tahmin). Seçim sırasında gerçekte kim seçildiyse aşağıdan dokunun: tahminler anında güncellenir. Seçilen takım alttaki bir kaptansa kaptanlar bir yukarı kayar.</p>
        {myCaptain >= 0 ? (
          <div className="rounded-xl border-2 border-warn p-2 text-sm">⭐ #{mine} <b>{myCaptain + 1}. ittifak kaptanı</b> olacak. Sırası gelince önerilen: {(() => { const st = d.steps.find((s) => s.alliance === myCaptain && !s.real); return st ? <b>#{st.team} ({ftcSummary(ftc.teams[st.team]) || 'scouting'})</b> : '—'; })()}</div>
        ) : myAlliance >= 0 ? (
          <div className="rounded-xl border-2 border-warn p-2 text-sm">⭐ Tahmin: #{mine}, <b>{myAlliance + 1}. ittifak</b> (kaptan #{d.captains[myAlliance]}) tarafından seçilir.</div>
        ) : mine ? (
          <div className="rounded-xl bg-raised p-2 text-sm">Tahmine göre #{mine} seçilmiyor.</div>
        ) : null}
        <div className="grid gap-1">
          {d.alliances.map((a, i) => (
            <div key={i} className={`flex flex-wrap items-center gap-1 rounded-xl p-2 text-sm ${a.includes(mine) ? 'bg-warn/20' : 'bg-raised'} ${cur?.alliance === i ? 'ring-2 ring-accent' : ''}`}>
              <b className="w-8">{i + 1}.</b>
              {a.map((n, j) => {
                const st = d.steps.find((s) => s.team === n);
                return (
                  <span key={n} className={`rounded-md px-2 py-0.5 ${j === 0 ? 'bg-accent text-accent-fg font-bold' : st?.real ? 'bg-ok/30 font-bold' : 'border border-dashed border-line text-muted'}`}>
                    #{n}{j === 0 ? ' K' : st?.real ? ' ✓' : ' ?'}
                  </span>
                );
              })}
            </div>
          ))}
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost flex-1 text-sm" disabled={!log.length} onClick={() => setLog(log.slice(0, -1))}>↶ Geri al</button>
          <button className="btn-ghost flex-1 text-sm" disabled={!log.length} onClick={() => confirm('Girilen tüm seçimler silinsin mi?') && setLog([])}>Sıfırla</button>
        </div>
      </section>
      {cur && (
        <section className="card grid gap-2">
          <h3 className="font-bold">Sıradaki seçim: {cur.alliance + 1}. ittifak (kaptan #{cur.captain}) — kimi seçti?</h3>
          <p className="text-xs text-muted">Tahmin: #{cur.team}. Gerçek seçimi işaretlemek için takıma dokunun.</p>
          <div className="grid gap-1">
            {availSorted.map((n) => (
              <button key={n} className={`grid grid-cols-[1fr_auto] items-center gap-2 rounded-xl p-2 text-left text-sm ${n === cur.team ? 'border-2 border-accent bg-raised' : 'bg-raised'} ${n === mine ? 'ring-2 ring-warn' : ''}`} onClick={() => pick(n)}>
                <span className="min-w-0">
                  <b>#{n}</b> {d.captains.includes(n) && <span className="text-xs text-warn">(kaptan adayı)</span>}
                  {byNum[n] ? <span className="block text-xs text-muted">scouting ≈{f1(byNum[n].points * scale)} p · {byNum[n].n} maç</span> : <span className="block text-xs text-muted">scouting yok</span>}
                  <FtcBadge f={ftc.teams[n]} />
                </span>
                <span className="text-lg font-black text-accent">{Math.round(value(n) * 100)}</span>
              </button>
            ))}
          </div>
        </section>
      )}
      {!cur && <div className="card text-center text-sm text-muted">Seçim tamamlandı.</div>}
    </div>
  );
}

/* ======================= MAÇ KAYDI DOĞRULAMA ======================= */
export function RecordCheck({ stats, scoring }) {
  const ftc = useFtcEvent();
  const { scale } = useModels(stats, ftc);
  const res = useMemo(() => (ftc.ev ? checkRecords(ftc.ev, stats.flatMap((t) => t.records), scoring, scale) : null), [ftc.ev, stats, scoring, scale]);
  if (!res) return null;
  const icon = { team: '❌', color: '🎨', score: '⚖️' };
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">🔎 Maç kaydı doğrulama</h3>
      <p className="text-xs text-muted">Programla eşleşen kayıtlar resmi maç sonuçlarıyla karşılaştırılır: ❌ takım o maçta yok · 🎨 ittifak rengi farklı · ⚖️ iki robotun kayıt toplamı resmi skordan çok farklı (ölçekli; cezasız skor).</p>
      {res.issues.length === 0 ? (
        <p className="rounded-xl bg-ok/15 p-2 text-sm">✓ Sorun bulunmadı ({res.checked} ittifak skoru kontrol edildi).</p>
      ) : (
        res.issues.map((x, i) => (
          <div key={i} className={`rounded-xl p-2 text-sm ${x.kind === 'team' ? 'bg-bad/15' : 'bg-warn/15'}`}>
            {icon[x.kind]} {x.msg}
            {x.r && <span className="block text-xs text-muted">Kayıt: #{x.r.match.teamNumber} · {x.r.match.matchNumber} · {x.r.scouter || '?'}</span>}
            {x.recs && <span className="block text-xs text-muted">Gözlemciler: {x.recs.map((r) => `#${r.match.teamNumber} ${r.scouter || '?'}`).join(', ')}</span>}
          </div>
        ))
      )}
    </section>
  );
}

/* ======================= PLAYOFF AĞACI TAHMİNİ ======================= */
export function PlayoffSim({ stats, myTeam }) {
  const ftc = useFtcEvent();
  const { byNum, scale, modelOf } = useModels(stats, ftc);
  const [bo3, setBo3] = useState(() => lsGet('bb2.playoff.bo3', false));
  const [res, setRes] = useState(null);
  const mine = String(myTeam || '');
  const ev = ftc.ev;
  const [draftVer, setDraftVer] = useState(0);
  useEffect(() => {
    const on = () => setDraftVer((v) => v + 1);
    window.addEventListener('bb-draft', on);
    return () => window.removeEventListener('bb-draft', on);
  }, []);
  // Önce gerçek playoff ittifakları (FTCScout), yoksa seçim simülatörünün tahmini
  const src = useMemo(() => {
    if (!ev) return null;
    for (const n of [6, 4, 2]) {
      const r = realPlayoffs(ev, n);
      if (r?.alliances) return { alliances: r.alliances, winners: r.winners, real: true };
    }
    const pa = predictedAlliances(ev, stats, ftc.teams, byNum, scale);
    return pa ? { alliances: pa, winners: {}, real: false } : null;
  }, [ev, stats, ftc.teams, byNum, scale, draftVer]);
  const n = src?.alliances?.length || 0;
  function run() {
    lsSet('bb2.playoff.bo3', bo3);
    setRes(simulateBracket(src.alliances, modelOf, { finalBestOf3: bo3, winners: src.winners, seed: Date.now() & 0xffff }));
  }
  useEffect(() => setRes(null), [src]);
  const myA = src?.alliances?.findIndex((a) => a.includes(mine)) ?? -1;
  const aName = (k) => `A${k + 1}${k === myA ? ' ⭐' : ''}`;
  return (
    <section className="card grid gap-3">
      <h2 className="text-lg font-bold">🏆 Playoff Ağacı Tahmini</h2>
      {!src ? (
        <p className="text-sm text-muted">FTCScout etkinliğini yükleyin; ittifaklar gerçek playoff maçlarından ya da yukarıdaki seçim simülatöründen alınır.</p>
      ) : !supported(n) ? (
        <p className="text-sm text-muted">{n} ittifaklı ağaç desteklenmiyor (2, 4 ve 6 ittifak destekleniyor). Seçim simülatöründe ittifak sayısını değiştirin.</p>
      ) : (
        <>
          <p className="text-xs text-muted">
            {src.real ? '✓ Gerçek ittifaklar ve bitmiş maç sonuçları FTCScout’tan.' : 'İttifaklar seçim simülatörünün tahmini (gerçek seçimleri yukarıda girdikçe güncellenir).'} Çift eleme: bir ittifak 2. mağlubiyetinde elenir.
          </p>
          <div className="grid gap-1 text-sm">
            {src.alliances.map((a, k) => (
              <div key={k} className={`rounded-lg px-2 py-1 ${k === myA ? 'bg-warn/20 font-bold' : 'bg-raised'}`}>{aName(k)}: #{a.join(' + #')}</div>
            ))}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" className="h-5 w-5" checked={bo3} onChange={(e) => setBo3(e.target.checked)} /> Final 3 maçta 2 galibiyet (kapalı: tek maç)
          </label>
          <button className="btn-primary" onClick={run}>🎲 Playoff’u 3000 kez oynat</button>
          {res && (
            <>
              <div className="grid gap-1">
                <div className="grid grid-cols-[1fr_64px_64px] px-2 text-[11px] font-bold text-muted"><span>İttifak</span><span className="text-right">Final</span><span className="text-right">Şampiyon</span></div>
                {[...res.alliances].sort((a, b) => b.champ - a.champ).map((a) => (
                  <div key={a.i} className={`grid grid-cols-[1fr_64px_64px] items-center rounded-xl p-2 text-sm ${a.i === myA ? 'bg-warn/20 font-bold' : 'bg-raised'}`}>
                    <span>{aName(a.i)} <span className="text-xs text-muted">#{a.teams.join('+')}</span></span>
                    <span className="text-right tabular-nums">{pct(a.final)}</span>
                    <span className="text-right font-black tabular-nums text-accent">{pct(a.champ)}</span>
                  </div>
                ))}
              </div>
              <div className="grid gap-1">
                <div className="text-sm font-bold">Maç maç</div>
                {res.matches.map((m) => {
                  const side = (l) => l.slice(0, 2).map((x) => `${aName(x.k)}${x.p < 0.995 ? ` ${pct(x.p)}` : ''}`).join(' / ');
                  const mineIn = myA >= 0 && (m.red.some((x) => x.k === myA) || m.blue.some((x) => x.k === myA));
                  return (
                    <div key={m.i} className={`rounded-xl p-2 text-sm ${mineIn ? 'border-2 border-warn' : 'bg-raised'}`}>
                      <b>{m.label}</b> <span className="text-xs text-muted">({m.rs} – {m.bs})</span>
                      <div><span className="text-red-alliance">{side(m.red)}</span> vs <span className="text-blue-alliance">{side(m.blue)}</span></div>
                      <div className="text-xs">{m.known ? '✓ oynandı · ' : ''}kazanan: {m.win.slice(0, 2).map((x) => `${aName(x.k)} ${pct(x.p)}`).join(' · ')}</div>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-muted">Kaynaklar: A = ittifak, W2 = 2. maçın galibi, L2 = 2. maçın mağlubu. Takım güçleri FTCScout OPR’ı ya da ölçekli scouting.</p>
            </>
          )}
        </>
      )}
    </section>
  );
}
