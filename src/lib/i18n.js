/**
 * Çoklu dil: Türkçe arayüz yazıları ekranda seçilen dile çevrilir (src/lib/domCustom.js ile, DOM düzeyinde).
 * Çeviri dosyaları uygulamayla birlikte gelir (public/i18n), internet yalnızca bir dilin ilk seçiminde gerekir;
 * sonra cihazda saklanır. Kullanıcı verisi (notlar, takım adları…) hiçbir yere gönderilmez.
 */
const KEY = 'bb2.i18n';
const base = () => new URL(`${import.meta.env.BASE_URL || '/'}i18n/`, location.href).href;
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function getJson(u) {
  const r = await fetch(u, { cache: 'no-cache' });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Yazı listesinin parmak izi (scripts/i18n-translate.mjs ile aynı) */
export const hashList = (arr) => {
  let h = 2166136261;
  for (const ch of arr.join('\u0001')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
};
/** Dil dosyası bu yazı listesine göre mi yazılmış? Değilse çeviriler kayar → kullanılmaz */
const fits = (src, data) => !!data && data.e?.length === src.exact.length && data.t?.length === src.tpl.length && (!data.h || data.h === (src._h ||= hashList([...src.exact, ...src.tpl])));

/** Ham çeviri verisinden hızlı arama yapısı kurar */
export function buildDict(src, data0, fb0) {
  const data = fits(src, data0) ? data0 : { e: [], t: [] };
  const fb = fits(src, fb0) ? fb0 : null;
  // fb: yedek dil (İngilizce) – bu dilde henüz çevrilmemiş yazılar Türkçe yerine İngilizce görünür
  const pick = (k, i) => data[k][i] || fb?.[k]?.[i] || null;
  const exact = new Map();
  src.exact.forEach((s, i) => {
    const v = pick('e', i);
    if (v && v !== s) exact.set(s, v);
  });
  const pats = [];
  src.tpl.forEach((s, i) => {
    const t = pick('t', i);
    if (!t) return;
    const parts = s.split(/⟦\d+⟧/);
    const lit = parts.reduce((a, b) => (b.length > a.length ? b : a), '');
    if (lit.trim().length < 2) return;
    const re = new RegExp(`^${parts.map(esc).join('([\\s\\S]+?)')}$`);
    pats.push({ lit, re, dst: t, n: parts.length - 1 });
  });
  pats.sort((a, b) => b.lit.length - a.lit.length);
  return { exact, pats };
}

/** Tek bir yazıyı çevirir (tam eşleşme, sonra şablon). Bulunamazsa null. */
export function translate(dict, key) {
  if (!dict || !key) return null;
  const e = dict.exact.get(key);
  if (e) return e;
  for (const p of dict.pats) {
    if (!key.includes(p.lit)) continue;
    const m = key.match(p.re);
    if (!m) continue;
    return p.dst.replace(/⟦(\d+)⟧/g, (_, n) => {
      const v = m[Number(n) + 1] ?? '';
      return dict.exact.get(v.trim()) || v;
    });
  }
  return null;
}

/** Dili yükler (önce cihazdaki kopya, yoksa/eskiyse sunucudan). Türkçe → null */
export async function loadLang(code) {
  if (!code || code === 'tr') return null;
  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch { /* yok */ }
  try {
    const [src, data, fb] = await Promise.all([
      getJson(`${base()}_src.json`),
      getJson(`${base()}${code}.json`),
      code === 'en' ? null : getJson(`${base()}en.json`).catch(() => null),
    ]);
    try {
      localStorage.setItem(KEY, JSON.stringify({ code, src, data, fb }));
    } catch {
      try {
        localStorage.setItem(KEY, JSON.stringify({ code, src, data }));
      } catch { /* yer yok: yalnızca bu oturumda */ }
    }
    return buildDict(src, data, fb);
  } catch (e) {
    if (cached?.code === code) return buildDict(cached.src, cached.data, cached.fb);
    throw e;
  }
}

/** Uygulama içi alert/confirm/prompt mesajlarını da çevirir */
let native = null;
export function patchDialogs(getDict) {
  if (native || typeof window === 'undefined') return;
  native = { alert: window.alert, confirm: window.confirm, prompt: window.prompt };
  const tx = (m) => {
    const s = String(m ?? '');
    const d = getDict();
    if (!d) return s;
    return translate(d, s.trim()) || s;
  };
  window.alert = (m) => native.alert.call(window, tx(m));
  window.confirm = (m) => native.confirm.call(window, tx(m));
  window.prompt = (m, def) => native.prompt.call(window, tx(m), def);
}
