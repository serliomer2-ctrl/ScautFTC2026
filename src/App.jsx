import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ScoutForm from './components/ScoutForm.jsx';
import Login, { SyncSettings } from './components/Login.jsx';
import { RecordList } from './components/Records.jsx';
import TeamsView from './components/TeamsView.jsx';
import { AllianceView, PredictorView } from './components/StrategyViews.jsx';
import { Toast } from './components/ui.jsx';
import MatchExtras from './components/MatchExtras.jsx';
import SaveConfirm from './components/SaveConfirm.jsx';
import QRTransfer from './components/QRTransfer.jsx';
import PitScouting, { cleanPit, newPit, pitId, toggleAlert } from './components/PitScouting.jsx';
import HeadToHead from './components/HeadToHead.jsx';
import EventSchedule from './components/EventSchedule.jsx';
import MatchScreen, { PreMatch, loadMatchMode, saveMatchMode } from './components/MatchMode.jsx';
import MasterScanner from './components/MasterScanner.jsx';
import ScouterQRSend, { MatchQR } from './components/CompactQR.jsx';
import TeamProfileCard from './components/TeamProfileCard.jsx';
import Picklist from './components/Picklist.jsx';
import WhatIf from './components/WhatIf.jsx';
import Briefing from './components/Briefing.jsx';
import TextSync from './components/TextSync.jsx';
import Gallery from './components/Gallery.jsx';
import ConsensusPanel from './components/ConsensusPanel.jsx';
import Report from './components/Report.jsx';
import { averageRecords, resolvedForStats } from './lib/consensus.js';
import AuthScreen from './components/AuthScreen.jsx';
import TasksHub from './components/Tasks.jsx';
import { ensureEscrow, isAdmin, isBanned, isDeleted, isStale, loadAuth, markMessagesSeen, pruneSpaces, refreshProfile, sessionFor, setActive, signOut as tenantSignOut, unreadMessages } from './lib/tenancy.js';
import ChangePassword from './components/ChangePassword.jsx';
import AdminPanel from './components/AdminPanel.jsx';
import Guide from './components/Guide.jsx';
import Inbox from './components/Inbox.jsx';
import SpacesPanel from './components/SpacesPanel.jsx';
import ShareToRoom, { SharedPicklists } from './components/ShareToRoom.jsx';
import HeatMap from './components/HeatMap.jsx';
import { ActivityPanel, ActivityToasts } from './components/Activity.jsx';
import { activityRecord, createCoalescer, describe, RECENT_MS } from './lib/activity.js';
import { freeOptionalStorage, loadCache, pullOnly, storageFull, subscribe as subscribeStore } from './lib/store.js';
import { taskProgress } from './lib/tasks.js';
import { cachedEvent, lastEventPref } from './lib/ftcscout.js';
import { exportPitCSV } from './lib/exportExtra.js';
import { DEFAULT_SCORING, PROXY_URL, SHOW_SYNC_SETTINGS, SYNC_INTERVAL_MS } from './config.js';
import { emptyRecord, migrate, validate } from './schema.js';
import { teamStats } from './lib/analytics.js';
import { isPractice } from './lib/matchKind.js';
import { FtcTeamHistory, OfficialMatches, ScoutVsReal } from './components/FtcScoutInfo.jsx';
import { StreamScout } from './components/StreamScout.jsx';
import { ACCENTS, COLOR_TOKENS, DEFAULT_UI, FONTS, TEXT_SIZES, applyUi, rgbToHex } from './lib/uiPrefs.js';
import { Arrange, Box, CustomProvider, DomCustomizer, EMPTY_CUSTOM, EditBar, PickLayer, sortByOrder, useUiEngine } from './lib/custom.jsx';
import LangPicker from './components/LangPicker.jsx';
import FtcLive from './components/FtcLive.jsx';
import { AnnouncementBanner, Announcements, Batteries, Checklists, DayPlan, Debriefs, IssueLog, JudgePrep, NextMatchPill, Parts, PlanReminder, StrategyBoard, openCritical } from './components/TeamTools.jsx';
import { sigName } from './lib/domCustom.js';
import { DraftSim, FinalRanking, MatchAnimator, PlayoffSim, RecordCheck } from './components/SimTools.jsx';
import { LiveWatcher } from './components/LiveWatch.jsx';
import EventBrowser from './components/EventBrowser.jsx';
import { encodeRecord, roomRecords } from './lib/rooms.js';
import { enqueue, loadLastSync, loadQueue, loadSession, loadToken, saveSession, subscribe, syncNow } from './lib/store.js';
import {
  clearDraft, exportCSV, exportJSON, importJSONFile, loadDraft, loadPrefs,
  loadRecords as loadLegacyRecords, saveDraft, savePrefs, saveRecords as saveLegacyRecords,
} from './storage.js';

const THEMES = [
  { id: 'oled', label: '🌑', meta: '#0f1115' },
  { id: 'dark', label: '🌙', meta: '#0f1115' },
  { id: 'field', label: '⚡', meta: '#000000' },
  { id: 'light', label: '☀️', meta: '#f4f5f8' },
];
/**
 * OfflineScout tarzı 4 ana sekme. Her ana sekmenin alt sekmeleri mevcut ekranlardır (id'ler aynı kaldı).
 * master: true olanlar yalnızca Master (Strateji Masası) rolünde görünür.
 */
const MAIN = [
  { id: 'scout', icon: '📝', label: 'Scout', subs: [['match', '⚡ Maç'], ['form', '📝 Detaylı'], ['pit', '🔧 Pit']] },
  { id: 'tasks', icon: '✅', label: 'Görevler', subs: [['tasks', 'Görevler']] },
  { id: 'sync', icon: '📡', label: 'Sync / QR', subs: [['list', 'Sync']] },
  { id: 'crew', icon: '🛠', label: 'Ekip', subs: [['board', '🎨 Tahta'], ['battery', '🔋 Batarya'], ['checks', '✅ Liste'], ['issues', '🔧 Arıza'], ['debrief', '📒 Değerl.'], ['news', '📣 Duyuru'], ['judge', '🎤 Jüri'], ['plan', '📅 Plan'], ['parts', '📦 Parça']] },
  { id: 'teams', icon: '🏆', label: 'Takımlar', subs: [['teams', 'Takımlar']], master: true },
  { id: 'strategy', icon: '🧠', label: 'Strateji', subs: [['brief', '📣 Brifing'], ['picklist', '📋 Liste'], ['alliance', '🤝 İttifak'], ['draft', '🎯 Seçim'], ['predict', '🎲 Simül.'], ['report', '📄 Rapor'], ['stream', '📺 Yayın']], master: true },
];
const mainOf = (leaf) => MAIN.find((m) => m.subs.some(([id]) => id === leaf)) || MAIN[0];
/** Kullanıcı özelleştirmesi uygulanmış menü: ad, ikon ve sıra (cfg = prefs.ui.custom) */
const navLabel = (cfg, m) => cfg.labels[`nav.${m.id}`] || m.label;
const navIcon = (cfg, m) => cfg.icons[`nav.${m.id}`] || m.icon;
const subLabel = (cfg, id, def) => cfg.labels[`sub.${id}`] || def;
const orderedMain = (cfg, list) => {
  const ids = sortByOrder(list.map((m) => m.id), cfg.order.nav);
  return ids.map((id) => list.find((m) => m.id === id));
};
const orderedSubs = (cfg, m, subs) => {
  const ids = sortByOrder(subs.map(([id]) => id), cfg.order[`sub.${m.id}`]);
  return ids.map((id) => subs.find(([x]) => x === id));
};

/** Kaydetmeden önce gizlenen / pasif alanlardaki artık verileri temizler */
function sanitize(rec) {
  const r = structuredClone(rec);
  delete r._pending;
  if (r.auto.hasAuto === false) {
    Object.assign(r.auto, {
      performance: '', success: null, odometry: null, vision: null, startPosition: null,
      routeCount: 0, pickupSource: null, tipCount: 0, soloTip: null,
    });
  }
  if (!r.teleop.driverAssist) r.teleop.assistDescription = '';
  if (r.robot.drivetrain !== 'other') r.robot.drivetrainOther = '';
  return r;
}

const ago = (iso) => {
  if (!iso) return 'hiç';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  return s < 60 ? 'az önce' : s < 3600 ? `${Math.round(s / 60)} dk önce` : `${Math.round(s / 3600)} sa önce`;
};

export default function App() {
  const [prefs, setPrefs] = useState(() => {
    const p = { theme: 'oled', scouter: '', scoring: DEFAULT_SCORING, myTeam: '', role: 'scouter', ...loadPrefs() };
    if (!p.myTeam) p.myTeam = '37677'; // Qubitrobotics – İttifak/Picklist/Program vurgusu için
    p.scoring = { ...DEFAULT_SCORING, ...p.scoring }; // Faz 5: eski kayıtlı modele ceza puanları eklenir
    if (!p.hand) p.hand = 'right';
    if (p.keepAwake === undefined) p.keepAwake = true;
    // Tek seferlik: yeni OLED tasarımına geçiş (kullanıcı sonra istediği temaya dönebilir)
    if (!p.uiV) Object.assign(p, { theme: 'oled', uiV: 3 });
    return p;
  });
  // Ekran özelleştirmeleri + seçili dil (giriş ekranı dahil her yerde)
  const [langErr, setLangErr] = useState('');
  useUiEngine(prefs.ui?.custom, prefs.lang || 'tr', () => setLangErr('Dil dosyası indirilemedi – internete bağlıyken tekrar deneyin.'));
  // Faz 7: serbest kayıtlı hesap + alanlar (takım / ortak oda). Eski (v1) oda oturumu yalnızca "legacy" ise kullanılır.
  const [account, setAccount] = useState(loadAuth);
  const [session, setSession] = useState(() => {
    const s = loadSession();
    return s?.legacy ? s : null;
  });
  const [legacyPick, setLegacyPick] = useState(false);
  const [notice, setNotice] = useState('');
  const [overlay, setOverlay] = useState(null); // 'password' | 'admin' | 'help'
  const [inbox, setInbox] = useState(() => unreadMessages(loadAuth()));
  // Oda silindiyse veya mentör/yönetici çıkardıysa alan listeden düşer (her senkronizasyondan sonra kontrol)
  useEffect(() => {
    if (!account) return undefined;
    let busy = false;
    const check = async () => {
      // Açık V1 odası silindiyse (bu cihazdan ya da başkası tarafından) o oturumdan çık
      setSession((s) => {
        if (!s?.legacy) return s;
        const gone = loadCache().deletedRooms?.[s.roomId] || loadQueue().some((o) => o.type === 'roomDelete' && o.roomId === s.roomId);
        if (!gone) return s;
        saveSession(null);
        return null;
      });
      if (busy) return;
      busy = true;
      try {
        const cur = loadAuth();
        if (!cur) return;
        // Şifre değiştiyse / hesap silindiyse / engellendiyse bu cihazdaki oturumu kapat
        const ban = isBanned(cur);
        if (isStale(cur) || isDeleted(cur) || ban) {
          const why = isDeleted(cur) ? 'Hesabınız kaldırıldı – bilgi için mentörünüze başvurun'
            : ban ? `Hesabınız engellendi${ban.reason ? ` – ${ban.reason}` : ''}`
              : 'Şifreniz değiştirildi – yeni şifreyle tekrar giriş yapın';
          tenantSignOut();
          saveSession(null);
          setSession(null);
          setAccount(null);
          setNotice(why);
          return;
        }
        // Yöneticiden gelen okunmamış mesajları yakala
        setInbox(unreadMessages(cur));
        const { auth: next, dropped } = await pruneSpaces(cur);
        if (dropped.length) {
          setAccount(next);
          setNotice(dropped.map((d) => `“${d.name}”: ${d.reason}`).join(' · '));
          setTimeout(() => setNotice(''), 6000);
          // Açık olan oda kalktıysa ondan çık
          setSession((s) => (s && !s.legacy && !next.spaces.some((x) => x.roomId === s.roomId) ? null : s));
        }
      } finally {
        busy = false;
      }
    };
    check();
    return subscribeStore(check);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.userId]);
  // Başka cihazda katılınan alanları getir (internet varsa)
  useEffect(() => {
    if (!account) return;
    pullOnly()
      .then(() => refreshProfile(account))
      .then((a) => a !== account && setAccount(a))
      .catch(() => {})
      .finally(() => ensureEscrow(loadAuth() || account).catch(() => {}));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account?.userId]);

  useEffect(() => {
    document.documentElement.dataset.theme = prefs.theme;
    applyUi(prefs.ui);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = THEMES.find((t) => t.id === prefs.theme)?.meta || '#0f1115';
    savePrefs(prefs);
  }, [prefs]);

  const enter = (s) => {
    saveSession(s);
    setSession(s);
    setPrefs((p) => ({ ...p, scouter: s.scouter }));
  };
  const leave = () => {
    saveSession(null);
    setSession(null);
  };

  const signOut = () => {
    tenantSignOut();
    setAccount(null);
    leave();
  };
  const pickSpace = (roomId) => {
    leave(); // eski oda oturumundan çık
    setLegacyPick(false);
    setAccount((a) => setActive(a, roomId));
  };

  const langBar = (
    <div className="fixed right-3 top-3 z-50 w-44">
      <LangPicker compact value={prefs.lang || 'tr'} onChange={(v) => (setLangErr(''), setPrefs((p) => ({ ...p, lang: v })))} />
      {langErr && <p className="mt-1 rounded-lg bg-bad/90 p-2 text-xs text-white">{langErr}</p>}
    </div>
  );
  if (!account)
    return (
      <>
        {langBar}
        <AuthScreen onAuth={(a) => (setNotice(''), setAccount(a))} notice={notice} />
      </>
    );
  if (account.mustChange) return <ChangePassword auth={account} forced onDone={setAccount} onSignOut={signOut} />;
  const inboxModal = inbox.length && overlay !== 'admin' && overlay !== 'help' && !account.mustChange
    ? <Inbox messages={inbox} onClose={() => { markMessagesSeen(inbox.map((m) => m.id)); setInbox([]); }} />
    : null;
  if (overlay === 'help') return <Guide onClose={() => setOverlay(null)} />;
  if (overlay === 'admin' && isAdmin(account))
    return <AdminPanel auth={account} onAuth={setAccount} onPick={pickSpace} onClose={() => setOverlay(null)} />;
  const pwModal = overlay === 'password' ? <ChangePassword auth={account} onDone={(a) => (setAccount(a), setOverlay(null))} onClose={() => setOverlay(null)} /> : null;
  const banner = notice ? (
    <div className="fixed inset-x-0 top-3 z-[60] mx-auto w-[calc(100%-2rem)] max-w-md rounded-2xl bg-warn p-3 text-sm font-bold text-black shadow-2xl">⚠ {notice}</div>
  ) : null;
  if (legacyPick)
    return (
      <>
        {banner}
        <Login
          onEnter={(s) => (enter({ ...s, legacy: true }), setLegacyPick(false))}
          defaultScouter={account.adSoyad}
          lockedScouter
          account={account}
          onAuth={setAccount}
          onPickSpace={pickSpace}
          onBack={account.spaces.length ? () => setLegacyPick(false) : null}
        />
      </>
    );
  const space = account.spaces.find((x) => x.roomId === account.active) || account.spaces[0];
  if (!session && !space)
    return (
      <>
        {banner}
        {pwModal}
        {inboxModal}
        <SpacesPanel first auth={account} onAuth={setAccount} onPick={pickSpace} onLegacy={() => setLegacyPick(true)} onOverlay={setOverlay} onSignOut={signOut} />
      </>
    );
  const current = session || sessionFor(account, space);
  return (
    <>
    {banner}
    {pwModal}
    {inboxModal}
    <Room
      key={current.roomId}
      session={current}
      prefs={prefs}
      setPrefs={setPrefs}
      account={account}
      setAccount={setAccount}
      onPick={pickSpace}
      onLegacy={() => setLegacyPick(true)}
      onSignOut={signOut}
      onOverlay={setOverlay}
    />
    </>
  );
}

function Room({ session, prefs, setPrefs, account, setAccount, onPick, onLegacy, onSignOut, onOverlay }) {
  const [allRecords, setRecords] = useState([]);
  // Oda listesi: maç kayıtları (kind yok) + pit / görev / üyelik / katılımcı / paylaşılan not kayıtları
  const records = useMemo(() => allRecords.filter((r) => !r.kind), [allRecords]);
  const space = session.space || null; // null = eski (v1) oda
  const myTeam = account.spaces.find((x) => x.kind === 'team') || null;
  const memberRecs = useMemo(() => allRecords.filter((r) => r.kind === 'member' && !r.removed), [allRecords]);
  const participants = useMemo(() => allRecords.filter((r) => r.kind === 'participant' && !r.removed), [allRecords]);
  const notes = useMemo(() => allRecords.filter((r) => r.kind === 'note'), [allRecords]);
  // Bu alandaki rolüm: takımda üyelik kaydı, ortak odada katılımcı (yönetici = mentör yetkisi)
  const rol =
    space?.kind === 'team'
      ? memberRecs.find((m) => m.userId === account.userId)?.role || space.role
      : space?.kind === 'shared'
        ? (participants.find((x) => myTeam && x.teamNumber === myTeam.teamNumber)?.role || space.role) === 'admin'
          ? 'mentor'
          : 'member'
        : 'member';
  // Görev sistemi için kimlik: ortak odada görevler TAKIMLARA atanır
  const auth = {
    memberId: space?.kind === 'shared' ? (myTeam ? `team:${myTeam.teamNumber}` : account.userId) : account.userId,
    userId: account.userId,
    adSoyad: account.adSoyad,
    rol: rol === 'mentor' ? 'mentor' : 'member',
    gitHub: '',
  };
  const roster = useMemo(
    () => ({
      members:
        space?.kind === 'shared'
          ? participants.map((x) => ({ id: x.teamNumber ? `team:${x.teamNumber}` : x.id, adSoyad: x.teamNumber ? `#${x.teamNumber} ${x.teamName}` : x.teamName, rol: x.role === 'admin' ? 'mentor' : 'member', teamNumber: x.teamNumber }))
          : memberRecs.map((m) => ({ id: m.userId, adSoyad: m.adSoyad, rol: m.role })),
    }),
    [space, participants, memberRecs],
  );
  const [showSpaces, setShowSpaces] = useState(false);
  // "Bizim takım" (picklist / ittifak / program vurgusu) varsayılanı: kullanıcının takım alanı (bir kez; sonra elle değiştirilebilir)
  useEffect(() => {
    if (myTeam && prefs.myTeamFor !== myTeam.roomId) setPrefs((p) => ({ ...p, myTeam: myTeam.teamNumber, myTeamFor: myTeam.roomId }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [myTeam?.roomId]);
  const onLeave = () => setShowSpaces((v) => !v);
  // Faz 6: mentör görevleri (oda kayıtlarında kind: 'task')
  const tasks = useMemo(() => allRecords.filter((r) => r.kind === 'task'), [allRecords]);
  // 🛠 Ekip araçları: taktik tahtası, batarya, kontrol listesi
  const boards = useMemo(() => allRecords.filter((r) => r.kind === 'board'), [allRecords]);
  const batteries = useMemo(() => allRecords.filter((r) => r.kind === 'battery'), [allRecords]);
  const checklists = useMemo(() => allRecords.filter((r) => r.kind === 'check'), [allRecords]);
  const issues = useMemo(() => allRecords.filter((r) => r.kind === 'issue'), [allRecords]);
  const debriefs = useMemo(() => allRecords.filter((r) => r.kind === 'debrief'), [allRecords]);
  const critical = openCritical(issues);
  const announcements = useMemo(() => allRecords.filter((r) => r.kind === 'announce'), [allRecords]);
  const judgeAnswers = useMemo(() => allRecords.filter((r) => r.kind === 'judgeqa'), [allRecords]);
  const planItems = useMemo(() => allRecords.filter((r) => r.kind === 'plan'), [allRecords]);
  const parts = useMemo(() => allRecords.filter((r) => r.kind === 'part'), [allRecords]);
  const evVideos = useMemo(() => allRecords.filter((r) => r.kind === 'evvideo'), [allRecords]);
  // FTCScout etkinliği (Simül./Yayın'da en son yüklenen; önbellekten, internetsiz de)
  const [ftcEv, setFtcEv] = useState(() => {
    const l = lastEventPref();
    return l.code ? cachedEvent(l.season, l.code) : null;
  });
  useEffect(() => {
    const on = (e) => e.detail && setFtcEv(e.detail);
    window.addEventListener('bb-ftc-event', on);
    return () => window.removeEventListener('bb-ftc-event', on);
  }, []);
  const pitRecords = useMemo(() => allRecords.filter((r) => r.kind === 'pit'), [allRecords]);
  const streamRecs = useMemo(() => allRecords.filter((r) => r.kind === 'stream' && !r.deleted), [allRecords]);
  const pitByTeam = useMemo(() => Object.fromEntries(pitRecords.map((r) => [String(r.team?.number), r])), [pitRecords]);
  const [confirming, setConfirming] = useState(false);
  const history = useRef([]); // Geri Al (Undo) yığını
  const lastEdit = useRef({ k: '', t: 0 });
  const [histLen, setHistLen] = useState(0);
  const [undecryptable, setUndecryptable] = useState(0);
  const [queueLen, setQueueLen] = useState(() => loadQueue().length);
  const [sync, setSync] = useState({ busy: false, error: '', last: loadLastSync(), online: navigator.onLine });
  const [rec, setRec] = useState(() => {
    const d = loadDraft();
    return d && d.roomId === session.roomId ? d : { ...emptyRecord(), roomId: session.roomId, scouter: session.scouter };
  });
  const [errors, setErrors] = useState({});
  const [tab, setTab] = useState(() => {
    const st = prefs.ui?.startTab;
    const leaf = MAIN.find((m) => m.subs.some(([id]) => id === st));
    return leaf && (!leaf.master || prefs.role === 'master') ? st : 'match';
  });
  const lastSub = useRef({});
  const role = prefs.role === 'master' ? 'master' : 'scouter';
  const hiddenTabs = prefs.ui?.hiddenTabs || [];
  const custom = { ...EMPTY_CUSTOM, ...prefs.ui?.custom };
  const setCustom = (fn) =>
    setPrefs((p) => {
      const cur = { ...EMPTY_CUSTOM, ...p.ui?.custom };
      return { ...p, ui: { ...DEFAULT_UI, ...p.ui, custom: typeof fn === 'function' ? fn(cur) : fn } };
    });
  const [editing, setEditing] = useState(false);
  const [picking, setPicking] = useState(false);
  useEffect(() => {
    if (!editing) setPicking(false);
  }, [editing]);
  const visibleMain = orderedMain(custom, MAIN.filter((m) => (role === 'master' || !m.master) && (m.id === 'scout' || !hiddenTabs.includes(m.id) || mainOf(tab).id === m.id)));
  const visibleSubs = (m) => {
    const subs = m.subs.filter(([id]) => !hiddenTabs.includes(id) || id === tab);
    return orderedSubs(custom, m, subs.length ? subs : m.subs.slice(0, 1));
  };
  // Maç ekranı durumu (faz, saat). Uygulama yeniden açıldığında doğrudan maça atlamaz, "devam et" sorar.
  const [mm, setMmState] = useState(() => {
    const m = loadMatchMode();
    return m && m.roomId === session.roomId ? { ...m, active: false, resumable: !!m.active || m.resumable } : null;
  });
  const setMm = (m) => {
    setMmState(m);
    saveMatchMode(m);
  };
  const [lastSaved, setLastSaved] = useState(null);
  // Açılışta yarım kalmış taslak var mıydı? (uyarı yalnızca bu durumda gösterilir)
  const [resumeAsk, setResumeAsk] = useState(() => !!(mm?.resumable || rec.match.teamNumber || rec.match.matchNumber));
  const [filter, setFilter] = useState('');
  const [selectedTeam, setSelectedTeam] = useState(null);
  const [toast, setToast] = useState(null);
  // Ekip etkinliği: başkalarının yaptıkları bildirim olarak gelir (kenar = yapan kişinin rengi)
  const [loaded, setLoaded] = useState(false);
  const [actToasts, setActToasts] = useState([]);
  const [showActivity, setShowActivity] = useState(false);
  const [actUnread, setActUnread] = useState(0);
  const [showSettings, setShowSettings] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const toastTimer = useRef(null);
  const fileRef = useRef(null);
  const legacy = useMemo(() => loadLegacyRecords(), []);
  const [legacyCount, setLegacyCount] = useState(legacy.length);

  const isEditing = records.some((r) => r.id === rec.id);
  // Faz 5: aynı maç+takımın çoklu gözlemleri analizde tek (ortalama) kayıt olarak sayılır
  const consensus = useMemo(() => resolvedForStats(records, prefs.scoring), [records, prefs.scoring]);
  const stats = useMemo(() => teamStats(consensus.records, prefs.scoring, { includePractice: !!prefs.includePractice }), [consensus, prefs.scoring, prefs.includePractice]);
  const practiceCount = useMemo(() => records.filter((r) => isPractice(r.match?.matchNumber)).length, [records]);
  const [teamsView, setTeamsView] = useState('list');

  const flash = useCallback((text, type = 'ok') => {
    setToast({ text, type });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 2600);
  }, []);

  // Cache / kuyruk değiştikçe oda kayıtlarını yeniden hesapla (özel odada şifre çözülür)
  const refresh = useCallback(() => {
    setQueueLen(loadQueue().length);
    roomRecords(session).then(({ records, failed }) => {
      setRecords(records);
      setUndecryptable(failed);
      setLoaded(true);
    });
  }, [session]);
  useEffect(() => {
    refresh();
    return subscribe(refresh);
  }, [refresh]);

  useEffect(() => {
    saveDraft(rec);
  }, [rec]);

  const runSync = useCallback(
    async (manual = false) => {
      if (!navigator.onLine) {
        setSync((s) => ({ ...s, online: false }));
        if (manual) flash('Çevrimdışı – kayıtlar cihazda bekliyor', 'error');
        return;
      }
      setSync((s) => ({ ...s, busy: true, online: true }));
      try {
        const r = await syncNow();
        setSync({ busy: false, error: '', last: new Date().toISOString(), online: true, held: r.held || 0, heldReason: r.heldReason || '' });
        if (manual)
          flash(
            r.needsToken
              ? 'Veri çekildi. Göndermek için GitHub anahtarı gerekli'
              : r.held
                ? `${r.pushed ? `${r.pushed} işlem gönderildi ✓ · ` : ''}${r.held} işlem sunucu güncellenince gönderilecek`
                : r.pushed
                  ? `${r.pushed} işlem gönderildi ✓`
                  : 'Güncel ✓',
            r.needsToken ? 'error' : 'ok',
          );
      } catch (e) {
        setSync((s) => ({ ...s, busy: false, error: e.message }));
        if (manual) flash(e.message, 'error');
      }
    },
    [flash],
  );

  // Otomatik senkronizasyon: açılışta, periyodik, bağlantı gelince, uygulamaya dönünce
  useEffect(() => {
    runSync();
    const id = setInterval(() => document.visibilityState === 'visible' && runSync(), SYNC_INTERVAL_MS);
    const on = () => runSync();
    const off = () => setSync((s) => ({ ...s, online: false }));
    const vis = () => document.visibilityState === 'visible' && runSync();
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    document.addEventListener('visibilitychange', vis);
    return () => {
      clearInterval(id);
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
      document.removeEventListener('visibilitychange', vis);
    };
  }, [runSync]);

  /* ---------- Ekip etkinliği ---------- */
  const actorName =
    space?.kind === 'shared' && myTeam ? `${account.adSoyad} (#${myTeam.teamNumber})` : account.adSoyad || session.scouter || 'Biri';
  const byIdRef = useRef(new Map());
  byIdRef.current = useMemo(() => new Map(allRecords.map((r) => [r.id, r])), [allRecords]);
  const actCtx = useRef({});
  actCtx.current = { session, userId: account.userId, by: actorName, runSync };
  // Art arda yapılan işlemler (birleştirme, içe aktarma…) tek bildirimde toplanır
  const actLog = useRef(null);
  if (!actLog.current)
    actLog.current = createCoalescer(async (items) => {
      const c = actCtx.current;
      const a = activityRecord({ roomId: c.session.roomId, userId: c.userId, by: c.by, items });
      enqueue({ type: 'record', roomId: c.session.roomId, item: await encodeRecord(c.session, a) });
      c.runSync();
    });
  useEffect(() => () => actLog.current?.flush(), []); // alandan çıkarken bekleyeni yaz

  const activities = useMemo(
    () =>
      allRecords
        .filter((r) => r.kind === 'activity' && Date.now() - Date.parse(r.at || 0) < RECENT_MS)
        .sort((a, b) => (b.at || '').localeCompare(a.at || '')),
    [allRecords],
  );
  // Görülen etkinlik kimlikleri cihazda tutulur (saat farkından etkilenmez). İlk açılışta eskiler bildirilmez.
  useEffect(() => {
    if (!loaded) return;
    const key = `bb3.act.seen.${session.roomId}`;
    let seen;
    try {
      seen = JSON.parse(localStorage.getItem(key));
    } catch {
      seen = null;
    }
    const ids = activities.map((a) => a.id);
    const save = (list) => {
      try {
        localStorage.setItem(key, JSON.stringify(list.filter((id) => ids.includes(id)).slice(0, 400)));
      } catch { /* depolama kapalı */ }
    };
    if (!Array.isArray(seen)) return save(ids); // bu cihazda bu alan ilk kez açıldı
    const known = new Set(seen);
    const fresh = activities.filter((a) => !known.has(a.id) && a.userId !== account.userId);
    if (fresh.length) {
      setActToasts((t) => [...fresh.slice(0, 3), ...t.filter((x) => !fresh.some((f) => f.id === x.id))].slice(0, 3));
      setActUnread((n) => n + fresh.length);
    }
    save([...ids.filter((id) => known.has(id) || activities.find((a) => a.id === id))]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activities, loaded]);
  const dismissAct = useCallback((id) => setActToasts((t) => t.filter((x) => x.id !== id)), []);
  const activityPeople = useMemo(
    () => (space?.kind === 'team' ? memberRecs.map((m) => ({ id: m.userId, name: m.adSoyad })) : []),
    [space, memberRecs],
  );

  function update(section, key, value) {
    // Geri Al için önceki hali sakla; aynı metin alanına art arda yazmayı tek adım say
    const k = `${section}.${key}`;
    const now = Date.now();
    const coalesce = typeof value === 'string' && lastEdit.current.k === k && now - lastEdit.current.t < 1500;
    lastEdit.current = { k, t: now };
    if (!coalesce) {
      history.current.push(rec);
      if (history.current.length > 80) history.current.shift();
      setHistLen(history.current.length);
    }
    setRec((prev) => (section ? { ...prev, [section]: { ...prev[section], [key]: value } } : { ...prev, [key]: value }));
    if (errors[key]) setErrors((e) => ({ ...e, [key]: undefined }));
  }

  /** Birden çok alanı tek Geri Al adımıyla değiştirir (örn. TeleOp skor + döngü süresi) */
  function patch(fn) {
    history.current.push(rec);
    if (history.current.length > 80) history.current.shift();
    setHistLen(history.current.length);
    lastEdit.current = { k: '', t: 0 };
    setRec((prev) => fn(prev));
  }

  function resetHistory() {
    history.current = [];
    lastEdit.current = { k: '', t: 0 };
    setHistLen(0);
  }

  function undo() {
    const prev = history.current.pop();
    if (!prev) return;
    lastEdit.current = { k: '', t: 0 };
    setRec(prev);
    setHistLen(history.current.length);
    if (!mm?.active) flash('↶ Geri alındı'); // maç ekranında bildirim başlığı kapatmasın
  }

  /** Kaydet'e basınca: önce doğrula, sorun yoksa özet/onay penceresini aç */
  function requestSave() {
    if (Object.keys(validate(rec)).length) return save();
    setConfirming(true);
  }

  function newForm(scouter = rec.scouter) {
    resetHistory();
    clearDraft();
    setRec({ ...emptyRecord(), roomId: session.roomId, scouter });
    setErrors({});
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function pushRecord(r, opts = {}) {
    const prev = byIdRef.current.get(r.id);
    enqueue({ type: 'record', roomId: session.roomId, item: await encodeRecord(session, r) });
    if (!opts.silent) actLog.current.add(describe(prev, r));
  }

  async function save() {
    const errs = validate(rec);
    setErrors(errs);
    if (Object.keys(errs).length) {
      flash(Object.values(errs)[0], 'error');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    const now = new Date().toISOString();
    const clean = {
      ...sanitize(rec),
      roomId: session.roomId,
      // Düzenlenen eski kayıtta orijinal gözlemci korunur; yeni kayıtta giriş yapan kullanıcı yazılır
      scouter: isEditing ? rec.scouter || auth.adSoyad : auth.adSoyad,
      scouterId: isEditing ? rec.scouterId || null : auth.userId,
      scouterRole: isEditing ? rec.scouterRole || null : auth.rol,
      // Faz 7: hangi takımın gözlemcisi (ortak odada birleştirme / iş bölümü için)
      ...(isEditing ? {} : myTeam ? { scoutTeam: { number: myTeam.teamNumber, name: myTeam.teamName }, teamCode: myTeam.roomId } : {}),
      createdAt: rec.createdAt || now,
      updatedAt: now,
    };
    const dup = records.find(
      (r) => r.id !== clean.id && String(r.match.teamNumber) === String(clean.match.teamNumber) && String(r.match.matchNumber) === String(clean.match.matchNumber),
    );
    if (dup && !confirm(`#${clean.match.teamNumber} için ${clean.match.matchNumber} maçı zaten kayıtlı (${dup.scouter || '?'}). Onun yerine bu kayıt geçsin mi?`)) return;
    try {
      await pushRecord(clean);
      if (dup) await pushRecord({ id: dup.id, roomId: session.roomId, deleted: true, updatedAt: now });
    } catch (e) {
      return flash(e.message, 'error');
    }
    flash(isEditing ? 'Kayıt güncellendi ✓' : `#${clean.match.teamNumber} kaydedildi ✓`);
    newForm(clean.scouter);
    runSync();
    return clean;
  }

  const foreign = (r) => space?.kind === 'shared' && r.scoutTeam?.number && myTeam && r.scoutTeam.number !== myTeam.teamNumber;
  function edit(r) {
    if (foreign(r)) return flash(`Bu kayıt #${r.scoutTeam.number} takımına ait – yalnızca o takım düzenleyebilir`, 'error');
    resetHistory();
    setRec(structuredClone(r));
    setErrors({});
    setTab('form');
    window.scrollTo({ top: 0 });
  }

  async function remove(r) {
    if (foreign(r)) return flash(`Bu kayıt #${r.scoutTeam.number} takımına ait – yalnızca o takım silebilir`, 'error');
    if (!confirm(`#${r.match.teamNumber} – Maç ${r.match.matchNumber} silinsin mi? (Odadaki herkes için silinir)`)) return;
    // Silme = "tombstone": diğer cihazlardaki eski kopya geri gelmesin diye silindi işaretli yeni sürüm
    await pushRecord({ id: r.id, roomId: session.roomId, deleted: true, updatedAt: new Date().toISOString() });
    flash('Kayıt silindi');
    runSync();
  }

  async function importInto(list) {
    for (const r of list) await pushRecord({ ...r, roomId: session.roomId, updatedAt: r.updatedAt || new Date().toISOString() });
    flash(`${list.length} kayıt odaya eklendi`);
    runSync();
  }

  /** QR'dan gelen kayıtları birleştirir: aynı id → yeni olan kazanır; aynı takım+maç farklı id → yeni olan kalır */
  const importScanned = async (list, opts = {}) => {
    const sum = { added: 0, updated: 0, skipped: 0, replaced: 0 };
    const byId = new Map(allRecords.map((r) => [r.id, r]));
    const now = new Date().toISOString();
    for (const raw of list) {
      if (raw.kind === 'task') {
        const ex = byId.get(raw.id);
        if (!raw.id || (ex && (ex.updatedAt || '') >= (raw.updatedAt || ''))) {
          sum.skipped++;
          continue;
        }
        const { _pending, ...task } = raw;
        await pushRecord({ ...task, roomId: session.roomId });
        ex ? sum.updated++ : sum.added++;
        byId.set(raw.id, raw);
        continue;
      }
      const isPit = raw.kind === 'pit';
      const r = isPit ? cleanPit(raw) : migrate(raw);
      delete r._pending;
      r.roomId = session.roomId;
      if (!r.id || (!isPit && !r.match.teamNumber)) continue;
      const ex = byId.get(r.id);
      if (ex && (ex.updatedAt || '') >= (r.updatedAt || '')) {
        sum.skipped++;
        continue;
      }
      if (isPit && ex?.pit?.photo && !r.pit.photo) r.pit.photo = ex.pit.photo; // QR fotoğraf taşımaz
      if (!ex && !isPit) {
        const dup = records.find(
          (x) =>
            String(x.match.teamNumber) === String(r.match.teamNumber) &&
            String(x.match.matchNumber) === String(r.match.matchNumber) &&
            (x.scouter || '') === (r.scouter || ''), // farklı gözlemci → silinmez, doğrulama motoruna gider
        );
        if (dup) {
          if ((dup.updatedAt || '') >= (r.updatedAt || '')) {
            sum.skipped++;
            continue;
          }
          await pushRecord({ id: dup.id, roomId: session.roomId, deleted: true, updatedAt: now });
          sum.replaced++;
        }
      }
      await pushRecord(r);
      ex ? sum.updated++ : sum.added++;
      byId.set(r.id, r);
    }
    if (sum.added + sum.updated) runSync();
    if (!opts.quiet) flash(`QR: ${sum.added} yeni, ${sum.updated} güncel, ${sum.skipped} zaten vardı`);
    return sum;
  };

  /** Takım profilinden canlı garaj rozeti aç/kapa – pit kaydı yoksa oluşturur */
  async function togglePitAlert(num, alertId) {
    const ex = pitByTeam[String(num)];
    const base = ex ? cleanPit(ex) : { ...newPit(num, stats.find((t) => t.num === String(num))?.name || ''), id: await pitId(session, num) };
    const now = new Date().toISOString();
    const next = { ...base, kind: 'pit', roomId: session.roomId, scouter: base.scouter || session.scouter, createdAt: base.createdAt || now, updatedAt: now };
    next.pit = { ...next.pit, alerts: toggleAlert(next.pit.alerts, alertId, session.scouter) };
    await pushRecord(next);
    runSync();
  }

  async function saveTask(t) {
    await pushRecord({ ...t, roomId: session.roomId, scouter: auth.adSoyad });
    runSync();
  }
  async function saveTool(r) {
    await pushRecord({ ...r, roomId: session.roomId, updatedAt: r.updatedAt || new Date().toISOString() });
    runSync();
  }
  async function deleteTool(r) {
    await pushRecord({ id: r.id, kind: r.kind, title: r.title || r.name, roomId: session.roomId, deleted: true, updatedAt: new Date().toISOString() });
    runSync();
  }
  async function deleteTask(t) {
    await pushRecord({ id: t.id, roomId: session.roomId, deleted: true, updatedAt: new Date().toISOString() });
    runSync();
  }
  const schedule = useMemo(() => {
    try {
      const last = JSON.parse(localStorage.getItem('bb2.event.last')) || {};
      return last.code ? cachedEvent(last.season, last.code) : null;
    } catch {
      return null;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);
  const myOpenTasks = useMemo(() => {
    const ctx = { records, pits: pitRecords, members: roster?.members || [], schedule };
    return tasks.filter((t) => t.assignee === auth.memberId && !taskProgress(t, ctx).complete).length;
  }, [tasks, records, pitRecords, roster, schedule, auth]);

  /** Veri doğrulama kararı: 'average' veya seçilen kaydın id'si */
  async function resolveConsensus(g, choice) {
    const now = new Date().toISOString();
    if (choice === 'average') {
      // Orijinal kayıtları birleşik kaydın İÇİNDE sakla → sonradan "Ayır" ile 2 kayda geri dönülebilir
      const originals = g.records.map(({ _pending, _consensus, consensus, ...o }) => o);
      const merged = {
        ...averageRecords(g.records),
        id: crypto.randomUUID(),
        roomId: session.roomId,
        createdAt: now,
        updatedAt: now,
        consensus: { status: 'merged', from: g.records.map((r) => r.id), originals, by: session.scouter, at: now },
      };
      await pushRecord(merged);
      for (const r of g.records) await pushRecord({ id: r.id, roomId: session.roomId, deleted: true, updatedAt: now });
      flash(`#${g.team} ${g.match}: kayıtlar birleştirildi (istenirse Ayır ile geri alınır)`);
    } else {
      for (const r of g.records) if (r.id !== choice) await pushRecord({ id: r.id, roomId: session.roomId, deleted: true, updatedAt: now });
      flash(`#${g.team} ${g.match}: seçilen kayıt tutuldu`);
    }
    runSync();
  }

  // Birleştirmeyi geri al: saklanan 2 orijinali geri getir, birleşik kaydı kaldır (mentör / yönetici)
  async function undoMerge(r) {
    const originals = r.consensus?.originals;
    if (!originals?.length) return flash('Bu birleştirme geri alınamıyor (eski sürüm – orijinaller saklı değil)', 'error');
    if (!confirm(`#${r.match.teamNumber} – Maç ${r.match.matchNumber}: birleştirme geri alınıp ${originals.length} ayrı kayda dönülsün mü?`)) return;
    const now = new Date().toISOString();
    for (const o of originals) await pushRecord({ ...o, roomId: session.roomId, deleted: false, updatedAt: now });
    await pushRecord({ id: r.id, roomId: session.roomId, deleted: true, updatedAt: now });
    flash(`#${r.match.teamNumber} ${r.match.matchNumber}: ${originals.length} kayda ayrıldı`);
    runSync();
  }

  async function savePit(p) {
    p = { ...p, scouter: p.scouterId ? p.scouter : auth.adSoyad, scouterId: p.scouterId || auth.userId, ...(myTeam && !p.scoutTeam ? { scoutTeam: { number: myTeam.teamNumber, name: myTeam.teamName } } : {}) };
    await pushRecord(p);
    flash(`#${p.team.number} pit kaydı kaydedildi ✓`);
    runSync();
  }

  async function onImport(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      await importInto(await importJSONFile(file));
    } catch {
      flash('Geçersiz JSON dosyası', 'error');
    }
  }

  const exportRows = records.map(({ _pending, ...r }) => r);
  const hasToken = !!PROXY_URL || !!loadToken();

  const statusColor = !sync.online ? 'bg-bad' : sync.error ? 'bg-bad' : sync.held ? 'bg-warn' : queueLen ? 'bg-accent' : 'bg-ok';
  const statusText = !sync.online
    ? `Çevrimdışı · ${queueLen} bekliyor`
    : sync.busy
      ? 'Senkronize ediliyor…'
      : sync.error
        ? 'Hata – tekrar denenecek'
        : sync.held
          ? `Güncel · ${sync.held} işlem sunucu güncellemesini bekliyor`
          : queueLen
          ? `${queueLen} işlem bekliyor${hasToken ? '' : ' (anahtar yok)'}`
          : `Güncel · ${ago(sync.last)}`;

  return (
    <CustomProvider cfg={custom} setCfg={setCustom} editing={editing}>
    <div className="mx-auto min-h-screen max-w-3xl px-4 pb-44">
      <DomCustomizer editing={editing} />
      {editing && picking && <PickLayer cfg={custom} setCfg={setCustom} />}
      {editing && (
        <EditBar
          picking={picking}
          setPicking={setPicking}
          onDone={() => setEditing(false)}
          onReset={() => confirm('Tüm ekran düzenlemeleri (yazılar, sıralar, gizlenenler, menü) silinsin mi?') && setCustom({ ...EMPTY_CUSTOM })}
        />
      )}
      <Toast toast={toast} />
      {confirming && (
        <SaveConfirm
          rec={rec}
          isEditing={isEditing}
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            setConfirming(false);
            const fromMatch = mm?.active;
            const saved = await save();
            if (saved && fromMatch) {
              setMm(null);
              if (role === 'scouter') setLastSaved(saved);
            }
          }}
        />
      )}

      {lastSaved && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 sm:items-center" role="dialog" aria-modal="true" aria-label="Maç QR">
          <div className="card w-full max-w-md rounded-b-none sm:rounded-2xl">
            <h2 className="text-xl font-extrabold">✅ #{lastSaved.match.teamNumber} · {lastSaved.match.matchNumber} kaydedildi</h2>
            <p className="mb-3 text-sm text-muted">Master cihaza okutun (internet gerekmez).</p>
            <MatchQR record={lastSaved} />
            <button className="btn-primary mt-3 min-h-[60px] w-full text-lg" onClick={() => (setLastSaved(null), setTab('match'))}>⚡ Yeni Maç</button>
          </div>
        </div>
      )}
      {tab === 'match' && mm?.active && (
        <MatchScreen
          rec={rec}
          update={update}
          patch={patch}
          undo={undo}
          histLen={histLen}
          state={mm}
          setState={setMm}
          onFinish={requestSave}
          hand={prefs.hand}
          keepAwake={prefs.keepAwake}
          onExit={() => {
            setMm({ ...mm, active: false, resumable: true });
            setResumeAsk(true);
          }}
        />
      )}

      <header className="sticky top-0 z-30 -mx-4 border-b border-line bg-bg/95 px-4 pb-3 pt-[max(0.75rem,env(safe-area-inset-top))] backdrop-blur">
        <div className="flex items-center gap-2">
          <img src="./logo.webp" alt="Qubitrobotics logosu" className="h-10 w-10 shrink-0 rounded-xl" />
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-base font-extrabold leading-tight sm:text-lg">
              {space ? (space.kind === 'team' ? '🏠' : '🤝') : session.type === 'private' ? '🔒' : '🌐'} {session.roomName}
            </h1>
            <p className="truncate text-xs text-muted">
              {auth.rol === 'mentor' ? '🧑‍🏫' : '👤'} {auth.adSoyad} · {records.length} kayıt · {stats.length} takım
            </p>
          </div>
          <button
            className={`btn min-h-[44px] border-2 px-2 text-xs ${role === 'master' ? 'border-warn bg-warn/15 text-warn' : 'border-line bg-raised'}`}
            onClick={() => {
              const next = role === 'master' ? 'scouter' : 'master';
              setPrefs((p) => ({ ...p, role: next }));
              if (next === 'scouter' && mainOf(tab).master) setTab('match');
              flash(next === 'master' ? '🧠 Master modu: tarama + analiz + yedekleme' : '📝 Scouter modu: veri toplama + QR');
            }}
            title="Cihaz rolü"
          >
            {role === 'master' ? '🧠 Master' : '📝 Scouter'}
          </button>
          <button className="btn-ghost min-h-[44px] w-11 px-0" onClick={() => setShowPrefs((v) => !v)} title="Ayarlar" aria-label="Ayarlar" data-noedit>⚙</button>
          {space ? (
            <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={onLeave} title="Takım / ortak oda değiştir">⇄ Alan</button>
          ) : (
            <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={onLegacy} title="Turnuva odaları (V1) ekranına dön">🏟 Odalar</button>
          )}
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs" onClick={() => SHOW_SYNC_SETTINGS && setShowSettings((v) => !v)}>
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${statusColor}`} />
            <span className="truncate text-muted">{statusText}</span>
          </button>
          <button
            className="btn-ghost relative min-h-[40px] w-11 shrink-0 px-0"
            onClick={() => (setShowActivity(true), setActUnread(0), setActToasts([]))}
            title="Ekip etkinliği"
            aria-label={`Ekip etkinliği${actUnread ? ` (${actUnread} yeni)` : ''}`}
          >
            🔔
            {actUnread > 0 && (
              <span className="absolute -right-1 -top-1 grid h-5 min-w-[20px] place-items-center rounded-full bg-bad px-1 text-[11px] font-extrabold text-white">{actUnread > 9 ? '9+' : actUnread}</span>
            )}
          </button>
          <button className="btn-primary min-h-[40px] px-3 text-sm" onClick={() => runSync(true)} disabled={sync.busy}>
            {sync.busy ? '⏳' : '🔄'} Senkronize Et
          </button>
        </div>
        {sync.error && <p className="mt-1 text-xs text-bad">{sync.error}</p>}
      </header>

      <LiveWatcher myTeam={prefs.myTeam} hidden={!!mm?.active} />
      {!showActivity && !mm?.active && (
        <ActivityToasts items={actToasts} onDismiss={dismissAct} onOpen={() => (setShowActivity(true), setActUnread(0), setActToasts([]))} />
      )}
      {showActivity && (
        <ActivityPanel activities={activities} meId={account.userId} myName={actorName} people={activityPeople} onClose={() => setShowActivity(false)} />
      )}

      {showSpaces && (
        <SpacesPanel
          auth={account}
          onAuth={setAccount}
          onPick={(id) => (setShowSpaces(false), onPick(id))}
          onLegacy={onLegacy}
          onClose={() => setShowSpaces(false)}
        />
      )}
      {showPrefs && <PrefsPanel prefs={prefs} setPrefs={setPrefs} onClose={() => setShowPrefs(false)} onEdit={() => { setShowPrefs(false); setEditing(true); window.scrollTo({ top: 0 }); }} auth={auth} account={account} onSignOut={onSignOut} onOverlay={onOverlay} />}

      {SHOW_SYNC_SETTINGS && showSettings && (
        <div className="mt-3">
          <SyncSettings open setOpen={setShowSettings} onSaved={() => runSync(true)} />
        </div>
      )}

      {undecryptable > 0 && (
        <p className="mt-3 rounded-xl bg-bad/15 p-3 text-sm text-bad">{undecryptable} kayıt çözülemedi (farklı anahtarla şifrelenmiş).</p>
      )}

      <PlanReminder items={planItems} flash={flash} />
      {storageFull() && (
        <div role="alert" className="mt-3 grid gap-2 rounded-2xl border-2 border-warn bg-warn/10 p-3 text-sm">
          <b>⚠ Cihaz depolaması dolu</b>
          <span>Sunucudaki veriler bu cihaza kalıcı olarak kaydedilemedi; bu oturumda bellekten gösteriliyor. Hiçbir veri silinmedi – her şey sunucuda duruyor.</span>
          <button
            className="btn-primary min-h-[44px] text-sm"
            onClick={async () => {
              const n = freeOptionalStorage(null);
              await runSync(true);
              flash(storageFull() ? 'Hâlâ yer yok – tarayıcı ayarlarından bu sitenin diğer verilerini temizleyin' : `Yer açıldı (${Math.round(n / 1024)} KB) – veriler kaydedildi ✓`);
            }}
          >
            🧹 Eski önbellekleri temizle ve yeniden kaydet
          </button>
        </div>
      )}
      {!mm?.active && <NextMatchPill ev={ftcEv} myTeam={prefs.myTeam} onOpen={() => (setTab('plan'), window.scrollTo({ top: 0 }))} />}
      {tab !== 'news' && <AnnouncementBanner key={announcements.length} items={announcements} by={auth.adSoyad} onOpen={() => (setTab('news'), window.scrollTo({ top: 0 }))} />}

      <main className="mt-4">
        {visibleSubs(mainOf(tab)).length > 1 && (
          <div className="mb-4 grid gap-1 rounded-2xl bg-surface p-1" style={{ gridTemplateColumns: `repeat(${visibleSubs(mainOf(tab)).length > 6 ? Math.ceil(visibleSubs(mainOf(tab)).length / 2) : visibleSubs(mainOf(tab)).length}, minmax(0,1fr))` }}>
            {visibleSubs(mainOf(tab)).map(([id, label]) => (
              <button
                key={id}
                onClick={() => {
                  setTab(id);
                  lastSub.current[mainOf(id).id] = id;
                }}
                className={`min-h-[44px] rounded-xl text-sm font-bold ${tab === id ? 'bg-accent text-accent-fg' : 'text-muted'}`}
              >
                {subLabel(custom, id, label)}
              </button>
            ))}
          </div>
        )}

        {tab === 'match' && !mm?.active && (
          <PreMatch
            rec={rec}
            update={update}
            teamNames={{ ...Object.fromEntries(pitRecords.map((p) => [String(p.team?.number), p.team?.name])), ...Object.fromEntries(stats.map((t) => [t.num, t.name])) }}
            onStart={() => setMm({ roomId: session.roomId, active: true, phase: mm?.phase || 'auto', startedAt: Date.now(), lastScoreAt: null })}
            resume={
              resumeAsk && (rec.match.teamNumber || rec.match.matchNumber) && !isEditing ? (
                <div className="flex items-center gap-3 rounded-2xl border-2 border-warn bg-warn/10 p-3">
                  <span className="text-2xl">⏸</span>
                  <div className="min-w-0 flex-1 text-sm">
                    <b>Yarım kalan maç{rec.match.matchNumber ? ` ${rec.match.matchNumber}` : ''}</b>
                    {rec.match.teamNumber ? ` · #${rec.match.teamNumber}` : ''}
                    <div className="text-xs text-muted">Veriler cihazda güvende{mm?.phase ? ` · ${mm.phase === 'auto' ? 'Auto' : mm.phase === 'teleop' ? 'TeleOp' : 'Endgame'} fazında kaldı` : ''}</div>
                  </div>
                  <button
                    className="btn-primary px-3"
                    onClick={() => {
                      setResumeAsk(false);
                      // Saat eski oturumdan kalmışsa sıfırlanır (gerekirse maç ekranında yeniden başlatılır)
                      setMm({ roomId: session.roomId, active: true, phase: mm?.phase || 'auto', startedAt: null, lastScoreAt: null });
                    }}
                  >
                    ▶ Devam
                  </button>
                  <button className="btn-ghost px-3" onClick={() => confirm('Yarım kalan maç verisi silinsin mi?') && (newForm(), setMm(null), setResumeAsk(false))}>Sil</button>
                </div>
              ) : null
            }
          />
        )}

        {tab === 'form' && (
          <>
            {isEditing && (
              <div className="mb-3 flex items-center justify-between rounded-xl border border-accent bg-accent/10 p-3 text-sm">
                <span>✏️ Düzenleniyor: <b>#{rec.match.teamNumber}</b> – Maç {rec.match.matchNumber}</span>
                <button className="font-semibold underline" onClick={() => newForm()}>Vazgeç</button>
              </div>
            )}
            <Arrange group="screen.form">
              <Box cid="screen.form.main" cname="Detaylı scout formu" clock>
                <ScoutForm rec={rec} update={update} errors={errors} />
              </Box>
              <Box cid="screen.form.extras" cname="Ek alanlar (foto, etiket, ceza…)">
                <MatchExtras rec={rec} update={update} />
              </Box>
            </Arrange>
          </>
        )}

        {tab === 'tasks' && (
          <TasksHub
            auth={auth}
            roster={roster}
            tasks={tasks}
            records={records}
            pits={pitRecords}
            groups={consensus.groups}
            schedule={schedule}
            session={session}
            onSaveTask={saveTask}
            onDeleteTask={deleteTask}
            space={space}
            onSetRole={async (userId, role) => {
              const m = memberRecs.find((x) => x.userId === userId);
              if (m) await pushRecord({ ...m, role, updatedAt: new Date().toISOString() });
              runSync();
            }}
            onRemoveMember={async (id) => {
              const m =
                space?.kind === 'shared'
                  ? participants.find((x) => (x.teamNumber ? `team:${x.teamNumber}` : x.id) === id)
                  : memberRecs.find((x) => x.userId === id);
              if (m) await pushRecord({ ...m, removed: true, updatedAt: new Date().toISOString() });
              runSync();
            }}
            goTo={(t) => (setTab(t), window.scrollTo({ top: 0 }))}
            flash={flash}
          />
        )}

        {tab === 'board' && <StrategyBoard boards={boards} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} flash={flash} />}
        {tab === 'battery' && <Batteries batteries={batteries} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} flash={flash} />}
        {tab === 'checks' && <Checklists lists={checklists} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} />}
        {tab === 'issues' && <IssueLog issues={issues} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} />}
        {tab === 'debrief' && <Debriefs items={debriefs} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} />}
        {tab === 'news' && <Announcements items={announcements} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} />}
        {tab === 'judge' && <JudgePrep answers={judgeAnswers} onSave={saveTool} by={auth.adSoyad} />}
        {tab === 'plan' && <DayPlan items={planItems} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} ev={ftcEv} myTeam={prefs.myTeam} />}
        {tab === 'parts' && <Parts parts={parts} onSave={saveTool} onDelete={deleteTool} by={auth.adSoyad} />}

        {tab === 'pit' && (
          <PitScouting
            pitRecords={pitRecords}
            teamNames={Object.fromEntries(stats.map((t) => [t.num, t.name]))}
            session={session}
            scouter={session.scouter}
            onSave={savePit}
            flash={flash}
          />
        )}

        {tab === 'list' && (
          <div className="grid gap-4">
            <Arrange group="screen.list">
            {role === 'master' && <Box cid="list.scan" cname="QR tarayıcı"><MasterScanner onImport={importScanned} /></Box>}
            {role === 'master' && <Box cid="list.consensus" cname="Çakışan kayıtlar"><ConsensusPanel groups={consensus.groups} scoring={prefs.scoring} onResolve={resolveConsensus} /></Box>}
            {role !== 'master' && <Box cid="list.send" cname="QR ile gönder"><ScouterQRSend records={records} scouter={session.scouter} /></Box>}
            <Box cid="list.export" cname="Dışa / içe aktarma" className="card grid gap-2">
              <span className="label mb-0">Dışa / İçe Aktarma — {session.roomName}</span>
              <div className="grid grid-cols-3 gap-2">
                <button className="btn-primary" onClick={() => exportCSV(exportRows)} disabled={!records.length}>⬇ Excel (CSV)</button>
                <button className="btn-ghost" onClick={() => exportJSON([...exportRows, ...pitRecords.map(cleanPit)])} disabled={!allRecords.length}>⬇ JSON</button>
                <button className="btn-ghost" onClick={() => fileRef.current?.click()}>⬆ İçe Al</button>
              </div>
              <input ref={fileRef} type="file" accept="application/json,.json" hidden onChange={onImport} />
              {pitRecords.length > 0 && (
                <button className="btn-ghost text-sm" onClick={() => exportPitCSV(pitRecords.map(cleanPit))}>⬇ Pit verisi (CSV)</button>
              )}
              {legacyCount > 0 && (
                <button
                  className="btn-ghost text-sm"
                  onClick={async () => {
                    await importInto(legacy);
                    saveLegacyRecords([]);
                    setLegacyCount(0);
                  }}
                >
                  📦 Bu cihazdaki eski {legacyCount} kaydı bu odaya aktar
                </button>
              )}
            </Box>
            <Box cid="list.qr" cname="QR aktarım"><QRTransfer matchRecords={[...records, ...tasks]} pitRecords={pitRecords} scouter={session.scouter} onImport={importScanned} /></Box>
            <Box cid="list.text" cname="Metinle aktarım"><TextSync matchRecords={[...records, ...tasks]} pitRecords={pitRecords} session={session} onImport={importScanned} /></Box>
            {space?.kind === 'team' && <Box cid="list.share" cname="Ortak odaya paylaş"><ShareToRoom auth={account} team={space} records={records} pitRecords={pitRecords} flash={flash} /></Box>}
            <Box cid="list.records" cname="Kayıt listesi" className="grid gap-2">
              {role === 'scouter' && <p className="text-sm font-semibold text-muted">Benim maçlarım</p>}
              <RecordList records={role === "master" ? records : records.filter((r) => r.scouter === session.scouter)} onEdit={edit} onDelete={remove} onUndo={undoMerge} canUndo={auth.rol === "mentor" || isAdmin(account)} filter={filter} setFilter={setFilter} />
            </Box>
            </Arrange>
          </div>
        )}

        <Arrange group={`screen.${tab}`}>
        {practiceCount > 0 && ['teams', 'brief', 'picklist', 'alliance', 'predict', 'report'].includes(tab) && (
          <div className="mb-3 flex flex-wrap items-center gap-2 rounded-2xl bg-surface p-2 text-sm">
            <span className="flex-1">🧪 <b>{practiceCount}</b> pratik maç kaydı · istatistiklere {prefs.includePractice ? 'katılıyor' : 'katılmıyor'}</span>
            <button
              className="btn-ghost min-h-[40px] px-3 text-sm"
              aria-pressed={!!prefs.includePractice}
              onClick={() => setPrefs((p) => ({ ...p, includePractice: !p.includePractice }))}
            >
              {prefs.includePractice ? 'Pratikleri çıkar' : 'Pratikleri kat'}
            </button>
          </div>
        )}
        {tab === 'teams' && selectedTeam && stats.some((t) => t.num === selectedTeam) && (
          <Box cid="teams.profile" cname="Takım kartı"><TeamProfileCard t={stats.find((t) => t.num === selectedTeam)} pit={pitByTeam[selectedTeam]} onToggleAlert={togglePitAlert} scoring={prefs.scoring} /></Box>
        )}
        {tab === 'teams' && selectedTeam && stats.some((t) => t.num === selectedTeam) && <Box cid="teams.history" cname="FTCScout geçmişi"><FtcTeamHistory num={selectedTeam} /></Box>}
        {tab === 'teams' && selectedTeam && stats.some((t) => t.num === selectedTeam) && <Box cid="teams.official" cname="Resmi maç kaydı"><OfficialMatches num={selectedTeam} streamRecs={streamRecs} /></Box>}
        {tab === 'teams' && !selectedTeam && (
          <div className="mb-3 grid grid-cols-5 gap-1 rounded-2xl bg-surface p-1">
            {[
              ['list', '☰ Liste'],
              ['event', '🏟 Etkinlik'],
              ['grid', '▦ Galeri'],
              ['heat', '🔥 Isı'],
              ['real', '📡 Gerçek'],
            ].map(([k, l]) => (
              <button key={k} onClick={() => setTeamsView(k)} className={`min-h-[44px] rounded-xl text-xs font-bold sm:text-sm ${teamsView === k ? 'bg-accent text-accent-fg' : 'text-muted'}`}>
                {l}
              </button>
            ))}
          </div>
        )}
        {tab === 'teams' && !selectedTeam && teamsView === 'event' ? (
          <EventBrowser videos={evVideos} onSave={saveTool} by={auth.adSoyad} myTeam={prefs.myTeam} scouted={stats.map((t) => String(t.num))} onOpenScouting={(n) => setSelectedTeam(stats.find((t) => String(t.num) === String(n))?.num ?? n)} />
        ) : tab === 'teams' && !selectedTeam && teamsView === 'real' ? (
          <>
            <ScoutVsReal stats={stats} scoring={prefs.scoring} onOpen={setSelectedTeam} />
            <div className="mt-3">
              <RecordCheck stats={stats} scoring={prefs.scoring} />
            </div>
          </>
        ) : tab === 'teams' && !selectedTeam && teamsView === 'heat' ? (
          <HeatMap records={records} />
        ) : tab === 'teams' && !selectedTeam && teamsView === 'grid' ? (
          <Gallery stats={stats} pitRecords={pitRecords} scoring={prefs.scoring} onOpen={setSelectedTeam} />
        ) : (
          tab === 'teams' && <TeamsView stats={stats} selected={selectedTeam} setSelected={setSelectedTeam} />
        )}

        {tab === 'report' && (
          <Report stats={stats} rawRecords={records} pitRecords={pitRecords} groups={consensus.groups} scoring={prefs.scoring} myTeam={prefs.myTeam} session={session} team={myTeam ? { number: myTeam.teamNumber, name: myTeam.teamName } : null} />
        )}

        {tab === 'stream' && (
          <div className="mb-3">
            <FtcLive
              streamRecs={streamRecs}
              flash={flash}
              myTeam={prefs.myTeam}
              onPush={async (r) => {
                await pushRecord({ ...r, roomId: session.roomId }, { silent: true });
                runSync();
              }}
            />
          </div>
        )}
        {tab === 'stream' && (
          <StreamScout
            streamRecs={streamRecs}
            flash={flash}
            onPush={async (r) => {
              await pushRecord({ ...r, roomId: session.roomId }, { silent: true });
              runSync();
            }}
          />
        )}

        {tab === 'brief' && <Briefing stats={stats} pitByTeam={pitByTeam} myTeam={prefs.myTeam} />}

        {tab === 'picklist' && <Box cid="picklist.main" cname="Seçim listesi"><Picklist stats={stats} roomId={session.roomId} myTeam={prefs.myTeam} pitByTeam={pitByTeam} scoring={prefs.scoring} /></Box>}
        {tab === 'picklist' && space?.kind === 'shared' && <Box cid="picklist.shared" cname="Ortak listeler"><SharedPicklists notes={notes} stats={stats} /></Box>}

        {tab === 'alliance' && (
          <Box cid="alliance.main" cname="İttifak analizi">
          <AllianceView
            stats={stats}
            myTeam={prefs.myTeam}
            setMyTeam={(v) => setPrefs((p) => ({ ...p, myTeam: v }))}
            onOpenTeam={(n) => {
              setSelectedTeam(n);
              setTab('teams');
            }}
          />
          </Box>
        )}
        {tab === 'alliance' && (
          <Box cid="alliance.h2h" cname="Takım karşılaştırma" className="mt-4">
            <HeadToHead stats={stats} pitByTeam={pitByTeam} />
          </Box>
        )}
        {tab === 'alliance' && (
          <Box cid="alliance.whatif" cname="Ya şöyle olsaydı" className="mt-4">
            <WhatIf stats={stats} myTeam={prefs.myTeam} />
          </Box>
        )}

        {tab === 'draft' && <Box cid="draft.sim" cname="Seçim simülasyonu"><DraftSim stats={stats} myTeam={prefs.myTeam} /></Box>}
        {tab === 'draft' && (
          <Box cid="draft.playoff" cname="Playoff tahmini" className="mt-4">
            <PlayoffSim stats={stats} myTeam={prefs.myTeam} />
          </Box>
        )}
        {tab === 'predict' && (
          <Box cid="predict.anim" cname="Maç animasyonu" className="mb-4">
            <MatchAnimator stats={stats} myTeam={prefs.myTeam} />
          </Box>
        )}
        {tab === 'predict' && (
          <Box cid="predict.main" cname="Maç tahmini"><PredictorView stats={stats} scoring={prefs.scoring} setScoring={(s) => setPrefs((p) => ({ ...p, scoring: s }))} /></Box>
        )}
        {tab === 'predict' && (
          <Box cid="predict.schedule" cname="Etkinlik programı" className="mt-4">
            <EventSchedule stats={stats} myTeam={prefs.myTeam} />
          </Box>
        )}
        {tab === 'predict' && (
          <Box cid="predict.ranking" cname="Final sıralaması" className="mt-4">
            <FinalRanking stats={stats} myTeam={prefs.myTeam} />
          </Box>
        )}
        </Arrange>
      </main>

      {/* Alt kısım: kaydet çubuğu (sadece formda) + sekme menüsü */}
      <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-bg/95 backdrop-blur">
        {tab === 'form' && (
          <div className="mx-auto grid max-w-3xl grid-cols-[1fr_1fr_2fr] gap-2 px-4 pt-3">
            <button className="btn-ghost min-h-[52px] px-2" onClick={() => confirm('Form temizlensin mi?') && newForm()}>Temizle</button>
            <button className="btn-ghost min-h-[52px] px-2" onClick={undo} disabled={!histLen} aria-label="Geri al">↶ Geri Al</button>
            <button className="btn-primary min-h-[52px] text-lg" onClick={requestSave}>{isEditing ? '💾 Güncelle' : '💾 Kaydet'}</button>
          </div>
        )}
        <nav
          className="mx-auto grid max-w-3xl gap-1 px-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2"
          style={{ gridTemplateColumns: `repeat(${visibleMain.length}, minmax(0,1fr))` }}
        >
          {visibleMain.map((t) => (
            <button
              key={t.id}
              onClick={() => {
                const cur = mainOf(tab).id;
                if (t.id === 'teams' && cur === 'teams') setSelectedTeam(null);
                setTab(cur === t.id ? tab : (lastSub.current[t.id] && !hiddenTabs.includes(lastSub.current[t.id]) ? lastSub.current[t.id] : visibleSubs(t)[0][0]));
                window.scrollTo({ top: 0 });
              }}
              className={`flex min-h-[56px] flex-col items-center justify-center gap-0.5 rounded-xl text-xs font-bold ${mainOf(tab).id === t.id ? 'bg-accent text-accent-fg' : 'text-muted'}`}
            >
              <span className="relative text-2xl leading-none">
                {navIcon(custom, t)}
                {t.id === 'crew' && critical > 0 && (
                  <span className="absolute -right-3 -top-1 min-w-[18px] rounded-full bg-bad px-1 text-[10px] font-black leading-[18px] text-white" title="Açık ciddi arıza">{critical}</span>
                )}
                {t.id === 'tasks' && myOpenTasks > 0 && (
                  <span className="absolute -right-3 -top-1 min-w-[18px] rounded-full bg-bad px-1 text-[10px] font-black leading-[18px] text-white">{myOpenTasks}</span>
                )}
              </span>
              {prefs.ui?.navLabels !== false && navLabel(custom, t)}
            </button>
          ))}
        </nav>
      </div>
    </div>
    </CustomProvider>
  );
}

/* ============================ GÖRÜNÜM (kişiselleştirme) ============================ */
function AppearanceSettings({ prefs, setPrefs, onEdit }) {
  const ui = { ...DEFAULT_UI, ...prefs.ui };
  const cfg = { ...EMPTY_CUSTOM, ...ui.custom };
  const set = (k, v) => setPrefs((p) => ({ ...p, ui: { ...DEFAULT_UI, ...p.ui, [k]: v } }));
  const setCfg = (fn) => setPrefs((p) => ({ ...p, ui: { ...DEFAULT_UI, ...p.ui, custom: fn({ ...EMPTY_CUSTOM, ...p.ui?.custom }) } }));
  const setMapKey = (key, k, v) =>
    setCfg((c) => {
      const m = { ...c[key] };
      if (v) m[k] = v;
      else delete m[k];
      return { ...c, [key]: m };
    });
  const chip = (on) => `btn min-h-[44px] border-2 px-1 text-xs ${on ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`;
  const toggleHidden = (id) => set('hiddenTabs', ui.hiddenTabs.includes(id) ? ui.hiddenTabs.filter((x) => x !== id) : [...ui.hiddenTabs, id]);
  const isMaster = prefs.role === 'master';
  const groups = orderedMain(cfg, MAIN.filter((m) => isMaster || !m.master));
  const move = (orderKey, ids, id, d) => {
    const cur = sortByOrder(ids, cfg.order[orderKey]);
    const at = cur.indexOf(id);
    const to = at + d;
    if (to < 0 || to >= cur.length) return;
    const next = [...cur];
    [next[at], next[to]] = [next[to], next[at]];
    setCfg((c) => ({ ...c, order: { ...c.order, [orderKey]: next } }));
  };
  const mini = 'h-9 w-9 shrink-0 rounded-lg bg-raised text-sm disabled:opacity-30';
  const [code, setCode] = useState('');
  const exportCode = () => {
    const { custom, ...rest } = ui;
    const txt = JSON.stringify({ v: 1, ui: { ...rest, custom: cfg } });
    setCode(txt);
    navigator.clipboard?.writeText(txt).catch(() => {});
  };
  const importCode = () => {
    try {
      const d = JSON.parse(code.trim());
      if (!d || d.v !== 1 || typeof d.ui !== 'object') throw new Error();
      setPrefs((p) => ({ ...p, ui: { ...DEFAULT_UI, ...d.ui } }));
      alert('Görünüm yüklendi.');
    } catch {
      alert('Kod okunamadı – tamamını yapıştırdığınızdan emin olun.');
    }
  };
  return (
    <details data-noedit className="rounded-2xl border border-line bg-raised/40 p-3" open>
      <summary className="cursor-pointer select-none font-bold">🎨 Görünüm (bu cihaz)</summary>
      <div className="mt-3 grid gap-4">
        <button className="btn-primary min-h-[52px] w-full" onClick={onEdit}>✏️ Ekranları düzenle</button>
        <p className="-mt-2 text-xs text-muted">Formlardaki her bölümü/alanı taşıyın, gizleyin, adını, ikonunu ve seçenek yazılarını değiştirin. Düzenleme modunda <b>👆 Seç</b> ile uygulamanın her yerindeki her yazıyı, düğmeyi ve kartı değiştirebilir, gizleyebilir, rengini ve boyutunu ayarlayabilirsiniz.</p>
        <div className="grid gap-2">
          <span className="label mb-0">Vurgu rengi (düğmeler, seçili sekmeler)</span>
          <div className="flex flex-wrap gap-2">
            {ACCENTS.map((a) => (
              <button
                key={a.id}
                onClick={() => set('accent', a.id)}
                aria-label={a.name}
                title={a.name}
                className={`grid h-11 w-11 place-items-center rounded-full border-2 text-[10px] font-bold ${ui.accent === a.id ? 'border-fg ring-2 ring-fg' : 'border-line'}`}
                style={a.rgb ? { background: `rgb(${a.rgb})` } : undefined}
              >
                {a.rgb ? (ui.accent === a.id ? '✓' : '') : 'Tema'}
              </button>
            ))}
            <label className={`relative grid h-11 w-11 cursor-pointer place-items-center overflow-hidden rounded-full border-2 ${ui.accent === 'custom' ? 'border-fg ring-2 ring-fg' : 'border-line'}`} style={{ background: ui.customAccent }} title="Özel renk">
              <span className="text-xs font-black text-white mix-blend-difference">+</span>
              <input
                type="color"
                className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                value={ui.customAccent}
                onChange={(e) => setPrefs((p) => ({ ...p, ui: { ...DEFAULT_UI, ...p.ui, accent: 'custom', customAccent: e.target.value } }))}
                aria-label="Özel renk seç"
              />
            </label>
          </div>
        </div>
        <details className="rounded-xl bg-raised/60 p-2">
          <summary className="cursor-pointer select-none text-sm font-bold">🖌 Tüm renkler</summary>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {COLOR_TOKENS.map(([k, name]) => {
              const cur = ui.colors?.[k];
              const live = typeof window !== 'undefined' ? getComputedStyle(document.documentElement).getPropertyValue(`--${k}`) : '';
              return (
                <div key={k} className="flex items-center gap-2">
                  <label className="relative h-10 w-10 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 border-line" style={{ background: cur || (live ? `rgb(${live.trim()})` : undefined) }}>
                    <input
                      type="color"
                      className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                      value={cur || (live.trim() ? rgbToHex(live) : '#000000')}
                      onChange={(e) => set('colors', { ...ui.colors, [k]: e.target.value })}
                      aria-label={`${name} rengi`}
                    />
                  </label>
                  <span className="min-w-0 flex-1 truncate text-xs">{name}</span>
                  {cur && (
                    <button className="text-xs text-muted" onClick={() => { const c = { ...ui.colors }; delete c[k]; set('colors', c); }} aria-label={`${name} sıfırla`}>↺</button>
                  )}
                </div>
              );
            })}
          </div>
          <button className="btn-ghost mt-2 min-h-[40px] w-full text-xs" onClick={() => set('colors', {})}>Renkleri temaya döndür</button>
        </details>
        <div className="grid gap-2">
          <span className="label mb-0">Yazı tipi</span>
          <div className="grid grid-cols-3 gap-1">
            {FONTS.map(([k, l, fam]) => (
              <button key={k} className={chip(ui.font === k)} style={fam ? { fontFamily: fam } : undefined} onClick={() => set('font', k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-2">
          <span className="label mb-0">Yazı boyutu</span>
          <div className="grid grid-cols-4 gap-2">
            {TEXT_SIZES.map(([k, l]) => (
              <button key={k} className={chip(ui.textSize === k)} onClick={() => set('textSize', k)}>{l}</button>
            ))}
          </div>
        </div>
        <div className="grid gap-3">
          <div className="grid gap-2">
            <span className="label mb-0">Köşeler</span>
            <div className="grid grid-cols-3 gap-1">
              {[['sharp', 'Keskin'], ['normal', 'Normal'], ['round', 'Yuvarlak']].map(([k, l]) => (
                <button key={k} className={chip(ui.radius === k)} onClick={() => set('radius', k)}>{l}</button>
              ))}
            </div>
          </div>
          <div className="grid gap-2">
            <span className="label mb-0">Yoğunluk</span>
            <div className="grid grid-cols-2 gap-1">
              {[['comfy', 'Ferah'], ['compact', 'Sıkı']].map(([k, l]) => (
                <button key={k} className={chip(ui.density === k)} onClick={() => set('density', k)}>{l}</button>
              ))}
            </div>
          </div>
        </div>
        <label className="flex items-center justify-between gap-3">
          <span className="font-semibold">Animasyonları azalt</span>
          <input type="checkbox" className="h-6 w-6" checked={ui.motion === 'reduce'} onChange={(e) => set('motion', e.target.checked ? 'reduce' : 'full')} />
        </label>
        <label className="flex items-center justify-between gap-3">
          <span className="font-semibold">Alt menüde yazılar</span>
          <input type="checkbox" className="h-6 w-6" checked={ui.navLabels} onChange={(e) => set('navLabels', e.target.checked)} />
        </label>
        <div className="grid gap-2">
          <span className="label mb-0">Menü: sekmelerin adı, ikonu, sırası ve görünürlüğü</span>
          {groups.map((m, gi) => (
            <div key={m.id} className="grid gap-1 rounded-xl bg-raised/60 p-2">
              <div className="flex items-center gap-1">
                <input className="input h-10 min-h-0 w-12 shrink-0 px-1 text-center" value={cfg.icons[`nav.${m.id}`] || ''} placeholder={m.icon} onChange={(e) => setMapKey('icons', `nav.${m.id}`, e.target.value.slice(0, 4))} aria-label={`${m.label} ikonu`} />
                <input className="input h-10 min-h-0 min-w-0 flex-1 px-2 text-sm font-bold" value={cfg.labels[`nav.${m.id}`] || ''} placeholder={m.label} onChange={(e) => setMapKey('labels', `nav.${m.id}`, e.target.value.slice(0, 24))} aria-label={`${m.label} adı`} />
                <button className={mini} disabled={gi === 0} onClick={() => move('nav', groups.map((g) => g.id), m.id, -1)} aria-label={`${m.label} sola taşı`}>↑</button>
                <button className={mini} disabled={gi === groups.length - 1} onClick={() => move('nav', groups.map((g) => g.id), m.id, 1)} aria-label={`${m.label} sağa taşı`}>↓</button>
                {m.id !== 'scout' ? (
                  <label className="flex shrink-0 items-center gap-1 text-xs text-muted" title="Menüde göster">
                    <input type="checkbox" className="h-5 w-5" checked={!ui.hiddenTabs.includes(m.id)} onChange={() => toggleHidden(m.id)} aria-label={`${m.label} menüde`} />
                  </label>
                ) : <span className="w-5 shrink-0" />}
              </div>
              {m.subs.length > 1 && (
                <div className="grid gap-1 pl-3">
                  {orderedSubs(cfg, m, m.subs).map(([id, label], si, arr) => (
                    <div key={id} className="flex items-center gap-1">
                      <input
                        className={`input h-9 min-h-0 min-w-0 flex-1 px-2 text-xs ${ui.hiddenTabs.includes(id) ? 'line-through opacity-60' : ''}`}
                        value={cfg.labels[`sub.${id}`] || ''}
                        placeholder={label}
                        onChange={(e) => setMapKey('labels', `sub.${id}`, e.target.value.slice(0, 20))}
                        aria-label={`${label} adı`}
                      />
                      <button className={mini} disabled={si === 0} onClick={() => move(`sub.${m.id}`, m.subs.map(([x]) => x), id, -1)} aria-label={`${label} yukarı`}>↑</button>
                      <button className={mini} disabled={si === arr.length - 1} onClick={() => move(`sub.${m.id}`, m.subs.map(([x]) => x), id, 1)} aria-label={`${label} aşağı`}>↓</button>
                      <button className={mini} onClick={() => toggleHidden(id)} aria-label={`${label} ${ui.hiddenTabs.includes(id) ? 'göster' : 'gizle'}`}>{ui.hiddenTabs.includes(id) ? '👁' : '🙈'}</button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
        <label className="grid gap-1">
          <span className="label mb-0">Uygulama açılınca</span>
          <select className="input" value={ui.startTab} onChange={(e) => set('startTab', e.target.value)}>
            {groups.flatMap((m) => m.subs.map(([id, label]) => <option key={id} value={id}>{m.subs.length > 1 ? `${navLabel(cfg, m)} › ${subLabel(cfg, id, label)}` : navLabel(cfg, m)}</option>))}
          </select>
        </label>
        {(Object.keys(cfg.texts || {}).length > 0 || (cfg.hides || []).length > 0 || Object.keys(cfg.styles || {}).length > 0) && (
          <details className="rounded-xl bg-raised/60 p-2">
            <summary className="cursor-pointer select-none text-sm font-bold">👆 Seçerek yapılan değişiklikler ({Object.keys(cfg.texts || {}).length + (cfg.hides || []).length + Object.keys(cfg.styles || {}).length})</summary>
            <div className="mt-2 grid gap-1 text-xs">
              {Object.entries(cfg.texts || {}).map(([o, v]) => (
                <div key={`t${o}`} className="flex items-center gap-2 rounded-lg bg-raised px-2 py-1">
                  <span className="min-w-0 flex-1 truncate" data-noedit-text>🔤 {o} → <b>{v}</b></span>
                  <button className="min-h-[32px] px-2 text-muted" onClick={() => setCfg((c) => { const t = { ...c.texts }; delete t[o]; return { ...c, texts: t }; })} aria-label={`${o} yazısını geri al`}>↺</button>
                </div>
              ))}
              {(cfg.hides || []).map((h) => (
                <div key={`h${h}`} className="flex items-center gap-2 rounded-lg bg-raised px-2 py-1">
                  <span className="min-w-0 flex-1 truncate" data-noedit-text>🙈 {sigName(h)}</span>
                  <button className="min-h-[32px] px-2 text-muted" onClick={() => setCfg((c) => ({ ...c, hides: (c.hides || []).filter((x) => x !== h) }))} aria-label={`${sigName(h)} göster`}>👁</button>
                </div>
              ))}
              {Object.keys(cfg.styles || {}).map((h) => (
                <div key={`s${h}`} className="flex items-center gap-2 rounded-lg bg-raised px-2 py-1">
                  <span className="min-w-0 flex-1 truncate" data-noedit-text>🎨 {sigName(h)}</span>
                  <button className="min-h-[32px] px-2 text-muted" onClick={() => setCfg((c) => { const st = { ...c.styles }; delete st[h]; return { ...c, styles: st }; })} aria-label={`${sigName(h)} stilini sıfırla`}>↺</button>
                </div>
              ))}
            </div>
          </details>
        )}
        <details className="rounded-xl bg-raised/60 p-2">
          <summary className="cursor-pointer select-none text-sm font-bold">📤 Görünümü paylaş / yükle</summary>
          <div className="mt-2 grid gap-2">
            <p className="text-xs text-muted">Tüm görünüm ve ekran düzenlemelerini bir koda çevirip ekip arkadaşınıza gönderebilirsiniz; o da buraya yapıştırıp “Yükle”ye basar.</p>
            <textarea className="input min-h-[80px] font-mono text-[11px]" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Kod buraya…" aria-label="Görünüm kodu" />
            <div className="grid grid-cols-2 gap-2">
              <button className="btn-ghost min-h-[44px] text-sm" onClick={exportCode}>📋 Kodu oluştur</button>
              <button className="btn-ghost min-h-[44px] text-sm" disabled={!code.trim()} onClick={importCode}>📥 Yükle</button>
            </div>
          </div>
        </details>
        <div className="grid grid-cols-2 gap-2">
          <button className="btn-ghost min-h-[44px] text-sm" onClick={() => setPrefs((p) => ({ ...p, ui: { ...DEFAULT_UI, custom: p.ui?.custom } }))}>↺ Görünümü sıfırla</button>
          <button className="btn-ghost min-h-[44px] text-sm" onClick={() => confirm('Ekran ve menü düzenlemeleri (yazılar, sıralar, gizlenen alanlar) silinsin mi?') && setCfg(() => ({ ...EMPTY_CUSTOM }))}>↺ Düzenlemeleri sıfırla</button>
        </div>
      </div>
    </details>
  );
}

/* ============================ AYARLAR (Faz 5) ============================ */
function PrefsPanel({ prefs, setPrefs, onClose, onEdit, auth, account, onSignOut, onOverlay }) {
  const set = (k, v) => setPrefs((p) => ({ ...p, [k]: v }));
  const wakeOk = typeof navigator !== 'undefined' && 'wakeLock' in navigator;
  return (
    <section className="card mt-3 grid gap-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold">⚙ Saha Ayarları</h2>
        <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={onClose}>Kapat</button>
      </div>
      <LangPicker value={prefs.lang || 'tr'} onChange={(v) => setPrefs((p) => ({ ...p, lang: v }))} />
      <div className="grid gap-2">
        <span className="label mb-0">Tema</span>
        <div className="grid grid-cols-4 gap-2">
          {[
            ['oled', '🌑 OLED'],
            ['dark', '🌙 Koyu'],
            ['field', '⚡ Saha'],
            ['light', '☀️ Açık'],
          ].map(([k, l]) => (
            <button key={k} onClick={() => set('theme', k)} className={`btn min-h-[48px] border-2 px-1 text-xs ${prefs.theme === k ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <AppearanceSettings prefs={prefs} setPrefs={setPrefs} onEdit={onEdit} />
      {auth && (
        <div className="flex items-center gap-3 rounded-2xl bg-raised p-3">
          <div className="min-w-0 flex-1">
            <div className="truncate font-bold">{auth.adSoyad}</div>
            <div className="text-xs text-muted">{auth.rol === 'mentor' ? 'Mentör' : 'Üye'}{auth.gitHub ? ` · @${auth.gitHub}` : ''} · bu cihazda oturum açık</div>
          </div>
          <button className="btn-danger min-h-[44px] px-3 text-sm" onClick={() => confirm('Hesaptan çıkılsın mı? Tekrar girişte şifre gerekir.') && onSignOut()}>Hesaptan Çık</button>
        </div>
      )}
      {onOverlay && (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn min-h-[48px] border-2 border-line bg-raised text-sm" onClick={() => onOverlay('help')}>📖 Kullanım Kılavuzu</button>
          <a className="btn min-h-[48px] border-2 border-line bg-raised text-sm" href="./kilavuz.html" target="_blank" rel="noopener">🎞 Sunum kılavuzu</a>
        </div>
      )}
      {account && onOverlay && (
        <div className="grid grid-cols-2 gap-2">
          <button className="btn min-h-[48px] border-2 border-line bg-raised text-sm" onClick={() => onOverlay('password')}>🔒 Şifre Değiştir</button>
          {isAdmin(account) ? (
            <button className="btn min-h-[48px] border-2 border-warn bg-warn/15 text-sm text-warn" onClick={() => onOverlay('admin')}>🛡 Yönetici Paneli</button>
          ) : <span />}
        </div>
      )}
      <div className="grid gap-2">
        <span className="label mb-0">Tek elle kullanım (maç ekranındaki + butonları ve İleri)</span>
        <div className="grid grid-cols-2 gap-2">
          {[
            ['left', '🤚 Sol El'],
            ['right', 'Sağ El ✋'],
          ].map(([k, l]) => (
            <button key={k} onClick={() => set('hand', k)} className={`btn min-h-[52px] border-2 ${prefs.hand === k ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <label className="flex items-center justify-between gap-3">
        <span>
          <span className="block font-semibold">Maç ekranında ekranı uyanık tut</span>
          <span className="text-xs text-muted">{wakeOk ? 'Telefon maç sırasında kararmaz / kilitlenmez.' : 'Bu tarayıcı desteklemiyor – ayar etkisiz.'}</span>
        </span>
        <input type="checkbox" className="h-7 w-7 accent-[rgb(var(--accent))]" checked={prefs.keepAwake} onChange={(e) => set('keepAwake', e.target.checked)} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        {[
          ['minorFoul', 'Minor Foul puanı'],
          ['majorFoul', 'Major Foul puanı'],
        ].map(([k, l]) => (
          <label key={k} className="grid gap-1 text-sm">
            <span className="text-muted">{l}</span>
            <input
              className="input"
              inputMode="numeric"
              value={prefs.scoring?.[k] ?? ''}
              onChange={(e) => setPrefs((p) => ({ ...p, scoring: { ...p.scoring, [k]: Number(e.target.value.replace(/\D/g, '')) || 0 } }))}
            />
          </label>
        ))}
      </div>
      <p className="-mt-2 text-xs text-muted">Ceza puanları Net Katkı hesabında kullanılır – kural kitabına göre güncelleyin.</p>
    </section>
  );
}
