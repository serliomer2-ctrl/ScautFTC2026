import { PROXY_URL } from '../config.js';
import { emptyRecord, migrate } from '../schema.js';

/** YouTube / Twitch linkini gömülebilir oynatıcı adresine çevirir */
export function parseStreamLink(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  let u;
  try {
    u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  const host = u.hostname.replace(/^www\.|^m\./, '');
  if (host === 'youtu.be' || host.endsWith('youtube.com')) {
    const id =
      host === 'youtu.be'
        ? u.pathname.slice(1)
        : u.searchParams.get('v') || (u.pathname.match(/^\/(live|embed|shorts)\/([\w-]{6,})/) || [])[2];
    if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
    return { kind: 'youtube', id, embed: `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0` };
  }
  if (host.endsWith('twitch.tv')) {
    const ch = u.pathname.split('/').filter(Boolean)[0];
    if (!ch || !/^\w{2,30}$/.test(ch)) return null;
    return { kind: 'twitch', id: ch, embed: `https://player.twitch.tv/?channel=${ch}&parent=${location.hostname}&muted=true` };
  }
  return null;
}

export const AI_MODELS = [
  { key: 'opus', label: 'Claude Opus 5.5 (en doğru)', price: [4, 20] },
  { key: 'haiku', label: 'Claude Haiku 5.5 (çok ucuz, daha az doğru)', price: [0.1, 0.5] },
];
export const costOf = (model, usage) => {
  const p = (AI_MODELS.find((m) => m.key === model) || AI_MODELS[0]).price;
  return ((usage?.input || 0) * p[0] + (usage?.output || 0) * p[1]) / 1e6;
};

export async function aiCall(task, model, images, context) {
  let res;
  try {
    res = await fetch(`${PROXY_URL}/ai`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task, model, images, context }),
    });
  } catch {
    throw new Error(navigator.onLine ? 'Sunucuya ulaşılamadı' : 'Çevrimdışı');
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok) {
    const e = new Error(j.error || `Sunucu hatası (${res.status})`);
    e.usage = j.usage;
    e.status = res.status;
    throw e;
  }
  return j;
}

/** Video karesini (isteğe bağlı kırpma ile) JPEG base64'e çevirir */
export function grabFrame(video, crop, width = 640, quality = 0.6) {
  const vw = video.videoWidth;
  const vh = video.videoHeight;
  if (!vw || !vh) return null;
  const c = crop && crop.w > 20 && crop.h > 20 ? crop : { x: 0, y: 0, w: vw, h: vh };
  const scale = Math.min(1, width / c.w);
  const cv = document.createElement('canvas');
  cv.width = Math.round(c.w * scale);
  cv.height = Math.round(c.h * scale);
  cv.getContext('2d').drawImage(video, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
  return cv.toDataURL('image/jpeg', quality).split(',')[1];
}

/** Değişim ölçümü için 32x18 gri küçük resim */
export function thumb(video, crop) {
  if (!video.videoWidth) return null;
  const c = crop && crop.w > 20 ? crop : { x: 0, y: 0, w: video.videoWidth, h: video.videoHeight };
  const cv = document.createElement('canvas');
  cv.width = 32;
  cv.height = 18;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.drawImage(video, c.x, c.y, c.w, c.h, 0, 0, 32, 18);
  const d = g.getImageData(0, 0, 32, 18).data;
  const out = new Uint8Array(32 * 18);
  for (let i = 0; i < out.length; i++) out[i] = (d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]) / 3;
  return out;
}
export const thumbDiff = (a, b) => {
  if (!a || !b) return 255;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s / a.length;
};

/** Diziden en fazla n öğeyi eşit aralıklarla seçer */
export const pickEven = (arr, n) => (arr.length <= n ? arr : Array.from({ length: n }, (_, i) => arr[Math.round((i * (arr.length - 1)) / (n - 1))]));

const orNull = (v, bad) => (v === bad ? null : v);

/** Yapay zekâ robot tahminlerini (kind:'ai') kayıt taslaklarına çevirir */
export function aiToRecords(result, { label, red, blue, redScore, blueScore, model, roomId }) {
  const now = new Date().toISOString();
  return (result.robots || [])
    .filter((r) => /^\d{1,6}$/.test(String(r.team)))
    .map((r) => {
      const team = String(r.team);
      const alliance = red.includes(team) ? 'red' : blue.includes(team) ? 'blue' : null;
      const base = migrate(emptyRecord());
      const autoOn = r.moved_in_auto ?? (r.auto_scored > 0 ? true : null);
      return {
        ...base,
        id: `ai-${label}-${team}-${String(roomId).slice(-16)}`.replace(/[^\w:-]/g, '_').slice(0, 64),
        kind: 'ai',
        roomId,
        scouter: 'Yapay zekâ (yayın)',
        createdAt: now,
        updatedAt: now,
        tags: r.defense ? ['Savunma'] : [],
        match: { ...base.match, teamNumber: team, matchNumber: label, alliance, notes: `🤖 ${r.notes_tr || ''}`.trim() },
        auto: {
          ...base.auto,
          hasAuto: autoOn,
          tipCount: autoOn ? Math.max(0, r.auto_scored | 0) : 0,
          success: orNull(r.auto_result, 'none'),
          startPosition: orNull(r.start_position, 'unknown'),
        },
        teleop: { ...base.teleop, tipCount: Math.max(0, r.teleop_scored | 0) },
        endgame: {
          flowerPlanned: ['done', 'failed'].includes(r.endgame_flower) ? true : r.endgame_flower === 'not_attempted' ? false : null,
          flowerResult: orNull(r.endgame_flower, 'unknown'),
        },
        ai: { status: 'pending', model, confidence: r.confidence, label, red, blue, redScore, blueScore, summary: result.summary_tr || '', at: now },
      };
    });
}

/** Onaylanan yapay zekâ tahmininden normal scouting kaydı */
export function approvedCopy(ai) {
  const { kind, ai: meta, ...rest } = ai;
  const now = new Date().toISOString();
  return {
    ...rest,
    id: crypto.randomUUID ? crypto.randomUUID() : `r${Date.now()}${Math.random()}`,
    tags: [...new Set([...(rest.tags || []), '🤖 Yapay zekâ'])],
    scouterId: null,
    scouterRole: null,
    aiSource: { model: meta?.model, confidence: meta?.confidence },
    createdAt: now,
    updatedAt: now,
  };
}
