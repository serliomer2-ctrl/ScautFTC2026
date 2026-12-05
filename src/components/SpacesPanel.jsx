import React, { useState } from 'react';
import { createShared, createTeam, deleteSharedRoom, isAdmin, joinWithCode, leaveSpace } from '../lib/tenancy.js';

/**
 * Alan yönetimi: takım oluştur (mentör/kaptan) · davet koduyla takıma katıl · ortak oda oluştur/katıl ·
 * alanlar arası tek dokunuşla geçiş. İlk girişte tam ekran (alan yoksa), sonra başlıktaki oda düğmesinden açılır.
 */
export default function SpacesPanel({ auth, onAuth, onPick, onLegacy, onClose, first, onOverlay, onSignOut }) {
  const [view, setView] = useState(first ? 'start' : 'list');
  const [f, setF] = useState({ teamNumber: '', teamName: '', code: '', roomName: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const teams = auth.spaces.filter((s) => s.kind === 'team');
  const shared = auth.spaces.filter((s) => s.kind === 'shared');

  async function run(fn) {
    setErr('');
    setBusy(true);
    try {
      const next = await fn();
      onAuth(next);
      onPick(next.active);
    } catch (x) {
      setErr(x.message || String(x));
    } finally {
      setBusy(false);
    }
  }
  const copy = async (code) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(code);
      setTimeout(() => setCopied(''), 1500);
    } catch { /* izin yok */ }
  };

  const Card = ({ s }) => (
    <div className={`grid gap-2 rounded-2xl border-2 p-3 ${auth.active === s.roomId ? 'border-accent bg-accent/10' : 'border-line bg-raised'}`}>
      <button className="flex items-center gap-3 text-left" onClick={() => onPick(s.roomId)}>
        <span className="text-2xl">{s.kind === 'team' ? '🏠' : '🤝'}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate font-extrabold">{s.name}</span>
          <span className="text-xs text-muted">{s.kind === 'team' ? (s.role === 'mentor' ? 'Takımım · Mentör' : 'Takımım · Üye') : s.role === 'admin' ? 'Ortak oda · Yönetici' : 'Ortak oda'}</span>
        </span>
        {auth.active === s.roomId ? <span className="text-xs font-bold text-accent">AÇIK</span> : <span className="text-muted">›</span>}
      </button>
      {s.code && (
        <div className="flex items-center gap-2 rounded-xl bg-surface px-3 py-2">
          <span className="text-xs text-muted">{s.kind === 'team' ? 'Davet kodu' : 'Oda kodu'}</span>
          <code className="flex-1 font-mono text-sm font-bold tracking-wider">{s.code}</code>
          <button className="text-xs font-bold text-accent" onClick={() => copy(s.code)}>{copied === s.code ? '✓ Kopyalandı' : 'Kopyala'}</button>
        </div>
      )}
      {!first && (
        <div className="flex items-center justify-end gap-3">
          {s.kind === 'shared' && s.role === 'admin' && (
            <button
              className="text-[11px] font-bold text-bad underline"
              onClick={() => {
                const a = prompt(`“${s.name}” odası ve İÇİNDEKİ TÜM VERİ herkes için kalıcı olarak silinecek. Onaylamak için SİL yazın:`);
                if ((a || '').trim().toLocaleUpperCase('tr') === 'SİL') run(() => deleteSharedRoom(auth, s));
              }}
            >
              🗑 Odayı herkes için sil
            </button>
          )}
          <button className="text-[11px] text-muted underline" onClick={() => confirm(`“${s.name}” listenizden çıkarılsın mı? (Veri silinmez; kodla tekrar katılabilirsiniz)`) && run(() => leaveSpace(auth, s.roomId))}>
            Listeden çıkar
          </button>
        </div>
      )}
    </div>
  );

  const body = (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        <h2 className="flex-1 text-xl font-extrabold">{first ? `Hoş geldin, ${auth.adSoyad.split(' ')[0]}!` : 'Alanlarım'}</h2>
        {onClose && <button className="btn-ghost min-h-[40px] px-3 text-sm" onClick={onClose}>Kapat</button>}
      </div>

      {view === 'list' && (
        <>
          {teams.map((s) => <Card key={s.roomId} s={s} />)}
          {shared.length > 0 && <h3 className="mt-1 text-xs font-bold uppercase text-muted">Ortak odalar</h3>}
          {shared.map((s) => <Card key={s.roomId} s={s} />)}
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost min-h-[52px] text-sm" onClick={() => setView('join')}>🔑 Kodla Katıl</button>
            <button className="btn-ghost min-h-[52px] text-sm" onClick={() => setView('shared')}>🤝 Ortak Oda Oluştur</button>
            {!teams.length && <button className="btn-primary col-span-2 min-h-[52px] text-sm" onClick={() => setView('team')}>🏁 Takım Oluştur</button>}
          </div>
          {onLegacy && (
            <button className="btn-ghost min-h-[48px] text-sm" onClick={onLegacy}>
              🏟 Turnuva Odaları (V1) · oda kodu · kodsuz giriş
            </button>
          )}
        </>
      )}

      {view === 'start' && (
        <div className="grid gap-3">
          <button className="card grid gap-1 text-left" onClick={() => setView('team')}>
            <span className="text-lg font-extrabold">🏁 Takım Oluştur</span>
            <span className="text-sm text-muted">Mentör / takım kaptanıyım. FTC numaramızla takım alanı açar, ekibime davet kodu veririm.</span>
          </button>
          <button className="card grid gap-1 text-left" onClick={() => setView('join')}>
            <span className="text-lg font-extrabold">🔑 Takıma Katıl</span>
            <span className="text-sm text-muted">Takım üyesiyim (scouter). Mentörümden aldığım davet kodunu gireceğim. Ortak oda kodu (ROOM-…) da buradan girilir.</span>
          </button>
          {isAdmin(auth) && onOverlay && (
            <button className="card grid gap-1 border-2 border-warn text-left" onClick={() => onOverlay('admin')}>
              <span className="text-lg font-extrabold text-warn">🛡 Yönetici Paneli</span>
              <span className="text-sm text-muted">Tüm hesaplar, şifreler, takımlar ve odalar.</span>
            </button>
          )}
          {onLegacy && <button className="text-xs text-muted underline" onClick={onLegacy}>Eski (v1) turnuva odası aç</button>}
          {onOverlay && (
            <div className="flex flex-wrap justify-center gap-4 text-xs">
              <button className="text-muted underline" onClick={() => onOverlay('help')}>📖 Kullanım kılavuzu</button>
              <button className="text-muted underline" onClick={() => onOverlay('password')}>🔒 Şifre değiştir</button>
              {onSignOut && <button className="text-muted underline" onClick={onSignOut}>Hesaptan çık</button>}
            </div>
          )}
        </div>
      )}

      {view === 'team' && (
        <div className="card grid gap-3">
          <h3 className="font-bold">🏁 Takım Oluştur</h3>
          <div className="grid grid-cols-[110px_1fr] gap-2">
            <input className="input text-center text-xl font-bold" inputMode="numeric" placeholder="19452" value={f.teamNumber} onChange={(e) => setF({ ...f, teamNumber: e.target.value.replace(/\D/g, '').slice(0, 6) })} />
            <input className="input" placeholder="Takım adı" value={f.teamName} onChange={set('teamName')} />
          </div>
          <p className="text-xs text-muted">Takımın mentörü/yöneticisi olursunuz. Benzersiz bir davet kodu üretilir; takım verisi bu kodla şifrelenir.</p>
          <button className="btn-primary min-h-[52px]" disabled={busy} onClick={() => run(() => createTeam(auth, f))}>{busy ? '⏳' : 'Takımı Oluştur'}</button>
          <button className="text-sm text-muted underline" onClick={() => setView(first ? 'start' : 'list')}>← Geri</button>
        </div>
      )}

      {view === 'join' && (
        <div className="card grid gap-3">
          <h3 className="font-bold">🔑 Kodla Katıl</h3>
          <input className="input text-center font-mono text-xl font-bold uppercase tracking-wider" placeholder="19452-A8F2-K7QX veya ROOM-7K4Q2M" value={f.code} onChange={set('code')} autoCapitalize="characters" />
          <p className="text-xs text-muted">Takım davet kodu sizi takımınıza üye olarak ekler. ROOM- ile başlayan kod ortak bir turnuva odasına katılır.</p>
          <button className="btn-primary min-h-[52px]" disabled={busy || f.code.trim().length < 8} onClick={() => run(() => joinWithCode(auth, f.code))}>{busy ? '⏳ Doğrulanıyor…' : 'Katıl'}</button>
          <button className="text-sm text-muted underline" onClick={() => setView(first ? 'start' : 'list')}>← Geri</button>
        </div>
      )}

      {view === 'shared' && (
        <div className="card grid gap-3">
          <h3 className="font-bold">🤝 Ortak Oda Oluştur</h3>
          <input className="input" placeholder="İstanbul Regional İttifak Odası" value={f.roomName} onChange={set('roomName')} />
          <p className="text-xs text-muted">Odanın yöneticisi olursunuz. Oda kodunu diğer takımlarla paylaşın; her takım istediği veriyi kendi alanından odaya aktarır.</p>
          <button className="btn-primary min-h-[52px]" disabled={busy} onClick={() => run(() => createShared(auth, { name: f.roomName }))}>{busy ? '⏳' : 'Odayı Oluştur'}</button>
          <button className="text-sm text-muted underline" onClick={() => setView('list')}>← Geri</button>
        </div>
      )}

      {err && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{err}</p>}
    </div>
  );

  return first ? <div className="mx-auto min-h-screen max-w-md px-4 py-8">{body}</div> : <section className="card mt-3">{body}</section>;
}
