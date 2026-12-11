/**
 * Genel arayüz özelleştirme (her ekran, her yazı): bileşenlere tek tek dokunmadan çalışır.
 *  - texts:  { 'orijinal yazı': 'yeni yazı' }  → ekrandaki tüm eşleşen yazılar (ve input placeholder'ları)
 *  - hides:  [imza]                           → bu imzaya sahip düğme/kart/bölüm gizlenir
 *  - styles: { imza: {color, bg, size} }      → öğenin yazı rengi, arka planı ve büyüklüğü
 * İmza = öğe türü + (aria-label ya da öğedeki ilk orijinal yazı). Kullanıcı değiştirince de imza aynı kalır.
 * React yazıyı güncellerse MutationObserver yeni orijinali alır ve değişikliği yeniden uygular.
 */
import { translate } from './i18n.js';

const ORIG = new WeakMap();
let DICT = null; // seçili dilin çevirisi (i18n.buildDict); null = Türkçe
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
/** Kullanıcının kendi yazısı > dil çevirisi > orijinal */
function lookup(texts, key) {
  if (!key) return null;
  if (has(texts, key)) return texts[key];
  return DICT ? translate(DICT, key) : null;
}
const SET = new WeakMap();

export const PICK_SEL = 'button,a,label,.card,section,details,summary,li,h1,h2,h3,h4,p,header,nav,table,tr,img,[role=dialog]';
const NOEDIT = '[data-noedit]';

function origText(n) {
  const cur = n.nodeValue;
  const last = SET.get(n);
  if (last === undefined || cur !== last) ORIG.set(n, cur);
  return ORIG.get(n) ?? cur;
}
const norm = (t) => String(t || '').replace(/\s+/g, ' ').trim();

/** Öğedeki ilk anlamlı (orijinal) yazı */
export function firstText(el) {
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) {
    if (n.parentElement?.closest('script,style,textarea')) continue;
    const t = norm(origText(n));
    if (t) return t.slice(0, 60);
  }
  return el.tagName === 'IMG' ? el.getAttribute('alt') || '' : '';
}
export const kindOf = (el) => (el.classList?.contains('card') ? 'card' : el.tagName.toLowerCase());
export const sigOf = (el) => `${kindOf(el)}|${el.getAttribute('aria-label') || firstText(el)}`;
export const KIND_NAMES = {
  button: 'Düğme', a: 'Bağlantı', label: 'Etiket', card: 'Kart', section: 'Bölüm', details: 'Açılır kutu', summary: 'Açılır başlık',
  li: 'Satır', h1: 'Başlık', h2: 'Başlık', h3: 'Başlık', h4: 'Başlık', p: 'Paragraf', header: 'Üst bölüm', nav: 'Menü', table: 'Tablo', tr: 'Tablo satırı', img: 'Resim',
};
export const sigName = (sig) => {
  const [k, ...rest] = sig.split('|');
  return `${KIND_NAMES[k] || k}: ${rest.join('|') || '—'}`;
};

function applyText(n, texts) {
  const p = n.parentElement;
  if (!p || p.closest('script,style,textarea,[data-noedit-text],[translate=no]')) return;
  const orig = origText(n);
  const key = orig.trim();
  let want = orig;
  const rep = lookup(texts, key);
  if (rep != null) want = orig.replace(key, rep);
  if (n.nodeValue !== want) n.nodeValue = want;
  SET.set(n, want);
}
const ATTRS = [['placeholder', 'bbPh'], ['title', 'bbTi']];
function applyAttr(el, texts, name, ds) {
  const cur = el.getAttribute(name);
  if (cur == null) return;
  if (el.closest('[translate=no]')) return;
  if (el.dataset[`${ds}Set`] === undefined || cur !== el.dataset[`${ds}Set`]) el.dataset[ds] = cur;
  const orig = el.dataset[ds];
  const rep = lookup(texts, orig.trim());
  const want = rep != null ? rep : orig;
  if (cur !== want) el.setAttribute(name, want);
  el.dataset[`${ds}Set`] = want;
}
function applyPh(el, texts) {
  for (const [name, ds] of ATTRS) if (el.hasAttribute(name)) applyAttr(el, texts, name, ds);
}
function walk(root, texts) {
  if (root.nodeType === 3) return applyText(root, texts);
  if (root.nodeType !== 1) return;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = w.nextNode())) applyText(n, texts);
  if (root.matches?.('[placeholder],[title]')) applyPh(root, texts);
  root.querySelectorAll?.('[placeholder],[title]').forEach((el) => applyPh(el, texts));
}

const STYLE_PROPS = { color: 'color', bg: 'background-color', size: 'zoom' };
function applyBoxes(cfg) {
  const hides = new Set(cfg.hides || []);
  const styles = cfg.styles || {};
  const any = hides.size || Object.keys(styles).length;
  const els = any ? document.querySelectorAll(PICK_SEL) : document.querySelectorAll('[data-bb-hidden],[data-bb-styled]');
  els.forEach((el) => {
    const blocked = el.closest(NOEDIT) || el.querySelector(NOEDIT);
    const sig = any && !blocked ? sigOf(el) : null;
    const hide = !!sig && hides.has(sig);
    if (hide !== el.hasAttribute('data-bb-hidden')) el.toggleAttribute('data-bb-hidden', hide);
    const st = sig ? styles[sig] : null;
    const json = st ? JSON.stringify(st) : '';
    if ((el.dataset.bbStyled || '') !== json) {
      for (const [k, css] of Object.entries(STYLE_PROPS)) {
        const v = st?.[k];
        if (v) el.style.setProperty(css, String(v));
        else if (el.dataset.bbStyled) el.style.removeProperty(css);
      }
      if (json) el.dataset.bbStyled = json;
      else delete el.dataset.bbStyled;
    }
  });
}

/** Gözlemciyi başlatır; dönüş: { update(cfg), stop() } */
export function startDomCustom(initial) {
  let cfg = initial || {};
  let timer = null;
  const boxesSoon = () => {
    clearTimeout(timer);
    timer = setTimeout(() => applyBoxes(cfg), 120);
  };
  const full = () => {
    walk(document.body, cfg.texts || {});
    applyBoxes(cfg);
  };
  const obs = new MutationObserver((muts) => {
    const texts = cfg.texts || {};
    const hasTexts = Object.keys(texts).length > 0 || !!DICT;
    let structural = false;
    for (const m of muts) {
      if (m.type === 'characterData') {
        if (hasTexts || SET.has(m.target)) applyText(m.target, texts);
      } else if (m.type === 'attributes') {
        if (hasTexts || m.target.dataset.bbPhSet !== undefined || m.target.dataset.bbTiSet !== undefined) applyPh(m.target, texts);
      } else {
        structural = true;
        if (hasTexts) m.addedNodes.forEach((n) => walk(n, texts));
      }
    }
    if (structural || muts.some((m) => m.type === 'characterData')) boxesSoon();
  });
  obs.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['placeholder', 'title'] });
  full();
  return {
    update(next) {
      cfg = next || {};
      full();
    },
    setDict(d) {
      DICT = d || null;
      full();
    },
    stop() {
      obs.disconnect();
      clearTimeout(timer);
    },
  };
}

/** Seçim modunda dokunulan noktadan düzenlenebilir adayları çıkarır */
export function candidatesAt(target) {
  const out = { texts: [], placeholder: null, boxes: [] };
  if (!target || target.closest(NOEDIT)) return out;
  const t = target.nodeType === 3 ? target.parentElement : target;
  const add = (n) => {
    const v = origText(n).trim();
    if (v && !out.texts.includes(v) && out.texts.length < 4) out.texts.push(v);
  };
  // önce dokunulan öğenin kendi yazısı, sonra içinde bulunduğu küçük öğenin (düğme, etiket…) diğer yazıları
  for (let el = t, i = 0; el && i < 3 && !out.texts.length; el = el.parentElement, i++) el.childNodes.forEach((n) => n.nodeType === 3 && add(n));
  const small = t.closest('button,a,label,summary,li,h1,h2,h3,h4,p,th,td');
  if (small && !small.closest(NOEDIT)) {
    const w = document.createTreeWalker(small, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = w.nextNode())) add(n);
  }
  if (t.matches?.('input[placeholder],textarea[placeholder]')) out.placeholder = t.dataset.bbPh ?? t.getAttribute('placeholder');
  for (let el = t; el && el !== document.body && out.boxes.length < 4; el = el.parentElement) {
    if (el.tagName === 'MAIN') break;
    if (el.matches(PICK_SEL) && !el.querySelector(NOEDIT) && !el.closest(NOEDIT)) out.boxes.push(el);
  }
  return out;
}
