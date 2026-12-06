import React, { useEffect, useRef, useState } from 'react';
import { useFtcEvent } from './FtcScoutInfo.jsx';

/**
 * Canlı takip: internet varken FTCScout'u 2 dakikada bir yeniler (etkinlik sürerken, uygulama açıkken).
 *  - Bizim maçın resmi sonucu gelince, sıralamamız değişince ve maçımıza ≤10 dk kalınca bildirim gösterir.
 *  - Her ekip üyesinin cihazı kendisi takip eder → herkes bildirimi alır.
 *  - İzin verilmişse telefonun sistem bildirimi de gönderilir.
 */
export const LIVE_KEY = 'bb2.live.on';
export const liveOn = () => {
  try {
    return localStorage.getItem(LIVE_KEY) !== '0';
  } catch {
    return true;
  }
};
export async function setLive(on) {
  try {
    localStorage.setItem(LIVE_KEY, on ? '1' : '0');
  } catch { /* yok */ }
  window.dispatchEvent(new Event('bb-live-toggle'));
  if (on && typeof Notification !== 'undefined' && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch { /* desteklenmiyor */ }
  }
}

const WARNED = 'bb2.live.warned';
const readWarned = () => {
  try {
    return JSON.parse(localStorage.getItem(WARNED)) || [];
  } catch {
    return [];
  }
};

async function systemNotify(title, body) {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted' || document.visibilityState === 'visible') return;
  try {
    const reg = await navigator.serviceWorker?.ready;
    if (reg?.showNotification) return reg.showNotification(title, { body, icon: './icon-192.png', tag: title });
    new Notification(title, { body, icon: './icon-192.png' }); // eslint-disable-line no-new
  } catch { /* desteklenmiyor */ }
}

export function LiveWatcher({ myTeam, hidden }) {
  const ftc = useFtcEvent();
  const ev = ftc.ev;
  const mine = String(myTeam || '');
  const [on, setOn] = useState(liveOn);
  const [toasts, setToasts] = useState([]);
  const prev = useRef(null);
  const refreshRef = useRef(ftc.refresh);
  refreshRef.current = ftc.refresh;

  useEffect(() => {
    const f = () => setOn(liveOn());
    window.addEventListener('bb-live-toggle', f);
    return () => window.removeEventListener('bb-live-toggle', f);
  }, []);

  const push = (title, body, tone = 'warn') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((t) => [...t.slice(-2), { id, title, body, tone }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 12000);
    try {
      navigator.vibrate?.(200);
    } catch { /* yok */ }
    systemNotify(title, body);
  };

  const live = !!ev && (!ev.matches.length || ev.matches.some((m) => !m.played));
  // Arka planda yenileme
  useEffect(() => {
    if (!on || !live || !mine) return undefined;
    const t = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) refreshRef.current?.();
    }, 120000);
    return () => clearInterval(t);
  }, [on, live, mine, ev?.code]);

  // Değişiklikleri yakala: yeni sonuç, sıra değişimi
  useEffect(() => {
    if (!ev || !mine) return;
    const myMatches = ev.matches.filter((m) => [...m.red.teams, ...m.blue.teams].includes(mine));
    const snap = { code: ev.code, played: new Set(myMatches.filter((m) => m.played).map((m) => m.key)), rank: ev.teams?.find((t) => t.number === mine)?.rank ?? null };
    const p = prev.current;
    if (p && p.code === snap.code && on) {
      for (const m of myMatches) {
        if (!m.played || p.played.has(m.key)) continue;
        const side = m.red.teams.includes(mine) ? 'red' : 'blue';
        const us = m[side].score;
        const them = m[side === 'red' ? 'blue' : 'red'].score;
        const res = us > them ? 'Kazandık 🎉' : us < them ? 'Kaybettik' : 'Berabere';
        const bonus = m[side].bonusRp?.length ? ` · bonus RP: ${m[side].bonusRp.length}` : '';
        push(`${m.label} bitti: ${res}`, `${side === 'red' ? 'Kırmızı' : 'Mavi'} ${us} – ${them}${bonus}`, us > them ? 'ok' : us < them ? 'bad' : 'warn');
      }
      if (p.rank != null && snap.rank != null && p.rank !== snap.rank)
        push(`Sıralamamız: ${p.rank}. → ${snap.rank}.`, snap.rank < p.rank ? '▲ Yükseldik' : '▼ Düştük', snap.rank < p.rank ? 'ok' : 'bad');
    }
    prev.current = snap;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.fetchedAt, ev?.code, mine]);

  // Maçımıza 10 dk kala uyarı (yalnızca zamana bakar, ağ gerekmez)
  useEffect(() => {
    if (!on || !ev || !mine) return undefined;
    const check = () => {
      const next = ev.matches.find((m) => !m.played && m.time && [...m.red.teams, ...m.blue.teams].includes(mine));
      if (!next) return;
      const min = (Date.parse(next.time) - Date.now()) / 60000;
      const warned = readWarned();
      const k = `${ev.code}:${next.key}`;
      if (min > 0 && min <= 10 && !warned.includes(k)) {
        const side = next.red.teams.includes(mine) ? 'red' : 'blue';
        const partner = next[side].teams.filter((t) => t !== mine);
        const opp = next[side === 'red' ? 'blue' : 'red'].teams;
        push(`⏰ ${next.label} maçımıza ${Math.ceil(min)} dk`, `${side === 'red' ? 'Kırmızı' : 'Mavi'} · partner #${partner.join(', #')} · rakip #${opp.join(', #')}`);
        try {
          localStorage.setItem(WARNED, JSON.stringify([...warned.slice(-50), k]));
        } catch { /* dolu */ }
      }
    };
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [on, ev?.fetchedAt, mine]);

  if (hidden || !toasts.length) return null;
  const tone = { ok: 'border-ok', bad: 'border-bad', warn: 'border-warn' };
  return (
    <div className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+5.5rem)] z-[75] mx-auto grid w-[calc(100%-1.5rem)] max-w-md gap-2" role="status" aria-live="assertive">
      {toasts.map((t) => (
        <button key={t.id} className={`rounded-2xl border-[3px] bg-raised p-3 text-left shadow-lg ${tone[t.tone] || tone.warn}`} onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))}>
          <div className="text-xs font-bold text-muted">📡 Canlı takip</div>
          <b className="block">{t.title}</b>
          <span className="text-sm">{t.body}</span>
        </button>
      ))}
    </div>
  );
}
