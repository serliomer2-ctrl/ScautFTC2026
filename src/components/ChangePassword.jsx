import React, { useState } from 'react';
import { changePassword, isAdmin } from '../lib/tenancy.js';

/**
 * Şifre değiştirme. `forced` iken (admin ilk girişi veya yönetici sıfırlaması sonrası)
 * yeni şifre belirlenmeden uygulama açılmaz.
 */
export default function ChangePassword({ auth, forced, onDone, onClose, onSignOut }) {
  const [f, setF] = useState({ current: '', next: '', next2: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setErr('');
    if (f.next !== f.next2) return setErr('Yeni şifre tekrarı eşleşmiyor');
    setBusy(true);
    try {
      onDone(await changePassword(auth, { current: f.current, next: f.next }));
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  }

  const body = (
    <form onSubmit={submit} className="card grid gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-xl font-extrabold">🔒 Şifre Değiştir</h2>
          <p className="text-sm text-muted">{auth.adSoyad} · {auth.login}</p>
        </div>
        {!forced && (
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm" onClick={onClose}>Kapat</button>
        )}
      </div>
      {forced && (
        <p className="rounded-xl bg-warn/15 p-3 text-sm font-semibold text-warn">
          {isAdmin(auth)
            ? 'Yönetici hesabı varsayılan şifreyle açıldı. Devam etmek için kendi güçlü şifrenizi belirleyin.'
            : 'Şifreniz yönetici tarafından sıfırlandı. Devam etmek için kendi şifrenizi belirleyin.'}
        </p>
      )}
      <label className="grid gap-1">
        <span className="label mb-0">{forced ? 'Size verilen şifre' : 'Mevcut şifre'}</span>
        <input id="pw-current" className="input" type="password" value={f.current} onChange={set('current')} autoComplete="current-password" />
      </label>
      <label className="grid gap-1">
        <span className="label mb-0">Yeni şifre (en az 8 karakter)</span>
        <input id="pw-next" className="input" type="password" value={f.next} onChange={set('next')} autoComplete="new-password" />
      </label>
      <label className="grid gap-1">
        <span className="label mb-0">Yeni şifre tekrar</span>
        <input id="pw-next2" className="input" type="password" value={f.next2} onChange={set('next2')} autoComplete="new-password" />
      </label>
      {err && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{err}</p>}
      <button className="btn-primary min-h-[56px] text-lg" disabled={busy}>{busy ? '⏳ Bekleyin…' : 'Şifreyi Değiştir'}</button>
      <p className="text-xs text-muted">İnternet gerekir. Şifre değişince diğer cihazlarınızdaki oturum kapanır; oralarda yeni şifreyle girin.</p>
      {forced && onSignOut && (
        <button type="button" className="text-sm font-bold text-muted underline" onClick={onSignOut}>Hesaptan çık</button>
      )}
    </form>
  );

  if (forced) return <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-4 py-8">{body}</div>;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center overflow-y-auto bg-black/80 p-3 sm:items-center" role="dialog" aria-modal="true" aria-label="Şifre değiştir">
      <div className="w-full max-w-md">{body}</div>
    </div>
  );
}
