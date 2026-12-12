/**
 * Sunum kılavuzu (kilavuz.html): slayt slayt ilerleyen, dili değiştirilebilen kullanım kılavuzu.
 * Uygulamanın tema ve dil ayarını okur; çeviri uygulamanın kendi çeviri dosyalarıyla yapılır.
 */
import '../index.css';
import './guide.css';
import { SLIDES } from './slides.js';
import { startDomCustom } from '../lib/domCustom.js';
import { loadLang, patchDialogs } from '../lib/i18n.js';
import { LANGS, RTL, bcp, langName } from '../lib/languages.js';
import { applyUi } from '../lib/uiPrefs.js';

const PREFS = 'biobuzz.prefs.v1';
const readPrefs = () => {
  try {
    return JSON.parse(localStorage.getItem(PREFS)) || {};
  } catch {
    return {};
  }
};
const writeLang = (lang) => {
  try {
    localStorage.setItem(PREFS, JSON.stringify({ ...readPrefs(), lang }));
  } catch { /* depolama yok */ }
};
const prefs = readPrefs();
document.documentElement.dataset.theme = prefs.theme || 'oled';
applyUi(prefs.ui); // uygulamadaki vurgu rengi, yazı boyutu ve yazı tipi

const h = (tag, attrs = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(String(c)));
  return el;
};

/* ---------------- küçük telefon çizimleri ---------------- */
const NAV = [['📝', 'Scout'], ['✅', 'Görevler'], ['📡', 'Sync / QR'], ['🛠', 'Ekip'], ['🏆', 'Takımlar'], ['🧠', 'Strateji']];
const nav = (active) =>
  h('div', { class: 'mt-auto grid grid-cols-6 gap-0.5 border-t border-line bg-bg p-1' },
    NAV.map(([i, l], n) =>
      h('div', { class: `flex flex-col items-center rounded-lg py-1 text-[8px] font-bold ${n === active ? 'bg-accent text-accent-fg' : 'text-muted'}` }, h('span', { class: 'text-sm leading-none' }, i), h('span', {}, l)),
    ));
const btn = (t, cls = 'bg-raised') => h('div', { class: `rounded-lg px-2 py-1.5 text-center text-[10px] font-bold ${cls}` }, t);
const card = (...k) => h('div', { class: 'rounded-xl border border-line bg-surface p-2' }, ...k);
const lbl = (t) => h('div', { class: 'mb-1 text-[9px] font-bold text-muted' }, t);
const stepper = (t, v, big) =>
  card(lbl(t), h('div', { class: 'grid grid-cols-[1fr_auto_1fr] items-center gap-1' }, btn('−'), h('div', { class: `px-2 text-center font-extrabold tabular-nums ${big ? 'text-3xl' : 'text-lg'}` }, v), btn('+', 'bg-accent text-accent-fg')));
const yn = (t) => card(lbl(t), h('div', { class: 'grid grid-cols-2 gap-1' }, btn('Evet', 'bg-ok text-black'), btn('Hayır')));

const MOCKS = {
  logo: () => h('div', { class: 'flex flex-1 flex-col items-center justify-center gap-3 p-4 text-center' },
    h('img', { src: './logo.webp', alt: '', class: 'h-24 w-24 rounded-3xl' }),
    h('div', { class: 'text-xl font-extrabold' }, 'Biobuzz Scout'),
    h('div', { class: 'text-[10px] text-muted' }, 'FTC takımları için scouting ve strateji uygulaması')),
  login: () => h('div', { class: 'flex flex-1 flex-col gap-2 p-3' },
    h('div', { class: 'text-sm font-extrabold' }, 'Hoş geldin!'),
    card(h('div', { class: 'text-xs font-bold' }, '🏁 Takım Oluştur'), h('div', { class: 'text-[9px] text-muted' }, 'Mentör / takım kaptanıyım.')),
    card(h('div', { class: 'text-xs font-bold' }, '🔑 Takıma Katıl'), h('div', { class: 'text-[9px] text-muted' }, 'Davet kodunu gireceğim.')),
    h('div', { class: 'rounded-lg border border-dashed border-accent p-2 text-center font-mono text-[10px]' }, '37677-AB12-CD34')),
  nav: () => h('div', { class: 'flex flex-1 flex-col' },
    h('div', { class: 'grid gap-2 p-3' }, h('div', { class: 'grid grid-cols-3 gap-1 rounded-xl bg-surface p-1' }, btn('⚡ Maç', 'bg-accent text-accent-fg'), btn('📝 Detaylı', 'text-muted'), btn('🔧 Pit', 'text-muted')),
      card(lbl('Maç Numarası'), h('div', { class: 'text-sm font-bold' }, 'Q12')), card(lbl('Takım Numarası'), h('div', { class: 'text-sm font-bold' }, '37677'))),
    nav(0)),
  match: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'grid grid-cols-3 gap-1 rounded-xl bg-raised p-1' }, btn('Auto', 'bg-accent text-accent-fg'), btn('TeleOp', 'text-muted'), btn('Endgame', 'text-muted')),
    h('div', { class: 'grid grid-cols-2 gap-1.5' }, h('div', { class: 'grid gap-1.5' }, yn('Otonom var mı?'), yn('Yardımsız Tip')), stepper('Otonom Tip', 3, true)),
    card(lbl('Sonuç'), h('div', { class: 'grid grid-cols-3 gap-1' }, btn('Başarılı', 'bg-ok text-black'), btn('Kısmen'), btn('Başarısız'))),
    h('div', { class: 'mt-auto grid grid-cols-[1fr_2fr] gap-1' }, btn('◀ Önceki'), btn('İleri ▶', 'bg-accent text-accent-fg'))),
  form: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    card(h('div', { class: 'mb-1 text-xs font-bold' }, '🤖 Robot Özellikleri'), lbl('Şasi Tipi'), h('div', { class: 'grid grid-cols-2 gap-1' }, btn('Mecanum', 'bg-accent text-accent-fg'), btn('Tank'), btn('Swerve'), btn('Diğer'))),
    card(h('div', { class: 'mb-1 text-xs font-bold' }, '🎮 TeleOp'), lbl('Sürücü hakimiyeti'), h('div', { class: 'text-lg text-warn' }, '★★★★☆')),
    h('div', { class: 'mt-auto grid grid-cols-[1fr_2fr] gap-1' }, btn('↶ Geri Al'), btn('💾 Kaydet', 'bg-accent text-accent-fg'))),
  pit: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'grid h-20 place-items-center rounded-xl bg-raised text-4xl' }, '🤖'),
    h('div', { class: 'grid grid-cols-3 gap-1' }, btn('📷 Çek', 'bg-accent text-accent-fg'), btn('🖼️ Seç'), btn('Sil')),
    yn('Odometri var mı?'),
    card(lbl('Canlı garaj durumu'), h('div', { class: 'grid grid-cols-2 gap-1' }, btn('💾 Yeni Kod', 'bg-warn text-black'), btn('🔧 Bakımda')))),
  sync: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'flex items-center gap-1 text-[10px]' }, h('span', { class: 'h-2 w-2 rounded-full bg-ok' }), 'Güncel · az önce'),
    btn('🔄 Senkronize Et', 'bg-accent text-accent-fg'),
    card(h('div', { class: 'mx-auto grid h-24 w-24 grid-cols-6 gap-0.5 bg-white p-1' }, Array.from({ length: 36 }, (_, i) => h('span', { class: (i * 7 + (i >> 2)) % 3 ? 'bg-black' : 'bg-white' })))),
    h('div', { class: 'grid grid-cols-2 gap-1' }, btn('⬇ Excel (CSV)'), btn('⬇ JSON')),
    nav(2)),
  tasks: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    ...[['Q12–Q16 · Kırmızı 1', '3/5'], ['🔧 Pit: 5 takım', '2/5'], ['Q20 · Mavi 2', '0/1']].map(([t, p]) =>
      card(h('div', { class: 'flex justify-between text-[10px] font-bold' }, h('span', {}, t), h('span', {}, p)), h('div', { class: 'mt-1 h-1.5 rounded-full bg-raised' }, h('div', { class: 'h-full rounded-full bg-accent', style: `width:${(Number(p[0]) / Number(p[2])) * 100}%` })))),
    btn('🔁 Görevi Devret'),
    nav(1)),
  teams: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    ...[['#37677', 'Qubitrobotics', 92], ['#25039', 'Golden Horn', 81], ['#19452', 'Robotistan', 74]].map(([n, t, s]) =>
      card(h('div', { class: 'flex items-center gap-2 text-[10px]' }, h('b', {}, n), h('span', { class: 'flex-1 truncate text-muted' }, t), h('b', { class: 'tabular-nums' }, s)), h('div', { class: 'mt-1 h-1.5 rounded-full bg-raised' }, h('div', { class: 'h-full rounded-full bg-accent', style: `width:${s}%` })))),
    nav(4)),
  strategy: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'grid grid-cols-4 gap-1 rounded-xl bg-surface p-1' }, btn('📣', 'text-muted'), btn('📋', 'text-muted'), btn('🤝', 'bg-accent text-accent-fg'), btn('🎯', 'text-muted')),
    card(h('div', { class: 'text-xs font-bold' }, '🤝 İttifak Partneri Önerisi'), h('div', { class: 'mt-1 grid gap-1 text-[10px]' }, h('div', {}, '1. #25039 · uyum %91'), h('div', {}, '2. #19452 · uyum %84'))),
    card(lbl('Tahmin'), h('div', { class: 'flex h-3 overflow-hidden rounded-full' }, h('div', { class: 'bg-red-alliance', style: 'width:62%' }), h('div', { class: 'flex-1 bg-blue-alliance' }))),
    nav(5)),
  crew: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'grid grid-cols-3 gap-1 rounded-xl bg-surface p-1' }, btn('🎨 Tahta', 'bg-accent text-accent-fg'), btn('🔋 Batarya', 'text-muted'), btn('✅ Liste', 'text-muted')),
    h('div', { class: 'relative overflow-hidden rounded-xl' },
      h('img', { src: './field.png', alt: '', class: 'block w-full' }),
      route()),
    card(h('div', { class: 'flex items-center gap-2 text-[10px]' }, h('span', {}, '🔋'), h('b', { class: 'flex-1' }, 'B3'), h('span', { class: 'rounded-full bg-ok px-2 font-bold text-black' }, 'Dolu'))),
    nav(3)),
  stream: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'relative grid h-24 place-items-center overflow-hidden rounded-xl bg-black text-3xl' }, '▶',
      h('div', { class: 'absolute inset-x-2 bottom-2 flex justify-between rounded bg-white/90 px-2 text-[10px] font-black text-black' }, h('span', { class: 'text-red-600' }, '91'), h('span', {}, 'Q33 · 0:00'), h('span', { class: 'text-blue-600' }, '57'))),
    card(h('div', { class: 'text-[10px]' }, 'Q33 kaydedildi: K 91 – M 57')),
    btn('▶ Yakalamayı başlat', 'bg-accent text-accent-fg')),
  edit: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'rounded-xl border-2 border-dashed border-accent p-1.5' },
      h('div', { class: 'mb-1 flex items-center gap-1' }, h('span', { class: 'flex-1 text-[10px] font-bold' }, 'Takım Adı'), btn('↑'), btn('↓'), btn('✏️'), btn('🙈')),
      card(h('div', { class: 'text-[10px] text-muted' }, 'örn. BeeBots'))),
    h('div', { class: 'flex gap-1' }, ...['#facc15', '#10b981', '#3b82f6', '#a855f7', '#ef4444'].map((c) => h('span', { class: 'h-6 w-6 rounded-full border-2 border-line', style: `background:${c}` }))),
    h('div', { class: 'mt-auto mx-auto flex items-center gap-1 rounded-full border-2 border-accent bg-bg px-2 py-1 text-[9px] font-bold' }, '✏️ Düzenleme modu', btn('👆 Seç'), btn('Bitti', 'bg-accent text-accent-fg'))),
  lang: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2', translate: 'no' },
    ...['Türkçe', 'English', 'Deutsch', 'Español', 'Français', 'العربية', '中文', '日本語', 'Русский', 'Azərbaycan'].map((l, i) =>
      h('div', { class: `rounded-lg px-2 py-1 text-[11px] ${i === 1 ? 'bg-accent font-bold text-accent-fg' : 'bg-raised'}` }, l))),
  tips: () => h('div', { class: 'flex flex-1 flex-col gap-1.5 p-2' },
    h('div', { class: 'grid grid-cols-4 gap-1' }, btn('🌑'), btn('🌙'), btn('⚡', 'bg-accent text-accent-fg'), btn('☀️')),
    card(lbl('Tek elle kullanım'), h('div', { class: 'grid grid-cols-2 gap-1' }, btn('🤚 Sol El'), btn('Sağ El ✋', 'bg-accent text-accent-fg'))),
    card(h('div', { class: 'flex items-center justify-between text-[10px] font-bold' }, h('span', {}, 'Ekranı uyanık tut'), h('span', { class: 'rounded-full bg-accent px-2 text-accent-fg' }, '✓')))),
};
/** Taktik tahtası çiziminde örnek rota ve robot simgeleri (SVG) */
const route = () => {
  const d = document.createElement('div');
  d.className = 'absolute inset-0';
  d.innerHTML = '<svg viewBox="0 0 100 100" class="h-full w-full"><path d="M18 86 C 22 60, 30 40, 26 22" stroke="#ef4444" stroke-width="2.4" fill="none" stroke-linecap="round"/><path d="M26 22 l-4 5 M26 22 l4 4" stroke="#ef4444" stroke-width="2.4" stroke-linecap="round"/><path d="M80 86 C 70 66, 62 54, 74 40" stroke="#3b82f6" stroke-width="2.4" fill="none" stroke-linecap="round" stroke-dasharray="4 3"/><rect x="12" y="80" width="12" height="12" rx="3" fill="#ef4444" stroke="#000"/><rect x="74" y="80" width="12" height="12" rx="3" fill="#3b82f6" stroke="#000"/></svg>';
  return d;
};
const phone = (kind) =>
  h('div', { class: 'phone mx-auto flex w-[220px] flex-col overflow-hidden rounded-[2rem] border-[6px] border-raised bg-bg shadow-2xl', 'aria-hidden': 'true' },
    h('div', { class: 'mx-auto my-1.5 h-1.5 w-14 rounded-full bg-raised' }),
    h('div', { class: 'flex h-[380px] flex-col' }, (MOCKS[kind] || MOCKS.logo)()));

/* ---------------- slayt ---------------- */
function slideEl(s, i, total) {
  return h('section', { class: 'slide grid items-center gap-6 md:grid-cols-[1.25fr_1fr] md:gap-10', 'aria-roledescription': 'slide', 'aria-label': `${i + 1} / ${total}` },
    h('div', { class: 'grid gap-4' },
      h('div', { class: 'flex items-center gap-3' },
        h('span', { class: 'grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-accent/15 text-3xl' }, s.icon),
        h('div', {}, h('h2', { class: 'text-2xl font-extrabold leading-tight md:text-4xl' }, s.title), h('p', { class: 'text-sm text-muted md:text-base' }, s.sub))),
      h('ol', { class: 'grid gap-2' },
        s.steps.map((t, n) =>
          h('li', { class: 'flex items-start gap-3 rounded-2xl bg-surface p-3' },
            h('span', { class: 'grid h-7 w-7 shrink-0 place-items-center rounded-full bg-accent text-sm font-black text-accent-fg', translate: 'no' }, String(n + 1)),
            h('span', { class: 'pt-0.5 text-[15px] leading-snug md:text-base' }, t)))),
      s.tip && h('p', { class: 'flex gap-2 rounded-2xl border border-accent/40 bg-accent/10 p-3 text-sm' }, h('span', {}, '💡'), h('span', {}, s.tip)),
      s.cta && h('a', { href: './', class: 'btn-primary min-h-[56px] justify-self-start px-8 text-lg' }, '▶ Uygulamayı aç')),
    phone(s.mock));
}

/* ---------------- sayfa ---------------- */
const app = document.getElementById('guide');
let cur = Math.min(SLIDES.length - 1, Math.max(0, (Number(location.hash.slice(1)) || 1) - 1));

const stage = h('main', { class: 'mx-auto flex w-full max-w-5xl flex-1 items-center px-4 py-4 md:px-8' });
const dots = h('div', { class: 'hidden flex-wrap justify-center gap-1.5 sm:flex', role: 'tablist', 'aria-label': 'Slaytlar' });
const counter = h('span', { class: 'min-w-[4rem] text-center text-sm font-bold tabular-nums', translate: 'no' });
const bar = h('div', { class: 'h-full bg-accent transition-all' });
const prev = h('button', { class: 'btn-ghost min-h-[48px] px-4', onclick: () => go(cur - 1), 'aria-label': 'Önceki slayt' }, '◀');
const next = h('button', { class: 'btn-primary min-h-[48px] whitespace-nowrap px-6', onclick: () => go(cur + 1), 'aria-label': 'Sonraki slayt' }, 'İleri ▶');

const langSel = h('select', { class: 'input min-h-[40px] w-32 py-1 text-sm sm:w-48', 'aria-label': 'Dil / Language', translate: 'no' });
function fillLangs(ready) {
  const cur0 = prefs.lang || 'tr';
  const list = LANGS.filter((c) => !ready || ready.has(c) || c === cur0).map((c) => [c, langName(c)]);
  const sorted = [...list.slice(0, 2), ...list.slice(2).sort((a, b) => a[1].localeCompare(b[1]))];
  langSel.replaceChildren(...sorted.map(([c, n]) => h('option', { value: c, selected: c === cur0 }, n)));
}
fillLangs(new Set(['tr', prefs.lang || 'tr']));
fetch(new URL('./i18n/_langs.json', location.href))
  .then((r) => (r.ok ? r.json() : null))
  .then((l) => Array.isArray(l) && fillLangs(new Set(l)))
  .catch(() => {});

const header = h('header', { class: 'flex items-center gap-2 border-b border-line px-4 py-2 md:px-8' },
  h('img', { src: './logo.webp', alt: '', class: 'h-9 w-9 rounded-xl' }),
  h('div', { class: 'min-w-0 flex-1 leading-tight' }, h('div', { class: 'truncate font-extrabold' }, 'Biobuzz Scout'), h('div', { class: 'truncate text-xs text-muted' }, 'Kullanım Kılavuzu')),
  h('span', { class: 'text-lg', 'aria-hidden': 'true' }, '🌐'), langSel,
  h('button', { class: 'btn-ghost hidden min-h-[40px] px-3 text-sm sm:inline-flex', onclick: () => printAll(), title: 'Yazdır / PDF' }, '🖨'),
  h('button', { class: 'btn-ghost min-h-[40px] px-3 text-sm', onclick: () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.()), title: 'Tam ekran' }, '⛶'));
const footer = h('footer', { class: 'sticky bottom-0 z-10 grid gap-2 border-t border-line bg-bg/95 backdrop-blur px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 md:px-8' },
  h('div', { class: 'h-1 overflow-hidden rounded-full bg-raised' }, bar),
  h('div', { class: 'mx-auto flex w-full max-w-5xl items-center justify-between gap-2' }, prev, dots, h('div', { class: 'flex items-center gap-2' }, counter, next)));
const printArea = h('div', { class: 'print-only' });
app.append(header, stage, footer, printArea);

function go(i, dir) {
  const n = Math.max(0, Math.min(SLIDES.length - 1, i));
  const d = dir ?? (n >= cur ? 1 : -1);
  cur = n;
  const el = slideEl(SLIDES[n], n, SLIDES.length);
  el.style.setProperty('--dir', String(d));
  stage.replaceChildren(el);
  window.scrollTo({ top: 0 });
  history.replaceState(null, '', `#${n + 1}`);
  counter.textContent = `${n + 1} / ${SLIDES.length}`;
  bar.style.width = `${((n + 1) / SLIDES.length) * 100}%`;
  prev.disabled = n === 0;
  next.disabled = n === SLIDES.length - 1;
  dots.replaceChildren(...SLIDES.map((s, k) => h('button', { class: `h-2.5 rounded-full transition-all ${k === n ? 'w-6 bg-accent' : 'w-2.5 bg-raised'}`, role: 'tab', 'aria-selected': String(k === n), 'aria-label': `${k + 1}`, onclick: () => go(k) })));
}
function printAll() {
  printArea.replaceChildren(...SLIDES.map((s, i) => slideEl(s, i, SLIDES.length)));
  setTimeout(() => window.print(), 300);
}

document.addEventListener('keydown', (e) => {
  if (e.target.closest('select,input,textarea')) return;
  const rtl = document.documentElement.dir === 'rtl';
  if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') go(cur + (rtl && e.key === 'ArrowRight' ? -1 : 1));
  else if (e.key === 'ArrowLeft' || e.key === 'PageUp') go(cur + (rtl && e.key === 'ArrowLeft' ? 1 : -1));
  else if (e.key === 'Home') go(0);
  else if (e.key === 'End') go(SLIDES.length - 1);
  else return;
  e.preventDefault();
});
let sx = null;
let sy = null;
stage.addEventListener('touchstart', (e) => ((sx = e.touches[0].clientX), (sy = e.touches[0].clientY)), { passive: true });
stage.addEventListener('touchend', (e) => {
  if (sx == null) return;
  const dx = e.changedTouches[0].clientX - sx;
  const dy = e.changedTouches[0].clientY - sy;
  sx = null;
  if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
  const rtl = document.documentElement.dir === 'rtl';
  go(cur + ((dx < 0) !== rtl ? 1 : -1));
});

/* ---------------- dil ---------------- */
const engine = startDomCustom({});
let dict = null;
patchDialogs(() => dict);
async function setLang(code) {
  const root = document.documentElement;
  if (!code || code === 'tr') dict = null;
  else {
    try {
      dict = await loadLang(code);
    } catch {
      alert('Dil dosyası indirilemedi – internete bağlıyken tekrar deneyin.');
      return;
    }
  }
  engine.setDict(dict);
  root.lang = dict ? bcp(code) : 'tr';
  root.dir = dict && RTL.has(code) ? 'rtl' : 'ltr';
  document.title = `Biobuzz Scout – ${dict ? dict.exact.get('Kullanım Kılavuzu') || 'Kullanım Kılavuzu' : 'Kullanım Kılavuzu'}`;
}
langSel.addEventListener('change', () => {
  prefs.lang = langSel.value;
  writeLang(langSel.value);
  setLang(langSel.value);
});
go(cur, 0);
setLang(prefs.lang || 'tr');
