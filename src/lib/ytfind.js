/**
 * Etkinlik videosunu YouTube'da otomatik bulma ve maçları videoya yerleştirme.
 *
 * 1. Adaylar: FTCScout'taki resmi yayın linkleri + ekibin kayıtlı yayın linki + YouTube araması (etkinlik adı).
 * 2. Her adayın izleme sayfasından canlı yayının gerçek başlama/bitiş zamanı (liveBroadcastDetails) okunur.
 * 3. Bir maçın videodaki yeri = maçın FTCScout'taki gerçek başlama saati − yayının başlama saati.
 *
 * Tarayıcı CORS yüzünden YouTube'u doğrudan okuyamaz: önce kendi sunucumuz (/yt), olmazsa herkese açık
 * CORS aracıları denenir. Yalnızca herkese açık YouTube sayfaları istenir (etkinlik adı / video kimliği).
 */
import { PROXY_URL } from '../config.js';

const PROXIES = [
  (u) => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`,
  (u) => `https://corsproxy.io/?url=${encodeURIComponent(u)}`,
];

async function fetchText(url, ms = 20000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctl.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.text();
  } finally {
    clearTimeout(t);
  }
}

let goodRoute = null; // en son çalışan yol (sırayı hızlandırmak için)
async function youtube(params) {
  const qs = new URLSearchParams(params).toString();
  const yt = params.v ? `https://www.youtube.com/watch?v=${params.v}&hl=en` : `https://www.youtube.com/results?search_query=${encodeURIComponent(params.q)}&hl=en`;
  const routes = [() => `${PROXY_URL}/yt?${qs}`, ...PROXIES.map((p) => () => p(yt))];
  const order = goodRoute != null ? [goodRoute, ...routes.keys()].filter((v, i, a) => a.indexOf(v) === i) : [...routes.keys()];
  let last;
  for (const i of order) {
    try {
      const html = await fetchText(routes[i]());
      if (!/ytInitial(Data|PlayerResponse)|"videoDetails"/.test(html)) throw new Error('YouTube sayfası alınamadı');
      goodRoute = i;
      return html;
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`YouTube’a ulaşılamadı (${last?.message || 'bilinmiyor'})`);
}

/** Metindeki YouTube video kimlikleri */
export function youtubeIds(text) {
  const out = [];
  const re = /(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:[^\s"']*&)?v=|live\/|embed\/|shorts\/))([\w-]{11})/g;
  let m;
  while ((m = re.exec(String(text || '')))) if (!out.includes(m[1])) out.push(m[1]);
  return out;
}

const unesc = (s) => {
  try {
    return JSON.parse(`"${s}"`);
  } catch {
    return s;
  }
};

/** İzleme sayfasından: başlık, kanal, süre, canlı yayın başlama/bitiş zamanı */
export function parseWatch(html) {
  const g = (re) => (html.match(re) || [])[1];
  const title = g(/"videoDetails":\{"videoId":"[\w-]+","title":"((?:[^"\\]|\\.)*)"/) || g(/<meta name="title" content="([^"]*)"/);
  const lb = html.match(/"liveBroadcastDetails":\{([^}]*)\}/)?.[1] || '';
  const start = (lb.match(/"startTimestamp":"([^"]+)"/) || [])[1] || null;
  const end = (lb.match(/"endTimestamp":"([^"]+)"/) || [])[1] || null;
  const len = Number(g(/"lengthSeconds":"(\d+)"/)) || null;
  return {
    title: title ? unesc(title) : null,
    channel: (g(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/) && unesc(g(/"ownerChannelName":"((?:[^"\\]|\\.)*)"/))) || null,
    start,
    end,
    lengthSec: len,
    live: /"isLiveNow":true/.test(lb),
    upload: g(/"uploadDate":"([^"]+)"/) || null,
  };
}

/** Arama sonuç sayfasından video listesi */
export function parseSearch(html) {
  const out = [];
  const re = /"videoRenderer":\{"videoId":"([\w-]{11})"/g;
  let m;
  while ((m = re.exec(html)) && out.length < 15) {
    const chunk = html.slice(m.index, m.index + 4000);
    const title = (chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
    const chan = (chunk.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
    if (!out.some((x) => x.id === m[1])) out.push({ id: m[1], title: title ? unesc(title) : '', channel: chan ? unesc(chan) : '' });
  }
  return out;
}

const norm = (s) =>
  String(s || '')
    .toLocaleLowerCase('tr')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ı/g, 'i');
const STOP = new Set(['ftc', 'first', 'tech', 'challenge', 'the', 'of', 'and', 've', 'event', 'turnuvasi', 'turnuva', 'qualifier', 'league', 'meet', '2025', '2026', '2027']);
const words = (s) => norm(s).split(/[^a-z0-9]+/).filter((w) => (w.length > 1 || /\d/.test(w)) && !STOP.has(w));
/** Başlık etkinlik adına ne kadar benziyor (0–1) */
export function titleScore(title, ev) {
  const want = [...new Set([...words(ev.name), norm(ev.code)])];
  if (!want.length) return 0;
  const have = new Set(words(title));
  const hit = want.filter((w) => have.has(w) || norm(title).includes(w)).length;
  return hit / want.length + (/ftc|first|robot/i.test(title) ? 0.15 : 0);
}

/** Video zaman aralığında kaç maç var */
function covered(ev, v) {
  const s = Date.parse(v.start || '');
  if (!s) return [];
  const e = Date.parse(v.end || '') || (v.lengthSec ? s + v.lengthSec * 1000 : v.live ? Date.now() : s + 12 * 3600e3);
  return (ev.matches || []).filter((m) => {
    const t = Date.parse(m.time || '');
    return t && t >= s - 60e3 && t <= e + 60e3;
  });
}

/**
 * Etkinliğin videolarını bulur.
 * @returns {{ placed: Array<{id,title,channel,start,end,lengthSec,matches:number}>, others: Array<{id,title,channel}>, log: string[] }}
 */
export async function findEventVideos(ev, { extraLinks = [], onLog } = {}) {
  const log = [];
  const say = (s) => (log.push(s), onLog?.(s));
  const cands = new Map(); // id → {id, title, channel, src}
  for (const id of youtubeIds((ev.streams || []).join(' '))) cands.set(id, { id, src: 'FTCScout' });
  for (const id of youtubeIds(extraLinks.join(' '))) if (!cands.has(id)) cands.set(id, { id, src: 'ekip linki' });
  if (cands.size) say(`FTCScout/ekip linklerinden ${cands.size} video`);

  // YouTube araması (resmi link yoksa ya da bütün maçları kapsamıyorsa)
  const queries = [ev.name, ev.name && `${ev.name} FTC`, `FTC ${ev.code}`].filter(Boolean);
  const searchFound = [];
  for (const q of queries) {
    try {
      const list = parseSearch(await youtube({ q }));
      for (const x of list) if (!searchFound.some((y) => y.id === x.id)) searchFound.push(x);
      say(`“${q}” araması: ${list.length} sonuç`);
    } catch (e) {
      say(`Arama yapılamadı: ${e.message}`);
      break;
    }
    if (searchFound.filter((x) => titleScore(x.title, ev) >= 0.6).length >= 4) break;
  }
  searchFound
    .map((x) => ({ ...x, score: titleScore(x.title, ev) }))
    .filter((x) => x.score >= 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8)
    .forEach((x) => !cands.has(x.id) && cands.set(x.id, { ...x, src: 'arama' }));

  // Ayrıntılar (yayın başlama saati) – 3'er 3'er
  const list = [...cands.values()];
  let i = 0;
  const details = [];
  await Promise.all(
    [0, 1, 2].map(async () => {
      while (i < list.length) {
        const c = list[i++];
        // YouTube bazen eksik cevap veriyor: yayın saati gelmezse 2 kez daha dene
        let d = null;
        for (let k = 0; k < 3 && !d?.start; k++) {
          try {
            const x = parseWatch(await youtube({ v: c.id }));
            d = { ...d, ...Object.fromEntries(Object.entries(x).filter(([, v]) => v != null && v !== false)) };
          } catch { /* tekrar */ }
        }
        details.push(d ? { ...c, ...d, title: d.title || c.title, channel: d.channel || c.channel } : { ...c, failed: true });
      }
    }),
  );

  // Maçları kapsayan videolar: en çok yeni maç kapsayan önce
  const withCov = details.map((d) => ({ ...d, cov: covered(ev, d) })).filter((d) => d.cov.length);
  const placed = [];
  const done = new Set();
  while (withCov.length) {
    withCov.sort((a, b) => b.cov.filter((m) => !done.has(m.key)).length - a.cov.filter((m) => !done.has(m.key)).length || (b.src === 'FTCScout') - (a.src === 'FTCScout'));
    const best = withCov.shift();
    const fresh = best.cov.filter((m) => !done.has(m.key));
    if (!fresh.length) break;
    fresh.forEach((m) => done.add(m.key));
    placed.push({ id: best.id, title: best.title, channel: best.channel, start: best.start, end: best.end, lengthSec: best.lengthSec, matches: best.cov.length, src: best.src });
  }
  const timed = (ev.matches || []).filter((m) => m.time).length;
  say(placed.length ? `${placed.length} video bulundu, ${done.size}/${timed} maç yerleştirildi` : 'Maç saatlerine uyan canlı yayın kaydı bulunamadı');
  const others = details.filter((d) => !placed.some((p) => p.id === d.id) && (d.src !== 'arama' || (titleScore(d.title, ev) >= 0.5 && /ftc|first|robot/i.test(d.title || '')))).map((d) => ({ id: d.id, title: d.title, channel: d.channel }));
  return { placed, others, log, coveredCount: done.size, timed };
}
