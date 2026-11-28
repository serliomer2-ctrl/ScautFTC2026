import React, { useEffect, useState } from 'react';
import { canDeletePublic, deletePublicRoom, joinPublic, knownRooms } from '../lib/rooms.js';
import { joinWithCode } from '../lib/tenancy.js';
import { loadRepo, loadToken, pullOnly, saveRepo, saveToken, syncNow, testConnection } from '../lib/store.js';
import { Field, Segmented } from './ui.jsx';
import { SHOW_SYNC_SETTINGS } from '../config.js';

/**
 * V1 / Turnuva odaları ekranı
 *  - 🌐 Turnuva Odası: ada göre herkese açık ortak oda (v1 davranışı aynen)
 *  - 🔑 Oda Kodu: mentörün / oda yöneticisinin oluşturduğu kodla (ROOM-… veya takım davet kodu) giriş
 *  - Hesabımın odaları: bu hesapla bir kez kodla girilen odalara KODSUZ geçiş. Yönetici/mentör çıkardıysa
 *    ya da oda silindiyse liste otomatik güncellenir (App → pruneSpaces).
 *  - Ad+şifre ile "özel takım odası" girişi kaldırıldı (yerini oda kodu aldı).
 */
export default function Login({ onEnter, defaultScouter = '', lockedScouter = false, account, onAuth, onPickSpace, onBack }) {
  const [scouter, setScouter] = useState(defaultScouter);
  const [mode, setMode] = useState('public');
  const [roomName, setRoomName] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [rooms, setRooms] = useState(knownRooms);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    pullOnly().then(() => setRooms(knownRooms())).catch(() => {});
  }, []);

  // Sistem odaları listede gösterilmez
  const publicRooms = Object.values(rooms).filter((r) => r.type === 'public' && r.id !== 'pub:team-accounts' && !r.id.startsWith('pub:sys-'));
  const mySpaces = [...(account?.spaces || [])].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'shared' ? -1 : 1));

  async function submit(e) {
    e.preventDefault();
    setError('');
    if (!scouter.trim()) return setError('Gözlemci adınızı girin');
    setBusy(true);
    try {
      if (mode === 'public') {
        if (!roomName.trim()) throw new Error('Oda adını girin');
        onEnter(joinPublic(roomName, scouter.trim(), account?.userId || null));
      } else {
        if (!account) throw new Error('Kodla giriş için hesap gerekli');
        if (code.trim().length < 8) throw new Error('Oda kodunu girin');
        const next = await joinWithCode(account, code);
        onAuth(next);
        onPickSpace(next.active);
      }
    } catch (err) {
      setError(err.message || String(err));
    } finally {
      setBusy(false);
    }
  }

  function remove(room) {
    const answer = prompt(`“${room.name}” odası ve İÇİNDEKİ TÜM KAYITLAR herkes için silinecek. Onaylamak için SİL yazın:`);
    if ((answer || '').trim().toLocaleUpperCase('tr') !== 'SİL') return;
    try {
      deletePublicRoom(room, account);
      setRooms(knownRooms());
      if (roomName === room.name) setRoomName('');
      syncNow().catch(() => {});
    } catch (err) {
      setError(err.message);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center gap-4 px-4 py-8">
      <div className="text-center">
        <img src="./logo.webp" alt="Biobuzz Scout logosu" className="mx-auto h-24 w-24 rounded-3xl shadow-lg" />
        <h1 className="mt-3 text-3xl font-extrabold">Turnuva Odaları</h1>
        <p className="text-muted">V1 ortak odalar · oda kodu · hesabımın odaları</p>
      </div>

      {mySpaces.length > 0 && onPickSpace && (
        <section className="card grid gap-2">
          <h2 className="font-bold">🔓 Hesabımın odaları <span className="text-xs font-normal text-muted">(kodsuz giriş)</span></h2>
          {mySpaces.map((s) => (
            <button key={s.roomId} type="button" className="flex items-center gap-3 rounded-2xl border-2 border-line bg-raised p-3 text-left active:scale-[0.98]" onClick={() => onPickSpace(s.roomId)}>
              <span className="text-2xl">{s.kind === 'team' ? '🏠' : '🤝'}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold">{s.name}</span>
                <span className="text-xs text-muted">{s.kind === 'team' ? 'Takımım' : s.role === 'admin' ? 'Ortak oda · Yönetici' : 'Ortak oda'}</span>
              </span>
              <span className="text-muted">›</span>
            </button>
          ))}
          <p className="text-[11px] text-muted">Bir odadan çıkarılırsanız veya oda silinirse buradan otomatik kalkar.</p>
        </section>
      )}

      <form onSubmit={submit} className="card grid gap-4">
        <Field label="Gözlemci (Scouter) Adı">
          <input
            className={`input ${lockedScouter ? 'opacity-80' : ''}`}
            value={scouter}
            readOnly={lockedScouter}
            onChange={(e) => setScouter(e.target.value)}
            placeholder="örn. Ayşe"
            autoComplete="nickname"
          />
          {lockedScouter && <span className="mt-1 block text-xs text-muted">🔒 Giriş yapılan hesaptan otomatik</span>}
        </Field>

        <Segmented
          options={[
            { value: 'public', label: '🌐 Turnuva Odası' },
            { value: 'code', label: '🔑 Oda Kodu' },
          ]}
          value={mode}
          onChange={(v) => v && (setMode(v), setError(''))}
        />

        {mode === 'public' ? (
          <>
            <Field label="Turnuva / Oda Adı" hint="Yoksa otomatik oluşturulur. Bu odaların verisi depodaki herkes tarafından görülebilir.">
              <input className="input" value={roomName} onChange={(e) => setRoomName(e.target.value)} placeholder="örn. İstanbul Regional" />
            </Field>
            {publicRooms.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {publicRooms.map((r) => (
                  <span key={r.id} className="flex items-center overflow-hidden rounded-full border border-line bg-raised text-sm">
                    <button type="button" className="px-3 py-2" onClick={() => setRoomName(r.name)}>{r.name}</button>
                    {account && canDeletePublic(r, account) && (
                      <button type="button" className="border-l border-line px-2 py-2 text-bad" onClick={() => remove(r)} aria-label={`${r.name} odasını sil`} title="Odayı herkes için sil">🗑</button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </>
        ) : (
          <Field label="Oda kodu" hint="Mentörünüzün / oda yöneticisinin verdiği kod (ROOM-… ya da takım davet kodu). Bir kez girdikten sonra oda “Hesabımın odaları” listesinde kalır.">
            <input className="input text-center font-mono text-xl font-bold uppercase tracking-wider" value={code} onChange={(e) => setCode(e.target.value)} placeholder="ROOM-7K4Q2M" autoCapitalize="characters" />
          </Field>
        )}

        {error && <p className="rounded-xl bg-bad/15 p-3 text-sm font-semibold text-bad">{error}</p>}

        <button className="btn-primary min-h-[56px] text-lg" disabled={busy}>
          {busy ? '⏳ Bekleyin…' : mode === 'code' ? 'Kodla Gir' : 'Odaya Gir'}
        </button>
      </form>

      {onBack && <button className="text-sm text-muted underline" onClick={onBack}>← Alanlarıma dön</button>}

      {SHOW_SYNC_SETTINGS && <SyncSettings open={showSettings} setOpen={setShowSettings} onSaved={() => pullOnly().then(() => setRooms(knownRooms())).catch(() => {})} />}
    </div>
  );
}

export function SyncSettings({ open, setOpen, onSaved }) {
  const [repo, setRepo] = useState(loadRepo);
  const [token, setToken] = useState(loadToken);
  const [status, setStatus] = useState('');

  async function save() {
    saveRepo(repo);
    saveToken(token.trim());
    setStatus('⏳ Test ediliyor…');
    try {
      const t = await testConnection(repo, token.trim());
      setStatus(
        !token.trim()
          ? '✅ Okuma çalışıyor. Yazma için anahtar gerekli – kayıtlar şimdilik cihazda bekler.'
          : t.write
            ? `✅ Bağlantı tamam: okuma + yazma${t.exists ? '' : ' (dosya ilk kayıtta oluşturulacak)'}`
            : '⚠️ Okuma tamam ama bu hesabın depoya yazma yetkisi görünmüyor',
      );
      onSaved?.();
    } catch (e) {
      setStatus('❌ ' + e.message);
    }
  }

  return (
    <div className="card">
      <button type="button" className="flex w-full items-center justify-between text-left font-bold" onClick={() => setOpen(!open)}>
        ⚙️ Senkronizasyon Ayarları {token ? <span className="text-sm text-ok">● anahtar var</span> : <span className="text-sm text-bad">● anahtar yok</span>}
        <span className="text-muted">{open ? '▴' : '▾'}</span>
      </button>
      {open && (
        <div className="mt-4 grid gap-3">
          <Field
            label="GitHub Erişim Anahtarı (Fine-grained token)"
            hint="GitHub → Settings → Developer settings → Fine-grained tokens. Sadece bu depo + “Contents: Read and write” izni verin. Anahtar yalnızca bu cihazda saklanır."
          >
            <input className="input font-mono text-sm" type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="github_pat_…" autoComplete="off" />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Depo sahibi">
              <input className="input text-sm" value={repo.owner} onChange={(e) => setRepo({ ...repo, owner: e.target.value.trim() })} />
            </Field>
            <Field label="Depo adı">
              <input className="input text-sm" value={repo.repo} onChange={(e) => setRepo({ ...repo, repo: e.target.value.trim() })} />
            </Field>
            <Field label="Dal (boş = varsayılan)">
              <input className="input text-sm" value={repo.branch} onChange={(e) => setRepo({ ...repo, branch: e.target.value.trim() })} />
            </Field>
            <Field label="Dosya">
              <input className="input text-sm" value={repo.path} onChange={(e) => setRepo({ ...repo, path: e.target.value.trim() })} />
            </Field>
          </div>
          <button type="button" className="btn-ghost" onClick={save}>Kaydet & Bağlantıyı Test Et</button>
          {status && <p className="text-sm">{status}</p>}
        </div>
      )}
    </div>
  );
}
