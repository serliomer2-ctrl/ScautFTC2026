import React, { useEffect, useMemo, useState } from 'react';
import { cachedEvent, cachedTeamNames, cachedTeamSeason, lastEventPref, loadEvent, loadTeamNames, loadTeamSeason } from '../lib/ftcscout.js';
import { useFtcEvent } from './FtcScoutInfo.jsx';
import { findEventVideos } from '../lib/ytfind.js';
import { AwardsList, CompareTeams, OprBreakdown, PartnersOpponents, PastSeasons, ScoreTrend, awardLabel, teamGames } from './TeamExtras.jsx';
import { cachedEventAwards, loadEventAwards } from '../lib/ftcscout.js';
import { eventSigma, predictMatch, predictTeams, predictionAccuracy } from '../lib/predict.js';

/**
 * 🏟 Etkinlik gezgini (The Blue Alliance benzeri):
 *   takımlar → takım sayfası (FTCScout bilgisi + bu etkinlikteki maçları) → maç sayfası (skor dökümü + video)
 * FTC yayınları gün boyu tek parça olduğu için maç videosu, tek bir "bu maç videoda şu anda başladı" işaretinden
 * ve FTCScout'taki gerçek maç başlama saatlerinden hesaplanır (YouTube ?start=). Video ayarları ekipçe paylaşılır
 * (oda kaydı kind:'evvideo').
 */
const LEAD = 10; // maç başlamadan kaç saniye önceden açılsın
const defaultSeason = () => {
  const d = new Date();
  return d.getMonth() >= 7 ? d.getFullYear() : d.getFullYear() - 1;
};
const rand = () => Math.random().toString(36).slice(2, 10);
const hm = (iso) => {
  try {
    return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};
const fmtSec = (s) => {
  s = Math.max(0, Math.round(s));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const x = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`;
};
/** "1:02:03", "62:03", "3723", "1h2m3s" → saniye */
export function parseTime(t) {
  const s = String(t || '').trim().toLowerCase();
  if (!s) return null;
  const hms = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s?)?$/);
  if (hms && (hms[1] || hms[2] || hms[3])) return (+hms[1] || 0) * 3600 + (+hms[2] || 0) * 60 + (+hms[3] || 0);
  const parts = s.split(':').map((x) => Number(x));
  if (parts.some((x) => !Number.isFinite(x))) return null;
  return parts.reduce((a, b) => a * 60 + b, 0);
}
/** YouTube linkinden video kimliği ve (varsa) ?t= başlangıç saniyesi */
export function parseYouTube(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  let id = null;
  if (host === 'youtu.be') id = u.pathname.slice(1).split('/')[0];
  else if (host.endsWith('youtube.com')) id = u.searchParams.get('v') || (u.pathname.match(/^\/(live|embed|shorts)\/([\w-]{6,})/) || [])[2];
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const t = u.searchParams.get('t') || u.searchParams.get('start');
  return { id, t: t != null ? parseTime(t) : null };
}
/** Bir maç için en uygun video ve videodaki saniye */
export function videoFor(videos, m) {
  const t = Date.parse(m?.time || '');
  if (!t) return null;
  let best = null;
  for (const v of videos) {
    const a = Date.parse(v.anchorAt || '');
    if (!a || !Number.isFinite(v.anchorSec)) continue;
    const sec = v.anchorSec + (t - a) / 1000;
    if (sec < -60) continue; // bu video o maçtan sonra başlamış
    if (v.durationSec && sec > v.durationSec + 60) continue; // video o maçtan önce bitmiş
    const d = Math.abs(t - a);
    if (!best || d < best.d) best = { v, sec: Math.max(0, Math.round(sec - LEAD)), d };
  }
  return best;
}

function Score({ side, color, win, onTeam, names }) {
  return (
    <div className={`grid gap-1 rounded-xl p-2 ${color === 'red' ? 'bg-red-alliance/15' : 'bg-blue-alliance/15'} ${win ? 'ring-2 ring-ok' : ''}`}>
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex flex-wrap gap-1">
          {side.teams.map((t) => (
            <button key={t} type="button" className="rounded-lg bg-raised px-2 py-1 text-sm font-bold" onClick={() => onTeam?.(t)} title={names?.[t]?.name || ''}>
              #{t}
            </button>
          ))}
        </div>
        <b className={`text-3xl tabular-nums ${color === 'red' ? 'text-red-alliance' : 'text-blue-alliance'}`}>{side.score ?? '–'}</b>
      </div>
      {side.score != null && <div className="text-xs text-muted">Oto {side.auto ?? '–'} · TeleOp {side.tele ?? '–'} · ceza +{side.pen ?? 0}{side.bonusRp?.length ? ` · ${side.bonusRp.length} bonus RP` : ''}</div>}
    </div>
  );
}

function MatchRow({ m, onOpen, mine, hasVideo }) {
  const rw = m.played && m.red.score != null && m.red.score > m.blue.score;
  const bw = m.played && m.blue.score != null && m.blue.score > m.red.score;
  return (
    <button type="button" onClick={() => onOpen(m)} className="grid w-full grid-cols-[4.6rem_1fr_auto] items-center gap-2 rounded-xl bg-raised p-2 text-left">
      <span className="text-sm font-extrabold">{m.label}<span className="block text-[11px] font-normal text-muted">{hm(m.time)}</span></span>
      <span className="grid gap-0.5 text-xs">
        <span className={`truncate ${rw ? 'font-bold' : ''}`}><span className="text-red-alliance">●</span> {m.red.teams.map((t) => (t === mine ? `[${t}]` : t)).join(' · ')}</span>
        <span className={`truncate ${bw ? 'font-bold' : ''}`}><span className="text-blue-alliance">●</span> {m.blue.teams.map((t) => (t === mine ? `[${t}]` : t)).join(' · ')}</span>
      </span>
      <span className="text-right text-sm tabular-nums">
        {m.played && m.red.score != null ? (
          <>
            <b className="text-red-alliance">{m.red.score}</b>–<b className="text-blue-alliance">{m.blue.score}</b>
          </>
        ) : (
          <span className="text-muted">—</span>
        )}
        {hasVideo && <span className="block text-[11px]">▶ video</span>}
      </span>
    </button>
  );
}

/** YouTube'da etkinlik yayınını bulup maçları yerleştirir; bulunanlar ekipçe paylaşılan video ayarı olur */
async function runAutoFind(ev, evVideos, onSave, by, manual, onLog) {
  try {
    localStorage.setItem(`bb2.ytauto.${ev.season}.${ev.code}`, new Date().toISOString());
  } catch { /* dolu */ }
  let link = '';
  try {
    link = JSON.parse(localStorage.getItem('bb2.stream.link')) || '';
  } catch { /* yok */ }
  const r = await findEventVideos(ev, { extraLinks: [link], onLog });
  let skip = [];
  try {
    skip = JSON.parse(localStorage.getItem('bb2.ytauto.skip')) || [];
  } catch { /* yok */ }
  const now = new Date().toISOString();
  let added = 0;
  for (const p of r.placed) {
    const id = `vid:${ev.code}:${p.id}`;
    if (evVideos.some((v) => v.id === id || (v.videoId === p.id && !v.autoFound))) continue; // zaten var / elle ayarlı
    if (skip.includes(id) && !manual) continue; // daha önce silinmiş
    await onSave({ id, kind: 'evvideo', season: ev.season, eventCode: ev.code, videoId: p.id, title: (p.title || '').slice(0, 60), anchorLabel: 'Yayın başı', anchorAt: p.start, anchorSec: 0, durationSec: p.lengthSec || null, autoFound: true, by: by || 'otomatik', createdAt: now, updatedAt: now });
    added++;
  }
  return { ...r, added };
}
const autoDue = (ev) => {
  try {
    return Date.now() - (Date.parse(localStorage.getItem(`bb2.ytauto.${ev.season}.${ev.code}`) || '') || 0) > 6 * 3600e3;
  } catch {
    return true;
  }
};

export default function EventBrowser({ videos = [], onSave, by, myTeam, scouted = [], onOpenScouting }) {
  const ftc = useFtcEvent();
  const ev = ftc.ev;
  const [code, setCode] = useState(ev?.code || '');
  const [season, setSeason] = useState(() => lastEventPref().season || defaultSeason());
  const [view, setView] = useState('teams'); // teams | matches | video
  const [team, setTeam] = useState(null);
  const [match, setMatch] = useState(null);
  const [names, setNames] = useState(cachedTeamNames);
  const [onlyMine, setOnlyMine] = useState(false);
  const evVideos = useMemo(() => videos.filter((v) => v.eventCode === ev?.code && !v.deleted), [videos, ev?.code]);
  // 🤖 Takım (etkinlik kodu gerekmez) | 🏟 Etkinlik
  const [mode, setMode] = useState(() => localStorage.getItem('bb2.evb.mode') || 'team');
  const [teamNo, setTeamNo] = useState(() => localStorage.getItem('bb2.evb.team') || String(myTeam || ''));
  const switchMode = (m) => {
    setMode(m);
    setTeam(null);
    try {
      localStorage.setItem('bb2.evb.mode', m);
    } catch { /* dolu */ }
  };
  const openEvent = async (s2, c, v = 'teams') => {
    setMatch(null);
    setCode(c);
    setSeason(s2);
    switchMode('event');
    setView(v);
    await ftc.load(s2, c);
  };
  const [finder, setFinder] = useState({ busy: false, log: [], others: [], msg: '' });

  async function autoFind(manual) {
    if (!ev?.code || finder.busy) return;
    setFinder({ busy: true, log: [], others: [], msg: '' });
    try {
      const r = await runAutoFind(ev, evVideos, onSave, by, manual, (l) => setFinder((f) => ({ ...f, log: [...f.log, l] })));
      setFinder((f) => ({
        ...f,
        busy: false,
        others: r.others,
        msg: r.placed.length ? `✅ ${r.placed.length} yayın bulundu, ${r.coveredCount}/${r.timed} maç videoya yerleştirildi${r.added ? '' : ' (zaten kayıtlıydı)'}.` : r.others.length ? 'Maç saatleriyle eşleşen canlı yayın kaydı bulunamadı. Aşağıdaki videolardan biri doğruysa seçip bir maçın anını işaretleyin.' : 'YouTube’da bu etkinliğin yayını bulunamadı. Linki elle ekleyebilirsiniz.',
      }));
    } catch (e) {
      setFinder((f) => ({ ...f, busy: false, msg: `Otomatik bulma başarısız: ${e.message}` }));
    }
  }
  // Etkinlik açılınca, videosu yoksa kendiliğinden ara (cihaz başına 6 saatte bir)
  useEffect(() => {
    if (!ev?.code || evVideos.length || !(ev.matches || []).some((m) => m.time)) return;
    if (mode === 'event' && autoDue(ev)) autoFind(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.code, ev?.matches?.length, evVideos.length, mode]);

  useEffect(() => {
    if (ev?.code && !code) setCode(ev.code);
    if (!ev?.teams?.length) return;
    const need = ev.teams.map((t) => t.number).filter((n) => !names[n]);
    if (need.length) loadTeamNames(need, setNames).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ev?.code, ev?.teams?.length]);

  const matches = ev?.matches || [];
  const openTeam = (n) => {
    setMatch(null);
    setTeam(String(n));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <div className="grid gap-3">
      <div className="grid grid-cols-2 gap-1 rounded-2xl bg-surface p-1">
        {[['team', '🤖 Takım'], ['event', '🏟 Etkinlik']].map(([k, l]) => (
          <button key={k} type="button" className={`min-h-[44px] rounded-xl text-sm font-bold ${mode === k ? 'bg-accent text-accent-fg' : 'text-muted'}`} onClick={() => switchMode(k)}>{l}</button>
        ))}
      </div>
      {mode === 'team' && (
        <TeamSeason
          key={teamNo}
          initial={teamNo}
          onTeamChange={(n) => {
            setTeamNo(n);
            try {
              localStorage.setItem('bb2.evb.team', n);
            } catch { /* dolu */ }
          }}
          season={season || defaultSeason()}
          videos={videos}
          onSave={onSave}
          by={by}
          names={names}
          setNames={setNames}
          onMatch={setMatch}
          onOpenEvent={openEvent}
          scouted={scouted}
          onOpenScouting={onOpenScouting}
        />
      )}
      {mode === 'event' && (
      <section className="card grid gap-2">
        <h2 className="text-lg font-bold">🏟 Etkinlik</h2>
        <div className="grid grid-cols-[72px_1fr_auto] gap-2">
          <input className="input" inputMode="numeric" value={season} onChange={(e) => setSeason(Number(e.target.value.replace(/\D/g, '')) || '')} aria-label="Sezon" />
          <input className="input uppercase" placeholder="Etkinlik kodu (örn. TRTUQ2)" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} aria-label="Etkinlik kodu" />
          <button type="button" className="btn-primary px-3" disabled={!code || ftc.busy} onClick={() => ftc.load(season, code)}>{ftc.busy ? '⏳' : 'Getir'}</button>
        </div>
        {ftc.err && <p className="text-sm text-bad">{ftc.err}</p>}
        {ev?.code && (
          <p className="text-sm">
            <b>{ev.name || ev.code}</b> · {ev.teams?.length || 0} takım · {matches.filter((m) => m.played).length}/{matches.length} maç
            <a className="ml-2 text-xs underline" href={`https://ftcscout.org/events/${ev.season}/${ev.code}`} target="_blank" rel="noopener noreferrer">FTCScout ↗</a>
          </p>
        )}
        {ev?.code && (
          <div className="grid grid-cols-5 gap-1 rounded-2xl bg-surface p-1">
            {[['teams', '👥 Takım'], ['matches', '🏁 Maç'], ['stats', '📈 İstatistik'], ['awards', '🏅 Ödül'], ['video', `📹 Video${evVideos.length ? ` (${evVideos.length})` : ''}`]].map(([k, l]) => (
              <button key={k} type="button" className={`min-h-[40px] rounded-xl text-xs font-bold sm:text-sm ${view === k && !team ? 'bg-accent text-accent-fg' : 'text-muted'}`} onClick={() => (setTeam(null), setView(k))}>{l}</button>
            ))}
          </div>
        )}
      </section>
      )}

      {mode === 'event' && ev?.code && team && (
        <TeamPage
          n={team}
          ev={ev}
          names={names}
          videos={evVideos}
          onBack={() => setTeam(null)}
          onMatch={setMatch}
          scouted={scouted.includes(team)}
          onOpenScouting={() => onOpenScouting?.(team)}
        />
      )}

      {mode === 'event' && ev?.code && !team && view === 'teams' && (
        <section className="card grid gap-1.5">
          {!ev.teams?.length && <p className="text-sm text-muted">Bu etkinlikte takım listesi yok.</p>}
          {(ev.teams || []).map((t) => (
            <button key={t.number} type="button" onClick={() => openTeam(t.number)} className={`grid grid-cols-[2rem_auto_1fr_auto] items-center gap-2 rounded-xl p-2 text-left ${t.number === String(myTeam) ? 'bg-accent/15' : 'bg-raised'}`}>
              <span className="text-sm font-extrabold text-muted">{t.rank ?? '–'}.</span>
              {names[t.number]?.avatar ? <img src={names[t.number].avatar} alt="" className="h-8 w-8 rounded-lg bg-white object-contain" /> : <span className="grid h-8 w-8 place-items-center rounded-lg bg-surface text-xs">🤖</span>}
              <span className="min-w-0">
                <b className="block truncate">#{t.number} {names[t.number]?.name || ''}</b>
                <span className="block truncate text-xs text-muted">{t.wins != null ? `${t.wins}-${t.losses ?? 0}-${t.ties ?? 0}` : ''}{names[t.number]?.city ? ` · ${names[t.number].city}` : ''}{scouted.includes(t.number) ? ' · 📝 scouting var' : ''}</span>
              </span>
              <span className="text-right text-xs tabular-nums text-muted">{t.opr != null ? <>OPR<b className="block text-base text-fg">{t.opr}</b></> : ''}</span>
            </button>
          ))}
        </section>
      )}

      {mode === 'event' && ev?.code && !team && view === 'matches' && (
        <section className="card grid gap-1.5">
          {myTeam && (
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" className="h-5 w-5" checked={onlyMine} onChange={(e) => setOnlyMine(e.target.checked)} /> Yalnızca #{myTeam} maçları
            </label>
          )}
          {matches
            .filter((m) => !onlyMine || [...m.red.teams, ...m.blue.teams].includes(String(myTeam)))
            .map((m) => (
              <MatchRow key={m.key} m={m} onOpen={setMatch} mine={String(myTeam)} hasVideo={!!videoFor(evVideos, m)} />
            ))}
          {!matches.length && <p className="text-sm text-muted">FTCScout’ta maç programı yok.</p>}
        </section>
      )}

      {mode === 'event' && ev?.code && !team && view === 'stats' && <EventStats ev={ev} names={names} onTeam={openTeam} onMatch={setMatch} />}
      {mode === 'event' && ev?.code && !team && view === 'awards' && <EventAwards ev={ev} names={names} onTeam={openTeam} />}
      {mode === 'event' && ev?.code && !team && view === 'video' && <VideoSettings ev={ev} videos={evVideos} onSave={onSave} by={by} finder={finder} onAuto={() => autoFind(true)} />}

      {match && (
        <MatchModal
          m={match}
          ev={match._full || ev}
          names={names}
          videos={match._ev ? videos.filter((v) => v.eventCode === match._ev.code && !v.deleted) : evVideos}
          onSave={onSave}
          onClose={() => setMatch(null)}
          onTeam={(t) => (match._ev ? openEvent(match._ev.season, match._ev.code).then(() => openTeam(t)) : openTeam(t))}
          onSetup={() => (match._ev ? openEvent(match._ev.season, match._ev.code, 'video') : (setMatch(null), setTeam(null), setView('video')))}
        />
      )}
    </div>
  );
}

/** 🤖 Takım: etkinlik kodu olmadan bir takımın sezonu – bilgiler, bütün etkinlikleri ve bütün maçları (videolarıyla) */
const lsList = (k) => {
  try {
    return JSON.parse(localStorage.getItem(k)) || [];
  } catch {
    return [];
  }
};
const lsSet = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* dolu */ }
};

function TeamSeason({ initial, onTeamChange, season: season0, videos, onSave, by, names, setNames, onMatch, onOpenEvent, scouted, onOpenScouting }) {
  const [input, setInput] = useState(initial || '');
  const n = String(initial || '').replace(/\D/g, '');
  const [season, setSeason] = useState(season0);
  const [favs, setFavs] = useState(() => lsList('bb2.evb.favs'));
  const [recent, setRecent] = useState(() => lsList('bb2.evb.recent'));
  useEffect(() => {
    if (!n) return;
    const r = [n, ...lsList('bb2.evb.recent').filter((x) => x !== n)].slice(0, 8);
    lsSet('bb2.evb.recent', r);
    setRecent(r);
  }, [n]);
  const isFav = favs.includes(n);
  const toggleFav = () => {
    const f = isFav ? favs.filter((x) => x !== n) : [...favs, n];
    lsSet('bb2.evb.favs', f);
    setFavs(f);
  };
  const [data, setData] = useState(() => (n ? cachedTeamSeason(season, n) : null));
  const [evs, setEvs] = useState({}); // code → etkinlik (maçlarıyla)
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [vidMsg, setVidMsg] = useState('');
  useEffect(() => {
    if (!n) return;
    let off = false;
    (async () => {
      setBusy(true);
      setErr('');
      try {
        const d = await loadTeamSeason(season, n);
        if (off) return;
        setData(d);
        if (!names[n]) loadTeamNames([n], setNames).catch(() => {});
        // Etkinliklerin maçları: önce önbellek, sonra FTCScout (genel "son etkinlik" değişmeden)
        const cached = Object.fromEntries(d.events.map((e) => [e.code, cachedEvent(season, e.code)]).filter(([, v]) => v));
        setEvs(cached);
        for (const e of d.events) {
          try {
            const full = await loadEvent(season, e.code, { quiet: true });
            if (off) return;
            setEvs((x) => ({ ...x, [e.code]: full }));
          } catch {
            if (!off) setEvs((x) => (x[e.code] ? x : { ...x, [e.code]: { code: e.code, season, matches: [], teams: [], failed: true } }));
          }
        }
      } catch (x) {
        if (!off) setErr(x.message);
      } finally {
        if (!off) setBusy(false);
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [n, season]);
  // Videosu olmayan etkinliklerin yayınını YouTube'da kendiliğinden ara (sırayla)
  const evKey = Object.values(evs).map((e) => `${e.code}:${e.matches?.length || 0}`).join(',');
  useEffect(() => {
    let off = false;
    (async () => {
      for (const ev of Object.values(evs)) {
        if (off) return;
        const has = videos.some((v) => v.eventCode === ev.code && !v.deleted);
        if (has || !ev.matches?.some((m) => m.time && [...m.red.teams, ...m.blue.teams].includes(n)) || !autoDue(ev)) continue;
        setVidMsg(`📹 ${ev.name || ev.code}: YouTube’da yayın aranıyor…`);
        try {
          const r = await runAutoFind(ev, videos.filter((v) => v.eventCode === ev.code), onSave, by, false);
          setVidMsg(r.placed.length ? `📹 ${ev.name || ev.code}: yayın bulundu, maçlar videoya yerleştirildi` : `📹 ${ev.name || ev.code}: yayın bulunamadı`);
        } catch (e) {
          setVidMsg(`📹 ${ev.name || ev.code}: ${e.message}`);
        }
      }
    })();
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [evKey]);

  const nm = names[n] || {};
  const info = data?.info || {};
  const q = data?.quick;
  const list = (data?.events || []).slice().sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const allMs = list.flatMap((e) => (evs[e.code]?.matches || []).filter((m) => [...m.red.teams, ...m.blue.teams].includes(n)).map((m) => ({ ...m, _code: e.code })));
  const games = teamGames(allMs, n);
  const upcoming = allMs.filter((m) => !m.played).sort((a, b) => (a.time || '9').localeCompare(b.time || '9'));
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!upcoming.length) return;
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [upcoming.length]);
  const [shared, setShared] = useState('');
  const share = async () => {
    const q = data?.quick?.tot;
    const text = [
      `#${n} ${info.name || nm.name || ''}`.trim(),
      `${season}-${String(Number(season) + 1).slice(2)} sezonu: ${list.length} etkinlik${rec.pts.length ? `, ${rec[0]}-${rec[1]}-${rec[2]}, ort. ${Math.round(rec.pts.reduce((a, b) => a + b, 0) / rec.pts.length)} puan, en yüksek ${Math.max(...rec.pts)}` : ''}`,
      q ? `Dünya OPR ${q.value} (${q.rank}. / ${data.quick.count ?? '?'})` : '',
      ...list.map((e) => `• ${e.name || e.code}: ${e.rank ? `${e.rank}. sıra` : ''}${e.wins != null ? ` ${e.wins}-${e.losses}-${e.ties}` : ''}${e.opr != null ? ` OPR ${e.opr}` : ''}`),
      `https://ftcscout.org/teams/${n}`,
    ].filter(Boolean).join('\n');
    try {
      if (navigator.share) await navigator.share({ title: `#${n}`, text });
      else {
        await navigator.clipboard.writeText(text);
        setShared('Kopyalandı ✓');
      }
    } catch {
      try {
        await navigator.clipboard.writeText(text);
        setShared('Kopyalandı ✓');
      } catch { setShared('Paylaşılamadı'); }
    }
  };
  // Partner ve rakiplerin adları
  const others = [...new Set(games.flatMap((g) => [...g.partners, ...g.opps]))].filter((t) => !names[t]);
  useEffect(() => {
    if (others.length) loadTeamNames(others.slice(0, 40), setNames).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [others.join(',')]);
  const allEvMatches = list.flatMap((e) => evs[e.code]?.matches || []);
  const rec = allMs.reduce(
    (a, m) => {
      if (!m.played || m.red.score == null) return a;
      const red = m.red.teams.includes(n);
      const us = red ? m.red.score : m.blue.score;
      const them = red ? m.blue.score : m.red.score;
      a[us > them ? 0 : us < them ? 1 : 2]++;
      a.pts.push(us);
      return a;
    },
    Object.assign([0, 0, 0], { pts: [] }),
  );
  const submit = (e) => {
    e.preventDefault();
    const v = input.replace(/\D/g, '');
    if (v) onTeamChange(v);
  };
  return (
    <div className="grid gap-3">
      <form className="card grid grid-cols-[1fr_auto] gap-2" onSubmit={submit}>
        <input className="input" inputMode="numeric" placeholder="Takım numarası (örn. 37677)" value={input} onChange={(e) => setInput(e.target.value)} aria-label="Takım numarası" />
        <button type="submit" className="btn-primary px-4" disabled={busy && input.replace(/\D/g, '') === n}>{busy ? '⏳' : 'Getir'}</button>
        {err && <p className="col-span-2 text-sm text-bad">{err}</p>}
        <div className="col-span-2 flex flex-wrap items-center gap-1.5">
          <select className="input w-auto py-1 text-sm" value={season} onChange={(e) => setSeason(Number(e.target.value))} aria-label="Sezon">
            {Array.from({ length: Math.max(1, Number(season0) - 2019 + 1) }, (_, i) => Number(season0) - i).map((y) => (
              <option key={y} value={y}>{y}-{String(y + 1).slice(2)} sezonu</option>
            ))}
          </select>
          {[...new Set([...favs, ...recent])].filter((x) => x !== n).slice(0, 10).map((x) => (
            <button key={x} type="button" className="rounded-full bg-raised px-2.5 py-1 text-xs font-bold" onClick={() => (setInput(x), onTeamChange(x))} title={names[x]?.name || ''}>
              {favs.includes(x) ? '⭐ ' : ''}#{x}
            </button>
          ))}
        </div>
        <p className="col-span-2 text-xs text-muted">Etkinlik kodu gerekmez: takımın seçili sezondaki bütün etkinlikleri ve maçları FTCScout’tan gelir.</p>
      </form>
      {n && (data || busy) && (
        <section className="card grid gap-3">
          <div className="flex items-center gap-3">
            {nm.avatar ? <img src={nm.avatar} alt="" className="h-16 w-16 rounded-2xl bg-white object-contain" /> : <span className="grid h-16 w-16 place-items-center rounded-2xl bg-raised text-3xl">🤖</span>}
            <div className="min-w-0">
              <h2 className="text-2xl font-extrabold">
                #{n} {info.name || nm.name || ''}
                <button type="button" className="ml-2 align-middle text-xl" onClick={toggleFav} aria-label={isFav ? 'Favorilerden çıkar' : 'Favorilere ekle'} title={isFav ? 'Favorilerden çıkar' : 'Favorilere ekle'}>{isFav ? '⭐' : '☆'}</button>
              </h2>
              <p className="text-sm text-muted">{[info.school || nm.school, info.city || nm.city, info.country].filter(Boolean).join(' · ')}{info.rookieYear ? ` · çaylak yılı ${info.rookieYear}` : ''}</p>
            </div>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center">
            {[
              ['Etkinlik', list.length || '–'],
              ['G-M-B', rec.pts.length ? `${rec[0]}-${rec[1]}-${rec[2]}` : '–'],
              ['Ort. puan', rec.pts.length ? Math.round(rec.pts.reduce((a, b) => a + b, 0) / rec.pts.length) : '–'],
              ['En yüksek', rec.pts.length ? Math.max(...rec.pts) : '–'],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-raised p-2">
                <div className={`${String(v).length > 5 ? 'text-sm' : 'text-lg'} whitespace-nowrap font-extrabold tabular-nums`}>{v}</div>
                <div className="text-[11px] text-muted">{l}</div>
              </div>
            ))}
          </div>
          {q?.tot && (
            <p className="rounded-xl bg-raised p-2 text-sm">
              🌍 Sezon (dünya): toplam OPR <b>{q.tot.value}</b> ({q.tot.rank}. / {q.count ?? '?'}) · Oto {q.auto?.value ?? '–'} · TeleOp {q.dc?.value ?? '–'} · Endgame {q.eg?.value ?? '–'}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {scouted.includes(n) && <button type="button" className="btn-primary min-h-[44px] px-3 text-sm" onClick={() => onOpenScouting?.(n)}>📝 Bizim scouting verimiz</button>}
            <a className="btn-ghost min-h-[44px] px-3 text-sm" href={`https://ftcscout.org/teams/${n}`} target="_blank" rel="noopener noreferrer">FTCScout ↗</a>
            <button type="button" className="btn-ghost min-h-[44px] px-3 text-sm" onClick={share}>📤 Paylaş</button>
            {shared && <span className="self-center text-xs text-muted">{shared}</span>}
          </div>
          {vidMsg && <p className="text-xs text-muted">{vidMsg}</p>}
          {busy && !list.length && <p className="text-sm text-muted">FTCScout’tan yükleniyor…</p>}
          {!busy && data && !list.length && <p className="text-sm text-muted">Bu sezon kayıtlı etkinliği yok.</p>}
        </section>
      )}
      {n && data && upcoming.length > 0 && (
        <section className="card grid gap-1.5">
          <h3 className="font-bold">⏭ Sıradaki maçlar ({upcoming.length})</h3>
          {upcoming.slice(0, 6).map((m) => {
            const full = evs[m._code];
            const p = full ? predictMatch(m, full) : null;
            const red = m.red.teams.includes(n);
            const pUs = p ? Math.round((red ? p.pRed : 1 - p.pRed) * 100) : null;
            const t = Date.parse(m.time || '');
            const mins = t ? Math.round((t - now) / 60000) : null;
            return (
              <button key={`${m._code}-${m.key}`} type="button" className="grid grid-cols-[4.6rem_1fr_auto] items-center gap-2 rounded-xl bg-raised p-2 text-left" onClick={() => onMatch({ ...m, _ev: { code: m._code, season }, _full: full })}>
                <span className="text-sm font-extrabold">{m.label}<span className="block text-[11px] font-normal text-muted">{mins == null ? '' : mins > 0 ? (mins < 120 ? `${mins} dk sonra` : `${hm(m.time)}`) : 'şimdi / gecikmeli'}</span></span>
                <span className="grid gap-0.5 text-xs">
                  <span className="truncate"><span className={red ? 'text-red-alliance' : 'text-blue-alliance'}>●</span> Partner: {(red ? m.red : m.blue).teams.filter((x) => x !== n).join(' · ') || '–'}</span>
                  <span className="truncate text-muted">Rakip: {(red ? m.blue : m.red).teams.join(' · ')}</span>
                </span>
                <span className="text-right text-xs">{pUs != null ? <><b className="text-base tabular-nums">%{pUs}</b><span className="block text-muted">kazanma</span></> : ''}</span>
              </button>
            );
          })}
        </section>
      )}
      {n && data && (
        <>
          <ScoreTrend games={games} onMatch={(m) => onMatch({ ...m, _ev: { code: m._code, season }, _full: evs[m._code] })} />
          <OprBreakdown events={list} />
          <PartnersOpponents games={games} names={names} onTeam={(t) => (setInput(String(t)), onTeamChange(String(t)))} />
        </>
      )}
      {n &&
        list.map((e) => {
          const ev = evs[e.code];
          const ms = (ev?.matches || []).filter((m) => [...m.red.teams, ...m.blue.teams].includes(n));
          const vids = videos.filter((v) => v.eventCode === e.code && !v.deleted);
          return (
            <section key={e.code} className="card grid gap-2">
              <button type="button" className="grid gap-0.5 text-left" onClick={() => onOpenEvent(season, e.code)} title="Etkinliğin bütün takımları ve maçları">
                <span className="text-lg font-extrabold">🏟 {e.name || ev?.name || e.code} <span className="text-xs font-normal text-muted">›</span></span>
                <span className="text-xs text-muted">
                  {e.start || ev?.start || ''} · {e.code}
                  {e.rank ? ` · ${e.rank}. sıra` : ''}
                  {e.wins != null ? ` · ${e.wins}-${e.losses}-${e.ties}` : ''}
                  {e.opr != null ? ` · OPR ${e.opr}` : ''}
                  {vids.length ? ' · 📹 video var' : ''}
                </span>
              </button>
              {!ev && <p className="text-sm text-muted">Maçlar yükleniyor…</p>}
              {ev && !ms.length && <p className="text-sm text-muted">{ev.failed ? 'Maçlar FTCScout’tan alınamadı.' : 'Maç programı yok.'}</p>}
              {ms.map((m) => (
                <MatchRow key={m.key} m={m} onOpen={(x) => onMatch({ ...x, _ev: { code: e.code, season }, _full: ev })} mine={n} hasVideo={!!videoFor(vids, m)} />
              ))}
            </section>
          );
        })}
      {n && data && (
        <>
          <AwardsList n={n} />
          <PastSeasons n={n} rookie={info.rookieYear || nm.rookie} season={season} />
          <CompareTeams key={`${n}-${season}`} a={n} season={season} allMatches={allEvMatches} names={names} />
        </>
      )}
    </div>
  );
}

function EventStats({ ev, names, onTeam, onMatch }) {
  const ms = (ev.matches || []).filter((m) => m.played && m.red.score != null);
  const sides = ms.flatMap((m) => [
    { m, s: m.red, o: m.blue },
    { m, s: m.blue, o: m.red },
  ]);
  const top = (f) => sides.filter((x) => f(x) != null).sort((a, b) => f(b) - f(a))[0];
  const quals = sides.filter((x) => x.m.level === 'Quals' || /^Q/.test(x.m.label));
  const avg = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);
  const margins = ms.map((m) => ({ m, d: Math.abs(m.red.score - m.blue.score) }));
  const close = margins.slice().sort((a, b) => a.d - b.d)[0];
  const blow = margins.slice().sort((a, b) => b.d - a.d)[0];
  const recs = [
    ['🏆 En yüksek skor', top((x) => x.s.score), (x) => x.s.score],
    ['🤖 En yüksek otonom', top((x) => x.s.auto), (x) => x.s.auto],
    ['🎮 En yüksek TeleOp', top((x) => x.s.tele), (x) => x.s.tele],
  ].filter(([, x]) => x);
  const acc = predictionAccuracy(ev);
  const leaders = (key, label) => {
    const l = (ev.teams || []).filter((t) => t[key] != null).sort((a, b) => b[key] - a[key]).slice(0, 5);
    if (!l.length) return null;
    return (
      <div className="grid content-start gap-1">
        <span className="text-sm font-bold">{label}</span>
        {l.map((t, i) => (
          <button key={t.number} type="button" className="flex items-center gap-2 rounded-lg bg-raised px-2 py-1.5 text-left text-sm" onClick={() => onTeam(t.number)}>
            <span className="w-4 text-xs text-muted">{i + 1}</span>
            <b>#{t.number}</b>
            <span className="min-w-0 flex-1 truncate text-xs text-muted">{names[t.number]?.name || ''}</span>
            <span className="tabular-nums">{t[key]}</span>
          </button>
        ))}
      </div>
    );
  };
  return (
    <div className="grid gap-3">
      <section className="card grid gap-2">
        <h3 className="font-bold">🏅 Rekorlar</h3>
        {!ms.length && <p className="text-sm text-muted">Henüz oynanmış maç yok.</p>}
        {recs.map(([l, x, f]) => (
          <button key={l} type="button" className="flex items-center gap-2 rounded-xl bg-raised p-2 text-left text-sm" onClick={() => onMatch(x.m)}>
            <span className="min-w-0 flex-1">{l}<span className="block text-xs text-muted">{x.m.label} · {x.s.teams.map((t) => `#${t}`).join(' + ')}</span></span>
            <b className="text-xl tabular-nums">{f(x)}</b>
          </button>
        ))}
        {ms.length > 0 && (
          <div className="grid grid-cols-3 gap-2 text-center">
            {[
              ['Ort. ittifak puanı (eleme öncesi)', avg(quals.map((x) => x.s.score))],
              ['En yakın maç', close ? `${close.m.label} · ${close.d}` : '–'],
              ['En farklı maç', blow ? `${blow.m.label} · ${blow.d}` : '–'],
            ].map(([l, v]) => (
              <div key={l} className="rounded-xl bg-raised p-2">
                <div className="text-base font-extrabold tabular-nums">{v ?? '–'}</div>
                <div className="text-[11px] text-muted">{l}</div>
              </div>
            ))}
          </div>
        )}
        {acc && <p className="text-xs text-muted">🔮 OPR tahmini bu etkinlikte {acc.n} maçın {acc.ok}’inde kazananı bildi (%{acc.pct}).</p>}
      </section>
      <section className="card grid gap-3 sm:grid-cols-3">
        {leaders('opr', '⭐ En yüksek OPR')}
        {leaders('oprAuto', '🤖 Otonom OPR')}
        {leaders('oprDc', '🎮 TeleOp OPR')}
      </section>
      <Predictor ev={ev} names={names} />
    </div>
  );
}

/** 🔮 Maç tahmincisi: istediğiniz 2+2 takımı seçin */
function Predictor({ ev, names }) {
  const teams = (ev.teams || []).filter((t) => t.opr != null).sort((a, b) => Number(a.number) - Number(b.number));
  const [sel, setSel] = useState(['', '', '', '']);
  if (teams.length < 4) return null;
  const set = (i, v) => setSel((x) => x.map((y, k) => (k === i ? v : y)));
  const red = sel.slice(0, 2).filter(Boolean);
  const blue = sel.slice(2).filter(Boolean);
  const p = red.length && blue.length ? predictTeams(red, blue, ev, eventSigma(ev)) : null;
  const pick = (i) => (
    <select key={i} className="input py-1 text-sm" value={sel[i]} onChange={(e) => set(i, e.target.value)} aria-label={`${i < 2 ? 'Kırmızı' : 'Mavi'} takım ${(i % 2) + 1}`}>
      <option value="">— takım —</option>
      {teams.map((t) => (
        <option key={t.number} value={t.number} disabled={sel.includes(t.number) && sel[i] !== t.number}>#{t.number} {names[t.number]?.name ? `· ${names[t.number].name.slice(0, 18)}` : ''} (OPR {t.opr})</option>
      ))}
    </select>
  );
  return (
    <section className="card grid gap-2">
      <h3 className="font-bold">🔮 Maç tahmincisi</h3>
      <p className="text-xs text-muted">Herhangi iki ittifakı seçin; OPR’a göre tahmini skor ve kazanma ihtimali hesaplanır. İttifak seçimi öncesi “bu takımla birleşirsek?” sorusu için kullanın.</p>
      <div className="grid grid-cols-2 gap-2">
        <div className="grid gap-1 rounded-xl bg-red-alliance/15 p-2">{[0, 1].map(pick)}</div>
        <div className="grid gap-1 rounded-xl bg-blue-alliance/15 p-2">{[2, 3].map(pick)}</div>
      </div>
      {p && (
        <div className="flex items-center gap-2 rounded-xl bg-raised p-2 tabular-nums">
          <b className="w-10 text-right text-2xl text-red-alliance">{p.red}</b>
          <span className="flex h-3 flex-1 overflow-hidden rounded-full bg-surface" role="img" aria-label={`Kırmızı kazanma ihtimali yüzde ${Math.round(p.pRed * 100)}`}>
            <span className="h-3 bg-red-alliance" style={{ width: `${Math.round(p.pRed * 100)}%` }} />
            <span className="h-3 flex-1 bg-blue-alliance" style={{ marginLeft: 2 }} />
          </span>
          <b className="w-10 text-2xl text-blue-alliance">{p.blue}</b>
          <span className="w-24 text-xs text-muted">kırmızı %{Math.round(p.pRed * 100)} · mavi %{100 - Math.round(p.pRed * 100)}</span>
        </div>
      )}
    </section>
  );
}

function EventAwards({ ev, names, onTeam }) {
  const [list, setList] = useState(() => cachedEventAwards(ev.season, ev.code));
  const [err, setErr] = useState('');
  useEffect(() => {
    let off = false;
    loadEventAwards(ev.season, ev.code)
      .then((l) => !off && setList(l))
      .catch((e) => !off && setErr(e.message));
    return () => {
      off = true;
    };
  }, [ev.season, ev.code]);
  const order = (a) => (/^Winner|^Finalist/.test(a.type) ? 0 : a.type === 'Inspire' ? 1 : 2);
  const sorted = (list || []).slice().sort((a, b) => order(a) - order(b) || String(a.type).localeCompare(String(b.type)) || (a.place || 0) - (b.place || 0));
  return (
    <section className="card grid gap-1.5">
      {!list && !err && <p className="text-sm text-muted">Yükleniyor…</p>}
      {err && !list && <p className="text-sm text-bad">{err}</p>}
      {list && !list.length && <p className="text-sm text-muted">Bu etkinlikte henüz ödül açıklanmamış.</p>}
      {sorted.map((a, i) => {
        const l = awardLabel(a);
        return (
          <button key={i} type="button" className="flex items-center gap-2 rounded-xl bg-raised p-2 text-left text-sm" onClick={() => onTeam(a.team)}>
            <span className="text-lg">{l.icon}</span>
            <span className="min-w-0 flex-1">{l.text}</span>
            <b className="tabular-nums">#{a.team}</b>
            <span className="hidden max-w-[9rem] truncate text-xs text-muted sm:inline">{names[a.team]?.name || ''}</span>
          </button>
        );
      })}
    </section>
  );
}

function TeamPage({ n, ev, names, videos, onBack, onMatch, scouted, onOpenScouting }) {
  const [data, setData] = useState(() => cachedTeamSeason(ev.season, n));
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let off = false;
    setBusy(true);
    loadTeamSeason(ev.season, n)
      .then((d) => !off && setData(d))
      .catch(() => {})
      .finally(() => !off && setBusy(false));
    return () => {
      off = true;
    };
  }, [ev.season, n]);
  const st = (ev.teams || []).find((t) => t.number === n);
  const ms = (ev.matches || []).filter((m) => [...m.red.teams, ...m.blue.teams].includes(n));
  const nm = names[n] || {};
  const info = data?.info || {};
  const q = data?.quick;
  return (
    <section className="card grid gap-3">
      <button type="button" className="btn-ghost justify-self-start px-3 text-sm" onClick={onBack}>← Takımlar</button>
      <div className="flex items-center gap-3">
        {nm.avatar ? <img src={nm.avatar} alt="" className="h-16 w-16 rounded-2xl bg-white object-contain" /> : <span className="grid h-16 w-16 place-items-center rounded-2xl bg-raised text-3xl">🤖</span>}
        <div className="min-w-0">
          <h2 className="text-2xl font-extrabold">#{n} {info.name || nm.name || ''}</h2>
          <p className="text-sm text-muted">{[info.school || nm.school, info.city || nm.city, info.country].filter(Boolean).join(' · ')}{info.rookieYear ? ` · çaylak yılı ${info.rookieYear}` : ''}</p>
        </div>
      </div>
      <div className="grid grid-cols-4 gap-2 text-center">
        {[
          ['Sıra', st?.rank ?? '–'],
          ['G-M-B', st?.wins != null ? `${st.wins}-${st.losses ?? 0}-${st.ties ?? 0}` : '–'],
          ['OPR', st?.opr ?? '–'],
          ['RP', st?.rp ?? '–'],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl bg-raised p-2">
            <div className="text-lg font-extrabold tabular-nums">{v}</div>
            <div className="text-[11px] text-muted">{l}</div>
          </div>
        ))}
      </div>
      {q?.tot && (
        <p className="rounded-xl bg-raised p-2 text-sm">
          🌍 Sezon (dünya): toplam OPR <b>{q.tot.value}</b> ({q.tot.rank}. / {q.count ?? '?'}) · Oto {q.auto?.value ?? '–'} · TeleOp {q.dc?.value ?? '–'} · Endgame {q.eg?.value ?? '–'}
        </p>
      )}
      {busy && !data && <p className="text-sm text-muted">FTCScout’tan yükleniyor…</p>}
      {data?.events?.length > 1 && (
        <details className="rounded-xl bg-raised/60 p-2">
          <summary className="cursor-pointer select-none text-sm font-bold">📅 Sezondaki etkinlikleri ({data.events.length})</summary>
          <div className="mt-2 grid gap-1 text-sm">
            {data.events.map((e) => (
              <div key={e.code} className="flex justify-between gap-2">
                <span className="truncate">{e.name || e.code}</span>
                <span className="tabular-nums text-muted">{e.rank ? `${e.rank}.` : ''} {e.wins != null ? `${e.wins}-${e.losses}-${e.ties}` : ''} {e.opr != null ? `OPR ${e.opr}` : ''}</span>
              </div>
            ))}
          </div>
        </details>
      )}
      <div className="flex flex-wrap gap-2">
        {scouted && <button type="button" className="btn-primary min-h-[44px] px-3 text-sm" onClick={onOpenScouting}>📝 Bizim scouting verimiz</button>}
        <a className="btn-ghost min-h-[44px] px-3 text-sm" href={`https://ftcscout.org/teams/${n}`} target="_blank" rel="noopener noreferrer">FTCScout ↗</a>
      </div>
      <h3 className="font-bold">🏁 Bu etkinlikteki maçları ({ms.length})</h3>
      <div className="grid gap-1.5">
        {ms.map((m) => (
          <MatchRow key={m.key} m={m} onOpen={onMatch} mine={n} hasVideo={!!videoFor(videos, m)} />
        ))}
      </div>
    </section>
  );
}

function Prediction({ m, ev }) {
  const p = ev ? predictMatch(m, ev) : null;
  if (!p) return null;
  const redPct = Math.round(p.pRed * 100);
  const played = m.played && m.red.score != null;
  const right = played && m.red.score !== m.blue.score && p.red !== p.blue ? p.red > p.blue === m.red.score > m.blue.score : null;
  return (
    <div className="mb-3 grid gap-1.5 rounded-xl bg-raised p-3 text-sm">
      <div className="flex items-center justify-between gap-2">
        <b>🔮 {played ? 'Beklenen' : 'Tahmin'} (OPR)</b>
        {right != null && <span className={`text-xs font-bold ${right ? 'text-ok' : 'text-bad'}`}>{right ? '✓ tahmin tuttu' : '✗ sürpriz sonuç'}</span>}
      </div>
      <div className="flex items-center gap-2 tabular-nums">
        <span className="w-10 text-right font-extrabold text-red-alliance">{p.red}</span>
        <span className="flex h-3 flex-1 overflow-hidden rounded-full bg-surface" role="img" aria-label={`Kırmızı kazanma ihtimali yüzde ${redPct}`}>
          <span className="h-3 bg-red-alliance" style={{ width: `${redPct}%` }} />
          <span className="h-3 flex-1 bg-blue-alliance" style={{ marginLeft: 2 }} />
        </span>
        <span className="w-10 font-extrabold text-blue-alliance">{p.blue}</span>
      </div>
      <p className="text-xs text-muted">Kazanma ihtimali: kırmızı %{redPct} · mavi %{100 - redPct}{played ? ` · gerçek: ${m.red.score}–${m.blue.score}` : ''}</p>
    </div>
  );
}

function MatchModal({ m, ev, names, videos, onSave, onClose, onTeam, onSetup }) {
  const vf = videoFor(videos, m);
  const nudge = async (d) => {
    if (!vf) return;
    await onSave({ ...vf.v, anchorSec: Math.max(0, (vf.v.anchorSec || 0) + d), updatedAt: new Date().toISOString() });
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center" role="dialog" aria-modal="true" aria-label={`${m.label} maçı`} onClick={onClose}>
      <div className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-3xl bg-surface p-4 sm:rounded-3xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">{m.label} <span className="text-sm font-normal text-muted">{hm(m.time)}</span></h2>
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm" onClick={onClose}>Kapat</button>
        </div>
        {vf ? (
          <div className="mb-3 grid gap-2">
            <div className="relative w-full overflow-hidden rounded-xl bg-black" style={{ aspectRatio: '16 / 9' }}>
              <iframe
                key={`${vf.v.videoId}-${vf.sec}`}
                title={`${m.label} videosu`}
                src={`https://www.youtube.com/embed/${vf.v.videoId}?start=${vf.sec}&autoplay=1&rel=0&playsinline=1`}
                className="absolute inset-0 h-full w-full"
                allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
                allowFullScreen
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="text-muted">Videoda {fmtSec(vf.sec)}{vf.v.title ? ` · ${vf.v.title}` : ''}</span>
              <a className="btn-ghost min-h-[36px] px-2 text-xs" href={`https://www.youtube.com/watch?v=${vf.v.videoId}&t=${vf.sec}s`} target="_blank" rel="noopener noreferrer">YouTube’da aç ↗</a>
              <span className="ml-auto text-muted">Erken/geç mi?</span>
              <button type="button" className="btn-ghost min-h-[36px] px-2 text-xs" onClick={() => nudge(-5)} title="Bu videodaki bütün maçları 5 sn öne al">⏪ 5 sn</button>
              <button type="button" className="btn-ghost min-h-[36px] px-2 text-xs" onClick={() => nudge(5)} title="Bu videodaki bütün maçları 5 sn ileri al">5 sn ⏩</button>
            </div>
          </div>
        ) : (
          <button type="button" className="mb-3 w-full rounded-xl border-2 border-dashed border-line p-3 text-sm text-muted" onClick={onSetup}>
            📹 Bu maçın videosu henüz yok – YouTube’da otomatik aramak ya da elle ayarlamak için dokunun →
          </button>
        )}
        <Prediction m={m} ev={ev} />
        <div className="grid gap-2">
          <Score side={m.red} color="red" win={m.played && m.red.score > m.blue.score} onTeam={(t) => (onClose(), onTeam(t))} names={names} />
          <Score side={m.blue} color="blue" win={m.played && m.blue.score > m.red.score} onTeam={(t) => (onClose(), onTeam(t))} names={names} />
        </div>
        <p className="mt-2 text-xs text-muted">Takım numarasına dokunarak takım sayfasına gidin.</p>
      </div>
    </div>
  );
}

function VideoSettings({ ev, videos, onSave, by, finder = {}, onAuto }) {
  const played = (ev.matches || []).filter((m) => m.time);
  const [link, setLink] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('bb2.stream.link')) || '';
    } catch {
      return '';
    }
  });
  const [anchor, setAnchor] = useState(played.find((m) => m.played)?.key || played[0]?.key || '');
  const [time, setTime] = useState('');
  const [title, setTitle] = useState('');
  const yt = parseYouTube(link);
  useEffect(() => {
    if (yt?.t != null) setTime(fmtSec(yt.t));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link]);
  const am = played.find((m) => m.key === anchor);
  const sec = parseTime(time);
  const ok = yt && am && sec != null;
  const add = async () => {
    if (!ok) return;
    await onSave({ id: `vid:${rand()}`, kind: 'evvideo', season: ev.season, eventCode: ev.code, videoId: yt.id, title: title.trim().slice(0, 40), anchorLabel: am.label, anchorAt: am.time, anchorSec: sec, by, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    setTime('');
    setTitle('');
  };
  return (
    <section className="card grid gap-3">
      <h3 className="font-bold">📹 Etkinlik videosu</h3>
      <div className="grid gap-2 rounded-xl bg-raised p-3">
        <p className="text-sm">🤖 <b>Otomatik:</b> YouTube’da etkinliğin yayını aranır (FTCScout’taki resmi link, ekibin yayın linki ve etkinlik adıyla arama). Bulunan yayının başlama saatinden bütün maçların videodaki yeri hesaplanır.</p>
        <button type="button" className="btn-primary" disabled={finder.busy} onClick={onAuto}>{finder.busy ? '⏳ YouTube’da aranıyor…' : '🔎 YouTube’da otomatik bul'}</button>
        {finder.log?.length > 0 && <ul className="text-xs text-muted">{finder.log.map((l, i) => <li key={i}>• {l}</li>)}</ul>}
        {finder.msg && <p className="text-sm font-bold">{finder.msg}</p>}
        {finder.others?.length > 0 && (
          <div className="grid gap-1">
            <span className="text-xs text-muted">Bulunan diğer videolar (saat bilgisi yok – seçip aşağıda bir maçın anını işaretleyin):</span>
            {finder.others.map((o) => (
              <button key={o.id} type="button" className="rounded-lg bg-surface p-2 text-left text-xs" onClick={() => setLink(`https://youtu.be/${o.id}`)}>
                ▶ {o.title || o.id}{o.channel ? ` · ${o.channel}` : ''}
              </button>
            ))}
          </div>
        )}
      </div>
      <p className="text-sm font-bold">✍️ Elle ayar</p>
      <p className="text-sm text-muted">FTC yayınları gün boyu tek parça. Bir maçın videoda hangi anda başladığını bir kez işaretleyin; diğer bütün maçlar FTCScout’taki gerçek başlama saatlerinden hesaplanıp kendi başlangıcından açılır. Ayar ekipçe paylaşılır.</p>
      <ol className="list-decimal pl-5 text-sm text-muted">
        <li>YouTube’da yayını açın, bir maçın başladığı anda durdurun.</li>
        <li>“Paylaş” → “Başlangıç zamanı”nı işaretleyip linki kopyalayın ve aşağıya yapıştırın (süre kendiliğinden gelir) – ya da süreyi elle yazın.</li>
        <li>O maçı listeden seçip kaydedin.</li>
      </ol>
      <input className="input" placeholder="YouTube linki (örn. https://youtu.be/…?t=3725)" value={link} onChange={(e) => setLink(e.target.value)} aria-label="YouTube linki" />
      {link && !yt && <p className="text-sm text-bad">YouTube linki tanınmadı.</p>}
      <div className="grid grid-cols-2 gap-2">
        <label className="grid gap-1 text-xs text-muted">
          Hangi maç?
          <select className="input" value={anchor} onChange={(e) => setAnchor(e.target.value)} aria-label="Referans maç">
            {played.map((m) => (
              <option key={m.key} value={m.key}>{m.label} · {hm(m.time)}</option>
            ))}
          </select>
        </label>
        <label className="grid gap-1 text-xs text-muted">
          Videoda başladığı an
          <input className="input" placeholder="1:02:05" value={time} onChange={(e) => setTime(e.target.value)} aria-label="Videodaki başlangıç zamanı" />
        </label>
      </div>
      <input className="input" placeholder="Not (isteğe bağlı, örn. 1. gün, Saha 2)" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Video notu" />
      {ok && <p className="text-xs text-muted">{am.label} → videoda {fmtSec(sec)}. Örneğin bir sonraki maç yaklaşık {fmtSec(sec + ((Date.parse(played[played.indexOf(am) + 1]?.time || am.time) - Date.parse(am.time)) / 1000))} civarında açılacak.</p>}
      <button type="button" className="btn-primary" disabled={!ok} onClick={add}>💾 Videoyu kaydet</button>
      {videos.length > 0 && (
        <div className="grid gap-1.5">
          <span className="text-sm font-bold">Kayıtlı videolar</span>
          {videos.map((v) => (
            <div key={v.id} className="flex items-center gap-2 rounded-xl bg-raised p-2 text-sm">
              <span className="min-w-0 flex-1 truncate">{v.autoFound ? '🤖' : '▶'} {v.title || v.videoId} · {v.autoFound ? `yayın ${hm(v.anchorAt)}’da başladı` : `${v.anchorLabel} = ${fmtSec(v.anchorSec)}`}{v.by ? ` · ${v.by}` : ''}</span>
              <a className="text-xs underline" href={`https://www.youtube.com/watch?v=${v.videoId}&t=${Math.round(v.anchorSec)}s`} target="_blank" rel="noopener noreferrer">Kontrol ↗</a>
              <button type="button" className="px-1 text-muted" aria-label="Videoyu sil" onClick={() => {
                if (!confirm('Bu video ayarı silinsin mi?')) return;
                if (v.autoFound) {
                  try {
                    const k = JSON.parse(localStorage.getItem('bb2.ytauto.skip')) || [];
                    localStorage.setItem('bb2.ytauto.skip', JSON.stringify([...k, v.id].slice(-50)));
                  } catch { /* dolu */ }
                }
                onSave({ ...v, deleted: true, updatedAt: new Date().toISOString() });
              }}>🗑</button>
            </div>
          ))}
          <p className="text-xs text-muted">Birden çok video (ör. her gün ayrı yayın) eklenebilir; her maç için en yakın video seçilir.</p>
        </div>
      )}
    </section>
  );
}
