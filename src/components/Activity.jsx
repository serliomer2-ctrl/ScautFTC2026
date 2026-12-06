import React, { useEffect } from 'react';
import { colorFor, summaryOf } from '../lib/activity.js';

const ago = (iso) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso || 0)) / 1000);
  if (s < 60) return 'şimdi';
  if (s < 3600) return `${Math.floor(s / 60)} dk önce`;
  if (s < 86400) return `${Math.floor(s / 3600)} sa önce`;
  return new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
};

const initials = (name) =>
  String(name || '?')
    .replace(/\(.*?\)/g, '')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toLocaleUpperCase('tr') || '')
    .join('') || '?';

function Avatar({ a }) {
  return (
    <span
      className="grid h-9 w-9 shrink-0 place-items-center rounded-full text-sm font-extrabold"
      style={{ background: colorFor(a.userId || a.by), color: inkOn(colorFor(a.userId || a.by)) }}
      aria-hidden="true"
    >
      {initials(a.by)}
    </span>
  );
}

/** Açık renk zeminde siyah, koyu zeminde beyaz yazı */
const inkOn = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '#111' : '#fff';
};

/** Kenarlığı yapan kişinin renginde etkinlik kartı */
function Card({ a, full, mine, closable }) {
  const color = colorFor(a.userId || a.by);
  return (
    <div className="flex gap-3 rounded-2xl border-[3px] bg-raised p-3 text-left shadow-sm" style={{ borderColor: color }} data-actor-color={color}>
      <Avatar a={a} />
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <b className="truncate">{a.by}{mine ? ' (sen)' : ''}</b>
          <span className={`ml-auto shrink-0 text-[11px] text-muted ${closable ? 'mr-6' : ''}`}>{ago(a.at)}</span>
        </div>
        {full && a.items?.length > 1 ? (
          <ul className="mt-0.5 list-disc pl-4 text-sm">
            {a.items.map((t, i) => <li key={i}>{t}</li>)}
            {a.more > 0 && <li className="text-muted">+{a.more} işlem daha</li>}
          </ul>
        ) : (
          <p className="text-sm">{full ? a.items?.[0] || summaryOf(a) : summaryOf(a)}</p>
        )}
      </div>
    </div>
  );
}

/** Ekranın üstünde beliren bildirimler (başkalarının yaptıkları) */
export function ActivityToasts({ items, onOpen, onDismiss }) {
  useEffect(() => {
    if (!items.length) return undefined;
    const t = setTimeout(() => onDismiss(items[items.length - 1].id), 7000);
    return () => clearTimeout(t);
  }, [items, onDismiss]);
  if (!items.length) return null;
  return (
    <div className="fixed inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-[70] mx-auto grid w-[calc(100%-1.5rem)] max-w-md gap-2" role="status" aria-live="polite">
      {items.map((a) => (
        <div key={a.id} className="relative">
          <button className="block w-full" onClick={onOpen} title="Etkinlik akışını aç">
            <Card a={a} closable />
          </button>
          <button className="absolute right-1 top-1 grid h-7 w-7 place-items-center rounded-full text-muted" onClick={() => onDismiss(a.id)} aria-label="Kapat">✕</button>
        </div>
      ))}
    </div>
  );
}

/** Tüm etkinlik akışı + renk anahtarı */
export function ActivityPanel({ activities, meId, myName, people, onClose }) {
  // Renk anahtarı: alandaki kişiler + akışta görünen herkes
  const legend = new Map();
  if (meId) legend.set(meId, myName || 'Sen');
  for (const p of people || []) if (p.id && !legend.has(p.id)) legend.set(p.id, p.name);
  for (const a of activities) if (!legend.has(a.userId || a.by)) legend.set(a.userId || a.by, a.by);

  return (
    <div className="fixed inset-0 z-[65] flex items-end justify-center bg-black/60 sm:items-center" onClick={onClose}>
      <div className="grid max-h-[88vh] w-full max-w-lg gap-3 overflow-y-auto rounded-t-3xl bg-surface p-4 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center gap-2">
          <h2 className="flex-1 text-xl font-extrabold">🔔 Ekip Etkinliği</h2>
          <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={onClose}>Kapat</button>
        </div>
        <p className="text-xs text-muted">Bu alanda biri kayıt eklediğinde, düzenlediğinde, sildiğinde ya da görev verdiğinde herkese buradan ve ekranın üstünde bildirim gider. Kartın kenar rengi, işi yapan kişinin rengidir.</p>
        <div className="flex flex-wrap gap-1.5">
          {[...legend].map(([id, name]) => (
            <span key={id} className="flex items-center gap-1.5 rounded-full border-2 bg-raised px-2 py-0.5 text-xs font-semibold" style={{ borderColor: colorFor(id) }}>
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: colorFor(id) }} />
              {name}{id === meId ? ' (sen)' : ''}
            </span>
          ))}
        </div>
        {activities.length === 0 && <p className="rounded-xl bg-raised p-4 text-center text-sm text-muted">Son 14 günde etkinlik yok.</p>}
        <div className="grid gap-2">
          {activities.map((a) => <Card key={a.id} a={a} full mine={a.userId === meId} />)}
        </div>
      </div>
    </div>
  );
}
