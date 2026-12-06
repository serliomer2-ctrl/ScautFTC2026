/**
 * Senkronizasyon katmanı
 * ----------------------
 * - cache : depodaki scouting_data.json'un en son çekilen hali (offline okuma için)
 * - queue : henüz depoya yazılamamış işlemler (offline kuyruk). Her işlem:
 *     { opId, type: 'room',   room }
 *     { opId, type: 'record', roomId, item }   item = düz kayıt ya da {id, updatedAt, enc}
 * syncNow(): dosyayı + sha'yı taze çeker → kuyruğu birleştirir → sha ile yazar.
 * Arada başkası yazdıysa GitHub 409 döner → tekrar çek, birleştir, yaz (en fazla 6 deneme).
 * Birleştirme id bazlıdır ve updatedAt'i yeni olan kazanır; böylece kimse kimsenin kaydını ezmez
 * ve aynı işlem iki kez gönderilse de sonuç değişmez (idempotent).
 */
import { BUILT_IN_TOKEN, DEFAULT_REPO, PROXY_URL } from '../config.js';
import { getFile, GitHubError, putFile } from './github.js';

const K = {
  cache: 'bb2.cache',
  queue: 'bb2.queue',
  repo: 'bb2.repo',
  token: 'bb2.token',
  session: 'bb2.session',
  lastSync: 'bb2.lastSync',
};

const IS_ADMIN = new URLSearchParams(location.search).has('admin');

const read = (k, fb) => {
  try {
    const v = localStorage.getItem(k);
    return v ? JSON.parse(v) : fb;
  } catch {
    return fb;
  }
};
const write = (k, v) => {
  try {
    if (v == null) localStorage.removeItem(k);
    else localStorage.setItem(k, JSON.stringify(v));
    return true;
  } catch {
    return false;
  }
};

export const emptyDB = () => ({ schemaVersion: 2, app: 'ftc-biobuzz-2026', updatedAt: null, rooms: {}, records: {} });
const normalize = (d) => ({ ...emptyDB(), ...(d || {}), rooms: { ...(d?.rooms || {}) }, records: { ...(d?.records || {}) }, deletedRooms: { ...(d?.deletedRooms || {}) } });

export const loadCache = () => normalize(read(K.cache, null));
export const loadQueue = () => read(K.queue, []);
export const loadRepo = () => ({ ...DEFAULT_REPO, ...read(K.repo, {}) });
export const saveRepo = (r) => write(K.repo, r);
export const loadToken = () => (IS_ADMIN && read(K.token, '')) || BUILT_IN_TOKEN || read(K.token, '');
export const saveToken = (t) => write(K.token, t || null);
export const loadSession = () => read(K.session, null);
export const saveSession = (s) => write(K.session, s);
export const loadLastSync = () => read(K.lastSync, null);

const listeners = new Set();
/** Kuyruk / cache değişince UI'ı haberdar et */
export const subscribe = (fn) => (listeners.add(fn), () => listeners.delete(fn));
const emit = () => listeners.forEach((fn) => fn());

export function enqueue(op) {
  const q = loadQueue();
  q.push({ opId: crypto.randomUUID(), queuedAt: new Date().toISOString(), ...op });
  if (!write(K.queue, q)) throw new Error('Cihaz depolaması dolu');
  emit();
}

/** Kuyruktaki işlemleri bir veritabanı kopyasına uygular (saf fonksiyon). */
/** Sistem odaları hiçbir koşulda silinemez */
const PROTECTED_ROOMS = new Set(['pub:sys-users', 'pub:team-accounts']);

export function applyOps(db, ops) {
  const next = normalize(structuredClone(db));
  // Dosyaya ELLE eklenen "silindi" işaretlerini de uygula: işaretli odanın tanımı ve kayıtları bir sonraki yazımda kalkar
  for (const id of Object.keys(next.deletedRooms)) {
    if (PROTECTED_ROOMS.has(id)) continue;
    delete next.rooms[id];
    delete next.records[id];
  }
  for (const op of ops) {
    if (op.type === 'roomDelete') {
      // Odayı ve tüm kayıtlarını kaldır; id "silinmişler" listesine girer ki kuyrukta kalmış eski kayıtlar odayı geri getirmesin
      if (PROTECTED_ROOMS.has(op.roomId)) continue;
      delete next.rooms[op.roomId];
      delete next.records[op.roomId];
      next.deletedRooms[op.roomId] = { at: op.at || new Date().toISOString(), by: op.by || null };
      continue;
    }
    if (op.type === 'room') {
      delete next.deletedRooms[op.room.id]; // aynı adla bilinçli olarak yeniden açılan oda

      // İlk oluşturan kazanır: var olan oda (özellikle özel odanın anahtarı) asla ezilmez
      if (!next.rooms[op.room.id]) next.rooms[op.room.id] = op.room;
      next.records[op.room.id] ||= [];
    } else if (op.type === 'record') {
      if (next.deletedRooms[op.roomId]) continue; // silinmiş odaya gecikmiş kayıt yazılmaz
      const arr = (next.records[op.roomId] ||= []);
      const i = arr.findIndex((r) => r.id === op.item.id);
      if (i < 0) arr.push(op.item);
      else if ((op.item.updatedAt || '') > (arr[i].updatedAt || '')) arr[i] = op.item;
    }
  }
  return next;
}

/* ---------- Worker (ara sunucu) modu ---------- */
/** Öncelik: ?admin modunda cihaza girilen anahtar > gömülü anahtar (doğrudan GitHub) > Worker */
const useProxy = () => !!PROXY_URL && !BUILT_IN_TOKEN && !(IS_ADMIN && read(K.token, ''));

// Cihazlarda eski sürümden kalmış elle girilmiş anahtarları temizle (güvenlik + yanlış mod)
if ((PROXY_URL || BUILT_IN_TOKEN) && !IS_ADMIN) write(K.token, null);

async function proxyCall(path, body) {
  let res;
  try {
    res = await fetch(PROXY_URL + path, body
      ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : { cache: 'no-store' });
  } catch {
    if (!navigator.onLine) throw new Error('Çevrimdışı – kayıtlar cihazda bekliyor');
    // Teşhis: sunucu var ama tarayıcı cevabı engelliyor mu (CORS), yoksa hiç ulaşılamıyor mu?
    const reachable = await fetch(PROXY_URL + '/health', { mode: 'no-cors', cache: 'no-store' }).then(() => true, () => false);
    throw new Error(
      reachable
        ? 'Sunucu isteği tamamlayamadı (geçici yoğunluk/limit olabilir) – birazdan tekrar deneyin. Sürerse Cloudflare\'deki Worker güncel değil ya da ALLOWED_ORIGIN hatalı olabilir. Kayıtlar cihazda bekliyor.'
        : 'Sunucuya ulaşılamadı (Worker adresi yanlış ya da ağ engelliyor) – kayıtlar cihazda bekliyor',
    );
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(j.error || `Sunucu hatası (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return j;
}

const stripOp = ({ type, room, roomId, item, by }) => ({ type, room, roomId, item, ...(by ? { by } : {}) });
const isRejected = (e) => e?.status >= 400 && e?.status < 500; // sunucu bu işlemi kabul etmiyor (ağ/5xx değil)

async function proxySync() {
  const queue = loadQueue();
  const ops = queue.filter((o) => !o.held);
  const heldBefore = queue.filter((o) => o.held);
  let db = null;
  let pushed = 0;
  const drop = (ids) => write(K.queue, loadQueue().filter((o) => !ids.has(o.opId)));
  const hold = (op, reason) =>
    write(K.queue, loadQueue().map((o) => (o.opId === op.opId ? { ...o, held: { reason: String(reason || '').slice(0, 200), at: new Date().toISOString() } } : o)));
  // Tek işlem gönder: sunucu reddederse işlem SİLİNMEZ, kenarda bekletilir; diğerleri yoluna devam eder
  const sendOne = async (op) => {
    try {
      db = normalize((await proxyCall('/sync', { ops: [stripOp(op)] })).data);
      drop(new Set([op.opId]));
      pushed++;
      return true;
    } catch (e) {
      if (isRejected(e)) return hold(op, e.message), false;
      throw e;
    }
  };
  // Worker birleştirme + sha/409 tekrarını sunucuda yapar; 100'lük paketler halinde gönder
  for (let i = 0; i < ops.length; i += 100) {
    const chunk = ops.slice(i, i + 100);
    try {
      db = normalize((await proxyCall('/sync', { ops: chunk.map(stripOp) })).data);
      drop(new Set(chunk.map((o) => o.opId)));
      pushed += chunk.length;
    } catch (e) {
      if (!isRejected(e)) throw e; // ağ / sunucu hatası: hepsi kuyrukta kalır, sonra tekrar denenir
      for (const op of chunk) await sendOne(op); // paketteki tek bir sorunlu işlem diğerlerini kilitlemesin
    }
  }
  // Önceden bekletilenleri tekrar dene (sunucu güncellenmiş olabilir); başarısızlık senkronizasyonu bozmaz
  for (const op of heldBefore) await sendOne(op).catch(() => false);
  if (!db) db = normalize((await proxyCall('/data')).data);
  write(K.cache, db);
  write(K.lastSync, new Date().toISOString());
  emit();
  const held = loadQueue().filter((o) => o.held);
  return { pushed, held: held.length, heldReason: held[0]?.held?.reason || '' };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = null;
let again = false;

/**
 * Çek + (anahtar varsa) kuyruğu gönder. Aynı anda tek senkronizasyon çalışır.
 * @returns {Promise<{pushed:number, needsToken?:boolean}>}
 */
export function syncNow() {
  if (running) {
    // Senkronizasyon sürerken yeni kayıt geldiyse, bitince bir tur daha at (45 sn beklemesin)
    again = true;
    return running;
  }
  running = (async () => {
    let res;
    do {
      again = false;
      res = await doSync();
    } while (again);
    return res;
  })().finally(() => (running = null));
  return running;
}

async function doSync() {
  if (useProxy()) return proxySync();
  const cfg = { ...loadRepo(), token: loadToken() };
  for (let attempt = 1; attempt <= 6; attempt++) {
    const ops = loadQueue();
    const { data, sha } = await getFile(cfg);
    const remote = normalize(data);

    if (!ops.length || !cfg.token) {
      write(K.cache, remote);
      write(K.lastSync, new Date().toISOString());
      emit();
      return { pushed: 0, needsToken: ops.length > 0 && !cfg.token };
    }

    const next = applyOps(remote, ops);
    next.updatedAt = new Date().toISOString();
    const nRec = ops.filter((o) => o.type === 'record').length;
    try {
      await putFile(cfg, next, sha, `scout: ${nRec} kayıt (${[...new Set(ops.map((o) => o.item?.scouter || o.by).filter(Boolean))].join(', ') || 'gözlemci'})`);
      // Yalnızca gönderilen işlemleri sil; senkronizasyon sırasında eklenenler kuyrukta kalır
      const sent = new Set(ops.map((o) => o.opId));
      write(K.queue, loadQueue().filter((o) => !sent.has(o.opId)));
      write(K.cache, next);
      write(K.lastSync, new Date().toISOString());
      emit();
      return { pushed: ops.length };
    } catch (e) {
      if (e instanceof GitHubError && e.status === 409) {
        await sleep(250 * attempt + Math.random() * 400); // rastgele bekleme: aynı anda yazanlar sıraya girsin
        continue;
      }
      throw e;
    }
  }
  throw new Error('Çok fazla eşzamanlı yazma – birazdan otomatik tekrar denenecek');
}

/** Sadece okuma (kuyruğu göndermeden) – giriş ekranında oda listesini almak için */
export async function pullOnly() {
  if (useProxy()) {
    const db = normalize((await proxyCall('/data')).data);
    write(K.cache, db);
    emit();
    return db;
  }
  const cfg = { ...loadRepo(), token: loadToken() };
  const { data } = await getFile(cfg);
  const db = normalize(data);
  write(K.cache, db);
  emit();
  return db;
}

/** Bağlantı testi: okuma + yazma yetkisi */
export async function testConnection(repo, token) {
  const cfg = { ...repo, token };
  const { data, sha } = await getFile(cfg);
  if (!token) return { read: true, write: false, exists: !!data };
  const res = await fetch(`https://api.github.com/repos/${repo.owner}/${repo.repo}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' },
  });
  const j = res.ok ? await res.json() : {};
  return { read: true, write: !!j.permissions?.push, exists: !!data, sha };
}
