/**
 * Canlı yayından skor okuma – tamamen cihazda (yapay zekâ / sunucu yok).
 * Kullanıcı yayının skor bandında bölgeleri bir kez işaretler (maç adı, kırmızı skor, mavi skor, süre);
 * Tesseract OCR bu küçük bölgeleri birkaç saniyede bir okur.
 */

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

export const FIELDS = [
  { key: 'label', name: 'Maç adı', color: '#facc15', optional: true },
  { key: 'red', name: 'Kırmızı skor', color: '#ef4444' },
  { key: 'blue', name: 'Mavi skor', color: '#3b82f6' },
  { key: 'timer', name: 'Süre', color: '#10b981', optional: true },
];
const WHITELIST = {
  label: 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789- ',
  red: '0123456789',
  blue: '0123456789',
  timer: '0123456789:',
};

/** Videodan (isteğe bağlı kırpılmış) tam kareyi canvas'a çizer */
export function frameCanvas(video, crop, maxW = 1280) {
  const vw = video?.videoWidth;
  const vh = video?.videoHeight;
  if (!vw || !vh) return null;
  const c = crop && crop.w > 20 && crop.h > 20 ? crop : { x: 0, y: 0, w: vw, h: vh };
  const s = Math.min(1, maxW / c.w);
  const cv = document.createElement('canvas');
  cv.width = Math.round(c.w * s);
  cv.height = Math.round(c.h * s);
  cv.getContext('2d', { willReadFrequently: true }).drawImage(video, c.x, c.y, c.w, c.h, 0, 0, cv.width, cv.height);
  return cv;
}

/**
 * Bölgeyi OCR için hazırlar: büyüt, griye çevir, eşikle (koyu zeminde açık yazı ise ters çevir).
 * r: kare boyutuna göre oran {x,y,w,h} (0–1)
 */
export function prepRegion(frame, r) {
  const sx = r.x * frame.width;
  const sy = r.y * frame.height;
  const sw = Math.max(2, r.w * frame.width);
  const sh = Math.max(2, r.h * frame.height);
  const scale = Math.min(6, Math.max(2, 72 / sh));
  const pad = 12;
  const cv = document.createElement('canvas');
  cv.width = Math.round(sw * scale) + pad * 2;
  cv.height = Math.round(sh * scale) + pad * 2;
  const g = cv.getContext('2d', { willReadFrequently: true });
  g.imageSmoothingQuality = 'high';
  g.drawImage(frame, sx, sy, sw, sh, pad, pad, cv.width - pad * 2, cv.height - pad * 2);
  const img = g.getImageData(0, 0, cv.width, cv.height);
  const d = img.data;
  const gray = new Uint8Array(d.length / 4);
  const hist = new Array(256).fill(0);
  for (let i = 0; i < gray.length; i++) {
    const v = (d[i * 4] * 0.299 + d[i * 4 + 1] * 0.587 + d[i * 4 + 2] * 0.114) | 0;
    gray[i] = v;
    hist[v]++;
  }
  // Otsu eşiği
  const total = gray.length;
  let sum = 0;
  for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let th = 128;
  for (let i = 0; i < 256; i++) {
    wB += hist[i];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += i * hist[i];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) ** 2;
    if (between > best) {
      best = between;
      th = i;
    }
  }
  // Çoğunluk (zemin) açık değilse ters çevir → her zaman açık zemin üstünde koyu yazı
  let light = 0;
  for (let i = 0; i < gray.length; i++) if (gray[i] > th) light++;
  const invert = light < total / 2;
  for (let i = 0; i < gray.length; i++) {
    let v = gray[i] > th ? 255 : 0;
    if (invert) v = 255 - v;
    d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v;
    d[i * 4 + 3] = 255;
  }
  // kenar dolgusu beyaz
  g.putImageData(img, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cv.width, pad);
  g.fillRect(0, cv.height - pad, cv.width, pad);
  g.fillRect(0, 0, pad, cv.height);
  g.fillRect(cv.width - pad, 0, pad, cv.height);
  return cv;
}

let workerP = null;
const TESS = '5.1.1';
const CDN = {
  worker: `https://cdn.jsdelivr.net/npm/tesseract.js@${TESS}/dist/worker.min.js`,
  core: `https://cdn.jsdelivr.net/npm/tesseract.js-core@${TESS}`,
  lang: 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/eng@1.0.0/4.0.0_best_int',
};
/** Bir dosyanın gerçekten JavaScript olarak geldiğini sınar (ara katman HTML sayfası döndürürse yakalar) */
async function probe(u, kind = 'js') {
  try {
    const r = await fetch(u, { cache: 'no-store' });
    const ct = r.headers.get('content-type') || '?';
    if (!r.ok) return `HTTP ${r.status}`;
    if (kind === 'js' && !/javascript|ecmascript/i.test(ct)) return `beklenmeyen dosya türü (${ct})`;
    return null;
  } catch (e) {
    return e.message || String(e);
  }
}
const withTimeout = (p, ms, what) =>
  Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what}: ${ms / 1000} sn içinde yüklenmedi`)), ms))]);

/**
 * Tesseract'ı ilk kullanımda yükler. Sırayla dener:
 *  1) uygulamanın kendi sitesi (public/ocr, scripts/copy-ocr.mjs), işçi doğrudan
 *  2) kendi site, blob işçisi (eski yöntem)
 *  3) jsDelivr CDN (salonda site dosyası engelleniyorsa)
 * Hepsi olmazsa her denemenin sebebini birlikte bildirir.
 */
export function ocrWorker(onStatus) {
  if (!workerP)
    workerP = (async () => {
      const { createWorker } = await import('tesseract.js');
      const base = new URL(`${import.meta.env.BASE_URL || '/'}ocr`, location.href).href;
      const site = { workerPath: `${base}/worker.min.js`, corePath: base, langPath: base, gzip: true };
      const tries = [
        ['uygulama sitesi', { ...site, workerBlobURL: false }, `${base}/worker.min.js`],
        ['uygulama sitesi (blob)', { ...site, workerBlobURL: true }, null],
        ['CDN', { workerPath: CDN.worker, corePath: CDN.core, langPath: CDN.lang, gzip: true, workerBlobURL: true }, CDN.worker],
      ];
      const why = [];
      for (const [name, opts, check] of tries) {
        if (check) {
          const bad = await probe(check);
          if (bad) {
            why.push(`${name}: ${bad}`);
            continue;
          }
        }
        onStatus?.(`OCR yükleniyor (${name})…`);
        try {
          const w = await withTimeout(createWorker('eng', 1, { ...opts, errorHandler: (e) => console.warn('OCR', e) }), 60000, name);
          return w;
        } catch (e) {
          why.push(`${name}: ${e?.message || e}`);
        }
      }
      throw new Error(`OCR yüklenemedi – ${why.join(' · ')}. Sayfayı yenileyip tekrar deneyin; sürerse tarayıcı eklentilerini (reklam engelleyici) kapatın ya da başka bir ağ deneyin.`);
    })().catch((e) => {
      workerP = null;
      throw e;
    });
  return workerP;
}

export async function readField(frame, region, key) {
  const w = await ocrWorker();
  await w.setParameters({ tessedit_char_whitelist: WHITELIST[key], tessedit_pageseg_mode: '7' });
  const cv = prepRegion(frame, region);
  let { data } = await w.recognize(cv);
  // Tek haneli skorlar satır modunda bazen boş döner → tek karakter modunda tekrar dene
  if (!(data.text || '').trim() && (key === 'red' || key === 'blue')) {
    await w.setParameters({ tessedit_pageseg_mode: '10' });
    ({ data } = await w.recognize(cv));
  }
  return { text: (data.text || '').trim(), conf: data.confidence ?? 0, image: cv };
}

export const parseScore = (t) => {
  const m = String(t).replace(/\D/g, '');
  if (!m || m.length > 3) return null;
  return Number(m);
};
export const parseTimer = (t) => {
  const m = String(t).replace(/[^\d:]/g, '').match(/^(\d{1,2}):?(\d{2})$/);
  if (!m) return null;
  const s = Number(m[1]) * 60 + Number(m[2]);
  return Number(m[2]) < 60 && s <= 300 ? s : null;
};
/** "Qualification 12" → Q12, "Practice 3" → P3, "Semifinal 1-2" → SF1-2, "Final 2" → F2, "Match 7" → M7 */
export function normLabel(t) {
  const s = String(t || '').toUpperCase().replace(/[^A-Z0-9-]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return null;
  const m = s.match(/(QUALIFICATION|QUALS?|QM|Q|PRACTICE|PRAC|P|SEMI ?FINALS?|SEMIS?|SF|FINALS?|F|PLAYOFFS?|MATCH|M)\s*-?\s*(\d{1,3}(?:\s*-\s*\d{1,2})?)/);
  if (!m) return null;
  const w = m[1];
  const n = m[2].replace(/\s/g, '');
  const p = /^Q/.test(w) ? 'Q' : /^P(RAC|$)|^PRACTICE/.test(w) ? 'P' : /^S/.test(w) ? 'SF' : /^F/.test(w) ? 'F' : /^PLAYOFF/.test(w) ? 'P' : 'M';
  return `${p}${n}`;
}

/** Son okumalarda en az 2 kez görülen değer (gürültüye karşı) */
export function stableOf(list) {
  const last = list.slice(-3).filter((v) => v != null);
  for (const v of last) if (last.filter((x) => x === v).length >= 2) return v;
  return null;
}
