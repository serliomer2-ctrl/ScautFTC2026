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
    return { kind: 'youtube', id, embed: `https://www.youtube.com/embed/${id}?autoplay=1&mute=1&playsinline=1&rel=0`, watch: `https://www.youtube.com/watch?v=${id}` };
  }
  if (host.endsWith('twitch.tv')) {
    const ch = u.pathname.split('/').filter(Boolean)[0];
    if (!ch || !/^\w{2,30}$/.test(ch)) return null;
    return { kind: 'twitch', id: ch, embed: `https://player.twitch.tv/?channel=${ch}&parent=${location.hostname}&muted=true`, watch: `https://www.twitch.tv/${ch}` };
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
  // Renkli zeminde (kırmızı/mavi skor kutusu) beyaz yazıyı ayırmak için kanalların en küçüğü daha iyi:
  // beyaz yazı yüksek, doygun renk zemini düşük kalır. Renksiz bölgede normal parlaklık kullanılır.
  let sat = 0;
  for (let i = 0; i < gray.length; i += 7) {
    const r = d[i * 4], g2 = d[i * 4 + 1], b = d[i * 4 + 2];
    const mx = Math.max(r, g2, b);
    if (mx > 60 && (mx - Math.min(r, g2, b)) / mx > 0.45) sat++;
  }
  const colorful = sat / Math.ceil(gray.length / 7) > 0.3;
  for (let i = 0; i < gray.length; i++) {
    const r = d[i * 4], g2 = d[i * 4 + 1], b = d[i * 4 + 2];
    const v = colorful ? Math.min(r, g2, b) : (r * 0.299 + g2 * 0.587 + b * 0.114) | 0;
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

/**
 * Skor ve süre için: bölgedeki en büyük karakterleri (rakamları) bulup yalnızca onları kırpar.
 * Kutudaki küçük "Red/Blue" yazısı, ince çizgiler ve kenar parçaları böylece okumaya karışmaz.
 * cv: prepRegion çıktısı (beyaz zemin, siyah yazı). Bulamazsa cv'yi aynen döndürür.
 */
export function focusGlyphs(cv) {
  const W = cv.width;
  const H = cv.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  const d = g.getImageData(0, 0, W, H).data;
  const ink = new Uint8Array(W * H);
  for (let i = 0; i < W * H; i++) ink[i] = d[i * 4] < 128 ? 1 : 0;
  // Rakamın üstünden geçen ince yatay çizgi (ör. YouTube ilerleme çubuğu) rakamı ikiye böler:
  // sütun sütun, üstünde ve altında yakında mürekkep olan kısa boşlukları doldur (dikey kapama)
  const k = Math.max(3, Math.round(H * 0.06));
  for (let x = 0; x < W; x++) {
    let last = -1;
    for (let y = 0; y < H; y++) {
      if (!ink[y * W + x]) continue;
      if (last >= 0 && y - last > 1 && y - last <= k) for (let f = last + 1; f < y; f++) ink[f * W + x] = 2;
      last = y;
    }
  }
  const seen = new Int32Array(W * H).fill(-1);
  const comps = [];
  const stack = [];
  for (let start = 0; start < W * H; start++) {
    if (!ink[start] || seen[start] >= 0) continue;
    const id = comps.length;
    let x0 = W, y0 = H, x1 = 0, y1 = 0, n = 0;
    stack.push(start);
    seen[start] = id;
    while (stack.length) {
      const p = stack.pop();
      const x = p % W;
      const y = (p - x) / W;
      n++;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const q of [p - 1, p + 1, p - W, p + W]) {
        if (q < 0 || q >= W * H || seen[q] >= 0 || !ink[q]) continue;
        if ((q === p - 1 && x === 0) || (q === p + 1 && x === W - 1)) continue;
        seen[q] = id;
        stack.push(q);
      }
    }
    comps.push({ x0, y0, x1, y1, n, w: x1 - x0 + 1, h: y1 - y0 + 1 });
  }
  // rakam adayı: çok ince/uzun (çizgi) ya da kenara yapışık dev parça olmayanlar
  const cand = comps.filter((c) => c.n > 12 && c.h > 6 && c.w / c.h < 2.5 && !(c.w > W * 0.8) && !(c.h > H * 0.92));
  if (!cand.length) return cv;
  const maxH = Math.max(...cand.map((c) => c.h));
  const big = cand.filter((c) => c.h >= maxH * 0.6);
  // en büyük karakterle aynı satırda olanlar
  const ref = big.reduce((a, b) => (b.h > a.h ? b : a));
  const row = cand.filter((c) => c.y1 >= ref.y0 - ref.h * 0.2 && c.y0 <= ref.y1 + ref.h * 0.2 && (c.h >= maxH * 0.6 || c.h >= maxH * 0.15));
  const x0 = Math.min(...row.map((c) => c.x0));
  const y0 = Math.min(...row.map((c) => c.y0));
  const x1 = Math.max(...row.map((c) => c.x1));
  const y1 = Math.max(...row.map((c) => c.y1));
  const pad = Math.max(10, Math.round(maxH * 0.25));
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1 + pad * 2;
  out.height = y1 - y0 + 1 + pad * 2;
  const o = out.getContext('2d', { willReadFrequently: true });
  o.fillStyle = '#fff';
  o.fillRect(0, 0, out.width, out.height);
  // yalnızca seçilen parçaların mürekkebini çiz (araya giren başka parçalar karışmasın)
  const keep = new Set(row.map((c) => comps.indexOf(c)));
  const img = o.getImageData(0, 0, out.width, out.height);
  for (let y = y0; y <= y1; y++)
    for (let x = x0; x <= x1; x++) {
      const p = y * W + x;
      if (ink[p] && keep.has(seen[p])) {
        const q = ((y - y0 + pad) * out.width + (x - x0 + pad)) * 4;
        img.data[q] = img.data[q + 1] = img.data[q + 2] = 0;
      }
    }
  o.putImageData(img, 0, 0);
  return out;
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
  const full = prepRegion(frame, region);
  const focused = key === 'label' ? full : focusGlyphs(full);
  const run = async (img, psm) => {
    await w.setParameters({ tessedit_char_whitelist: WHITELIST[key], tessedit_pageseg_mode: psm });
    const { data } = await w.recognize(img);
    return { text: (data.text || '').trim(), conf: data.confidence ?? 0, image: img };
  };
  const ok = (r) => (key === 'red' || key === 'blue' ? parseScore(r.text) != null : key === 'timer' ? parseTimer(r.text) != null : !!r.text);
  // 1) yalnızca en büyük karakterler, tek satır  2) tek kelime  3) tek karakter (tek haneli skor)  4) bütün bölge
  const tries = key === 'label' ? [[full, '7']] : [[focused, '7'], [focused, '8'], ...(key === 'red' || key === 'blue' ? [[focused, '10']] : []), [full, '7']];
  let best = null;
  for (const [img, psm] of tries) {
    const r = await run(img, psm);
    if (ok(r)) return r;
    if (!best) best = r;
  }
  return best;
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
