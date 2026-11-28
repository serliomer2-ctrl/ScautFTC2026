import React, { useState } from 'react';
import { pushToSpace } from '../lib/tenancy.js';
import { syncNow } from '../lib/store.js';

/**
 * Kendi takım alanından ortak odaya veri aktarımı. Varsayılan: yalnızca maç + pit verisi paylaşılır;
 * Picklist ve görevler TAKIMDA kalır. Picklist isteğe bağlı olarak salt-okunur anlık kopya şeklinde paylaşılır.
 * Aynı kayıt tekrar aktarılırsa güncellenir (aynı id), çoğalmaz.
 */
export default function ShareToRoom({ auth, team, records, pitRecords, flash }) {
  const rooms = auth.spaces.filter((s) => s.kind === 'shared');
  const [target, setTarget] = useState(rooms[0]?.roomId || '');
  const [what, setWhat] = useState({ matches: true, pits: true, photos: false, picklist: false });
  const [scope, setScope] = useState('team');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  if (!rooms.length) return null;

  const scoutTeam = { number: team.teamNumber, name: team.teamName };
  const matchList = scope === 'mine' ? records.filter((r) => r.scouterId === auth.userId) : records;

  async function share() {
    const space = rooms.find((s) => s.roomId === target);
    if (!space) return;
    setBusy(true);
    let n = 0;
    try {
      if (what.matches) for (const r of matchList) (await pushToSpace(space, { ...r, scoutTeam: r.scoutTeam || scoutTeam, teamCode: r.teamCode || team.roomId, sharedFrom: scoutTeam })), n++;
      if (what.pits)
        for (const p of pitRecords) (await pushToSpace(space, { ...p, pit: { ...p.pit, photo: what.photos ? p.pit?.photo : undefined }, scoutTeam, sharedFrom: scoutTeam })), n++;
      if (what.picklist) {
        let pl = null;
        try {
          pl = JSON.parse(localStorage.getItem(`bb2.picklist.${team.roomId}`));
        } catch { /* yok */ }
        if (pl?.order?.length) {
          await pushToSpace(space, { id: `note:picklist:${team.teamNumber}`, kind: 'note', noteType: 'picklist', team: scoutTeam, order: pl.order, status: pl.status || {}, weights: pl.weights, by: auth.adSoyad, updatedAt: new Date().toISOString() });
          n++;
        }
      }
      syncNow().catch(() => {});
      setDone(n);
      flash(`${n} kayıt “${space.name}” odasına aktarıldı`);
    } catch (e) {
      flash(e.message, 'error');
    } finally {
      setBusy(false);
    }
  }

  const Tog = ({ k, label }) => (
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" className="h-5 w-5" checked={what[k]} onChange={(e) => setWhat({ ...what, [k]: e.target.checked })} /> {label}
    </label>
  );

  return (
    <section className="card grid gap-3">
      <h2 className="text-lg font-bold">🤝 Ortak Odaya Aktar</h2>
      <p className="-mt-2 text-xs text-muted">Seçtiğiniz veri odadaki takımlarla paylaşılır. Picklist ve görevler siz seçmedikçe takımınızda kalır.</p>
      <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
        {rooms.map((s) => <option key={s.roomId} value={s.roomId}>{s.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        {[
          ['team', `Takımın tüm maçları (${records.length})`],
          ['mine', `Yalnızca benimkiler (${records.filter((r) => r.scouterId === auth.userId).length})`],
        ].map(([k, l]) => (
          <button key={k} onClick={() => setScope(k)} className={`btn min-h-[44px] border-2 px-1 text-xs ${scope === k ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`}>{l}</button>
        ))}
      </div>
      <div className="grid gap-1.5">
        <Tog k="matches" label="Maç gözlemleri" />
        <Tog k="pits" label={`Pit incelemeleri (${pitRecords.length})`} />
        {what.pits && <Tog k="photos" label="…robot fotoğraflarıyla birlikte" />}
        <Tog k="picklist" label="🔒 Picklist sıralamamız (salt-okunur kopya)" />
      </div>
      <button className="btn-primary min-h-[52px]" disabled={busy || !target} onClick={share}>{busy ? '⏳ Aktarılıyor…' : '📤 Odaya Aktar'}</button>
      {done != null && <p className="text-sm text-ok">✓ {done} kayıt aktarıldı. Odada birleştirilmiş istatistikler güncellenir.</p>}
    </section>
  );
}

/** Ortak odada takımların paylaştığı picklist kopyaları */
export function SharedPicklists({ notes, stats }) {
  const lists = notes.filter((n) => n.noteType === 'picklist');
  if (!lists.length) return null;
  const name = (n) => stats.find((t) => t.num === n)?.name || '';
  return (
    <section className="card mt-4 grid gap-3">
      <h2 className="text-lg font-bold">📋 Takımların Paylaştığı Listeler</h2>
      {lists.map((l) => (
        <div key={l.id} className="grid gap-1 rounded-2xl bg-raised p-3">
          <div className="flex items-baseline gap-2">
            <b>#{l.team?.number} {l.team?.name}</b>
            <span className="ml-auto text-[11px] text-muted">{l.by} · {new Date(l.updatedAt).toLocaleString('tr-TR', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</span>
          </div>
          <ol className="grid gap-0.5 text-sm">
            {l.order.slice(0, 12).map((n, i) => (
              <li key={n} className={l.status?.[n] === 'crossed' ? 'text-muted line-through' : ''}>
                <span className="inline-block w-6 text-muted">{i + 1}.</span>#{n} <span className="text-xs text-muted">{name(n)}</span>
                {l.status?.[n] === 'picked' && <span className="ml-1 text-xs text-ok">✓</span>}
              </li>
            ))}
          </ol>
        </div>
      ))}
    </section>
  );
}
