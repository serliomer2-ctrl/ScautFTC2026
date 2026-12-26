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
import { b64ToBytes, bytesToB64 } from './github.js';
import { enqueue, loadCache, loadQueue, pullOnly, syncNow } from './store.js';

export const USERS_ROOM = 'pub:sys-users';
export const ADMIN_LOGIN = 'admin';
const ADMIN_INITIAL = 'admin'; // yalnızca ilk giriş; uygulama hemen yeni şifre ister
const ADMIN_KEY_ID = 'admin-key';
export const isAdmin = (auth) => auth?.login === ADMIN_LOGIN;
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

/** Şifre başka cihazda (veya admin tarafından) değiştirildiyse bu cihazdaki oturum eskimiştir */
export function isStale(auth) {
  const item = auth && latestItem(USERS_ROOM, auth.userId);
  return !!(item?.kdf?.salt && auth.kdf?.salt && item.kdf.salt !== auth.kdf.salt);
}
const STALE_MSG = 'Şifreniz değiştirildi – lütfen yeni şifreyle tekrar giriş yapın';

/** Profili (alanlar + anahtarlar) kullanıcının şifre anahtarıyla şifreleyip hesaba yazar */
async function saveProfile(auth, { force = false } = {}) {
  if (!force && isStale(auth)) {
    write(null);
    throw new Error(STALE_MSG);
  }
  const key = await importKey(auth.key);
  const prev = latestItem(USERS_ROOM, auth.userId);
  const profile = { adSoyad: auth.adSoyad, login: auth.login, spaces: auth.spaces, mustChange: !!auth.mustChange, updatedAt: new Date().toISOString() };
  enqueue({
    type: 'record',
    roomId: USERS_ROOM,
    // adSoyad/login düz metin: veri deposu gizli olduğundan ad gizli değildir; yönetici paneli adları
    // kullanıcı yeniden giriş yapmasa da anında gösterebilsin diye saklanır. Şifre asla düz yazılmaz.
    item: { id: auth.userId, kind: 'user', adSoyad: auth.adSoyad, login: auth.login, kdf: auth.kdf || prev?.kdf, verifier: auth.verifier || prev?.verifier, enc: await encryptJSON(key, profile), createdAt: prev?.createdAt || profile.updatedAt, updatedAt: profile.updatedAt },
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
  if (normLogin(login) === ADMIN_LOGIN) throw new Error('Bu kullanıcı adı ayrılmış – başka bir ad seçin');
  await requireOnline();
  const id = await userIdOf(login);
  if (latestItem(USERS_ROOM, id)) throw new Error('Bu kullanıcı adı / e-posta zaten kayıtlı – Giriş Yap');
  const { key, kdf, verifier } = await createRoomSecret(password);
  ensureUsersRoom();
  const auth = { userId: id, login: normLogin(login), adSoyad: adSoyad.trim(), key: await exportKey(key), kdf, verifier, spaces: [], active: null, at: new Date().toISOString() };
  await saveProfile(auth, { force: true });
  await syncNow();
  await escrow(auth, password);
  // Aynı anda aynı adla kayıt yarışında diğeri kazandıysa bildir
  if (latestItem(USERS_ROOM, id)?.kdf?.salt !== kdf.salt) throw new Error('Bu kullanıcı adı az önce başkası tarafından alındı');
  return auth;
}

export async function login({ login, password }) {
  let pullErr = null;
  try {
    await pullOnly();
  } catch (e) {
    pullErr = e; // çevrimdışı ya da sunucu reddetti: önbellek kullanılır
  }
  const id = await userIdOf(login);
  const item0 = latestItem(USERS_ROOM, id);
  const item = item0?.deleted ? null : item0;
  if (!item && normLogin(login) === ADMIN_LOGIN && password === ADMIN_INITIAL) return bootstrapAdmin(id);
  // Hesap bulunamadıysa ve sunucuya da ulaşılamadıysa asıl sebebi göster (hesap aslında sunucuda olabilir)
  if (!item && pullErr) throw new Error(`Sunucuya ulaşılamadı, hesaplar alınamadı: ${pullErr.message || pullErr}`);
  if (!item) throw new Error(navigator.onLine ? 'Kullanıcı bulunamadı' : 'Kullanıcı bulunamadı (ilk girişte internet gerekli)');
  if (item.banned) throw new Error(`Hesabınız engellendi${item.banReason ? ` – ${item.banReason}` : ''}`);
  const key = await unlockRoom(item, password);
  if (!key) throw new Error('Şifre hatalı');
  const profile = await decryptJSON(key, item.enc);
  const auth = { userId: id, login: profile.login, adSoyad: profile.adSoyad, key: await exportKey(key), kdf: item.kdf, verifier: item.verifier, spaces: profile.spaces || [], active: profile.spaces?.[0]?.roomId || null, mustChange: !!profile.mustChange, at: new Date().toISOString() };
  write(auth);
  escrow(auth, password).catch(() => {});
  return auth;
}

/** Hesap şifresini değiştirir (eski şifre doğrulanır). Admin için yönetici anahtarı da yeni şifreyle korunur. */
export async function changePassword(auth, { current, next }) {
  if (next.length < 8) throw new Error('Yeni şifre en az 8 karakter olmalı');
  if (next === ADMIN_INITIAL) throw new Error('Bu şifre kullanılamaz');
  if (next === current) throw new Error('Yeni şifre eskisiyle aynı olamaz');
  await requireOnline();
  const item = latestItem(USERS_ROOM, auth.userId);
  if (!item || !(await unlockRoom(item, current))) throw new Error('Mevcut şifre hatalı');
  const { key, kdf, verifier } = await createRoomSecret(next);
  const fresh = { ...auth, key: await exportKey(key), kdf, verifier, mustChange: false };
  if (isAdmin(auth)) await saveAdminKey(auth, fresh);
  await saveProfile(fresh, { force: true });
  await syncNow();
  await escrow(fresh, next);
  return fresh;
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

/* ---------------- yönetici (admin) ----------------
 * Admin hesabı ilk kez "admin / admin" ile açılır ve yeni şifre belirlenmeden kullanılamaz.
 * Şifre belirlenince bir RSA-OAEP anahtar çifti üretilir: açık anahtar "admin-key" kaydında herkese açık,
 * gizli anahtar admin şifresiyle şifreli. Kullanıcılar giriş / kayıt / şifre değişikliğinde şifrelerini ve
 * hesap anahtarlarını bu AÇIK anahtarla şifreleyip "esc:<userId>" kaydına yazar → yalnızca admin çözebilir.
 */
const RSA = { name: 'RSA-OAEP', hash: 'SHA-256' };
const b64 = (buf) => bytesToB64(new Uint8Array(buf));

async function bootstrapAdmin(id) {
  await requireOnline();
  // İlk yönetici kurulumu YALNIZCA sunucudan az önce çekilen veride hiç yönetici yoksa yapılır.
  // (Cihaz sunucuyu göremediğinde ya da önbellek eksikken yeni bir yönetici kurulursa gerçeğinin üzerine yazılabilir.)
  let fresh;
  try {
    fresh = await pullOnly(); // ulaşılamazsa hata verir: kurulum yapılmaz
  } catch {
    throw new Error('Sunucudaki hesaplar alınamadı – internet bağlantısını kontrol edip tekrar deneyin');
  }
  const sys = fresh?.records?.[USERS_ROOM] || [];
  // Silinmiş işaretli (sıfırlanmış) yönetici kaydı ve anahtarı "yok" sayılır: ilk kurulum yeniden yapılabilir
  const live = (rid) => {
    const r = latestItem(USERS_ROOM, rid);
    return r && !r.deleted;
  };
  if (sys.some((r) => (r.id === id || r.id === ADMIN_KEY_ID) && !r.deleted) || live(id) || live(ADMIN_KEY_ID)) throw new Error('Şifre hatalı');
  const { key, kdf, verifier } = await createRoomSecret(ADMIN_INITIAL);
  ensureUsersRoom();
  const auth = { userId: id, login: ADMIN_LOGIN, adSoyad: 'Yönetici', key: await exportKey(key), kdf, verifier, spaces: [], active: null, mustChange: true, at: new Date().toISOString() };
  await saveProfile(auth, { force: true });
  await syncNow();
  return auth;
}

/** Admin anahtar çiftini (ilk şifre belirlemede) üretir ya da gizli anahtarı yeni şifreyle yeniden şifreler */
async function saveAdminKey(oldAuth, fresh) {
  const rec = latestItem(USERS_ROOM, ADMIN_KEY_ID);
  let pub;
  let pkcs8;
  if (rec?.pub && !oldAuth.mustChange) {
    pub = rec.pub;
    pkcs8 = await decryptJSON(await importKey(oldAuth.key), rec.encPriv);
  } else {
    // İlk şifre belirleme: varsayılan şifre döneminden kalma anahtar kullanılmaz, yenisi üretilir
    const pair = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ['encrypt', 'decrypt']);
    pub = b64(await crypto.subtle.exportKey('spki', pair.publicKey));
    pkcs8 = b64(await crypto.subtle.exportKey('pkcs8', pair.privateKey));
  }
  const now = new Date().toISOString();
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: ADMIN_KEY_ID, kind: 'adminKey', pub, encPriv: await encryptJSON(await importKey(fresh.key), pkcs8), createdAt: rec?.createdAt || now, updatedAt: now } });
}

const adminPub = () => latestItem(USERS_ROOM, ADMIN_KEY_ID)?.pub || null;

/** Kullanıcının şifresini + hesap anahtarını admin açık anahtarıyla şifreleyip yazar */
async function writeEscrow(pubB64, payload) {
  const pub = await crypto.subtle.importKey('spki', b64ToBytes(pubB64), RSA, false, ['encrypt']);
  const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  const wk = b64(await crypto.subtle.encrypt(RSA, pub, await crypto.subtle.exportKey('raw', aes)));
  const now = new Date().toISOString();
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: `esc:${payload.userId}`, kind: 'escrow', pubId: pubB64.slice(-24), wk, box: await encryptJSON(aes, { ...payload, at: now }), updatedAt: now } });
  syncNow().catch(() => {});
}

async function escrow(auth, password) {
  const pub = adminPub();
  if (!pub || isAdmin(auth)) return;
  await writeEscrow(pub, { userId: auth.userId, login: auth.login, adSoyad: auth.adSoyad, password, key: auth.key });
}

/** Açık oturumlar (şifre yeniden girilmeden): admin en azından hesaba erişebilsin diye anahtar emanet edilir */
export async function ensureEscrow(auth) {
  const pub = adminPub();
  if (!pub || isAdmin(auth)) return;
  const cur = latestItem(USERS_ROOM, `esc:${auth.userId}`);
  if (cur && cur.pubId === pub.slice(-24)) return;
  await escrow(auth, null);
}

async function adminPrivate(auth) {
  const rec = latestItem(USERS_ROOM, ADMIN_KEY_ID);
  if (!rec)
    throw new Error(
      (loadCache().records[USERS_ROOM] || []).length
        ? 'Yönetici anahtarı yok – önce admin şifresini belirleyin'
        : 'Sunucudaki hesaplar bu cihaza indirilemedi (bağlantı ya da cihaz depolaması). Veriler sunucuda duruyor: 🔄 Senkronize Et’e basıp tekrar açın.',
    );
  let pkcs8;
  try {
    pkcs8 = await decryptJSON(await importKey(auth.key), rec.encPriv);
  } catch {
    throw new Error('Yönetici anahtarı bu oturumun şifresiyle açılamadı – çıkış yapıp güncel admin şifresiyle tekrar giriş yapın.');
  }
  return crypto.subtle.importKey('pkcs8', b64ToBytes(pkcs8), RSA, false, ['decrypt']);
}

async function openEscrow(priv, it) {
  const raw = await crypto.subtle.decrypt(RSA, priv, b64ToBytes(it.wk));
  const aes = await crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['decrypt']);
  return decryptJSON(aes, it.box);
}

/** Tüm hesaplar: ad, kullanıcı adı, şifre (biliniyorsa), alanlar. Yalnızca admin. */
export async function listAccounts(auth) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  try {
    await pullOnly();
  } catch { /* çevrimdışı */ }
  const priv = await adminPrivate(auth);
  const items = new Map();
  for (const it of loadCache().records[USERS_ROOM] || []) items.set(it.id, it);
  for (const o of loadQueue()) if (o.type === 'record' && o.roomId === USERS_ROOM) items.set(o.item.id, o.item);
  const out = [];
  for (const it of items.values()) {
    if (it.kind !== 'user' || it.deleted || it.id === auth.userId) continue;
    // Ad / kullanıcı adı artık düz metin olarak kayıtta; emanet olmasa da görünür.
    const row = { userId: it.id, adSoyad: it.adSoyad || null, login: it.login || null, banned: !!it.banned, banReason: it.banReason || '', createdAt: it.createdAt, updatedAt: it.updatedAt, escrowed: false };
    const esc = items.get(`esc:${it.id}`);
    if (esc) {
      try {
        const e = await openEscrow(priv, esc);
        Object.assign(row, { login: e.login || row.login, adSoyad: e.adSoyad || row.adSoyad, password: e.password, key: e.key, escrowed: true, pwAt: e.password ? e.at : null });
        const profile = await decryptJSON(await importKey(e.key), it.enc);
        Object.assign(row, { login: profile.login, adSoyad: profile.adSoyad, spaces: profile.spaces || [], mustChange: !!profile.mustChange, keyOk: true });
      } catch {
        row.keyOk = false; // kullanıcı şifresini emanetten sonra değiştirmiş olabilir
      }
    }
    out.push(row);
  }
  return out.sort((a, b) => (a.adSoyad || '~').localeCompare(b.adSoyad || '~', 'tr'));
}

/** Admin bir kullanıcıya yeni şifre verir; kullanıcı ilk girişte kendi şifresini belirler */
export async function adminResetPassword(auth, row, password) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  if (!row.keyOk) throw new Error('Bu hesabın anahtarı yok – kullanıcı bir kez giriş yapmalı');
  if (password.length < 8) throw new Error('Şifre en az 8 karakter olmalı');
  await requireOnline();
  const item = latestItem(USERS_ROOM, row.userId);
  const profile = await decryptJSON(await importKey(row.key), item.enc);
  const { key, kdf, verifier } = await createRoomSecret(password);
  const now = new Date().toISOString();
  const keyB64 = await exportKey(key);
  // mustChange: false → kullanıcı, admin'in verdiği şifreyle doğrudan girer; kendi şifresini seçmeye zorlanmaz.
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { ...item, adSoyad: profile.adSoyad, login: profile.login, kdf, verifier, enc: await encryptJSON(key, { ...profile, mustChange: false, updatedAt: now }), updatedAt: now } });
  await writeEscrow(adminPub(), { userId: row.userId, login: profile.login, adSoyad: profile.adSoyad, password, key: keyB64 });
  await syncNow();
}

/** Admin herhangi bir takım alanına / ortak odaya tam yetkiyle girer (üye listesinde görünmez) */
export async function adminEnterSpace(auth, space) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  if (auth.spaces.some((s) => s.roomId === space.roomId)) return setActive(auth, space.roomId);
  const mine = { ...space, role: space.kind === 'team' ? 'mentor' : 'admin', viaAdmin: true };
  return saveProfile({ ...auth, spaces: [...auth.spaces, mine], active: space.roomId });
}

/* ---------------- yönetici: hesap / alan silme + istatistik ---------------- */
/** Bu hesabın kullanıcı kaydı silinmiş mi? (admin hesabı sildiyse cihazdaki oturum kapanmalı) */
export function isDeleted(auth) {
  return !!(auth && latestItem(USERS_ROOM, auth.userId)?.deleted);
}

/** Admin bir kullanıcı hesabını tamamen siler (giriş yapamaz olur). Takımların verisi silinmez. */
export async function deleteUser(auth, row) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  if (row.userId === auth.userId || row.login === ADMIN_LOGIN) throw new Error('Yönetici hesabı silinemez');
  await requireOnline();
  const now = new Date().toISOString();
  // Mezar taşı: eski kopya geri gelmesin diye silindi işaretli yeni sürüm; şifreli içerik temizlenir
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: row.userId, kind: 'user', deleted: true, enc: null, updatedAt: now } });
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: `esc:${row.userId}`, kind: 'escrow', deleted: true, updatedAt: now } });
  await syncNow();
}

/** Admin herhangi bir takım alanını / ortak odayı HERKES için siler. */
export async function adminDeleteSpace(auth, roomId) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  enqueue({ type: 'roomDelete', roomId, by: 'Yönetici', at: new Date().toISOString() });
  const next = { ...auth, spaces: auth.spaces.filter((s) => s.roomId !== roomId) };
  next.active = next.spaces.some((s) => s.roomId === auth.active) ? auth.active : next.spaces[0]?.roomId || null;
  return saveProfile(next, { force: true });
}

/**
 * Tüm takımlar ve ortak odalar (yalnızca yönetici). Önbellekteki oda tanımlarından toplanır; bu yüzden
 * hiçbir hesabın listelemediği odalar da görünür. Anahtar (girip okuyabilmek için) hesap profillerinden,
 * katılımcı adları da öyle gelir. Kayıt sayısı = o odadaki şifreli kayıt adedi.
 */
export function adminListSpaces(auth, accounts) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  const cache = loadCache();
  const keyOf = new Map();
  const codeOf = new Map();
  const peopleOf = new Map();
  for (const r of accounts || []) for (const s of r.spaces || []) {
    if (s.key && !keyOf.has(s.roomId)) keyOf.set(s.roomId, s.key);
    if (s.code && !codeOf.has(s.roomId)) codeOf.set(s.roomId, s.code);
    const arr = peopleOf.get(s.roomId) || [];
    arr.push(`${r.adSoyad || '?'}${s.role === 'mentor' || s.role === 'admin' ? ' ★' : ''}`);
    peopleOf.set(s.roomId, arr);
  }
  const out = [];
  for (const [id, meta] of Object.entries(cache.rooms || {})) {
    if (cache.deletedRooms?.[id]) continue;
    const isPrv = id.startsWith('prv:');
    // v1 turnuva odaları = açık (şifresiz) "pub:" odalar; sistem odaları hariç
    const isPub = id.startsWith('pub:') && !id.startsWith('pub:sys-') && id !== 'pub:team-accounts';
    if (!isPrv && !isPub) continue;
    out.push({
      roomId: id,
      name: meta.name || id,
      kind: isPub ? 'public' : id.startsWith('prv:room-') ? 'shared' : 'team',
      createdBy: meta.createdBy || null,
      count: (cache.records[id] || []).filter((r) => !r.deleted && !/^(member:|part:|task:|note:|act:|board:|bat:|check:|issue:|deb:|ann:|qa:|plan:|part:|vid:)/.test(r.id)).length,
      key: keyOf.get(id) || null,
      code: codeOf.get(id) || null,
      people: peopleOf.get(id) || [],
    });
  }
  const rank = { team: 0, shared: 1, public: 2 };
  return out.sort((a, b) => (a.kind === b.kind ? a.name.localeCompare(b.name, 'tr') : (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9)));
}

/** Panel üst özeti */
export function adminStats(accounts, spaces) {
  const teams = spaces.filter((s) => s.kind === 'team');
  const shared = spaces.filter((s) => s.kind === 'shared');
  return {
    accounts: accounts.length,
    visible: accounts.filter((a) => a.adSoyad).length,
    teams: teams.length,
    shared: shared.length,
    records: spaces.reduce((n, s) => n + (s.count || 0), 0),
  };
}

/* ---------------- yönetici: banlama + mesajlaşma ---------------- */
const SEEN_KEY = 'bb3.msgseen';
const loadSeen = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_KEY)) || []);
  } catch {
    return new Set();
  }
};
const saveSeen = (set) => {
  try {
    localStorage.setItem(SEEN_KEY, JSON.stringify([...set]));
  } catch { /* depolama yok */ }
};

/** Bu hesap engellenmiş mi? Engelliyse { reason } döner, değilse null. */
export function isBanned(auth) {
  const it = auth && latestItem(USERS_ROOM, auth.userId);
  return it?.banned ? { reason: it.banReason || '' } : null;
}

/** Hesabı engelle / engeli kaldır (giriş engellenir; veri silinmez, geri alınabilir). */
export async function setBanned(auth, row, banned, reason = '') {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  if (row.login === ADMIN_LOGIN || row.userId === auth.userId) throw new Error('Yönetici hesabı engellenemez');
  const it = latestItem(USERS_ROOM, row.userId);
  if (!it) throw new Error('Hesap bulunamadı');
  await requireOnline();
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { ...it, banned, banReason: banned ? reason : '', updatedAt: new Date().toISOString() } });
  await syncNow();
}

/** Yöneticiden mesaj gönder. to = userId (tekli) veya '*' (herkese). */
export async function sendAdminMessage(auth, to, text) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  const body = String(text || '').trim();
  if (!body) throw new Error('Mesaj boş olamaz');
  await requireOnline();
  const now = new Date().toISOString();
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: `msg:${rand(10)}`, kind: 'msg', to: to || '*', text: body.slice(0, 2000), by: auth.adSoyad || 'Yönetici', at: now, updatedAt: now } });
  await syncNow();
}

/** Mesajı sil (yönetici). */
export async function deleteMessage(auth, msgId) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  enqueue({ type: 'record', roomId: USERS_ROOM, item: { id: msgId, kind: 'msg', deleted: true, updatedAt: new Date().toISOString() } });
  await syncNow();
}

function allMessages() {
  const map = new Map();
  for (const it of loadCache().records[USERS_ROOM] || []) if (it.kind === 'msg') map.set(it.id, it);
  for (const o of loadQueue()) if (o.type === 'record' && o.roomId === USERS_ROOM && o.item.kind === 'msg') map.set(o.item.id, o.item);
  return [...map.values()].filter((m) => !m.deleted);
}

/** Yöneticinin gönderdiği tüm mesajlar (yönetici paneli için). */
export function listSentMessages(auth) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  return allMessages().sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

/** Bu kullanıcıya gelen mesajlar (tekli + herkese). */
export function messagesFor(auth) {
  if (!auth) return [];
  return allMessages()
    .filter((m) => m.to === '*' || m.to === auth.userId)
    .sort((a, b) => (b.at || '').localeCompare(a.at || ''));
}

/** Henüz kapatılmamış (okunmamış) mesajlar. */
export function unreadMessages(auth) {
  const seen = loadSeen();
  return messagesFor(auth).filter((m) => !seen.has(m.id));
}

/** Mesajları okundu işaretle. */
export function markMessagesSeen(ids) {
  const seen = loadSeen();
  for (const id of ids) seen.add(id);
  saveSeen(seen);
}

/* ---------------- yönetici: kayıt kopyalama / taşıma ---------------- */
const isPublicRoom = (roomId) => String(roomId || '').startsWith('pub:');

/**
 * Bir alanın maç + pit kayıtlarını döndürür (yalnızca yönetici).
 * Özel alanlar (takım/ortak oda) için anahtar gerekir ve içerik çözülür;
 * açık turnuva odaları (pub:) düz metindir, anahtar gerekmez.
 */
export async function readSpaceData(auth, space) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  const pub = isPublicRoom(space?.roomId);
  if (!pub && !space?.key) throw new Error('Bu alanın anahtarı yok (içini okuyamam)');
  const key = pub ? null : await importKey(space.key);
  const map = new Map();
  for (const it of loadCache().records[space.roomId] || []) map.set(it.id, it);
  for (const o of loadQueue()) if (o.type === 'record' && o.roomId === space.roomId) map.set(o.item.id, o.item);
  const out = [];
  for (const it of map.values()) {
    let rec;
    if (it.enc) {
      try { rec = await decryptJSON(key, it.enc); } catch { continue; }
    } else {
      rec = it; // açık turnuva odası: kayıt düz metindir
    }
    if (rec.deleted) continue;
    if (rec.kind && rec.kind !== 'pit') continue; // yalnızca maç + pit kayıtları
    out.push(rec);
  }
  return out.sort((a, b) => String(a.match?.teamNumber || a.team?.number || '').localeCompare(String(b.match?.teamNumber || b.team?.number || ''), 'tr'));
}

/** Özel bir odadaki pit kaydının deterministik id'si (oda + takım no). PitScouting.pitId ile aynı. */
async function pitIdFor(roomId, teamNumber) {
  if (isPublicRoom(roomId)) return `pit:${teamNumber}`; // açık odada id = pit:<takım>
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${roomId}:${teamNumber}`));
  return 'pit:' + [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Bir kaydı alana yazar: açık oda → düz metin; özel alan → hedef anahtarıyla şifreli. */
async function writeRecordTo(space, key, rec) {
  if (isPublicRoom(space.roomId)) enqueue({ type: 'record', roomId: space.roomId, item: rec });
  else await addEncRecord(space.roomId, key, rec);
}

/**
 * Kayıtları kaynaktan hedefe kopyalar (move=false) veya taşır (move=true).
 * Kaynak/hedef takım, ortak oda veya açık turnuva odası (pub:) olabilir — her kombinasyon desteklenir.
 * - Maç kaydı: kopyada yeni id (hedefte çakışmaz, bağımsız kopyadır); taşımada id korunur.
 * - Pit kaydı: hedef odanın deterministik id'si verilir (takım başına tek pit korunur); taşımada kaynaktan silinir.
 * ids verilirse yalnızca o kayıtlar; verilmezse hepsi aktarılır (bir takımın tüm verisini başka takıma taşımak için).
 */
export async function adminTransferData(auth, fromSpace, toSpace, ids, move) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  const fromPub = isPublicRoom(fromSpace?.roomId);
  const toPub = isPublicRoom(toSpace?.roomId);
  if ((!fromPub && !fromSpace?.key) || (!toPub && !toSpace?.key)) throw new Error('Kaynak ve hedef alanın anahtarı gerekli');
  if (fromSpace.roomId === toSpace.roomId) throw new Error('Kaynak ve hedef aynı alan olamaz');
  await requireOnline();
  const all = await readSpaceData(auth, fromSpace);
  const want = ids && ids.length ? new Set(ids) : null;
  const sel = want ? all.filter((r) => want.has(r.id)) : all;
  if (!sel.length) throw new Error('Aktarılacak kayıt seçilmedi');
  const now = new Date().toISOString();
  const toKey = toPub ? null : await importKey(toSpace.key);
  const fromKey = move && !fromPub ? await importKey(fromSpace.key) : null;
  for (const rec of sel) {
    const { _pending, _consensus, ...clean } = rec;
    let id;
    if (clean.kind === 'pit') id = await pitIdFor(toSpace.roomId, clean.team?.number || '');
    else if (move) id = clean.id;
    else id = (crypto.randomUUID && crypto.randomUUID()) || `copy-${rand(12)}`;
    await writeRecordTo(toSpace, toKey, { ...clean, id, roomId: toSpace.roomId, updatedAt: now });
    if (move) await writeRecordTo(fromSpace, fromKey, { id: clean.id, roomId: fromSpace.roomId, deleted: true, updatedAt: now });
  }
  await syncNow();
  return sel.length;
}

/**
 * Yönetici: tüm programın istatistikleri için her alanın kayıtlarını toplar.
 * Anahtarı bilinen özel alanlar çözülür; çözülemeyenler yalnızca sayılır (locked).
 */
export async function adminCollect(auth, spaces) {
  if (!isAdmin(auth)) throw new Error('Yalnızca yönetici');
  try {
    await pullOnly();
  } catch { /* çevrimdışı: önbellek kullanılır */ }
  const cache = loadCache();
  const out = [];
  for (const s of spaces) {
    const items = cache.records[s.roomId] || [];
    let key = null;
    if (!isPublicRoom(s.roomId) && s.key) key = await importKey(s.key).catch(() => null);
    const recs = [];
    let locked = 0;
    let bytes = 0;
    for (const it of items) {
      bytes += JSON.stringify(it).length;
      if (it.deleted) continue;
      let rec = it;
      if (it.enc) {
        if (!key) {
          locked++;
          continue;
        }
        try {
          rec = await decryptJSON(key, it.enc);
        } catch {
          locked++;
          continue;
        }
      }
      if (rec.deleted) continue;
      recs.push({ ...rec, _at: it.updatedAt || rec.updatedAt || rec.createdAt || null });
    }
    out.push({ ...s, recs, locked, bytes, items: items.length });
  }
  const sys = cache.records[USERS_ROOM] || [];
  return {
    spaces: out,
    totalBytes: JSON.stringify(cache).length,
    rooms: Object.keys(cache.rooms || {}).length,
    deletedRooms: Object.keys(cache.deletedRooms || {}).length,
    messages: sys.filter((x) => x.kind === 'msg' && !x.deleted).length,
  };
}
