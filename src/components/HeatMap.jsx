import React, { useMemo, useState } from 'react';
import { FIELD_IMAGE } from '../lib/field.js';
import { Segmented } from './ui.jsx';

/**
 * Saha ısı haritası – tüm maç kayıtlarındaki skor noktaları (fieldMap.shots) 12×12 ızgarada yoğunluk olarak.
 * Mavi ittifak kayıtları 180° aynalanır (hepsi Kırmızı bakış açısında). Ortak odada tüm takımların verisi birleşir.
 */
const N = 12;
export default function HeatMap({ records }) {
  const [phase, setPhase] = useState('all');
  const [team, setTeam] = useState('');
  const teams = useMemo(() => [...new Set(records.filter((r) => r.fieldMap?.shots?.length).map((r) => String(r.match.teamNumber)))].sort((a, b) => a - b), [records]);
  const { grid, max, total } = useMemo(() => {
    const g = Array.from({ length: N * N }, () => 0);
    let t = 0;
    for (const r of records) {
      if (team && String(r.match.teamNumber) !== team) continue;
      for (const s of r.fieldMap?.shots || []) {
        if (phase !== 'all' && s.p !== phase) continue;
        const x = r.match.alliance === 'blue' ? 1 - s.x : s.x;
        const y = r.match.alliance === 'blue' ? 1 - s.y : s.y;
        g[Math.min(N - 1, Math.floor(y * N)) * N + Math.min(N - 1, Math.floor(x * N))]++;
        t++;
      }
    }
    return { grid: g, max: Math.max(1, ...g), total: t };
  }, [records, phase, team]);

  return (
    <section className="card grid gap-3">
      <h2 className="text-lg font-bold">🔥 Saha Isı Haritası</h2>
      <Segmented
        options={[
          { value: 'all', label: 'Tümü' },
          { value: 'a', label: 'Otonom' },
          { value: 't', label: 'TeleOp' },
        ]}
        value={phase}
        onChange={(v) => v && setPhase(v)}
      />
      <select className="input" value={team} onChange={(e) => setTeam(e.target.value)}>
        <option value="">Tüm takımlar</option>
        {teams.map((t) => <option key={t} value={t}>#{t}</option>)}
      </select>
      <svg viewBox="0 0 100 100" className="w-full rounded-xl border-2 border-line bg-raised" role="img" aria-label="Skor yoğunluğu">
        {FIELD_IMAGE && <image href={`./${FIELD_IMAGE}`} x="0" y="0" width="100" height="100" preserveAspectRatio="none" opacity="0.55" />}
        {grid.map((v, i) =>
          v ? (
            <rect key={i} x={(i % N) * (100 / N)} y={Math.floor(i / N) * (100 / N)} width={100 / N} height={100 / N} fill="rgb(239 68 68)" opacity={0.15 + 0.7 * (v / max)}>
              <title>{v} skor</title>
            </rect>
          ) : null,
        )}
        <rect x="0" y="98" width="100" height="2" fill="rgb(var(--alliance-red))" />
      </svg>
      <p className="text-xs text-muted">{total} skor noktası · Kırmızı sürücü duvarı altta (mavi kayıtlar aynalandı). Koyu = sık skor.</p>
    </section>
  );
}
