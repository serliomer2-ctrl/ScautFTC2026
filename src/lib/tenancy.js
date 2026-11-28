/**
 * Çok Takımlı (Multi-Tenant) Mimari – Faz 7
 * ==========================================
 * Sunucu yok; tüm cihazlar aynı senkronize veri dosyasını paylaşır. Bu yüzden izolasyon ŞİFRELEME
 * ile sağlanır (mevcut özel oda altyapısı, AES-256-GCM + PBKDF2):
 *
 *  Kullanıcı hesabı  "pub:sys-users" sistem odasında  { id: user-<hash(kullanıcı adı)>, kind:'user', kdf, verifier, enc }
 *                    enc = profil (ad, kullanıcı adı, katıldığı alanlar + ANAHTARLARI) → kullanıcının ŞİFRESİYLE şifreli.
 *                    Dosyada düz ad / e-posta / şifre yoktur. Yeni cihazda giriş = tüm alanlara erişim.
 *  Takım alanı       "prv:team-<hash(davet kodu)>" şifreli oda; anahtar = PBKDF2(davet kodu).
 *                    Davet kodunu bilmeyen veriyi göremez. Üyelik: { kind:'member', userId, adSoyad, role } (şifreli).
 *  Ortak oda         "prv:room-<hash(oda kodu)>" şifreli oda; anahtar = PBKDF2(oda kodu).
 *                    Katılımcı takımlar: { kind:'participant', teamNumber, teamName, role } (şifreli).
 *
 * Oda id'si koddan TEK YÖNLÜ özetle türetilir (kodu ele vermez). Mevcut tüm ekranlar bu alanlara
 * sıradan bir "özel oda oturumu" olarak girer → kayıtlar, görevler, picklist, QR, metin kodu aynen çalışır.
 *
 * Sınırlar: (1) Yazma anahtarı istemcide olduğundan kötü niyetli biri şifreli kayıtları SİLEBİLİR/BOZABİLİR
 * ama OKUYAMAZ. (2) Davet kodu değiştirmek tüm takım verisinin yeniden şifrelenmesini gerektirir (yok).
 * (3) Takımdan çıkarılan üye kodu bildiği sürece veriyi okuyabilir. Gerçek SaaS ölçeği için sunucu
 * tarafı yetkilendirme (Cloudflare Worker + D1) gerekir.
 */
import { createRoomSecret, decryptJSON, encryptJSON, exportKey, importKey, unlockRoom } from './crypto.js';
import { enqueue, loadCache, loadQueue, pullOnly, syncNow } from './store.js';

export const USERS_ROOM = 'pub:sys-users';
const AUTH_KEY = 'bb3.auth';
const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // karışan karakterler yok (0/O, 1/I)

/* ---------------- yardımcılar ---------------- */
async function sha256hex(s) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => ALPHA[b % ALPHA.length]).join('');
export const normCode = (c) => String(c || '').trim().toUpperCase().replace(/\s+/g, '');
const normLogin = (l) => String(l || '').trim().toLowerCase();

/** Takım davet kodu: 19452-A8F2-K7QX (40 bit rastgelelik – çevrimdışı tahmin pratik değil) */
export const makeTeamCode = (teamNumber) => `${String(teamNumber).replace(/\D/g, '')}-${rand(4)}-${rand(4)}`;
/** Ortak oda kodu: ROOM-7K4Q2M */
export const makeRoomCode = () => `ROOM-${rand(6)}`;
export const isRoomCode = (c) => /^ROOM-/.test(normCode(c));

export async function spaceIdFromCode(code) {
  const c = normCode(code);
  return (isRoomCode(c) ? 'prv:room-' : 'prv:team-') + (await sha256hex(`space:${c}`)).slice(0, 16);
}
const userIdOf = async (login) => `user-${(await sha256hex(`user:${normLogin(login)}`)).slice(0, 24)}`;

/** Önbellek + bekleyen kuyruk içinden bir oda kaydının en güncel hali */
function latestItem(roomId, id) {
  let best = null;
  for (const it of loadCache().records[roomId] || []) if (it.id === id && (!best || (it.updatedAt || '') >= (best.updatedAt || ''))) best = it;
  for (const o of loadQueue()) if (o.type === 'record' && o.roomId === roomId && o.item.id === id && (!best || (o.item.updatedAt || '') >= (best.updatedAt || ''))) best = o.item;
  return best;
}
const roomMeta = (id) => loadCache().rooms[id] || loadQueue().find((o) => o.type === 'room' && o.room.id === id)?.room || null;

function ensureUsersRoom() {
  if (!roomMeta(USERS_ROOM)) enqueue({ type: 'room', room: { id: USERS_ROOM, name: 'Hesaplar (sistem)', type: 'public', createdAt: new Date().toISOString(), createdBy: 'sistem' } });
}

/** Çevrimiçi zorunlu işlemler için (kayıt, takım/oda oluşturma) */
async function requireOnline() {
  if (!navigator.onLine) throw new Error('Bu işlem için internet gerekli');
  const r = await syncNow();
  if (r?.needsToken) throw new Error('Sunucu bağlantısı yapılandırılmamış (senkronizasyon anahtarı yok)');
}

/* ---------------- oturum ---------------- */
const read = () => {
  try {
    return JSON.parse(localStorage.getItem(AUTH_KEY));
  } catch {
    return null;
  }
};
const write = (a) => {
  try {
    if (a) localStorage.setItem(AUTH_KEY, JSON.stringify(a));
    else localStorage.removeItem(AUTH_KEY);
  } catch { /* depolama yok */ }
};
export const loadAuth = read;
export const signOut = () => write(null);

/** Profili (alanlar + anahtarlar) kullanıcının şifre anahtarıyla şifreleyip hesaba yazar */
async function saveProfile(auth) {
  const key = await importKey(auth.key);
  const prev = latestItem(USERS_ROOM, auth.userId);
  const profile = { adSoyad: auth.adSoyad, login: auth.login, spaces: auth.spaces, updatedAt: new Date().toISOString() };
  enqueue({
    type: 'record',
    roomId: USERS_ROOM,
    item: { id: auth.userId, kind: 'user', kdf: prev?.kdf || auth.kdf, verifier: prev?.verifier || auth.verifier, enc: await encryptJSON(key, profile), createdAt: prev?.createdAt || profile.updatedAt, updatedAt: profile.updatedAt },
  });
  write(auth);
  syncNow().catch(() => {}); // internet varsa hemen, yoksa kuyrukta bekler
  return auth;
}

/* ---------------- kayıt / giriş ---------------- */
export async function register({ adSoyad, login, password }) {
  if (adSoyad.trim().length < 2) throw new Error('Adınızı girin');
  if (normLogin(login).length < 3) throw new Error('Kullanıcı adı / e-posta en az 3 karakter');
  if (password.length < 8) throw new Error('Şifre en az 8 karakter olmalı');
  await requireOnline();
  const id = await userIdOf(login);
  if (latestItem(USERS_ROOM, id)) throw new Error('Bu kullanıcı adı / e-posta zaten kayıtlı – Giriş Yap');
  const { key, kdf, verifier } = await createRoomSecret(password);
  ensureUsersRoom();
  const auth = { userId: id, login: normLogin(login), adSoyad: adSoyad.trim(), key: await exportKey(key), kdf, verifier, spaces: [], active: null, at: new Date().toISOString() };
  await saveProfile(auth);
  await syncNow();
  // Aynı anda aynı adla kayıt yarışında diğeri kazandıysa bildir
  if (latestItem(USERS_ROOM, id)?.kdf?.salt !== kdf.salt) throw new Error('Bu kullanıcı adı az önce başkası tarafından alındı');
  return auth;
}

export async function login({ login, password }) {
  try {
    await pullOnly();
  } catch { /* çevrimdışı: önbellek */ }
  const id = await userIdOf(login);
  const item = latestItem(USERS_ROOM, id);
  if (!item) throw new Error(navigator.onLine ? 'Kullanıcı bulunamadı' : 'Kullanıcı bulunamadı (ilk girişte internet gerekli)');
  const key = await unlockRoom(item, password);
  if (!key) throw new Error('Şifre hatalı');
  const profile = await decryptJSON(key, item.enc);
  const auth = { userId: id, login: profile.login, adSoyad: profile.adSoyad, key: await exportKey(key), kdf: item.kdf, verifier: item.verifier, spaces: profile.spaces || [], active: profile.spaces?.[0]?.roomId || null, at: new Date().toISOString() };
  write(auth);
  return auth;
}

/** Başka cihazda katılınan alanları çeker (internet varken) */
export async function refreshProfile(auth) {
  const item = latestItem(USERS_ROOM, auth.userId);
  if (!item?.enc) return auth;
  try {
    const profile = await decryptJSON(await importKey(auth.key), item.enc);
    const known = new Set(auth.spaces.map((s) => s.roomId));
    const merged = [...auth.spaces, ...(profile.spaces || []).filter((s) => !known.has(s.roomId))];
    if (merged.length === auth.spaces.length && profile.adSoyad === auth.adSoyad) return auth;
    const next = { ...auth, adSoyad: profile.adSoyad, spaces: merged };
    write(next);
    return next;
  } catch {
    return auth;
  }
}

export const setActive = (auth, roomId) => {
  const next = { ...auth, active: roomId };
  write(next);
  return next;
};

/* ---------------- alanlar (takım / ortak oda) ---------------- */
async function addEncRecord(roomId, key, rec) {
  enqueue({ type: 'record', roomId, item: { id: rec.id, updatedAt: rec.updatedAt, enc: await encryptJSON(key, rec) } });
}

export async function createTeam(auth, { teamNumber, teamName }) {
  const num = String(teamNumber).replace(/\D/g, '');
  if (!num) throw new Error('FTC takım numarası girin');
  if (!teamName.trim()) throw new Error('Takım adını girin');
  await requireOnline();
  const code = makeTeamCode(num);
  const roomId = await spaceIdFromCode(code);
  const { key, kdf, verifier } = await createRoomSecret(code);
  const now = new Date().toISOString();
  enqueue({ type: 'room', room: { id: roomId, name: `#${num} ${teamName.trim()}`.slice(0, 80), type: 'private', createdAt: now, createdBy: auth.adSoyad, kdf, verifier } });
  await addEncRecord(roomId, key, { id: `member:${auth.userId}`, kind: 'member', userId: auth.userId, adSoyad: auth.adSoyad, role: 'mentor', joinedAt: now, updatedAt: now });
  const space = { kind: 'team', roomId, name: `#${num} ${teamName.trim()}`, teamNumber: num, teamName: teamName.trim(), role: 'mentor', key: await exportKey(key), code };
  return saveProfile({ ...auth, spaces: [...auth.spaces, space], active: roomId });
}

/** Davet kodu (takım) veya oda kodu (ROOM-…) ile katılım */
export async function joinWithCode(auth, rawCode) {
  const code = normCode(rawCode);
  const shared = isRoomCode(code);
  const roomId = await spaceIdFromCode(code);
  if (auth.spaces.some((s) => s.roomId === roomId)) return setActive(auth, roomId);
  try {
    await pullOnly();
  } catch { /* çevrimdışı */ }
  const meta = roomMeta(roomId);
  if (!meta) throw new Error(navigator.onLine ? 'Kod geçersiz' : 'Kod bulunamadı – katılmak için internet gerekli');
  const key = await unlockRoom(meta, code);
  if (!key) throw new Error('Kod geçersiz');
  const now = new Date().toISOString();
  const myTeam = auth.spaces.find((s) => s.kind === 'team');
  const myId = shared ? (myTeam ? `part:${myTeam.teamNumber}` : `part:${auth.userId}`) : `member:${auth.userId}`;
  if (await isRemoved(roomId, key, myId)) throw new Error(shared ? 'Bu odadan yönetici tarafından çıkarıldınız' : 'Bu takımdan mentör tarafından çıkarıldınız');
  if (shared) {
    const pid = myTeam ? `part:${myTeam.teamNumber}` : `part:${auth.userId}`;
    await addEncRecord(roomId, key, { id: pid, kind: 'participant', teamNumber: myTeam?.teamNumber || null, teamName: myTeam?.teamName || auth.adSoyad, by: auth.adSoyad, role: 'member', joinedAt: now, updatedAt: now });
  } else {
    await addEncRecord(roomId, key, { id: `member:${auth.userId}`, kind: 'member', userId: auth.userId, adSoyad: auth.adSoyad, role: 'member', joinedAt: now, updatedAt: now });
  }
  const m = /^#(\d+)\s+(.*)$/.exec(meta.name || '');
  const space = shared
    ? { kind: 'shared', roomId, name: meta.name, role: 'member', key: await exportKey(key), code }
    : { kind: 'team', roomId, name: meta.name, teamNumber: m?.[1] || '', teamName: m?.[2] || meta.name, role: 'member', key: await exportKey(key) };
  return saveProfile({ ...auth, spaces: [...auth.spaces, space], active: roomId });
}

export async function createShared(auth, { name }) {
  if (!name.trim()) throw new Error('Oda adını girin');
  await requireOnline();
  const code = makeRoomCode();
  const roomId = await spaceIdFromCode(code);
  const { key, kdf, verifier } = await createRoomSecret(code);
  const now = new Date().toISOString();
  enqueue({ type: 'room', room: { id: roomId, name: name.trim().slice(0, 80), type: 'private', createdAt: now, createdBy: auth.adSoyad, kdf, verifier } });
  const myTeam = auth.spaces.find((s) => s.kind === 'team');
  await addEncRecord(roomId, key, {
    id: myTeam ? `part:${myTeam.teamNumber}` : `part:${auth.userId}`, kind: 'participant', teamNumber: myTeam?.teamNumber || null, teamName: myTeam?.teamName || auth.adSoyad, by: auth.adSoyad, role: 'admin', joinedAt: now, updatedAt: now,
  });
  const space = { kind: 'shared', roomId, name: name.trim(), role: 'admin', key: await exportKey(key), code };
  return saveProfile({ ...auth, spaces: [...auth.spaces, space], active: roomId });
}

/** Alanı yalnızca bu hesabın listesinden çıkarır (veri silinmez) */
export const leaveSpace = (auth, roomId) => saveProfile({ ...auth, spaces: auth.spaces.filter((s) => s.roomId !== roomId), active: auth.active === roomId ? auth.spaces.find((s) => s.roomId !== roomId)?.roomId || null : auth.active });

/* ---------------- silme / çıkarılma ---------------- */
/** Şifreli üyelik/katılımcı kaydı "removed" mı? (id'ler açık metindir, içerik oda anahtarıyla çözülür) */
async function isRemoved(roomId, key, recId) {
  const it = latestItem(roomId, recId);
  if (!it?.enc) return false;
  try {
    return !!(await decryptJSON(key, it.enc)).removed;
  } catch {
    return false;
  }
}
const myRecId = (auth, space) => {
  if (space.kind === 'team') return `member:${auth.userId}`;
  const t = auth.spaces.find((s) => s.kind === 'team');
  return t ? `part:${t.teamNumber}` : `part:${auth.userId}`;
};

/**
 * Silinmiş odaları ve kişinin (veya takımının) çıkarıldığı alanları listeden düşürür.
 * Döner: { auth, dropped: [ { name, reason } ] }
 */
export async function pruneSpaces(auth) {
  const cache = loadCache();
  const dropped = [];
  const keep = [];
  for (const s of auth.spaces) {
    if (cache.deletedRooms?.[s.roomId]) {
      dropped.push({ name: s.name, reason: 'oda silindi' });
      continue;
    }
    if (await isRemoved(s.roomId, await importKey(s.key), myRecId(auth, s))) {
      dropped.push({ name: s.name, reason: s.kind === 'team' ? 'takımdan çıkarıldınız' : 'odadan çıkarıldınız' });
      continue;
    }
    keep.push(s);
  }
  if (!dropped.length) return { auth, dropped };
  const next = { ...auth, spaces: keep, active: keep.some((s) => s.roomId === auth.active) ? auth.active : keep[0]?.roomId || null };
  await saveProfile(next);
  return { auth: next, dropped };
}

/** Ortak odayı HERKES İÇİN siler (yalnızca oda yöneticisi). Oda ve tüm kayıtları veri dosyasından kalkar. */
export async function deleteSharedRoom(auth, space) {
  if (space.kind !== 'shared' || space.role !== 'admin') throw new Error('Yalnızca odayı oluşturan yönetici silebilir');
  enqueue({ type: 'roomDelete', roomId: space.roomId, by: auth.adSoyad, at: new Date().toISOString() });
  const next = { ...auth, spaces: auth.spaces.filter((s) => s.roomId !== space.roomId) };
  next.active = next.spaces.some((s) => s.roomId === auth.active) ? auth.active : next.spaces[0]?.roomId || null;
  return saveProfile(next); // senkronizasyon tetiklenir; internet yoksa kuyrukta bekler
}

/** Ekranlar için oda oturumu (mevcut "özel oda oturumu" biçimi) */
export function sessionFor(auth, space) {
  return { scouter: auth.adSoyad, roomId: space.roomId, roomName: space.name, type: 'private', key: space.key, space };
}

/** Kaydı başka bir alana (ör. ortak odaya) o alanın anahtarıyla yazar */
export async function pushToSpace(space, rec) {
  const key = await importKey(space.key);
  const { _pending, _consensus, ...clean } = rec;
  await addEncRecord(space.roomId, key, { ...clean, roomId: space.roomId });
}
