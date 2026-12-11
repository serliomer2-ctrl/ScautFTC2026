import React, { useEffect, useMemo, useState } from 'react';
import { LANGS, langName } from '../lib/languages.js';

/** Dil seçici: dil adları kendi dillerinde (çevrilmez) */
let READY = null; // çeviri dosyası hazır olan diller (public/i18n/_langs.json)
export default function LangPicker({ value = 'tr', onChange, compact = false }) {
  const [ready, setReady] = useState(READY);
  useEffect(() => {
    if (READY) return;
    fetch(new URL(`${import.meta.env.BASE_URL || '/'}i18n/_langs.json`, location.href).href)
      .then((r) => (r.ok ? r.json() : null))
      .then((l) => setReady((READY = new Set(Array.isArray(l) ? l : ['tr']))))
      .catch(() => setReady(new Set(['tr', value]))); // çevrimdışı: yalnızca seçili dil
  }, []);
  const opts = useMemo(() => {
    const list = LANGS.filter((c) => !ready || ready.has(c) || c === value).map((c) => [c, langName(c)]);
    const head = list.slice(0, 2); // Türkçe, English üstte
    return [...head, ...list.slice(2).sort((a, b) => a[1].localeCompare(b[1]))];
  }, [ready, value]);
  return (
    <label className={compact ? 'flex items-center gap-2' : 'grid gap-1'} translate="no">
      <span className={compact ? 'text-xl' : 'label mb-0'} aria-hidden={compact}>{compact ? '🌐' : `🌐 Dil / Language (${opts.length})`}</span>
      <select className={`input ${compact ? 'min-h-[44px] py-1 text-sm' : ''}`} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Dil / Language">
        {opts.map(([c, n]) => (
          <option key={c} value={c}>{n}</option>
        ))}
      </select>
      {!compact && value !== 'tr' && <span className="text-xs text-muted">Makine çevirisi · ilk seçimde internet gerekir, sonra çevrimdışı çalışır.</span>}
    </label>
  );
}
