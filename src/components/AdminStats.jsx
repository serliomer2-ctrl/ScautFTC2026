import React, { useEffect, useMemo, useState } from 'react';
import { adminCollect } from '../lib/tenancy.js';
import { isPractice } from '../lib/matchKind.js';

/**
 * Yönetici → 📊 İstatistik: tüm programın (bütün hesaplar, takımlar, odalar, kayıtlar) özeti.
 * Veriler bu cihazdaki güncel senkron kopyasından hesaplanır; anahtarı olmayan özel alanların
 * içi okunamaz, yalnızca kayıt sayısı ve boyutu sayılır.
 */
const DAY = 86400000;
const LIMIT = 50 * 1024 * 1024; // sunucudaki veri dosyası sınırı (worker MAX_FILE_BYTES)
const dayKey = (t) => new Date(t).toISOString().slice(0, 10);
const kb = (b) => (b > 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const fmtDay = (iso) => {
  try {
    return new Date(iso).toLocaleDateString('tr', { day: '2-digit', month: '2-digit' });
  } catch {
    return '';
  }
};
const kindOf = (r) => (r.kind ? r.kind : r.match ? 'match' : 'other');
const KIND_NAMES = { match: 'Maç kaydı', pit: 'Pit kaydı', task: 'Görev', stream: 'Yayın sonucu', activity: 'Etkinlik bildirimi', member: 'Üyelik', participant: 'Katılımcı', note: 'Not', color: 'Renk', board: 'Taktik tahtası', battery: 'Batarya', check: 'Kontrol listesi', issue: 'Arıza', debrief: 'Maç değerlendirmesi', announce: 'Ekip duyurusu', judgeqa: 'Jüri cevabı', plan: 'Plan maddesi', part: 'Yedek parça', evvideo: 'Maç videosu ayarı', other: 'Diğer' };

export default function AdminStats({ auth, rows, spaces }) {
  const [data, setData] = useState(null);
  const [err, setErr] = useState('');
  const [range, setRange] = useState(30);
  const load = async () => {
    setErr('');
    try {
      setData(await adminCollect(auth, spaces));
    } catch (x) {
      setErr(x.message || String(x));
    }
  };
  useEffect(() => {
    if (spaces?.length || rows) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces]);

  const s = useMemo(() => (data ? compute(data, rows || [], range) : null), [data, rows, range]);

  if (err) return <p className="rounded-xl bg-bad/15 p-3 text-sm text-bad">{err}</p>;
  if (!s) return <p className="card text-sm text-muted">📊 İstatistikler hesaplanıyor…</p>;

  const csv = () => {
    const head = ['Alan', 'Tür', 'Kişi', 'Maç', 'Pit', 'Görev', 'Okunamayan', 'Son etkinlik', 'Boyut (bayt)'];
    const lines = [head, ...s.perSpace.map((p) => [p.name, p.kindName, p.people, p.match, p.pit, p.task, p.locked, p.last || '', p.bytes])];
    const txt = '﻿' + lines.map((l) => l.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([txt], { type: 'text/csv;charset=utf-8' }));
    a.download = `biobuzz-istatistik-${dayKey(Date.now())}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };

  return (
    <div className="grid gap-4">
      <div className="flex items-center gap-2">
        <p className="flex-1 text-xs text-muted">Bu cihazdaki son senkron kopyasından hesaplandı · {s.lockedTotal ? `${s.lockedTotal} kayıt anahtarsız olduğu için okunamadı` : 'tüm alanlar okunabildi'}</p>
        <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={load}>↻</button>
        <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={csv}>⬇ CSV</button>
      </div>

      <Group title="👤 Hesaplar">
        <Tile n={s.accounts} l="toplam hesap" />
        <Tile n={s.active7} l="son 7 günde aktif" />
        <Tile n={s.new7} l="son 7 günde yeni" />
        <Tile n={s.banned} l="engelli" />
        <Tile n={s.mustChange} l="şifre yenileyecek" />
        <Tile n={s.scouters} l="kayıt giren kişi" />
      </Group>

      <Group title="🏠 Alanlar">
        <Tile n={s.teams} l="takım alanı" />
        <Tile n={s.shared} l="ortak oda" />
        <Tile n={s.publics} l="açık turnuva odası" />
        <Tile n={s.deletedRooms} l="silinmiş alan" />
        <Tile n={s.emptySpaces} l="boş alan" />
        <Tile n={s.messages} l="yönetici mesajı" />
      </Group>

      <Group title="📝 Scouting">
        <Tile n={s.kinds.match || 0} l="maç kaydı" />
        <Tile n={s.practice} l="pratik maç" />
        <Tile n={s.kinds.pit || 0} l="pit kaydı" />
        <Tile n={s.kinds.task || 0} l="görev" />
        <Tile n={s.kinds.stream || 0} l="yayın sonucu" />
        <Tile n={s.teamsScouted} l="farklı takım scout edildi" />
        <Tile n={s.matchesCovered} l="farklı maç numarası" />
        <Tile n={s.avgPerScouter} l="kişi başı maç kaydı" />
        <Tile n={s.photos} l="robot fotoğrafı" />
      </Group>

      <section className="card grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-bold">📈 Günlük maç + pit kaydı ({range} gün)</h3>
          <div className="flex gap-1">
            {[7, 30, 90].map((d) => (
              <button key={d} className={`min-h-[36px] whitespace-nowrap rounded-lg px-3 text-xs font-bold ${range === d ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setRange(d)}>
                {d} g
              </button>
            ))}
          </div>
        </div>
        <Bars data={s.daily} unit="kayıt" />
        <p className="text-xs text-muted">Toplam {s.dailyTotal} kayıt · en yoğun gün {s.peakDay ? `${fmtDay(s.peakDay.k)} (${s.peakDay.v})` : '—'}</p>
      </section>

      <section className="card grid gap-3">
        <h3 className="font-bold">🆕 Haftalık yeni hesap (12 hafta)</h3>
        <Bars data={s.weekly} unit="hesap" />
      </section>

      <section className="card grid gap-3">
        <h3 className="font-bold">🕒 Saatlere göre kayıt</h3>
        <Bars data={s.hours} unit="kayıt" />
        <p className="text-xs text-muted">En yoğun saat: {s.peakHour}</p>
      </section>

      <section className="card grid gap-2">
        <h3 className="font-bold">💾 Veri boyutu</h3>
        <div className="h-4 overflow-hidden rounded-full bg-raised" role="img" aria-label={`Sınırın %${s.usedPct} kadarı dolu`}>
          <div className={`h-full rounded-full ${s.usedPct > 80 ? 'bg-bad' : s.usedPct > 50 ? 'bg-warn' : 'bg-accent'}`} style={{ width: `${Math.max(1, s.usedPct)}%` }} />
        </div>
        <p className="text-sm">
          {kb(s.totalBytes)} / {kb(LIMIT)} · %{s.usedPct} dolu · {s.rooms} oda
        </p>
      </section>

      <Ranked title="🏅 En çok kayıt girenler" rows={s.topScouters} unit="kayıt" />
      <Ranked title="🤖 En çok scout edilen takımlar" rows={s.topTeams} unit="kayıt" prefix="#" />
      <Ranked title="🔥 En aktif alanlar" rows={s.topSpaces} unit="kayıt" />
      <Ranked title="🧩 Kayıt türleri" rows={s.kindRows} unit="" />

      <section className="card grid gap-2">
        <h3 className="font-bold">📋 Alan bazında</h3>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[520px] text-left text-xs">
            <thead className="text-muted">
              <tr>
                {['Alan', 'Tür', 'Kişi', 'Maç', 'Pit', 'Görev', '🔒', 'Son', 'Boyut'].map((h) => (
                  <th key={h} className="px-1 py-1 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {s.perSpace.map((p) => (
                <tr key={p.roomId} className="border-t border-line">
                  <td className="max-w-[140px] truncate px-1 py-1.5 font-semibold">{p.name}</td>
                  <td className="px-1">{p.kindName}</td>
                  <td className="px-1 tabular-nums">{p.people}</td>
                  <td className="px-1 tabular-nums">{p.match}</td>
                  <td className="px-1 tabular-nums">{p.pit}</td>
                  <td className="px-1 tabular-nums">{p.task}</td>
                  <td className="px-1 tabular-nums">{p.locked || ''}</td>
                  <td className="px-1">{p.last ? fmtDay(p.last) : '—'}</td>
                  <td className="px-1 tabular-nums">{kb(p.bytes)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function compute(data, rows, range) {
  const now = Date.now();
  const all = data.spaces.flatMap((sp) => sp.recs.map((r) => ({ ...r, _space: sp })));
  const kinds = {};
  for (const r of all) kinds[kindOf(r)] = (kinds[kindOf(r)] || 0) + 1;
  const matches = all.filter((r) => kindOf(r) === 'match');
  const time = (r) => {
    const t = Date.parse(r._at || r.updatedAt || r.createdAt || '');
    return Number.isFinite(t) ? t : null;
  };
  const scout = new Map();
  const lastBy = new Map();
  for (const r of all) {
    const who = String(r.scouter || '').trim();
    if (!who || !['match', 'pit'].includes(kindOf(r))) continue;
    scout.set(who, (scout.get(who) || 0) + 1);
    const t = time(r);
    if (t && t > (lastBy.get(who) || 0)) lastBy.set(who, t);
  }
  const teamsMap = new Map();
  for (const r of all) {
    const n = String(r.match?.teamNumber || r.team?.number || '').trim();
    if (n) teamsMap.set(n, (teamsMap.get(n) || 0) + 1);
  }
  // günlük seri
  const daily = [];
  const start = now - (range - 1) * DAY;
  const byDay = new Map();
  for (const r of all) {
    const t = time(r);
    if (!['match', 'pit'].includes(kindOf(r))) continue;
    if (t && t >= start - DAY) byDay.set(dayKey(t), (byDay.get(dayKey(t)) || 0) + 1);
  }
  for (let i = 0; i < range; i++) {
    const k = dayKey(start + i * DAY);
    daily.push({ k, l: fmtDay(k), v: byDay.get(k) || 0 });
  }
  const peakDay = daily.reduce((m, d) => (d.v > (m?.v || 0) ? d : m), null);
  // haftalık yeni hesap
  const weekly = [];
  for (let w = 11; w >= 0; w--) {
    const a = now - (w + 1) * 7 * DAY;
    const b = now - w * 7 * DAY;
    weekly.push({ k: String(w), l: fmtDay(a), v: rows.filter((r) => { const t = Date.parse(r.createdAt || ''); return t >= a && t < b; }).length });
  }
  // saat dağılımı
  const hours = Array.from({ length: 24 }, (_, h) => ({ k: String(h), l: `${String(h).padStart(2, '0')}`, v: 0 }));
  for (const r of all) {
    const t = time(r);
    if (t && ['match', 'pit'].includes(kindOf(r))) hours[new Date(t).getHours()].v++;
  }
  const ph = hours.reduce((m, h) => (h.v > m.v ? h : m), hours[0]);
  const perSpace = data.spaces.map((sp) => {
    const c = (k) => sp.recs.filter((r) => kindOf(r) === k).length;
    const last = sp.recs.reduce((m, r) => Math.max(m, time(r) || 0), 0);
    return {
      roomId: sp.roomId,
      name: sp.name,
      kindName: sp.kind === 'team' ? 'Takım' : sp.kind === 'shared' ? 'Ortak' : 'Açık',
      people: sp.people?.length || 0,
      match: c('match'),
      pit: c('pit'),
      task: c('task'),
      locked: sp.locked,
      last: last ? new Date(last).toISOString() : null,
      bytes: sp.bytes,
      total: sp.recs.length + sp.locked,
    };
  });
  const top = (m, n = 8) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([l, v]) => ({ l, v }));
  return {
    accounts: rows.length,
    active7: [...lastBy.values()].filter((t) => t > now - 7 * DAY).length,
    new7: rows.filter((r) => Date.parse(r.createdAt || '') > now - 7 * DAY).length,
    banned: rows.filter((r) => r.banned).length,
    mustChange: rows.filter((r) => r.mustChange).length,
    scouters: scout.size,
    teams: data.spaces.filter((x) => x.kind === 'team').length,
    shared: data.spaces.filter((x) => x.kind === 'shared').length,
    publics: data.spaces.filter((x) => x.kind === 'public').length,
    deletedRooms: data.deletedRooms,
    emptySpaces: perSpace.filter((p) => !p.total).length,
    messages: data.messages,
    kinds,
    practice: matches.filter((r) => isPractice(r.match?.matchNumber)).length,
    teamsScouted: teamsMap.size,
    matchesCovered: new Set(matches.map((r) => `${r._space.roomId}:${r.match?.matchNumber}`)).size,
    avgPerScouter: scout.size ? +(matches.length / scout.size).toFixed(1) : 0,
    photos: all.filter((r) => r.pit?.photo).length,
    daily,
    dailyTotal: daily.reduce((n, d) => n + d.v, 0),
    peakDay: peakDay?.v ? peakDay : null,
    weekly,
    hours,
    peakHour: ph.v ? `${ph.l}:00 (${ph.v})` : '—',
    totalBytes: data.totalBytes,
    usedPct: Math.min(100, Math.round((data.totalBytes / LIMIT) * 1000) / 10),
    rooms: data.rooms,
    topScouters: top(scout),
    topTeams: top(teamsMap),
    topSpaces: perSpace.filter((p) => p.total).sort((a, b) => b.total - a.total).slice(0, 8).map((p) => ({ l: p.name, v: p.total })),
    kindRows: Object.entries(kinds).sort((a, b) => b[1] - a[1]).map(([k, v]) => ({ l: KIND_NAMES[k] || k, v })),
    lockedTotal: data.spaces.reduce((n, sp) => n + sp.locked, 0),
    perSpace: perSpace.sort((a, b) => b.total - a.total),
  };
}

function Group({ title, children }) {
  return (
    <section className="grid gap-2">
      <h3 className="text-sm font-bold text-muted">{title}</h3>
      <div className="grid grid-cols-3 gap-2">{children}</div>
    </section>
  );
}
function Tile({ n, l }) {
  return (
    <div className="rounded-2xl bg-surface p-3 text-center">
      <div className="text-2xl font-extrabold tabular-nums">{n}</div>
      <div className="text-[11px] leading-tight text-muted">{l}</div>
    </div>
  );
}

/** Tek serili çubuk grafik: dokununca / üzerine gelince değeri gösterir */
function Bars({ data, unit }) {
  const [hi, setHi] = useState(null);
  const max = Math.max(1, ...data.map((d) => d.v));
  const cur = hi != null ? data[hi] : null;
  const step = Math.ceil(data.length / 6);
  return (
    <div className="grid gap-1">
      <div className="h-5 text-xs font-semibold tabular-nums">{cur ? `${cur.l}: ${cur.v} ${unit}` : <span className="text-muted">En yüksek: {max} {unit}</span>}</div>
      <div className="flex h-32 items-end gap-[2px] border-b border-line" onPointerLeave={() => setHi(null)}>
        {data.map((d, i) => (
          <button
            key={d.k}
            type="button"
            className="group flex h-full min-w-0 flex-1 items-end"
            onPointerEnter={() => setHi(i)}
            onClick={() => setHi(i)}
            aria-label={`${d.l}: ${d.v} ${unit}`}
          >
            <span
              className={`block w-full rounded-t ${hi === i ? 'bg-fg' : 'bg-accent'}`}
              style={{ height: d.v ? `${Math.max(3, (d.v / max) * 100)}%` : '0' }}
            />
          </button>
        ))}
      </div>
      <div className="flex gap-[2px] text-[10px] text-muted">
        {data.map((d, i) => (
          <span key={d.k} className="min-w-0 flex-1 overflow-visible whitespace-nowrap">{i % step === 0 ? d.l : ''}</span>
        ))}
      </div>
    </div>
  );
}

function Ranked({ title, rows, unit, prefix = '' }) {
  const max = Math.max(1, ...rows.map((r) => r.v));
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">{title}</h3>
      {!rows.length && <p className="text-sm text-muted">Henüz veri yok.</p>}
      {rows.map((r, i) => (
        <div key={r.l} className="grid grid-cols-[1.5rem_minmax(0,9rem)_1fr_auto] items-center gap-2 text-sm">
          <span className="text-xs text-muted">{i + 1}.</span>
          <span className="truncate font-semibold">{prefix}{r.l}</span>
          <span className="h-2.5 overflow-hidden rounded-full bg-raised">
            <span className="block h-full rounded-full bg-accent" style={{ width: `${(r.v / max) * 100}%` }} />
          </span>
          <span className="tabular-nums text-xs">{r.v}{unit ? ` ${unit}` : ''}</span>
        </div>
      ))}
    </section>
  );
}
