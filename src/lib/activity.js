/**
 * Ekip etkinlik akışı: alanda (takım / ortak oda / turnuva odası) biri bir şey yaptığında
 * herkese bildirim gider. Etkinlik, odanın kendi kayıt listesinde `kind: 'activity'` kaydıdır →
 * aynı senkronizasyon ve aynı şifreleme (özel alanda içerik şifreli) kullanılır, ayrı sunucu gerekmez.
 *
 * Her kişinin sabit bir rengi vardır (kullanıcı kimliğinden türetilir); bildirim kartı o renkte
 * kenarlıkla gösterilir → kimin yaptığı bir bakışta anlaşılır.
 */

/** Karanlık ve açık temada ayırt edilebilen 12 renk */
export const PALETTE = [
  '#e6194b', '#3cb44b', '#4363d8', '#f58231', '#911eb4', '#42d4f4',
  '#f032e6', '#9a6324', '#469990', '#bfef45', '#ffd700', '#808000',
];

function hash(str) {
  let h = 2166136261;
  for (const ch of String(str || '')) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/** Kişiye özgü sabit renk */
export const colorFor = (id) => PALETTE[hash(id) % PALETTE.length];

const matchLabel = (r) => `#${r.match?.teamNumber ?? '?'} Maç ${r.match?.matchNumber ?? '?'}`;

/**
 * Bir yazma işlemini okunur cümleye çevirir. Anlamsız / iç işlemler için null döner.
 * prev = kaydın önceki hâli (yoksa yeni kayıt), next = yazılan hâli.
 */
export function describe(prev, next) {
  if (!next || next.kind === 'activity' || prev?.kind === 'activity') return null;
  if (next.deleted) {
    if (!prev) return null;
    if (!prev.kind) return `${matchLabel(prev)} kaydını sildi`;
    if (prev.kind === 'pit') return `#${prev.team?.number ?? '?'} pit kaydını sildi`;
    if (prev.kind === 'task') return `“${prev.title || 'Görev'}” görevini sildi`;
    if (prev.kind === 'note') return 'bir notu sildi';
    if (prev.kind === 'issue') return `“${prev.title || 'Arıza'}” arıza kaydını sildi`;
    if (prev.kind === 'debrief') return `${prev.matchNo || ''} değerlendirmesini sildi`;
    if (prev.kind === 'board') return `“${prev.title || 'Taktik'}” tahtasını sildi`;
    if (prev.kind === 'battery') return `${prev.name || 'bir'} bataryasını sildi`;
    if (prev.kind === 'check') return `“${prev.title || 'Liste'}” listesini sildi`;
    return null;
  }
  const kind = next.kind || prev?.kind;
  if (!kind) {
    if (next.consensus?.status === 'merged' && !prev) return `${matchLabel(next)} gözlemlerini birleştirdi`;
    return prev ? `${matchLabel(next)} kaydını güncelledi` : `${matchLabel(next)} kaydını ekledi`;
  }
  if (kind === 'pit') return prev ? `#${next.team?.number ?? '?'} pit kaydını güncelledi` : `#${next.team?.number ?? '?'} pit kaydını ekledi`;
  if (kind === 'task') {
    const t = `“${next.title || prev?.title || 'Görev'}”`;
    if (!prev) return `${t} görevini ${next.assigneeName ? `${next.assigneeName} kişisine ` : ''}atadı`;
    if (next.manual === 'done' && prev.manual !== 'done') return `${t} görevini tamamladı`;
    if (prev.manual === 'done' && next.manual !== 'done') return `${t} görevini yeniden açtı`;
    return `${t} görevini güncelledi`;
  }
  if (kind === 'note') return prev ? 'bir notu güncelledi' : 'not ekledi';
  if (kind === 'issue') {
    if (!prev) return `🔧 arıza bildirdi: “${next.title}”`;
    if (prev.status !== next.status) return next.status === 'fixed' ? `“${next.title}” arızasını çözdü ✅` : next.status === 'fixing' ? `“${next.title}” arızasını üstlendi` : `“${next.title}” arızasını yeniden açtı`;
    return null;
  }
  if (kind === 'debrief') return prev ? null : `${next.matchNo} maç değerlendirmesini ekledi`;
  if (kind === 'announce') return prev ? null : `${next.urgent ? '🚨 acil ' : ''}duyuru yaptı: “${String(next.text || '').slice(0, 60)}”`;
  if (kind === 'judgeqa') return prev ? null : 'bir jüri sorusunu cevapladı';
  if (kind === 'plan') return prev ? (next.done && !prev.done ? `“${next.title}” plan maddesini tamamladı` : null) : `📅 plana ekledi: “${next.title}”`;
  if (kind === 'evvideo') return prev ? (next.deleted ? 'bir maç videosu ayarını sildi' : null) : `📹 ${next.eventCode} için maç videosu ekledi`;
  if (kind === 'part') {
    if (!prev) return `📦 ${next.name} parçasını ekledi`;
    if ((next.qty || 0) <= (next.min || 0) && (prev.qty || 0) > (prev.min || 0)) return `⚠ ${next.name} azaldı (${next.qty} kaldı)`;
    return null;
  }
  if (kind === 'board') return `“${next.title || 'Taktik'}” taktik tahtasını ${prev ? 'güncelledi' : 'paylaştı'}`;
  if (kind === 'battery') {
    const ev = { used: 'maçta kullandı', charging: 'şarja taktı', charged: 'doldu olarak işaretledi', retired: 'kullanım dışı bıraktı' }[next.status];
    if (!prev) return `${next.name} bataryasını ekledi`;
    return prev.status !== next.status && ev ? `${next.name} bataryasını ${ev}` : null;
  }
  if (kind === 'check') {
    const d = (next.items || []).filter((i) => i.done).length;
    const pd = (prev?.items || []).filter((i) => i.done).length;
    if (!prev) return `“${next.title}” kontrol listesini ekledi`;
    if (d === (next.items || []).length && d > pd) return `“${next.title}” listesini tamamladı ✅`;
    return null;
  }
  if (kind === 'member') {
    if (next.removed && !prev?.removed) return `${next.adSoyad || 'bir üyeyi'} takımdan çıkardı`;
    if (prev && next.role !== prev.role) return `${next.adSoyad || 'bir üyenin'} rolünü ${next.role === 'mentor' ? 'mentör' : 'üye'} yaptı`;
    return null;
  }
  return null;
}

/**
 * Kısa sürede yapılan işlemleri tek bildirimde toplar (ör. birleştirme = 1 ekleme + 2 silme,
 * içe aktarma = onlarca ekleme). `write(activityRecord)` toplanan bildirimi odaya yazar.
 */
export function createCoalescer(write, delay = 1200) {
  let buf = [];
  let timer = null;
  const flush = () => {
    timer = null;
    if (!buf.length) return;
    const items = buf;
    buf = [];
    write(items);
  };
  return {
    add(text) {
      if (!text) return;
      buf.push(text);
      clearTimeout(timer);
      timer = setTimeout(flush, delay);
    },
    flush,
  };
}

/** Etkinlik kaydı oluşturur (odanın kayıt listesine yazılacak biçimde) */
export function activityRecord({ roomId, userId, by, items }) {
  const now = new Date().toISOString();
  const shown = items.slice(0, 5);
  return {
    id: `act:${(crypto.randomUUID && crypto.randomUUID()) || Math.random().toString(36).slice(2)}`,
    kind: 'activity',
    roomId,
    userId,
    by,
    items: shown,
    more: Math.max(0, items.length - shown.length),
    at: now,
    createdAt: now,
    updatedAt: now,
  };
}

/** Bildirim başlığındaki tek satırlık özet */
export const summaryOf = (a) =>
  a.items?.length > 1 ? `${a.items.length + (a.more || 0)} işlem yaptı` : a.items?.[0] || 'bir işlem yaptı';

/** Cihazda: bu alanda en son hangi zamana kadar bildirim gösterildi / okundu */
const KEY = (roomId, what) => `bb3.act.${what}.${roomId}`;
export function readMark(roomId, what) {
  try {
    return localStorage.getItem(KEY(roomId, what));
  } catch {
    return null;
  }
}
export function writeMark(roomId, what, iso) {
  try {
    localStorage.setItem(KEY(roomId, what), iso);
  } catch { /* depolama kapalı */ }
}

/** Akışta gösterilecek pencere: son 14 gün */
export const RECENT_MS = 14 * 24 * 3600 * 1000;
