import React, { useState } from 'react';
import { login, register } from '../lib/tenancy.js';
import { Segmented } from './ui.jsx';

/**
 * Giriş / Kayıt (Faz 7 – serbest kayıt, takım listesi yok).
 * Kayıttan sonra kullanıcı takım oluşturur ya da davet koduyla katılır (SpacesPanel).
 */
export default function AuthScreen({ onAuth, notice }) {
  const [mode, setMode] = useState('login');
  const [f, setF] = useState({ adSoyad: '', login: '', password: '', password2: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  async function submit(e) {
    e.preventDefault();
    setErr('');
    setBusy(true);
    try {
      if (mode === 'register') {
        if (f.password !== f.password2) throw new Error('Şifre tekrarı eşleşmiyor');
        onAuth(await register(f));
      } else onAuth(await login(f));
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4 py-8">
      <div className="text-center">
        <img src="./logo.webp" alt="Biobuzz Scout logosu" className="mx-auto h-24 w-24 rounded-3xl shadow-lg" />
        <h1 className="mt-3 text-3xl font-extrabold">Biobuzz Scout</h1>
        <p className="text-muted">FTC takımları için scouting & strateji</p>
      </div>
      {notice && <p className="rounded-xl bg-warn/15 p-3 text-center text-sm font-semibold text-warn">{notice}</p>}
      <form onSubmit={submit} className="card grid gap-4">
        <Segmented
          options={[
            { value: 'login', label: '🔑 Giriş Yap' },
            { value: 'register', label: '✨ Kayıt Ol' },
          ]}
          value={mode}
          onChange={(v) => v && (setMode(v), setErr(''))}
        />
        {mode === 'register' && (
          <label className="grid gap-1">
            <span className="label mb-0">Ad Soyad</span>
            <input className="input" value={f.adSoyad} onChange={set('adSoyad')} autoComplete="name" placeholder="Ayşe Yılmaz" />
          </label>
        )}
        <label className="grid gap-1">
          <span className="label mb-0">Kullanıcı adı veya e-posta</span>
          <input className="input" value={f.login} onChange={set('login')} autoComplete="username" autoCapitalize="none" placeholder="ayse veya ayse@okul.k12.tr" />
        </label>
        <label className="grid gap-1">
          <span className="label mb-0">Şifre{mode === 'register' ? ' (en az 8 karakter)' : ''}</span>
          <input className="input" type="password" value={f.password} onChange={set('password')} autoComplete={mode === 'register' ? 'new-password' : 'current-password'} />
        </label>
        {mode === 'register' && (
          <label className="grid gap-1">
            <span className="label mb-0">Şifre tekrar</span>
            <input className="input" type="password" value={f.password2} onChange={set('password2')} autoComplete="new-password" />
          </label>
        )}
        {err && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{err}</p>}
        <button className="btn-primary min-h-[56px] text-lg" disabled={busy}>
          {busy ? '⏳ Bekleyin…' : mode === 'login' ? 'Giriş Yap' : 'Hesap Oluştur'}
        </button>
      </form>
      <p className="text-center text-xs text-muted">
        Hesabınız ve takım anahtarlarınız şifrenizle şifrelenerek saklanır. Şifrenizi unutursanız yönetici (admin) şifrenizi görebilir veya sıfırlayabilir – bu yüzden başka yerlerde kullandığınız bir şifreyi burada kullanmayın.
      </p>
    </div>
  );
}
