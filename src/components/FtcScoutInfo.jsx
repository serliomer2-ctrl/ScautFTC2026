import React, { useMemo, useState } from 'react';
import { cachedEvent, LAST_EVENT_KEY, lastEventPref, loadEvent } from '../lib/ftcscout.js';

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
