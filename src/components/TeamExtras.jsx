import React, { useEffect, useMemo, useState } from 'react';
import { cachedPastSeasons, cachedTeamAwards, cachedTeamSeason, loadPastSeasons, loadTeamAwards, loadTeamSeason } from '../lib/ftcscout.js';

/**
 * Takım sayfası ekleri (🤖 Takım gezgini): ödüller, puan kalemlerine göre katkı, maç puanı grafiği,
 * partner/rakip analizi, geçmiş sezonlar ve iki takımı karşılaştırma. Veriler FTCScout'tan.
 */

const AWARD = {
  Winner: ['🏆', 'Şampiyon ittifak'],
  Finalist: ['🥈', 'Finalist ittifak'],
  Inspire: ['🌟', 'Inspire Ödülü'],
  Think: ['🧠', 'Think Ödülü'],
  Connect: ['🤝', 'Connect Ödülü'],
  Innovate: ['💡', 'Innovate Ödülü'],
  Control: ['🎮', 'Control Ödülü'],
  Motivate: ['🔥', 'Motivate Ödülü'],
  Design: ['✏️', 'Design Ödülü'],
  Reach: ['📣', 'Reach Ödülü'],
  Sustain: ['🌱', 'Sustain Ödülü'],
  Promote: ['📣', 'Promote Ödülü'],
  Compass: ['🧭', 'Compass Ödülü'],
  JudgesChoice: ['⚖️', 'Jüri Özel Ödülü'],
  DeansListFinalist: ['🎓', 'Dean’s List Finalisti'],
  DeansListSemiFinalist: ['🎓', 'Dean’s List Yarı Finalisti'],
  DeansListWinner: ['🎓', 'Dean’s List Kazananı'],
  DivisionWinner: ['🏆', 'Bölüm Şampiyonu'],
  DivisionFinalist: ['🥈', 'Bölüm Finalisti'],
  TopRanked: ['🥇', 'Sıralama Lideri'],
};
export function awardLabel(a) {
  const [icon, name] = AWARD[a.type] || ['🏅', `${String(a.type).replace(/([a-z])([A-Z])/g, '$1 $2')} Ödülü`];
  const place = a.place && !/^(Winner|Finalist)$/.test(a.type) ? ` (${a.place}.)` : '';
  return { icon, text: `${name}${place}${a.person ? ` – ${a.person}` : ''}` };
}

export function AwardsList({ n }) {
  const [list, setList] = useState(() => cachedTeamAwards(n));
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    loadTeamAwards(n)
      .then((l) => !off && setList(l))
      .catch((e) => !off && !list && setErr(e.message));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n]);
  const bySeason = useMemo(() => {
    const m = {};
    for (const a of list || []) (m[a.season] ||= []).push(a);
    return Object.entries(m).sort((a, b) => b[0] - a[0]);
  }, [list]);
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">🏅 Ödüller{list ? ` (${list.length})` : ''}</h3>
      {!list && !err && <p className="text-sm text-muted">Yükleniyor…</p>}
      {err && <p className="text-sm text-bad">{err}</p>}
      {list && !list.length && <p className="text-sm text-muted">FTCScout’ta kayıtlı ödülü yok.</p>}
      {bySeason.map(([s, as]) => (
        <div key={s} className="grid gap-1">
          <span className="text-xs font-bold text-muted">{s}-{Number(s) + 1}</span>
          {as.map((a, i) => {
            const l = awardLabel(a);
            return (
              <div key={i} className="flex items-center gap-2 rounded-xl bg-raised p-2 text-sm">
                <span className="text-lg">{l.icon}</span>
                <span className="min-w-0 flex-1">{l.text}</span>
                <span className="text-xs text-muted">{a.event}</span>
              </div>
            );
          })}
        </div>
      ))}
    </section>
  );
}

/** "autoArtifactClassifiedPoints" → "Artifact Classified" ve aşama */
const PHASE = [
  [/^auto/, 'Oto'],
  [/^dc/, 'TeleOp'],
  [/^eg/, 'Endgame'],
];
function partLabel(k) {
  const ph = PHASE.find(([re]) => re.test(k));
  const rest = k
    .replace(/^(auto|dc|eg)/, '')
    .replace(/Points$/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .trim();
  return { phase: ph ? ph[1] : '', name: rest || 'Toplam' };
}
const HEAD = ['autoPoints', 'dcPoints', 'egPoints'];

export function OprBreakdown({ events = [] }) {
  const withParts = events.filter((e) => e.oprParts && Object.keys(e.oprParts).length);
  const [pick, setPick] = useState('avg');
  if (!withParts.length) return null;
  let parts;
  if (pick === 'avg') {
    parts = {};
    for (const e of withParts) for (const [k, v] of Object.entries(e.oprParts)) parts[k] = (parts[k] || 0) + (v || 0) / withParts.length;
  } else parts = withParts.find((e) => e.code === pick)?.oprParts || {};
  const head = HEAD.filter((k) => parts[k] != null);
  const detail = Object.entries(parts)
    .filter(([k, v]) => /Points$/.test(k) && !HEAD.includes(k) && !/^(total|penalty|majors|minors)/i.test(k) && !/Individual|Np$/.test(k) && v > 0.05)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 14);
  const max = Math.max(...detail.map(([, v]) => v), 1);
  const r1 = (v) => Math.round(v * 10) / 10;
  return (
    <section className="card grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">📊 Puan katkısı (OPR dökümü)</h3>
        <select className="input max-w-[11rem] py-1 text-sm" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Etkinlik">
          <option value="avg">Sezon ortalaması</option>
          {withParts.map((e) => (
            <option key={e.code} value={e.code}>{e.name || e.code}</option>
          ))}
        </select>
      </div>
      <p className="text-xs text-muted">Takımın maç başına ittifaka kattığı tahmini puan, puan kalemlerine göre (cezasız).</p>
      {head.length > 0 && (
        <div className="grid grid-cols-3 gap-2 text-center">
          {head.map((k) => (
            <div key={k} className="rounded-xl bg-raised p-2">
              <div className="text-lg font-extrabold tabular-nums">{r1(parts[k])}</div>
              <div className="text-[11px] text-muted">{partLabel(k).phase}</div>
            </div>
          ))}
        </div>
      )}
      <div className="grid gap-1">
        {detail.map(([k, v]) => {
          const l = partLabel(k);
          return (
            <div key={k} className="grid grid-cols-[minmax(0,9.5rem)_1fr_2.6rem] items-center gap-2 text-xs" title={`${l.phase} · ${l.name}: ${r1(v)} puan`}>
              <span className="truncate"><span className="text-muted">{l.phase}</span> {l.name}</span>
              <span className="h-3 rounded-r bg-surface">
                <span className="block h-3 rounded-r-[4px] bg-accent" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />
              </span>
              <span className="text-right font-bold tabular-nums">{r1(v)}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Oynanan maçlar (kronolojik): takımın ittifak puanı, sonuç, partner ve rakipler */
export function teamGames(matches, n) {
  return matches
    .filter((m) => m.played && m.red.score != null && [...m.red.teams, ...m.blue.teams].includes(n))
    .sort((a, b) => (a.time || '').localeCompare(b.time || ''))
    .map((m) => {
      const red = m.red.teams.includes(n);
      const us = red ? m.red : m.blue;
      const them = red ? m.blue : m.red;
      return { m, us: us.score, them: them.score, auto: us.auto, tele: us.tele, res: us.score > them.score ? 'G' : us.score < them.score ? 'M' : 'B', partners: us.teams.filter((t) => t !== n), opps: them.teams };
    });
}

export function ScoreTrend({ games, onMatch }) {
  const [hover, setHover] = useState(null);
  if (games.length < 2) return null;
  const pts = games.map((g) => g.us);
  const max = Math.max(...pts, 1);
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const sorted = [...pts].sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  const half = Math.max(1, Math.floor(games.length / 2));
  const early = avg(pts.slice(0, half));
  const late = avg(pts.slice(-half));
  const autoAvg = avg(games.map((g) => g.auto).filter((x) => x != null));
  const teleAvg = avg(games.map((g) => g.tele).filter((x) => x != null));
  const h = hover != null ? games[hover] : null;
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">📈 Maç puanları ({games.length} maç)</h3>
      <div className="grid grid-cols-4 gap-2 text-center text-xs">
        {[
          ['Ortalama', avg(pts)],
          ['Ortanca', median],
          ['En yüksek', Math.max(...pts)],
          ['Gelişim', late != null && early != null ? `${late - early >= 0 ? '+' : ''}${late - early}` : '–'],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl bg-raised p-2">
            <div className="text-base font-extrabold tabular-nums">{v ?? '–'}</div>
            <div className="text-[11px] text-muted">{l}</div>
          </div>
        ))}
      </div>
      <div className="relative">
        <div className="flex h-32 items-end gap-[2px] border-b border-line" role="img" aria-label={`Maç başına ittifak puanı, en yüksek ${max}`}>
          {games.map((g, i) => (
            <button
              key={g.m.key}
              type="button"
              className="flex h-full min-w-[6px] flex-1 items-end"
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onFocus={() => setHover(i)}
              onBlur={() => setHover(null)}
              onClick={() => onMatch?.(g.m)}
              aria-label={`${g.m.label}: ${g.us}–${g.them} ${g.res === 'G' ? 'galibiyet' : g.res === 'M' ? 'mağlubiyet' : 'beraberlik'}`}
            >
              <span className={`block w-full rounded-t-[4px] ${hover === i ? 'bg-fg' : g.res === 'M' ? 'bg-accent/45' : 'bg-accent'}`} style={{ height: `${Math.max(3, (g.us / max) * 100)}%` }} />
            </button>
          ))}
        </div>
        <div className="flex gap-[2px] text-center text-[9px] text-muted" aria-hidden="true">
          {games.map((g) => (
            <span key={g.m.key} className={`min-w-[6px] flex-1 ${g.res === 'G' ? 'font-bold text-fg' : ''}`}>{games.length <= 24 ? g.res : ''}</span>
          ))}
        </div>
        {h && (
          <div className="pointer-events-none absolute left-1/2 top-0 -translate-x-1/2 rounded-lg bg-surface px-2 py-1 text-xs shadow-lg ring-1 ring-line">
            <b>{h.m.label}</b> · {h.us}–{h.them} · {h.res === 'G' ? 'Galibiyet' : h.res === 'M' ? 'Mağlubiyet' : 'Beraberlik'}
            {h.auto != null ? ` · oto ${h.auto}` : ''}
          </div>
        )}
      </div>
      <p className="text-xs text-muted">
        Çubuk: ittifakın maç puanı (soluk = mağlubiyet, altta G/M/B). Ortalama oto {autoAvg ?? '–'} · TeleOp {teleAvg ?? '–'}. Gelişim: son yarı ile ilk yarının ortalama farkı. Çubuğa dokununca maç açılır.
      </p>
    </section>
  );
}

export function PartnersOpponents({ games, names = {}, onTeam }) {
  const agg = (key) => {
    const m = {};
    for (const g of games)
      for (const t of g[key]) {
        const x = (m[t] ||= { t, n: 0, w: 0, pts: 0 });
        x.n++;
        if (g.res === 'G') x.w++;
        x.pts += g.us;
      }
    return Object.values(m);
  };
  const partners = agg('partners').sort((a, b) => b.n - a.n || b.w - a.w).slice(0, 6);
  const opps = agg('opps')
    .filter((x) => x.n - x.w > 0)
    .sort((a, b) => b.n - b.w - (a.n - a.w) || b.n - a.n)
    .slice(0, 6);
  if (!games.length) return null;
  const Row = ({ x, kind }) => (
    <button type="button" className="flex items-center gap-2 rounded-xl bg-raised p-2 text-left text-sm" onClick={() => onTeam?.(x.t)}>
      <b className="tabular-nums">#{x.t}</b>
      <span className="min-w-0 flex-1 truncate text-xs text-muted">{names[x.t]?.name || ''}</span>
      <span className="text-xs tabular-nums">{kind === 'p' ? `${x.n} maç · ${x.w} G · ort. ${Math.round(x.pts / x.n)}` : `${x.n} maç · ${x.n - x.w} kayıp`}</span>
    </button>
  );
  return (
    <section className="card grid gap-3 sm:grid-cols-2">
      <div className="grid content-start gap-1">
        <h3 className="font-bold">🤝 En çok birlikte oynadığı</h3>
        {partners.map((x) => (
          <Row key={x.t} x={x} kind="p" />
        ))}
      </div>
      <div className="grid content-start gap-1">
        <h3 className="font-bold">⚔️ En çok kaybettiği rakipler</h3>
        {opps.length ? opps.map((x) => <Row key={x.t} x={x} kind="o" />) : <p className="text-sm text-muted">Kaybettiği maç yok.</p>}
      </div>
    </section>
  );
}

export function PastSeasons({ n, rookie, season }) {
  const [rows, setRows] = useState(() => cachedPastSeasons(n));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const from = Math.max(2019, Number(rookie) - 1 || 2019);
  const to = Number(season) - 1;
  if (to < from && !rows?.length) return null;
  const load = async () => {
    setBusy(true);
    setErr('');
    try {
      setRows(await loadPastSeasons(n, from, to));
    } catch (e) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="card grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 className="font-bold">🗓 Geçmiş sezonlar</h3>
        <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm" disabled={busy} onClick={load}>{busy ? '⏳' : rows ? '↻ Yenile' : 'Getir'}</button>
      </div>
      {err && <p className="text-sm text-bad">{err}</p>}
      {rows && !rows.length && <p className="text-sm text-muted">Önceki sezonlarda kaydı yok.</p>}
      {rows?.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-muted">
                <th className="py-1">Sezon</th>
                <th>Etkinlik</th>
                <th>G-M-B</th>
                <th>En iyi sıra</th>
                <th className="text-right">Dünya OPR</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.season} className="border-t border-line">
                  <td className="py-1.5 font-bold">{r.season}-{String(r.season + 1).slice(2)}</td>
                  <td>{r.events}</td>
                  <td className="tabular-nums">{r.w}-{r.l}-{r.t}</td>
                  <td>{r.best ? `${r.best}.` : '–'}</td>
                  <td className="text-right tabular-nums">{r.opr ?? '–'}{r.rank ? <span className="block text-[11px] text-muted">{r.rank}. / {r.count}</span> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** İki takımı yan yana karşılaştır (+ aynı maçlarda birlikte/karşı karşıya oynadıkları) */
export function CompareTeams({ a, season, allMatches = [], names = {} }) {
  const [b, setB] = useState('');
  const [input, setInput] = useState('');
  const [da, setDa] = useState(() => cachedTeamSeason(season, a));
  const [db, setDb] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    if (!b) return;
    let off = false;
    setBusy(true);
    setErr('');
    Promise.all([loadTeamSeason(season, a), loadTeamSeason(season, b)])
      .then(([x, y]) => !off && (setDa(x), setDb(y)))
      .catch((e) => !off && setErr(e.message))
      .finally(() => !off && setBusy(false));
    return () => {
      off = true;
    };
  }, [a, b, season]);
  const sum = (d) => {
    const ev = d?.events || [];
    const r = ev.reduce((x, e) => ({ w: x.w + (e.wins || 0), l: x.l + (e.losses || 0), t: x.t + (e.ties || 0) }), { w: 0, l: 0, t: 0 });
    const ranks = ev.map((e) => e.rank).filter((x) => x != null);
    const oprs = ev.map((e) => e.opr).filter((x) => x != null);
    return { ...r, events: ev.length, best: ranks.length ? Math.min(...ranks) : null, bestOpr: oprs.length ? Math.max(...oprs) : null };
  };
  const sa = sum(da);
  const sb = sum(db);
  const rows = [
    ['Dünya OPR', da?.quick?.tot?.value, db?.quick?.tot?.value, 1],
    ['Dünya sırası', da?.quick?.tot?.rank, db?.quick?.tot?.rank, -1],
    ['Oto', da?.quick?.auto?.value, db?.quick?.auto?.value, 1],
    ['TeleOp', da?.quick?.dc?.value, db?.quick?.dc?.value, 1],
    ['Endgame', da?.quick?.eg?.value, db?.quick?.eg?.value, 1],
    ['Etkinlik', sa.events, sb.events, 0],
    ['Galibiyet', sa.w, sb.w, 1],
    ['Mağlubiyet', sa.l, sb.l, -1],
    ['En iyi sıra', sa.best, sb.best, -1],
    ['En iyi etkinlik OPR', sa.bestOpr, sb.bestOpr, 1],
  ];
  const h2h = b
    ? allMatches.filter((m) => m.played && m.red.score != null && [...m.red.teams, ...m.blue.teams].includes(a) && [...m.red.teams, ...m.blue.teams].includes(b))
    : [];
  const together = h2h.filter((m) => (m.red.teams.includes(a) && m.red.teams.includes(b)) || (m.blue.teams.includes(a) && m.blue.teams.includes(b)));
  const against = h2h.filter((m) => !together.includes(m));
  const aWins = against.filter((m) => (m.red.teams.includes(a) ? m.red.score > m.blue.score : m.blue.score > m.red.score)).length;
  const togWins = together.filter((m) => (m.red.teams.includes(a) ? m.red.score > m.blue.score : m.blue.score > m.red.score)).length;
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">⚖️ Karşılaştır</h3>
      <form
        className="grid grid-cols-[1fr_auto] gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          const v = input.replace(/\D/g, '');
          if (v && v !== a) setB(v);
        }}
      >
        <input className="input" inputMode="numeric" placeholder={`#${a} ile karşılaştırılacak takım no`} value={input} onChange={(e) => setInput(e.target.value)} aria-label="Karşılaştırılacak takım" />
        <button type="submit" className="btn-primary px-4" disabled={busy}>{busy ? '⏳' : 'Karşılaştır'}</button>
      </form>
      {err && <p className="text-sm text-bad">{err}</p>}
      {b && db && (
        <>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-muted">
                <th />
                <th className="text-right">#{a}</th>
                <th className="text-right">#{b}{names[b]?.name ? <span className="block font-normal">{names[b].name}</span> : db.info?.name ? <span className="block font-normal">{db.info.name}</span> : null}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(([l, x, y, dir]) => {
                const better = dir && x != null && y != null && x !== y ? ((x > y) === (dir > 0) ? 'a' : 'b') : null;
                return (
                  <tr key={l} className="border-t border-line">
                    <td className="py-1.5 text-muted">{l}</td>
                    <td className={`text-right tabular-nums ${better === 'a' ? 'font-extrabold' : ''}`}>{x ?? '–'}{better === 'a' ? ' ▲' : ''}</td>
                    <td className={`text-right tabular-nums ${better === 'b' ? 'font-extrabold' : ''}`}>{y ?? '–'}{better === 'b' ? ' ▲' : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="rounded-xl bg-raised p-2 text-sm">
            {h2h.length
              ? `Bu sezon aynı maçta ${h2h.length} kez: birlikte ${together.length} (${togWins} G), karşı karşıya ${against.length} (#${a} ${aWins} – ${against.length - aWins} #${b}).`
              : `Bu sezon #${a}’nın etkinliklerinde aynı maçta oynamadılar.`}
          </p>
        </>
      )}
    </section>
  );
}
