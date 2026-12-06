import React, { useEffect, useMemo, useState } from 'react';
import { cachedEvent, cachedTeamSeason, LAST_EVENT_KEY, lastEventPref, loadEvent, loadTeamSeason } from '../lib/ftcscout.js';
import { matchPoints } from '../lib/analytics.js';
import { scaleFactor } from '../lib/sim.js';

/**
 * İttifak seçiminde FTCScout'un resmi etkinlik istatistikleri (sıra, G-M-B, OPR).
 * Turnuva Programı'nda seçilen son etkinlik kullanılır; burada da seçilip yenilenebilir.
 */
const defaultSeason = () => new Date().getFullYear() - (new Date().getMonth() < 7 ? 1 : 0);

export function useFtcEvent() {
  const [ev, setEv] = useState(() => {
    const last = lastEventPref();
    return last.code ? cachedEvent(last.season, last.code) : null;
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function load(season, code) {
    if (!String(code || '').trim()) return setErr('Etkinlik kodu girin');
    setBusy(true);
    setErr('');
    try {
      const e = await loadEvent(season, code);
      setEv(e);
      setErr(e.partial || '');
      localStorage.setItem(LAST_EVENT_KEY, JSON.stringify({ season, code: e.code }));
    } catch (x) {
      setErr(x.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const on = (e) => e.detail && setEv(e.detail);
    window.addEventListener('bb-ftc-event', on);
    return () => window.removeEventListener('bb-ftc-event', on);
  }, []);
  const teams = useMemo(() => Object.fromEntries((ev?.teams || []).map((t) => [t.number, t])), [ev]);
  const hasOpr = (ev?.teams || []).some((t) => t.opr != null);
  return { ev, teams, hasOpr, busy, err, load, refresh: () => ev && load(ev.season, ev.code) };
}

/** Kısa özet: "2. · 5-1-0 · OPR 76.6" */
export function ftcSummary(f) {
  if (!f) return '';
  const wlt = f.wins != null ? `${f.wins}-${f.losses ?? 0}-${f.ties ?? 0}` : null;
  return [f.rank ? `${f.rank}. sıra` : null, wlt, f.opr != null ? `OPR ${f.opr}` : null].filter(Boolean).join(' · ');
}

export function FtcBadge({ f }) {
  if (!f) return null;
  return (
    <span className="mt-0.5 block truncate text-xs font-semibold text-accent" title="FTCScout resmi etkinlik istatistiği (OPR: takımın maç başı tahmini puan katkısı, cezasız)">
      📡 {ftcSummary(f)}
      {f.oprAuto != null && <span className="font-normal text-muted"> (oto {f.oprAuto} / TeleOp {f.oprDc})</span>}
    </span>
  );
}

export function FtcEventBar({ ftc }) {
  const { ev, busy, err, load, refresh, hasOpr } = ftc;
  const [code, setCode] = useState('');
  return (
    <section className="card grid gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="flex-1 text-base font-bold">📡 FTCScout verisi</h2>
        {ev && (
          <button className="btn-ghost min-h-[40px] px-3 text-sm" disabled={busy} onClick={refresh}>
            {busy ? '⏳' : '↻ Güncelle'}
          </button>
        )}
      </div>
      {ev ? (
        <p className="text-sm">
          <b>{ev.code}</b> {ev.name} · {ev.teams?.length || 0} takım · güncelleme{' '}
          {new Date(ev.fetchedAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}
          {!hasOpr && ev.teams?.length > 0 && <span className="text-muted"> · OPR için “Güncelle”ye basın</span>}
        </p>
      ) : (
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input className="input uppercase" placeholder="Etkinlik kodu (örn. TREYQ1)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <button className="btn-primary" disabled={busy} onClick={() => load(lastEventPref().season || defaultSeason(), code)}>
            {busy ? '⏳' : 'Getir'}
          </button>
        </div>
      )}
      {busy && <p className="text-xs text-muted">FTCScout yoğunsa 1 dakikaya kadar sürebilir.</p>}
      {err && <p className="rounded-xl bg-bad/15 p-2 text-sm text-bad">{err}</p>}
      <p className="text-xs text-muted">Sıra, galibiyet-mağlubiyet-beraberlik ve OPR (takımın maç başına tahmini puan katkısı, cezasız) resmi maç sonuçlarından gelir; bizim scouting verimizle birlikte gösterilir.</p>
    </section>
  );
}

const f1 = (v) => (v == null || !Number.isFinite(v) ? '—' : Math.round(v * 10) / 10);
const seasonNow = () => lastEventPref().season || defaultSeason();

/* ================= TAKIM SEZON GEÇMİŞİ ================= */
export function FtcTeamHistory({ num }) {
  const season = seasonNow();
  const [data, setData] = useState(() => cachedTeamSeason(season, num));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  async function load() {
    setBusy(true);
    setErr('');
    try {
      setData(await loadTeamSeason(season, num));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    const c = cachedTeamSeason(season, num);
    setData(c);
    setErr('');
    // Kayıt yoksa ya da 6 saatten eskiyse kendiliğinden getir
    const old = !c || Date.now() - Date.parse(c.fetchedAt) > 6 * 3600e3;
    if (old && navigator.onLine) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [num, season]);

  const q = data?.quick;
  const rankTxt = (x) => (x?.rank && q?.count ? `dünya ${x.rank}./${q.count}` : '');
  return (
    <section className="card mb-4 grid gap-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-base font-bold">📡 #{num} · {season} sezonu (FTCScout)</h2>
        <button className="btn-ghost min-h-[40px] px-3 text-sm" disabled={busy} onClick={load}>{busy ? '⏳' : '↻'}</button>
      </div>
      {busy && !data && <p className="text-sm text-muted">FTCScout'tan alınıyor… (yoğunsa 1 dakikaya kadar sürebilir)</p>}
      {err && <p className="rounded-xl bg-bad/15 p-2 text-sm text-bad">{err}</p>}
      {data && (
        <>
          {data.info && (
            <p className="text-sm">
              <b>{data.info.name}</b>
              <span className="text-muted"> · {[data.info.city, data.info.country].filter(Boolean).join(', ')}{data.info.rookieYear ? ` · çaylak yılı ${data.info.rookieYear}` : ''}</span>
            </p>
          )}
          {q?.tot ? (
            <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {[['Toplam OPR', q.tot], ['Otonom', q.auto], ['TeleOp', q.dc], ['Endgame', q.eg]].map(([l, x]) => (
                <div key={l} className="rounded-xl bg-raised p-2">
                  <div className="text-xs text-muted">{l}</div>
                  <div className="text-xl font-extrabold tabular-nums text-accent">{f1(x?.value)}</div>
                  <div className="text-[11px] text-muted">{rankTxt(x)}</div>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-muted">Bu sezon henüz resmi maç sonucu yok.</p>
          )}
          {data.events?.length > 0 && (
            <div className="grid gap-1">
              <div className="text-sm font-bold">Sezondaki etkinlikler</div>
              {data.events.map((e) => (
                <div key={e.code} className="grid grid-cols-[1fr_auto] gap-2 rounded-xl bg-raised p-2 text-sm">
                  <div className="min-w-0">
                    <b>{e.code}</b> <span className="text-muted">{e.name || ''}</span>
                    <div className="text-xs text-muted">{e.start || ''}{e.remote ? ' · uzaktan' : ''}</div>
                  </div>
                  <div className="text-right text-xs">
                    {e.played ? (
                      <>
                        <div className="font-bold">{e.rank ? `${e.rank}. sıra` : ''} · {e.wins}-{e.losses}-{e.ties}</div>
                        <div className="text-muted">OPR {f1(e.opr)} · ort {f1(e.avg)}</div>
                      </>
                    ) : (
                      <span className="text-muted">henüz maç yok</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          <p className="text-[11px] text-muted">Güncelleme {new Date(data.fetchedAt).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · OPR: maç başına tahmini puan katkısı (cezasız). Dünya sıralaması tüm takımların en iyi OPR'ına göre.</p>
        </>
      )}
    </section>
  );
}

/* ================= SCOUTING vs GERÇEK ================= */
/** Spearman sıra korelasyonu (−1…1) */
function spearman(a, b) {
  const n = a.length;
  if (n < 3) return null;
  const rank = (v) => {
    const idx = v.map((x, i) => [x, i]).sort((p, q) => q[0] - p[0]);
    const r = Array(n);
    idx.forEach(([, i], k) => (r[i] = k + 1));
    return r;
  };
  const ra = rank(a);
  const rb = rank(b);
  const d2 = ra.reduce((s, x, i) => s + (x - rb[i]) ** 2, 0);
  return 1 - (6 * d2) / (n * (n * n - 1));
}

export function ScoutVsReal({ stats, scoring, onOpen }) {
  const ftc = useFtcEvent();
  const res = useMemo(() => {
    const rows = stats.filter((t) => ftc.teams[t.num]?.opr != null).map((t) => ({ t, f: ftc.teams[t.num] }));
    if (rows.length < 2) return { rows, n: rows.length };
    // Bizim puan modelimiz resmi puanla aynı ölçekte değil → toplamları eşitleyecek ölçek
    const scale = scaleFactor(stats, ftc.teams);
    const byOur = [...rows].sort((a, b) => b.t.points - a.t.points);
    const byReal = [...rows].sort((a, b) => b.f.opr - a.f.opr);
    const thr = Math.max(2, Math.ceil(rows.length * 0.25));
    const out = byReal.map((r) => {
      const ourRank = byOur.indexOf(r) + 1;
      const realRank = byReal.indexOf(r) + 1;
      const est = r.t.points * scale;
      const diff = est - r.f.opr;
      const big = Math.abs(diff) >= Math.max(8, 0.2 * Math.abs(r.f.opr));
      const flag = realRank - ourRank >= thr && big ? 'over' : ourRank - realRank >= thr && big ? 'under' : null;
      return { ...r, ourRank, realRank, est, diff, flag };
    });
    // Gözlemci eğilimi: her kaydın (ölçekli) puanı, o takımın resmi OPR'ına göre ne kadar sapıyor
    const sc = new Map();
    for (const r of rows)
      for (const rec of r.t.records) {
        const who = rec.scouter || '?';
        const d = matchPoints(rec, scoring).total * scale - r.f.opr;
        const x = sc.get(who) || { who, n: 0, sum: 0 };
        x.n++;
        x.sum += d;
        sc.set(who, x);
      }
    const scouters = [...sc.values()].filter((x) => x.n >= 2).map((x) => ({ ...x, bias: x.sum / x.n })).sort((a, b) => b.bias - a.bias);
    return { rows: out, n: rows.length, scale, rho: spearman(rows.map((r) => r.t.points), rows.map((r) => r.f.opr)), scouters };
  }, [stats, ftc.teams, scoring]);

  return (
    <div className="grid gap-3">
      <FtcEventBar ftc={ftc} />
      {!ftc.hasOpr ? (
        <div className="card text-center text-muted">Karşılaştırma için yukarıdan FTCScout etkinliğini yükleyin (resmi maç sonuçları gerekli).</div>
      ) : res.n < 2 ? (
        <div className="card text-center text-muted">Bu etkinlikte scouting verisi olan en az 2 takım gerekli (şu an {res.n}).</div>
      ) : (
        <>
          <section className="card grid gap-2">
            <h2 className="text-lg font-bold">📡 Scouting vs Gerçek</h2>
            <p className="text-sm">
              {res.n} takım karşılaştırıldı · sıralama uyumu{' '}
              <b className={res.rho >= 0.7 ? 'text-ok' : res.rho >= 0.4 ? 'text-warn' : 'text-bad'}>
                {res.rho == null ? '—' : `%${Math.round(Math.max(0, res.rho) * 100)}`}
              </b>
              {res.rho != null && <span className="text-muted"> ({res.rho >= 0.7 ? 'iyi' : res.rho >= 0.4 ? 'orta' : 'zayıf'})</span>}
            </p>
            <p className="text-xs text-muted">
              Bizim puan modelimiz resmi puanla aynı ölçekte olmadığından puanlar ×{f1(res.scale)} ile ölçeklendi (“tahmin”; takımların OPR/puan oranlarının medyanı). Bizim sıramız ile resmi OPR sırası
              belirgin ayrışırsa takım işaretlenir: <b className="text-bad">▲ fazla</b> = biz olduğundan iyi görüyoruz, <b className="text-warn">▼ az</b> = olduğundan zayıf görüyoruz.
            </p>
          </section>
          <section className="card grid gap-1 p-2">
            <div className="grid grid-cols-[1fr_52px_52px_64px] gap-1 px-2 text-[11px] font-bold text-muted">
              <span>Takım</span><span className="text-right">Biz</span><span className="text-right">Resmi</span><span className="text-right">Fark</span>
            </div>
            {res.rows.map((r) => (
              <button
                key={r.t.num}
                className={`grid grid-cols-[1fr_52px_52px_64px] items-center gap-1 rounded-xl p-2 text-left text-sm ${r.flag === 'over' ? 'bg-bad/10' : r.flag === 'under' ? 'bg-warn/15' : 'bg-raised'}`}
                onClick={() => onOpen?.(r.t.num)}
              >
                <span className="min-w-0 truncate">
                  <b>#{r.t.num}</b> <span className="text-xs text-muted">{r.t.n} maç</span>
                  {r.flag === 'over' && <b className="ml-1 text-xs text-bad">▲ fazla</b>}
                  {r.flag === 'under' && <b className="ml-1 text-xs text-warn">▼ az</b>}
                </span>
                <span className="text-right tabular-nums"><b>{f1(r.est)}</b><span className="block text-[10px] text-muted">{r.ourRank}.</span></span>
                <span className="text-right tabular-nums"><b>{f1(r.f.opr)}</b><span className="block text-[10px] text-muted">{r.realRank}.</span></span>
                <span className={`text-right font-bold tabular-nums ${r.diff > 0 ? 'text-bad' : 'text-ok'}`}>{r.diff > 0 ? '+' : ''}{f1(r.diff)}</span>
              </button>
            ))}
          </section>
          {res.scouters?.length > 0 && (
            <section className="card grid gap-2">
              <h3 className="font-bold">🧑‍🔬 Gözlemci eğilimi</h3>
              <p className="text-xs text-muted">Her gözlemcinin kayıtlarının (ölçekli) puanı, takımın resmi OPR'ından ortalama ne kadar sapıyor. Tek maçta robotlar OPR'dan farklı oynayabilir; büyük ve tutarlı sapma eğilime işaret eder.</p>
              {res.scouters.map((x) => (
                <div key={x.who} className="flex items-center gap-2 rounded-xl bg-raised p-2 text-sm">
                  <span className="flex-1 truncate font-semibold">{x.who} <span className="text-xs font-normal text-muted">({x.n} kayıt)</span></span>
                  <b className={Math.abs(x.bias) < 8 ? 'text-ok' : x.bias > 0 ? 'text-bad' : 'text-warn'}>
                    {x.bias > 0 ? '+' : ''}{f1(x.bias)} {Math.abs(x.bias) < 8 ? 'dengeli' : x.bias > 0 ? 'fazla veriyor' : 'az veriyor'}
                  </b>
                </div>
              ))}
            </section>
          )}
        </>
      )}
    </div>
  );
}

/* ---------- Resmi maç kaydı (FTCScout sonuçlarından otomatik) ---------- */
const ROBOT_LABELS = {
  autoLeave: 'Oto çıkış', autoLeavePoints: 'Oto çıkış p', autoParkPoints: 'Oto park p', autoPark: 'Oto park',
  dcParkPoints: 'TeleOp park p', dcPark: 'TeleOp park', endParkPoints: 'Endgame park p', endPark: 'Endgame park',
};
const prettyKey = (k) => ROBOT_LABELS[k] || k.replace(/([A-Z])/g, ' $1').replace(/^dc/, 'TeleOp').replace(/^auto/, 'Oto').trim();

/** Takımın etkinlikteki resmi maçları: canlı modda (🔔) ~2 dakikada bir kendiliğinden güncellenir. */
export function OfficialMatches({ num, streamRecs = [] }) {
  const { ev } = useFtcEvent();
  const n = String(num);
  const rows = useMemo(() => {
    if (!ev?.matches) return [];
    return ev.matches
      .map((m) => {
        const color = m.red.teams.includes(n) ? 'red' : m.blue.teams.includes(n) ? 'blue' : null;
        if (!color) return null;
        const me = m[color];
        const op = m[color === 'red' ? 'blue' : 'red'];
        const idx = me.teams.indexOf(n);
        const res = !m.played || me.score == null ? null : me.score > op.score ? 'G' : me.score < op.score ? 'M' : 'B';
        // FTCScout'a henüz gelmediyse canlı yayından okunan sonuç
        const st = res ? null : streamRecs.find((r) => r.stream && String(r.stream.label).toUpperCase() === String(m.label).toUpperCase())?.stream;
        const sv = st ? { me: color === 'red' ? st.red : st.blue, op: color === 'red' ? st.blue : st.red } : null;
        return { m, color, me, op, res, st: sv, partner: me.teams.filter((t) => t !== n), robot: me.robots?.[idx] || null };
      })
      .filter(Boolean);
  }, [ev, n, streamRecs]);
  if (!ev || !rows.length) return null;
  const played = rows.filter((r) => r.res);
  const tally = (c) => played.filter((r) => r.res === c).length;
  const avg = played.length ? played.reduce((s, r) => s + (r.me.scoreNp ?? r.me.score), 0) / played.length : null;
  return (
    <section className="card mt-3">
      <h3 className="font-black">📋 Resmi Maç Kaydı <span className="text-sm font-normal text-muted">({ev.code})</span></h3>
      <p className="text-xs text-muted">FTCScout resmi sonuçlarından otomatik oluşur; scouting istatistiklerine karışmaz.</p>
      {played.length > 0 && (
        <p className="mt-1 text-sm">
          {played.length} maç · <b className="text-ok">{tally('G')}G</b>-<b className="text-bad">{tally('M')}M</b>-{tally('B')}B · ittifak ort. {f1(avg)} p (cezasız)
        </p>
      )}
      <ul className="mt-2 grid gap-1.5">
        {rows.map(({ m, color, me, op, res, st, partner, robot }) => (
          <li key={m.key} className={`rounded-lg border-l-4 bg-raised p-2 text-sm ${color === 'red' ? 'border-red-500' : 'border-blue-500'}`}>
            <div className="flex flex-wrap items-baseline gap-x-2">
              <b>{m.label}</b>
              {res ? (
                <span className={res === 'G' ? 'font-bold text-ok' : res === 'M' ? 'font-bold text-bad' : 'font-bold'}>
                  {res === 'G' ? 'Kazandı' : res === 'M' ? 'Kaybetti' : 'Berabere'} {me.score}–{op.score}
                </span>
              ) : st ? (
                <span className={st.me > st.op ? 'font-bold text-ok' : st.me < st.op ? 'font-bold text-bad' : 'font-bold'}>
                  📺 yayından: {st.me > st.op ? 'Kazandı' : st.me < st.op ? 'Kaybetti' : 'Berabere'} {st.me}–{st.op}
                </span>
              ) : (
                <span className="text-muted">oynanmadı{m.time ? ` · ${new Date(m.time).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
              )}
              <span className="text-muted">partner #{partner.join(', #') || '—'} · rakip #{op.teams.join(' + #')}</span>
            </div>
            {res && (
              <div className="text-xs text-muted">
                Oto {me.auto ?? '—'} · TeleOp {me.tele ?? '—'}{me.pen ? ` · ceza +${me.pen}` : ''}
                {me.bonusRp?.length ? ` · bonus RP: ${me.bonusRp.length}` : ''}
                {robot && Object.keys(robot).length > 0 && ` · Robot: ${Object.entries(robot).map(([k, v]) => `${prettyKey(k)} ${v}`).join(', ')}`}
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
