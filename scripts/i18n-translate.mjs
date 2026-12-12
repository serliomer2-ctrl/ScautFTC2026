/**
 * public/i18n/_src.json'daki Türkçe arayüz yazılarını tüm dillere makine çevirisiyle çevirir →
 * public/i18n/<kod>.json = { e: [...], t: [...] }  (_src.exact / _src.tpl ile aynı sırada; null = çeviri yok)
 * Yalnızca uygulamanın kendi arayüz yazıları gönderilir (kullanıcı verisi asla).
 * Daha önce çevrilmiş yazılar tekrar çevrilmez (scripts/i18n-cache/<kod>.json).
 *
 *   node scripts/i18n-translate.mjs            # tüm diller
 *   node scripts/i18n-translate.mjs en de      # yalnızca bunlar
 */
import fs from 'node:fs';
import path from 'node:path';
import { LANGS } from '../src/lib/languages.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const OUT = path.join(ROOT, 'public/i18n');
const CACHE = path.join(ROOT, 'scripts/i18n-cache');
fs.mkdirSync(CACHE, { recursive: true });
const src = JSON.parse(fs.readFileSync(path.join(OUT, '_src.json'), 'utf8'));
const all = [...src.exact, ...src.tpl];
/** Yazı listesinin parmak izi: dil dosyası hangi listeye göre yazıldıysa onu taşır (uygulama uyuşmazsa dosyayı kullanmaz) */
const hashList = (arr) => {
  let h = 2166136261;
  for (const ch of arr.join('\u0001')) h = Math.imul(h ^ ch.codePointAt(0), 16777619) >>> 0;
  return h.toString(36);
};
const SRC_HASH = hashList(all);
const OVERRIDES = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/i18n-overrides.json'), 'utf8'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tr(lines, tl, tries = 0) {
  const body = new URLSearchParams({ q: lines.join('\n') });
  let res;
  try {
    res = await fetch(`https://translate.googleapis.com/translate_a/single?client=gtx&sl=tr&tl=${encodeURIComponent(tl)}&dt=t`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body,
      signal: AbortSignal.timeout(30000),
    });
  } catch (e) {
    if (tries < 5) return (await sleep(2000 * (tries + 1)), tr(lines, tl, tries + 1));
    throw e;
  }
  // İstek sınırı: vazgeçme, bekleyip devam et (en çok ~3 saat)
  const blocked = res.status === 429 || res.status >= 500 || res.redirected || !String(res.headers.get('content-type') || '').includes('json');
  if (blocked) {
    if (tries < 30) {
      const wait = Math.min(600000, 30000 * 2 ** Math.min(tries, 5));
      console.log(`… ${tl}: servis kısıtladı (${res.status}), ${Math.round(wait / 60000)} dk bekleniyor`);
      return (await sleep(wait), tr(lines, tl, tries + 1));
    }
    throw new Error(`${tl}: servis sürekli kısıtlıyor`);
  }
  if (!res.ok) throw new Error(`${tl}: HTTP ${res.status}`);
  const d = await res.json();
  // Her parçanın orijinal metnindeki satır sonlarını sayarak çeviriyi doğru satıra yerleştir
  // (çeviri metnindeki satır sonlarına güvenmek, satırlar birleşince kaymaya yol açar)
  const out = lines.map(() => '');
  let line = 0;
  for (const seg of d[0] || []) {
    if (line >= lines.length) break;
    out[line] += String(seg[0] || '').replace(/\n/g, ' ');
    line += (String(seg[1] || '').match(/\n/g) || []).length;
  }
  const covered = line >= lines.length - 1;
  for (let k = 0; k < out.length; k++) out[k] = out[k].trim();
  if (!covered || out.some((x, k) => !x && lines[k].trim())) {
    // satırlar birleşti/bölündü → ikiye ayırıp tekrar
    if (lines.length === 1) return [out[0] || null];
    const h = Math.ceil(lines.length / 2);
    return [...(await tr(lines.slice(0, h), tl)), ...(await tr(lines.slice(h), tl))];
  }
  return out;
}

/** Çevrilmemesi gereken oyun/teknik terimler (ör. "QR" → "Katar riyali" olmasın) */
const TERMS = ['FTCScout', 'FIRST', 'FTC', 'OPR', 'TeleOp', 'Teleop', 'End Game', 'Endgame', 'Auto', 'Pit', 'Scouter', 'Scout', 'Master', 'Hive', 'Garden', 'Flower', 'Nektar', 'Polen', 'Tip', 'RP', 'QR', 'CSV', 'JSON', 'PDF', 'OLED', 'GitHub', 'Worker', 'Cloudflare', 'YouTube', 'Twitch', 'OCR', 'Mecanum', 'Swerve', 'Biobuzz', 'Qubitrobotics', 'Picklist', 'Sync', 'ID'];
const TERM_RE = new RegExp(`(?<![\\p{L}\\p{N}])(${TERMS.sort((a, b) => b.length - a.length).map((t) => t.replace(/ /g, '\\s')).join('|')})(?![\\p{L}\\p{N}])`, 'gu');
function protect(s) {
  const terms = [];
  const p = s.replace(TERM_RE, (m) => {
    terms.push(m);
    return `⟪${terms.length - 1}⟫`;
  });
  return { p, terms };
}
function restore(t, terms) {
  if (t == null) return null;
  let ok = true;
  const out = t.replace(/⟪\s*(\d+)\s*⟫/g, (_, n) => terms[Number(n)] ?? ((ok = false), ''));
  const used = (t.match(/⟪\s*\d+\s*⟫/g) || []).length;
  return ok && used === terms.length ? out : null;
}

const tokens = (s) => (s.match(/⟦\d+⟧/g) || []).sort().join(',');
function fix(orig, t) {
  if (t == null) return null;
  let v = String(t).replace(/\s*⟦\s*(\d+)\s*⟧\s*/g, (m, n) => (m.startsWith(' ') ? ' ' : '') + `⟦${n}⟧` + (m.endsWith(' ') ? ' ' : '')).trim();
  if (tokens(v) !== tokens(orig)) return null; // yer tutucular bozulduysa kullanma
  return v || null;
}

/** Önbellek yoksa önceki çalıştırmanın çıktısından (dil dosyası + o zamanki kaynak listesi) doldur */
const LAST = path.join(ROOT, 'scripts/i18n-last-src.json');
function seed(tl) {
  const f = path.join(OUT, `${tl}.json`);
  if (!fs.existsSync(f) || !fs.existsSync(LAST)) return {};
  const prev = JSON.parse(fs.readFileSync(LAST, 'utf8'));
  const d = JSON.parse(fs.readFileSync(f, 'utf8'));
  const c = {};
  prev.exact.forEach((s, i) => d.e[i] != null && (c[s] = d.e[i]));
  prev.tpl.forEach((s, i) => d.t[i] != null && (c[s] = d.t[i]));
  return c;
}

async function lang(tl) {
  const cf = path.join(CACHE, `${tl}.json`);
  const cache = fs.existsSync(cf) ? JSON.parse(fs.readFileSync(cf, 'utf8')) : seed(tl);
  const todo = [];
  for (const s of all) {
    if (s in cache) continue;
    const { p } = protect(s);
    // yalnızca terim/emoji/sayıdan oluşan yazılar çevrilmez
    if (!/\p{L}{2,}/u.test(p.replace(/⟪\d+⟫|⟦\d+⟧/g, ''))) cache[s] = s;
    else todo.push(s);
  }
  const batches = [];
  let cur = [];
  let len = 0;
  for (const s of todo) {
    if (len + s.length > 3500 || cur.length >= 120) {
      batches.push(cur);
      cur = [];
      len = 0;
    }
    cur.push(s);
    len += s.length + 1;
  }
  if (cur.length) batches.push(cur);
  if (process.env.I18N_OFFLINE) batches.length = 0; // yalnızca önbellekten dosya yaz (ağ yok)
  for (const b of batches) {
    const prot = b.map(protect);
    const t = await tr(prot.map((x) => x.p), tl);
    b.forEach((s, i) => (cache[s] = fix(s, restore(t[i], prot[i].terms))));
    fs.writeFileSync(cf, JSON.stringify(cache));
    await sleep(Number(process.env.I18N_DELAY || 150));
  }
  // hiç değişmeyen çok fazla yazı varsa dil desteklenmiyor demektir
  const same = all.filter((s) => cache[s] === s && /\p{L}{4,}/u.test(s)).length;
  const have = all.filter((s) => cache[s] != null).length;
  // Dil destekleniyor mu (çeviri gerçekten yapılmış mı) – listede gösterilip gösterilmeyeceğine karar verir.
  // Dosya ise her zaman güncel yazı listesine göre yeniden yazılır: eski dosya kalırsa çeviriler kayar!
  const ok = same / all.length < 0.6 && have / all.length > 0.5;
  const stale = path.join(OUT, `${tl}.json`);
  if (!ok && fs.existsSync(stale)) fs.unlinkSync(stale);
  // elle düzeltmeler (bağlamsız kısa kelimelerde makine çevirisi yanılabiliyor)
  const ov = OVERRIDES[tl] || {};
  const val = (s) => {
    let v = ov[s] ?? cache[s] ?? null;
    if (v && tl === 'en') v = v.replace(/\bQuest(s?)\b/g, 'Task$1').replace(/\bquest(s?)\b/g, 'task$1');
    return v;
  };
  if (ok) fs.writeFileSync(path.join(OUT, `${tl}.json`), JSON.stringify({ h: SRC_HASH, e: src.exact.map(val), t: src.tpl.map(val) }));
  return { tl, ok, same, n: todo.length };
}

const want = process.argv.slice(2).length ? process.argv.slice(2) : LANGS.filter((l) => l !== 'tr');
const results = [];
let i = 0;
async function worker() {
  while (i < want.length) {
    const tl = want[i++];
    try {
      const r = await lang(tl);
      results.push(r);
      console.log(`${r.ok ? '✓' : '✗'} ${tl} (yeni ${r.n}, aynı kalan ${r.same})`);
    } catch (e) {
      results.push({ tl, ok: false, err: e.message });
      console.log(`✗ ${tl}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: Number(process.env.I18N_WORKERS || 4) }, worker));
const okList = fs.readdirSync(OUT).filter((f) => /^[^_].*\.json$/.test(f)).map((f) => f.replace(/\.json$/, ''));
fs.writeFileSync(path.join(OUT, '_langs.json'), JSON.stringify(['tr', ...LANGS.filter((l) => okList.includes(l))]));
fs.writeFileSync(LAST, JSON.stringify(src));
console.log(`Bitti: ${okList.length} dil dosyası`);
