import React, { useEffect, useMemo, useState } from 'react';
import {
  adminDeleteSpace, adminEnterSpace, adminListSpaces, adminResetPassword, adminStats,
  adminTransferData, deleteMessage, deleteUser, listAccounts, listSentMessages,
  readSpaceData, sendAdminMessage, setBanned,
} from '../lib/tenancy.js';
import AdminStats from './AdminStats.jsx';

/**
 * Yönetici paneli (yalnızca "admin"): istatistik · hesaplar (ad, şifre, sıfırlama, engelleme, silme) ·
 * tüm takım/odalar (gir / herkes için sil) · tekli & toplu mesaj gönderme.
 */
export default function AdminPanel({ auth, onAuth, onPick, onClose }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState({});
  const [reset, setReset] = useState({ id: null, pw: '' });
  const [compose, setCompose] = useState({ id: null, text: '' }); // tekli mesaj
  const [bcast, setBcast] = useState('');
  const [tab, setTab] = useState('accounts');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  // 🔁 Taşı/Kopyala: from/to = roomId, recs = kaynağın kayıtları, sel = seçili id'ler
  const [tf, setTf] = useState({ from: '', to: '', recs: null, loading: false, sel: {} });

  const load = async () => {
    setErr('');
    try {
      setRows(await listAccounts(auth));
    } catch (x) {
      setErr(x.message || String(x));
      setRows([]);
    }
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const spaces = useMemo(() => (rows ? adminListSpaces(auth, rows) : []), [rows, auth]);
  const stats = useMemo(() => adminStats(rows || [], spaces), [rows, spaces]);
  const sent = useMemo(() => (rows ? listSentMessages(auth) : []), [rows, auth, msg]);

  const matchQ = (txt) => {
    const v = q.trim().toLocaleLowerCase('tr');
    return !v || String(txt || '').toLocaleLowerCase('tr').includes(v);
  };
  const filtered = useMemo(() => (rows || []).filter((r) => matchQ([r.adSoyad, r.login, ...(r.spaces || []).map((s) => s.name)].join(' '))), [rows, q]);
  const filteredSpaces = useMemo(() => spaces.filter((s) => matchQ([s.name, s.createdBy, ...s.people].join(' '))), [spaces, q]);

  const flash = (t) => {
    setMsg(t);
    setTimeout(() => setMsg(''), 2500);
  };
  const copy = async (t) => {
    try {
      await navigator.clipboard.writeText(t);
      flash('Kopyalandı');
    } catch { /* izin yok */ }
  };
  const run = async (fn) => {
    setBusy(true);
    setErr('');
    try {
      await fn();
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  };

  const doReset = (r) => run(async () => {
    await adminResetPassword(auth, r, reset.pw);
    flash(`${r.adSoyad}: yeni şifre ayarlandı.`);
    setReset({ id: null, pw: '' });
    await load();
  });
  const doBan = (r) => {
    if (r.banned) return run(async () => { await setBanned(auth, r, false); flash(`${r.adSoyad}: engel kaldırıldı.`); await load(); });
    // eslint-disable-next-line no-alert
    const reason = prompt(`"${r.adSoyad || r.login}" hesabını engelle. İsterseniz sebep yazın (kullanıcı görür). Boş bırakıp Tamam'a basabilirsiniz.`);
    if (reason === null) return;
    return run(async () => { await setBanned(auth, r, true, reason.trim()); flash(`${r.adSoyad}: engellendi.`); await load(); });
  };
  const doDeleteUser = (r) => {
    // eslint-disable-next-line no-alert
    if ((prompt(`"${r.adSoyad || r.login}" hesabını silmek için SİL yazın. (Takım verileri silinmez; kişi giriş yapamaz olur.)`) || '').trim().toLocaleUpperCase('tr') !== 'SİL') return;
    run(async () => { await deleteUser(auth, r); flash(`${r.adSoyad || r.login} hesabı silindi.`); await load(); });
  };
  const doSendOne = (r) => run(async () => {
    await sendAdminMessage(auth, r.userId, compose.text);
    flash(`${r.adSoyad}: mesaj gönderildi.`);
    setCompose({ id: null, text: '' });
  });
  const doBroadcast = () => run(async () => {
    await sendAdminMessage(auth, '*', bcast);
    flash('Mesaj herkese gönderildi.');
    setBcast('');
  });
  const doDeleteMsg = (m) => run(async () => { await deleteMessage(auth, m.id); flash('Mesaj silindi.'); await load(); });
  const doDeleteSpace = (s) => {
    // eslint-disable-next-line no-alert
    if ((prompt(`"${s.name}" ${s.kind === 'team' ? 'takımını' : 'odasını'} HERKES için silmek için SİL yazın. Geri alınamaz; önce yedek alın.`) || '').trim().toLocaleUpperCase('tr') !== 'SİL') return;
    run(async () => { const next = await adminDeleteSpace(auth, s.roomId); onAuth(next); flash(`"${s.name}" silindi.`); await load(); });
  };
  const enter = (s) => run(async () => {
    const next = await adminEnterSpace(auth, { roomId: s.roomId, name: s.name, kind: s.kind, key: s.key });
    onAuth(next);
    onPick(s.roomId);
    onClose();
  });

  /* 🔁 Taşı/Kopyala: anahtarı bilinen özel alanlar + tüm açık turnuva odaları (anahtarsız) */
  const keyed = useMemo(() => spaces.filter((s) => s.key || s.kind === 'public'), [spaces]);
  const srcSpace = useMemo(() => keyed.find((s) => s.roomId === tf.from) || null, [keyed, tf.from]);
  const dstSpace = useMemo(() => keyed.find((s) => s.roomId === tf.to) || null, [keyed, tf.to]);
  const spaceIcon = (k) => (k === 'team' ? '🏠' : k === 'public' ? '🌐' : '🤝');
  useEffect(() => {
    if (!srcSpace) { setTf((t) => ({ ...t, recs: null, sel: {}, loading: false })); return; }
    let cancel = false;
    setTf((t) => ({ ...t, recs: null, sel: {}, loading: true }));
    readSpaceData(auth, srcSpace)
      .then((recs) => { if (!cancel) setTf((t) => ({ ...t, recs, loading: false })); })
      .catch((x) => { if (!cancel) { setErr(x.message || String(x)); setTf((t) => ({ ...t, loading: false })); } });
    return () => { cancel = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tf.from]);

  const recLabel = (r) => {
    if (r.kind === 'pit') return `#${r.team?.number || '?'} · 🔧 Pit${r.team?.name ? ` · ${r.team.name}` : ''}`;
    const t = r.match?.teamNumber ?? '?';
    const m = r.match?.matchNumber ?? '?';
    return `#${t} · Maç ${m}${r.match?.teamName ? ` · ${r.match.teamName}` : ''}${r.scouter ? ` · ${r.scouter}` : ''}`;
  };
  const selIds = () => Object.keys(tf.sel).filter((id) => tf.sel[id]);
  const toggleSel = (id) => setTf((t) => ({ ...t, sel: { ...t.sel, [id]: !t.sel[id] } }));
  const allSelected = tf.recs && tf.recs.length > 0 && tf.recs.every((r) => tf.sel[r.id]);
  const toggleAll = () => setTf((t) => {
    const next = {};
    if (!allSelected) for (const r of (t.recs || [])) next[r.id] = true;
    return { ...t, sel: next };
  });
  const doTransfer = (move) => {
    if (!srcSpace || !dstSpace) return;
    const ids = selIds();
    const n = ids.length || (tf.recs ? tf.recs.length : 0);
    const verb = move ? 'TAŞIMAK' : 'KOPYALAMAK';
    // eslint-disable-next-line no-alert
    if ((prompt(`${n} kaydı "${srcSpace.name}" → "${dstSpace.name}" ${verb} için ${move ? 'TASI' : 'KOPYALA'} yazın.${move ? ' (Taşıma: kayıtlar kaynaktan silinir.)' : ' (Kopyalama: kaynak değişmez.)'}`) || '').trim().toLocaleUpperCase('tr') !== (move ? 'TASI' : 'KOPYALA')) return;
    run(async () => {
      const count = await adminTransferData(auth, srcSpace, dstSpace, ids, move);
      flash(`${count} kayıt ${dstSpace.name} → ${move ? 'taşındı' : 'kopyalandı'}.`);
      // kaynağı tazele
      const recs = await readSpaceData(auth, srcSpace).catch(() => tf.recs);
      setTf((t) => ({ ...t, recs, sel: {} }));
      await load();
    });
  };

  const Stat = ({ n, l }) => (
    <div className="rounded-2xl border border-line bg-raised p-3 text-center">
      <div className="text-2xl font-extrabold tabular-nums">{n}</div>
      <div className="text-xs text-muted">{l}</div>
    </div>
  );
  const fmt = (iso) => { try { return new Date(iso).toLocaleString('tr', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }); } catch { return ''; } };
  const nameOf = (uid) => rows?.find((r) => r.userId === uid)?.adSoyad || 'bir kullanıcı';

  return (
    <div className="mx-auto grid max-w-3xl gap-4 px-3 py-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">🛡 Yönetici Paneli</h1>
          <p className="text-sm text-muted">{rows ? `${stats.accounts} hesap · ${stats.teams + stats.shared} alan` : 'Yükleniyor…'}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={load} disabled={busy}>↻ Yenile</button>
          <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={onClose}>Kapat</button>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        <Stat n={stats.visible} l="görünür hesap" />
        <Stat n={stats.accounts - stats.visible} l="bekleyen" />
        <Stat n={stats.teams} l="takım" />
        <Stat n={stats.shared} l="ortak oda" />
        <Stat n={stats.records} l="kayıt" />
      </div>

      {msg && <p className="rounded-xl bg-ok/15 p-3 text-sm font-semibold text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{err}</p>}

      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {[['stats', `📊 İstatistik`], ['accounts', `👤 Hesaplar`], ['spaces', `🏠 Alanlar`], ['transfer', `🔁 Taşı`], ['messages', `📣 Mesaj`]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`btn min-h-[48px] border-2 text-sm ${tab === k ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`}>{l}</button>
        ))}
      </div>

      {tab === 'stats' && rows && <AdminStats auth={auth} rows={rows} spaces={spaces} />}
      {(tab === 'accounts' || tab === 'spaces') && <input id="admin-q" className="input" placeholder="Ad, kullanıcı adı veya takım ara" value={q} onChange={(e) => setQ(e.target.value)} />}

      {tab === 'accounts' && (
        <section className="grid gap-2">
          {filtered.filter((r) => r.adSoyad).map((r) => (
            <div key={r.userId} className={`grid gap-2 rounded-2xl border-2 p-3 ${r.banned ? 'border-bad bg-bad/5' : 'border-line bg-raised'}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-extrabold">{r.adSoyad} {r.banned && <span className="text-xs font-bold text-bad">⛔ ENGELLİ</span>}</div>
                  <div className="truncate text-xs text-muted">{r.login || r.userId}{r.banned && r.banReason ? ` · ${r.banReason}` : ''}</div>
                </div>
                <div className="flex flex-wrap gap-3">
                  <button className="text-xs font-bold text-accent underline" onClick={() => setCompose({ id: compose.id === r.userId ? null : r.userId, text: '' })}>Mesaj</button>
                  {r.keyOk && <button className="text-xs font-bold text-accent underline" onClick={() => setReset({ id: reset.id === r.userId ? null : r.userId, pw: '' })}>Şifre ayarla</button>}
                  <button className="text-xs font-bold text-warn underline" onClick={() => doBan(r)}>{r.banned ? 'Engeli kaldır' : 'Engelle'}</button>
                  <button className="text-xs font-bold text-bad underline" onClick={() => doDeleteUser(r)}>Sil</button>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 rounded-xl bg-surface px-3 py-2">
                <span className="text-xs text-muted">Şifre</span>
                {r.password ? (
                  <>
                    <code className="flex-1 break-all font-mono text-sm font-bold">{shown[r.userId] ? r.password : '••••••••'}</code>
                    <button className="text-xs font-bold text-accent" onClick={() => setShown({ ...shown, [r.userId]: !shown[r.userId] })}>{shown[r.userId] ? 'Gizle' : 'Göster'}</button>
                    <button className="text-xs font-bold text-accent" onClick={() => copy(r.password)}>Kopyala</button>
                  </>
                ) : (
                  <span className="flex-1 text-xs text-muted">Henüz bilinmiyor – kullanıcı bir sonraki girişinde görünecek</span>
                )}
              </div>
              {compose.id === r.userId && (
                <div className="grid gap-2">
                  <textarea className="input min-h-[70px]" placeholder={`${r.adSoyad} için mesaj…`} value={compose.text} onChange={(e) => setCompose({ ...compose, text: e.target.value })} />
                  <button className="btn-primary min-h-[44px]" disabled={busy || !compose.text.trim()} onClick={() => doSendOne(r)}>Gönder</button>
                </div>
              )}
              {reset.id === r.userId && (
                <div className="flex flex-wrap gap-2">
                  <input id={`reset-${r.userId}`} className="input min-w-0 flex-1" placeholder="Yeni şifre (en az 8)" value={reset.pw} onChange={(e) => setReset({ ...reset, pw: e.target.value })} />
                  <button className="btn-primary min-h-[44px] px-4" disabled={busy || reset.pw.length < 8} onClick={() => doReset(r)}>Kaydet</button>
                </div>
              )}
              {!!r.spaces?.length && (
                <div className="flex flex-wrap gap-1">
                  {r.spaces.map((s) => (
                    <span key={s.roomId} className="rounded-full bg-surface px-2 py-0.5 text-xs">{s.kind === 'team' ? '🏠' : '🤝'} {s.name}{s.role === 'mentor' || s.role === 'admin' ? ' ★' : ''}</span>
                  ))}
                </div>
              )}
            </div>
          ))}
          {(() => {
            const pending = filtered.filter((r) => !r.adSoyad);
            if (!pending.length) return null;
            return (
              <div className="grid gap-1 rounded-2xl border-2 border-dashed border-line bg-raised/50 p-3">
                <div className="font-bold">⏳ {pending.length} eski hesap henüz görünmüyor</div>
                <p className="text-xs text-muted">Sahipleri uygulamayı (internet varken) bir kez açınca adları, bir kez yeniden giriş yapınca da şifreleri burada görünür.</p>
              </div>
            );
          })()}
          {rows && !filtered.length && <p className="text-sm text-muted">Hesap bulunamadı.</p>}
        </section>
      )}

      {tab === 'spaces' && (
        <section className="grid gap-2">
          <p className="text-xs text-muted">Gir: alana mentör/yönetici yetkisiyle girersiniz (üye listesinde görünmezsiniz). Sil: alanı ve tüm kayıtlarını herkes için kaldırır.</p>
          {(() => {
            const priv = spaces.filter((x) => x.kind !== 'public');
            const withCode = priv.filter((x) => x.code);
            const missing = priv.filter((x) => !x.code);
            const all = withCode.map((x) => `${x.name}: ${x.code}`).join('\n');
            return (
              <div className="grid gap-2 rounded-2xl border-2 border-accent bg-accent/10 p-3">
                <div className="flex items-center gap-2">
                  <b className="flex-1">🔑 Takım ve oda kodları ({withCode.length}/{priv.length})</b>
                  {withCode.length > 0 && <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={() => copy(all)}>📋 Hepsini kopyala</button>}
                </div>
                {withCode.map((x) => (
                  <div key={x.roomId} className="flex items-center gap-2 rounded-xl bg-raised p-2">
                    <span className="min-w-0 flex-1 truncate text-sm font-semibold">{spaceIcon(x.kind)} {x.name}</span>
                    <code className="font-mono text-sm font-bold">{x.code}</code>
                    <button className="min-h-[36px] px-2 text-sm" onClick={() => copy(x.code)} aria-label={`${x.name} kodunu kopyala`}>📋</button>
                  </div>
                ))}
                {missing.length > 0 && (
                  <p className="text-xs text-muted">
                    Kodu henüz gelmeyen {missing.length} alan: {missing.map((x) => x.name).join(', ')}. Kodlar kullanıcıların şifreli profillerinde duruyor; o alandan herhangi bir üye uygulamayı açtığında (yönetici sıfırlandığı için) kendiliğinden gelir. ↻ Yenile ile tekrar bakın.
                  </p>
                )}
              </div>
            );
          })()}
          {filteredSpaces.map((s) => (
            <div key={s.roomId} className="grid gap-2 rounded-2xl border-2 border-line bg-raised p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-2xl">{spaceIcon(s.kind)}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold">{s.name}</div>
                  <div className="text-xs text-muted">{s.kind === 'team' ? 'Takım' : s.kind === 'public' ? 'Turnuva odası' : 'Ortak oda'} · {s.count} kayıt{s.createdBy ? ` · kuran: ${s.createdBy}` : ''}</div>
                </div>
                {s.key
                  ? <button className="btn-primary min-h-[44px] px-4" disabled={busy} onClick={() => enter(s)}>Gir</button>
                  : <span className="text-[11px] text-muted">anahtar yok<br />(giriş yok)</span>}
                <button className="text-xs font-bold text-bad underline" disabled={busy} onClick={() => doDeleteSpace(s)}>Sil</button>
              </div>
              {!!s.people.length && <div className="text-xs text-muted">{s.people.join(', ')}</div>}
            </div>
          ))}
          {rows && !filteredSpaces.length && <p className="text-sm text-muted">Alan bulunamadı.</p>}
        </section>
      )}

      {tab === 'transfer' && (
        <section className="grid gap-3">
          <p className="text-xs text-muted">
            Bir alanın kayıtlarını başka bir alana <b>kopyalayın</b> (kaynak kalır) veya <b>taşıyın</b> (kaynaktan silinir).
            Kaynak/hedef: 🏠 takım, 🤝 ortak oda veya 🌐 turnuva odası olabilir — her yöne aktarım mümkün.
            Hiç kayıt seçmezseniz kaynaktaki <b>tüm</b> kayıtlar aktarılır (bir takımın/odanın tüm verisini taşımak için).
          </p>

          <div className="grid gap-2 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">
              <span className="font-bold text-muted">Kaynak (nereden)</span>
              <select className="input" value={tf.from} onChange={(e) => setTf((t) => ({ ...t, from: e.target.value }))}>
                <option value="">— Seçin —</option>
                {keyed.map((s) => <option key={s.roomId} value={s.roomId}>{spaceIcon(s.kind)} {s.name} ({s.count})</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              <span className="font-bold text-muted">Hedef (nereye)</span>
              <select className="input" value={tf.to} onChange={(e) => setTf((t) => ({ ...t, to: e.target.value }))}>
                <option value="">— Seçin —</option>
                {keyed.filter((s) => s.roomId !== tf.from).map((s) => <option key={s.roomId} value={s.roomId}>{spaceIcon(s.kind)} {s.name} ({s.count})</option>)}
              </select>
            </label>
          </div>

          {keyed.length < 2 && <p className="rounded-xl bg-warn/15 p-3 text-sm text-warn">Aktarım için en az iki alan gerekir. Takım/ortak oda için anahtarın bilinmesi gerekir (o alandan en az bir üye uygulamayı açınca bilinir); turnuva odaları (🌐) anahtarsız aktarılabilir.</p>}

          {tf.loading && <p className="text-sm text-muted">Kaynak kayıtları açılıyor…</p>}

          {srcSpace && tf.recs && (
            <div className="grid gap-2">
              <div className="flex items-center justify-between gap-2">
                <button className="text-xs font-bold text-accent underline" onClick={toggleAll} disabled={!tf.recs.length}>
                  {allSelected ? 'Seçimi kaldır' : 'Tümünü seç'}
                </button>
                <span className="text-xs text-muted">{selIds().length ? `${selIds().length} seçili` : `${tf.recs.length} kayıt (hepsi)`}</span>
              </div>
              <div className="grid max-h-72 gap-1 overflow-auto rounded-2xl border-2 border-line bg-raised p-2">
                {tf.recs.length === 0 && <p className="p-2 text-sm text-muted">Bu alanda aktarılacak kayıt yok.</p>}
                {tf.recs.map((r) => (
                  <label key={r.id} className="flex cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-sm hover:bg-surface">
                    <input type="checkbox" className="h-4 w-4" checked={!!tf.sel[r.id]} onChange={() => toggleSel(r.id)} />
                    <span className="truncate">{recLabel(r)}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <button className="btn-primary min-h-[48px]" disabled={busy || !srcSpace || !dstSpace || !(tf.recs && tf.recs.length)} onClick={() => doTransfer(false)}>📄 Kopyala</button>
            <button className="btn min-h-[48px] border-2 border-warn bg-warn/10 text-warn" disabled={busy || !srcSpace || !dstSpace || !(tf.recs && tf.recs.length)} onClick={() => doTransfer(true)}>📦 Taşı</button>
          </div>
          <p className="text-xs text-muted">Not: Maç kaydı kopyalanırken yeni kimlik alır (hedefte bağımsız kopya olur). Pit kaydı hedef takımın tek pit kaydı olarak yazılır. Aktarım geri alınamaz; önemli veride önce kopyayla deneyin.</p>
        </section>
      )}

      {tab === 'messages' && (
        <section className="grid gap-3">
          <div className="card grid gap-2">
            <h2 className="font-extrabold">📣 Herkese mesaj</h2>
            <textarea className="input min-h-[90px]" placeholder="Tüm kullanıcılara gidecek duyuru…" value={bcast} onChange={(e) => setBcast(e.target.value)} />
            <button className="btn-primary min-h-[48px]" disabled={busy || !bcast.trim()} onClick={doBroadcast}>Herkese Gönder</button>
            <p className="text-xs text-muted">Tekli mesaj için “Hesaplar” sekmesinde kişinin “Mesaj” düğmesini kullanın. Mesajlar kullanıcıya uygulamayı açınca gösterilir.</p>
          </div>
          <h2 className="font-extrabold">Gönderilen mesajlar</h2>
          {sent.map((m) => (
            <div key={m.id} className="grid gap-1 rounded-2xl border-2 border-line bg-raised p-3">
              <div className="flex items-start justify-between gap-2">
                <span className="text-xs font-bold text-accent">{m.to === '*' ? '📣 Herkese' : `👤 ${nameOf(m.to)}`}</span>
                <button className="text-xs font-bold text-bad underline" onClick={() => doDeleteMsg(m)}>Sil</button>
              </div>
              <p className="whitespace-pre-wrap break-words text-sm">{m.text}</p>
              <div className="text-xs text-muted">{m.by}{m.at ? ` · ${fmt(m.at)}` : ''}</div>
            </div>
          ))}
          {rows && !sent.length && <p className="text-sm text-muted">Henüz mesaj gönderilmedi.</p>}
        </section>
      )}
    </div>
  );
}
