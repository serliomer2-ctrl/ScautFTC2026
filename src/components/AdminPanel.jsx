import React, { useEffect, useMemo, useState } from 'react';
import { adminDeleteSpace, adminEnterSpace, adminListSpaces, adminResetPassword, adminStats, deleteUser, listAccounts } from '../lib/tenancy.js';

/**
 * Yönetici paneli (yalnızca "admin" hesabı): özet istatistik · tüm hesaplar (ad, şifre, takımlar) ·
 * şifre sıfırlama · hesap silme · tüm takım/odaları listeleme, içine girme ve herkes için silme.
 */
export default function AdminPanel({ auth, onAuth, onPick, onClose }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState({});
  const [reset, setReset] = useState({ id: null, pw: '' });
  const [tab, setTab] = useState('accounts');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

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
    flash(`${r.adSoyad}: yeni şifre ayarlandı. Kullanıcı bu şifreyle doğrudan girebilir.`);
    setReset({ id: null, pw: '' });
    await load();
  });
  const doDeleteUser = (r) => {
    // eslint-disable-next-line no-alert
    if ((prompt(`"${r.adSoyad || r.login}" hesabını silmek için SİL yazın. (Takım verileri silinmez; kişi giriş yapamaz olur.)`) || '').trim().toLocaleUpperCase('tr') !== 'SİL') return;
    run(async () => {
      await deleteUser(auth, r);
      flash(`${r.adSoyad || r.login} hesabı silindi.`);
      await load();
    });
  };
  const doDeleteSpace = (s) => {
    // eslint-disable-next-line no-alert
    if ((prompt(`"${s.name}" ${s.kind === 'team' ? 'takımını' : 'odasını'} HERKES için silmek için SİL yazın. Bu geri alınamaz; önce yedek alın.`) || '').trim().toLocaleUpperCase('tr') !== 'SİL') return;
    run(async () => {
      const next = await adminDeleteSpace(auth, s.roomId);
      onAuth(next);
      flash(`"${s.name}" silindi.`);
      await load();
    });
  };
  const enter = (s) => run(async () => {
    const next = await adminEnterSpace(auth, { roomId: s.roomId, name: s.name, kind: s.kind, key: s.key });
    onAuth(next);
    onPick(s.roomId);
    onClose();
  });

  const Stat = ({ n, l }) => (
    <div className="rounded-2xl border border-line bg-raised p-3 text-center">
      <div className="text-2xl font-extrabold tabular-nums">{n}</div>
      <div className="text-xs text-muted">{l}</div>
    </div>
  );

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

      <div className="grid grid-cols-2 gap-2">
        {[['accounts', `👤 Hesaplar (${stats.accounts})`], ['spaces', `🏠 Takımlar & Odalar (${spaces.length})`]].map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`btn min-h-[48px] border-2 text-sm ${tab === k ? 'border-accent bg-accent text-accent-fg' : 'border-line bg-raised'}`}>{l}</button>
        ))}
      </div>

      <input id="admin-q" className="input" placeholder="Ad, kullanıcı adı veya takım ara" value={q} onChange={(e) => setQ(e.target.value)} />

      {tab === 'accounts' && (
        <section className="grid gap-2">
          {filtered.filter((r) => r.adSoyad).map((r) => (
            <div key={r.userId} className="grid gap-2 rounded-2xl border-2 border-line bg-raised p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <div className="min-w-0">
                  <div className="truncate font-extrabold">{r.adSoyad}</div>
                  <div className="truncate text-xs text-muted">{r.login || r.userId}</div>
                </div>
                <div className="flex gap-3">
                  {r.keyOk && <button className="text-xs font-bold text-accent underline" onClick={() => setReset({ id: reset.id === r.userId ? null : r.userId, pw: '' })}>Şifre ayarla</button>}
                  <button className="text-xs font-bold text-bad underline" onClick={() => doDeleteUser(r)}>Hesabı sil</button>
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
          <p className="text-xs text-muted">Gir: alana mentör / oda yöneticisi yetkisiyle girersiniz (üye listelerinde görünmezsiniz). Sil: alanı ve tüm kayıtlarını herkes için kaldırır. ★ = mentör / yönetici.</p>
          {filteredSpaces.map((s) => (
            <div key={s.roomId} className="grid gap-2 rounded-2xl border-2 border-line bg-raised p-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-2xl">{s.kind === 'team' ? '🏠' : '🤝'}</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate font-extrabold">{s.name}</div>
                  <div className="text-xs text-muted">{s.kind === 'team' ? 'Takım' : 'Ortak oda'} · {s.count} kayıt{s.createdBy ? ` · kuran: ${s.createdBy}` : ''}</div>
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
    </div>
  );
}
