import React, { useEffect, useMemo, useState } from 'react';
import { adminEnterSpace, adminResetPassword, listAccounts } from '../lib/tenancy.js';

/**
 * Yönetici paneli (yalnızca "admin" hesabı): tüm hesaplar, şifreleri, takımları;
 * şifre sıfırlama ve herhangi bir takım alanına / ortak odaya tam yetkiyle girme.
 */
export default function AdminPanel({ auth, onAuth, onPick, onClose }) {
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [q, setQ] = useState('');
  const [shown, setShown] = useState({});
  const [reset, setReset] = useState({ id: null, pw: '' });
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

  const filtered = useMemo(() => {
    const v = q.trim().toLocaleLowerCase('tr');
    if (!rows) return [];
    if (!v) return rows;
    return rows.filter((r) => [r.adSoyad, r.login, ...(r.spaces || []).map((s) => s.name)].some((x) => String(x || '').toLocaleLowerCase('tr').includes(v)));
  }, [rows, q]);

  // Takım ve odalar: hesap profillerinden toplanır (kodu bilinen her alan)
  const spaces = useMemo(() => {
    const m = new Map();
    for (const r of rows || []) for (const s of r.spaces || []) {
      const e = m.get(s.roomId) || { ...s, people: [] };
      if (!e.code && s.code) e.code = s.code;
      e.people.push(`${r.adSoyad}${s.role === 'mentor' || s.role === 'admin' ? ' ★' : ''}`);
      m.set(s.roomId, e);
    }
    return [...m.values()].sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'tr') : a.kind === 'team' ? -1 : 1));
  }, [rows]);

  const copy = async (t) => {
    try {
      await navigator.clipboard.writeText(t);
      setMsg('Kopyalandı');
      setTimeout(() => setMsg(''), 1200);
    } catch { /* izin yok */ }
  };

  async function doReset(r) {
    setBusy(true);
    setErr('');
    try {
      await adminResetPassword(auth, r, reset.pw);
      setMsg(`${r.adSoyad}: yeni şifre verildi – ilk girişte kendi şifresini belirleyecek`);
      setReset({ id: null, pw: '' });
      await load();
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  }

  async function enter(s) {
    try {
      const { people, ...space } = s;
      const next = await adminEnterSpace(auth, space);
      onAuth(next);
      onPick(s.roomId);
      onClose();
    } catch (x) {
      setErr(x.message || String(x));
    }
  }

  return (
    <div className="mx-auto grid max-w-3xl gap-4 px-3 py-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold">🛡 Yönetici Paneli</h1>
          <p className="text-sm text-muted">{rows ? `${rows.length} hesap · ${spaces.length} alan` : 'Yükleniyor…'}</p>
        </div>
        <div className="flex gap-2">
          <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={load}>↻ Yenile</button>
          <button className="btn-ghost min-h-[44px] px-3 text-sm" onClick={onClose}>Kapat</button>
        </div>
      </div>
      {msg && <p className="rounded-xl bg-ok/15 p-3 text-sm font-semibold text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{err}</p>}

      <input id="admin-q" className="input" placeholder="Ad, kullanıcı adı veya takım ara" value={q} onChange={(e) => setQ(e.target.value)} />

      <section className="grid gap-2">
        <h2 className="text-lg font-bold">Hesaplar <span className="text-sm font-normal text-muted">({filtered.filter((r) => r.adSoyad).length} görünür{filtered.filter((r) => !r.adSoyad).length ? ` · ${filtered.filter((r) => !r.adSoyad).length} bekliyor` : ''})</span></h2>
        {filtered.filter((r) => r.adSoyad).map((r) => (
          <div key={r.userId} className="grid gap-2 rounded-2xl border-2 border-line bg-raised p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate font-extrabold">{r.adSoyad || 'Bilinmeyen hesap'}</div>
                <div className="truncate text-xs text-muted">{r.login || r.userId}{r.mustChange ? ' · şifre değiştirmesi bekleniyor' : ''}</div>
              </div>
              {r.keyOk && (
                <button className="text-xs font-bold text-accent underline" onClick={() => setReset({ id: reset.id === r.userId ? null : r.userId, pw: '' })}>Şifre sıfırla</button>
              )}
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
                <span className="flex-1 text-xs text-muted">
                  {r.escrowed ? 'Henüz bilinmiyor – kullanıcı bir sonraki girişinde görünecek' : 'Kayıt yok – kullanıcı uygulamayı açınca / giriş yapınca görünecek'}
                </span>
              )}
            </div>
            {reset.id === r.userId && (
              <div className="flex flex-wrap gap-2">
                <input id={`reset-${r.userId}`} className="input min-w-0 flex-1" placeholder="Yeni geçici şifre (en az 8)" value={reset.pw} onChange={(e) => setReset({ ...reset, pw: e.target.value })} />
                <button className="btn-primary min-h-[44px] px-4" disabled={busy} onClick={() => doReset(r)}>Kaydet</button>
              </div>
            )}
            {!!r.spaces?.length && (
              <div className="flex flex-wrap gap-1">
                {r.spaces.map((s) => (
                  <span key={s.roomId} className="rounded-full bg-surface px-2 py-0.5 text-xs">
                    {s.kind === 'team' ? '🏠' : '🤝'} {s.name}{s.role === 'mentor' || s.role === 'admin' ? ' ★' : ''}
                  </span>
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
              <p className="text-xs text-muted">
                Bu hesaplar güncelleme öncesinden kaldığı için adları ve şifreleri şifrelidir. Sahipleri uygulamayı
                (internet varken) <b>bir kez açınca adları</b>, <b>bir kez yeniden giriş yapınca da şifreleri</b> burada
                görünür. Şifreleme nedeniyle bu adımlar olmadan açılamazlar.
              </p>
            </div>
          );
        })()}
        {rows && !filtered.length && <p className="text-sm text-muted">Hesap bulunamadı.</p>}
      </section>

      <section className="grid gap-2">
        <h2 className="text-lg font-bold">Takımlar ve ortak odalar</h2>
        <p className="text-xs text-muted">Gir: alana mentör / oda yöneticisi yetkisiyle girersiniz; üye listelerinde görünmezsiniz. ★ = mentör / yönetici.</p>
        {spaces.map((s) => (
          <div key={s.roomId} className="flex flex-wrap items-center gap-3 rounded-2xl border-2 border-line bg-raised p-3">
            <span className="text-2xl">{s.kind === 'team' ? '🏠' : '🤝'}</span>
            <div className="min-w-0 flex-1">
              <div className="truncate font-extrabold">{s.name}</div>
              <div className="text-xs text-muted">{s.people.join(', ')}</div>
              {s.code && (
                <button className="mt-1 font-mono text-xs font-bold text-accent" onClick={() => copy(s.code)}>{s.code} · Kopyala</button>
              )}
            </div>
            <button className="btn-primary min-h-[44px] px-4" onClick={() => enter(s)}>Gir</button>
          </div>
        ))}
      </section>
    </div>
  );
}
