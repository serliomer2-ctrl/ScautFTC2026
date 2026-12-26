/**
 * FTCScout REST API (https://api.ftcscout.org/rest/v1) – anahtar gerektirmez, CORS açık.
 * Kullanılan uçlar (doğrulandı):
 *   GET /events/search/{season}?searchText=..&limit=..   → etkinlik listesi
 *   GET /events/{season}/{code}/matches                  → maç programı + skorlar
 *   GET /events/{season}/{code}/teams                    → etkinlikteki takımlar + sıralama
 * Skor alanları sezona göre değişir; burada sezondan bağımsız olanlar kullanılır:
 *   totalPoints, totalPointsNp, autoPoints, dcPoints.
 * Son başarılı cevap cihazda saklanır → internet yokken de program görüntülenir.
 * The Orange Alliance entegrasyonu eklenmedi (servisin güncel durumu doğrulanamadı).
 */
const BASE = 'https://api.ftcscout.org/rest/v1';
const CACHE_KEY = (s, c) => `bb2.ftcscout.${s}.${c}`;

/**
 * Zaman aşımı + geçici hatalarda (429/5xx/ağ) yeniden deneme.
 * FTCScout yarışma günlerinde yoğunken bir cevabı ~1 dakikada verebiliyor (sonra önbellekten hızlı gelir),
 * bu yüzden bekleme süresi uzun tutulur; zaman aşımında bir kez daha denenir (o arada FTCScout önbelleğe almış olur).
 */
async function get(path, tries = 3, timeoutMs = 75000) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
    let res;
    try {
      res = await fetch(BASE + path, { cache: 'no-store', signal: ctl?.signal });
    } catch (e) {
      if (timer) clearTimeout(timer);
      const timeout = e?.name === 'AbortError';
      lastErr = new Error(timeout ? 'FTCScout çok yavaş cevap veriyor (yoğun) – birazdan tekrar deneyin' : 'FTCScout’a ulaşılamadı (internet yok mu?)');
      if (timeout && i >= 1) break; // iki uzun bekleme yeterli
      await new Promise((r) => setTimeout(r, 700 * 2 ** i));
      continue;
    }
    if (timer) clearTimeout(timer);
    if (res.status === 404) throw new Error('Etkinlik bulunamadı – sezon yılını ve etkinlik kodunu kontrol edin');
    if (res.status === 429 || res.status >= 500) {
      lastErr = new Error(`FTCScout şu an meşgul (${res.status}) – birazdan tekrar deneyin`);
      await new Promise((r) => setTimeout(r, 1500 * 2 ** i));
      continue;
    }
    if (!res.ok) throw new Error(`FTCScout hatası (${res.status})`);
    return res.json();
  }
  throw lastErr || new Error('FTCScout’a ulaşılamadı');
}

/** Ülke adı yazılırsa bölge koduyla da aranır (ör. "Türkiye" → TR); arama metni etkinlik adında geçer */
const REGION_ALIASES = {
  tr: 'TR', turkey: 'TR', turkiye: 'TR',
  // Türkiye'deki etkinliklerde "şehir" alanı çoğu zaman ilçedir (Eyüpsultan, Tuzla…) → il adı bölgeyle aranır
  istanbul: 'TR', ankara: 'TR', izmir: 'TR', bursa: 'TR', antalya: 'TR', kocaeli: 'TR', konya: 'TR',
  eskisehir: 'TR', gaziantep: 'TR', adana: 'TR', kayseri: 'TR', samsun: 'TR', trabzon: 'TR', mersin: 'TR',
};
const norm = (t) => String(t || '').trim().toLocaleLowerCase('tr').replace(/ı/g, 'i').replace(/ş/g, 's').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ö/g, 'o').replace(/ç/g, 'c');

export async function searchEvents(season, text) {
  const q = String(text || '').trim();
  const region = REGION_ALIASES[norm(q)] || (/^[A-Za-z]{2}$/.test(q) ? q.toUpperCase() : null);
  const calls = [get(`/events/search/${season}?limit=50${q ? `&searchText=${encodeURIComponent(q)}` : ''}`)];
  if (region) calls.push(get(`/events/search/${season}?limit=100&region=${region}`).catch(() => []));
  const lists = await Promise.all(calls);
  const seen = new Map();
  for (const e of [...(lists[1] || []), ...lists[0]]) if (!seen.has(e.code)) seen.set(e.code, e);
  const nq = norm(q);
  const hit = (e) => {
    if (!q) return 0;
    if (region) return e.regionCode === region || String(e.regionCode || '').startsWith(region) ? 0 : 1; // ülke araması: yalnızca bölge kodu
    return [e.name, e.city, e.venue, e.address, e.state, e.code].some((v) => norm(v).includes(nq)) ? 0 : 1;
  };
  const all = [...seen.values()];
  // Gerçek eşleşme varsa FTCScout'un alakasız bulanık sonuçlarını gösterme
  const pool = all.some((e) => hit(e) === 0) ? all.filter((e) => hit(e) === 0) : all;
  const today = new Date().toISOString().slice(0, 10);
  // Devam eden / yaklaşan etkinlikler üstte (yakın tarih önce), sonra geçmişler (yeniden eskiye)
  const when = (e) => ((e.end || e.start || '') >= today ? 0 : 1);
  return pool
    .sort((a, b) =>
      when(a) - when(b) ||
      (when(a) === 0 ? (a.start || '').localeCompare(b.start || '') : (b.start || '').localeCompare(a.start || '')),
    )
    .slice(0, 40);
}

const levelPrefix = (lvl) => ({ Quals: 'Q', Semis: 'SF', Finals: 'F', DoubleElim: 'P', Playoffs: 'P' }[lvl] || (lvl || 'M').slice(0, 2));

/** API maçını uygulamanın kullandığı sade biçime çevirir */
export function normalizeMatch(m) {
  const side = (color) => {
    const teams = (m.teams || [])
      .filter((t) => t.alliance === color)
      .sort((a, b) => String(a.station).localeCompare(String(b.station)))
      .map((t) => String(t.teamNumber));
    const s = m.scores?.[color.toLowerCase()];
    // Robot bazlı resmi alanlar: adı 1/2 ile biten sayısal alanlar (ör. autoParkPoints1 → 1. istasyon)
    const robots = teams.map((_, i) =>
      s
        ? Object.fromEntries(
            Object.entries(s)
              .filter(([k, v]) => typeof v === 'number' && new RegExp(`\\D${i + 1}$`).test(k))
              .map(([k, v]) => [k.slice(0, -1), v]),
          )
        : null,
    );
    return {
      teams,
      score: s?.totalPoints ?? null,
      scoreNp: s?.totalPointsNp ?? null,
      auto: s?.autoPoints ?? null,
      tele: s?.dcPoints ?? null,
      pen: s?.penaltyPointsByOpp ?? null,
      bonusRp: s ? Object.keys(s).filter((k) => /Rp$/.test(k) && s[k] === true) : [],
      robots: s ? robots : null,
    };
  };
  return {
    key: `${m.tournamentLevel}-${m.series}-${m.id}`,
    label: `${levelPrefix(m.tournamentLevel)}${m.tournamentLevel === 'Quals' ? m.id : `${m.series || ''}-${m.id}`}`,
    level: m.tournamentLevel,
    series: m.series ?? 0,
    played: !!m.hasBeenPlayed,
    time: m.actualStartTime || m.scheduledStartTime || null,
    red: side('Red'),
    blue: side('Blue'),
  };
}

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 10) / 10 : null);

/** Strateji ekranlarında son seçilen etkinlik */
export const LAST_EVENT_KEY = 'bb2.event.last';
export function lastEventPref() {
  try {
    return JSON.parse(localStorage.getItem(LAST_EVENT_KEY)) || {};
  } catch {
    return {};
  }
}

export async function loadEvent(season, code, { quiet = false } = {}) {
  const c = code.trim().toUpperCase();
  // Üç istek birbirinden bağımsız: biri yavaş/başarısız olsa da gelenler kullanılır
  const [mR, tR, iR] = await Promise.allSettled([
    get(`/events/${season}/${c}/matches`),
    get(`/events/${season}/${c}/teams`),
    get(`/events/${season}/${c}`),
  ]);
  const cached = cachedEvent(season, c);
  const firstErr = [mR, tR, iR].find((r) => r.status === 'rejected')?.reason;
  if (mR.status === 'rejected' && tR.status === 'rejected' && iR.status === 'rejected') throw firstErr;
  // Bulunamadı hatası (yanlış kod) önbellekle örtülmesin
  if (mR.status === 'rejected' && /bulunamadı/.test(mR.reason?.message || '') && !cached) throw mR.reason;

  const matches = mR.status === 'fulfilled' ? (mR.value || []).map(normalizeMatch).sort((a, b) => (a.time || '').localeCompare(b.time || '')) : null;
  const teams = tR.status === 'fulfilled'
    ? (tR.value || [])
        .map((t) => ({
          number: String(t.teamNumber),
          rank: t.stats?.rank ?? null,
          wins: t.stats?.wins,
          losses: t.stats?.losses,
          ties: t.stats?.ties,
          // İttifak seçimi için resmi istatistikler (cezasız puanlar)
          played: t.stats?.qualMatchesPlayed ?? null,
          rp: t.stats?.rp ?? null,
          opr: num(t.stats?.opr?.totalPointsNp),
          oprAuto: num(t.stats?.opr?.autoPoints),
          oprDc: num(t.stats?.opr?.dcPoints),
          avg: num(t.stats?.avg?.totalPointsNp),
          tb1: t.stats?.tb1 ?? null,
          tb2: t.stats?.tb2 ?? null,
          // Sezona özgü bonus RP oranları (maç başına ortalama, ör. swarmRp) – sıralama simülasyonu için
          bonus: Object.fromEntries(Object.entries(t.stats?.avg || {}).filter(([k, v]) => /Rp$/.test(k) && typeof v === 'number')),
        }))
        .sort((a, b) => (a.rank ?? 999) - (b.rank ?? 999) || Number(a.number) - Number(b.number))
    : null;
  const info = iR.status === 'fulfilled' ? iR.value : null;
  const missing = [matches ? null : 'maçlar', teams ? null : 'takımlar'].filter(Boolean);
  const data = {
    season,
    code: c,
    name: info?.name || cached?.name || null,
    start: info?.start || cached?.start || null,
    end: info?.end || cached?.end || null,
    hasMatches: info ? !!info.hasMatches : cached?.hasMatches ?? null,
    // Resmi yayın linkleri (etkinlik videosu otomatik bulma için)
    streams: info ? [info.liveStreamURL, ...(info.webcasts || []).map((w) => w?.url || w), ...Object.values(info.livestreamsByDay || {}).flat()].filter((x) => typeof x === 'string' && x) : cached?.streams || [],
    timezone: info?.timezone || cached?.timezone || null,
    fetchedAt: new Date().toISOString(),
    // Gelmeyen kısım için son kayıtlı hali kullan
    matches: matches ?? cached?.matches ?? [],
    teams: teams ?? cached?.teams ?? [],
    partial: missing.length ? `${missing.join(' ve ')} FTCScout'tan alınamadı (${firstErr?.message || 'yavaş'})${cached ? ' – son kayıtlı hali gösteriliyor' : ''}` : null,
  };
  try {
    localStorage.setItem(CACHE_KEY(season, c), JSON.stringify({ ...data, partial: null }));
  } catch { /* depolama dolu */ }
  // Aynı sayfadaki diğer FTCScout bileşenleri de güncellensin
  if (!quiet) try {
    window.dispatchEvent(new CustomEvent('bb-ftc-event', { detail: data }));
  } catch { /* ortam desteklemiyor */ }
  return data;
}

export function cachedEvent(season, code) {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY(season, code.trim().toUpperCase())));
  } catch {
    return null;
  }
}

/* ---------------- takım sezon geçmişi ---------------- */
const TEAM_KEY = (s, n) => `bb2.ftcteam.${s}.${n}`;
export function cachedTeamSeason(season, teamNo) {
  try {
    return JSON.parse(localStorage.getItem(TEAM_KEY(season, String(teamNo))));
  } catch {
    return null;
  }
}

/**
 * Bir takımın sezonu: bilgiler (ad, şehir, çaylak yılı), dünya geneli OPR sıralaması (quick-stats)
 * ve sezondaki etkinlikleri (her birinde sıra, G-M-B, OPR).
 */
export async function loadTeamSeason(season, teamNo) {
  const n = String(teamNo).replace(/\D/g, '');
  const [iR, qR, eR] = await Promise.allSettled([
    get(`/teams/${n}`, 2),
    get(`/teams/${n}/quick-stats?season=${season}`, 2),
    get(`/teams/${n}/events/${season}`, 2),
  ]);
  if ([iR, qR, eR].every((r) => r.status === 'rejected')) throw iR.reason;
  const evs = eR.status === 'fulfilled' ? eR.value || [] : [];
  // Etkinlik adları: önce cihazdaki kayıt, yoksa FTCScout (en fazla 8)
  const infos = await Promise.allSettled(
    evs.slice(0, 8).map((e) => {
      const c = cachedEvent(season, e.eventCode);
      return c?.name ? Promise.resolve(c) : get(`/events/${season}/${e.eventCode}`, 1);
    }),
  );
  const i = iR.status === 'fulfilled' ? iR.value : null;
  const q = qR.status === 'fulfilled' ? qR.value : null;
  const part = (x) => (x ? { value: num(x.value), rank: x.rank ?? null } : null);
  const data = {
    season,
    number: n,
    fetchedAt: new Date().toISOString(),
    info: i ? { name: i.name, city: i.city, country: i.country, school: i.schoolName, rookieYear: i.rookieYear } : null,
    quick: q ? { tot: part(q.tot), auto: part(q.auto), dc: part(q.dc), eg: part(q.eg), count: q.count ?? null } : null,
    events: evs
      .map((e, k) => {
        const inf = infos[k]?.status === 'fulfilled' ? infos[k].value : null;
        const s = e.stats || {};
        return {
          code: e.eventCode,
          name: inf?.name || null,
          start: inf?.start || null,
          remote: !!e.isRemote,
          rank: s.rank ?? null,
          wins: s.wins,
          losses: s.losses,
          ties: s.ties,
          played: s.qualMatchesPlayed ?? null,
          opr: num(s.opr?.totalPointsNp),
          avg: num(s.avg?.totalPointsNp),
          // Puan kalemlerine göre OPR (sezona özgü alanlar, ör. autoArtifactPoints)
          oprParts: Object.fromEntries(Object.entries(s.opr || {}).filter(([, v]) => typeof v === 'number').map(([k, v]) => [k, num(v)])),
          high: num(s.max?.totalPointsNp ?? s.max?.totalPoints),
        };
      })
      .sort((a, b) => (a.start || '9').localeCompare(b.start || '9')),
  };
  try {
    localStorage.setItem(TEAM_KEY(season, n), JSON.stringify(data));
  } catch { /* dolu */ }
  return data;
}

/* ---------------- takım adları (etkinlik gezgini için, hafif önbellek) ---------------- */
const NAMES_KEY = 'bb2.ftcnames';
export function cachedTeamNames() {
  try {
    return JSON.parse(localStorage.getItem(NAMES_KEY)) || {};
  } catch {
    return {};
  }
}
/** Verilen takımların adlarını (ve şehir, logo) FTCScout'tan alır; önbellekte olanları tekrar istemez */
export async function loadTeamNames(numbers, onProgress) {
  const cache = cachedTeamNames();
  const todo = [...new Set(numbers.map(String))].filter((n) => !cache[n]);
  let i = 0;
  const worker = async () => {
    while (i < todo.length) {
      const n = todo[i++];
      try {
        const t = await get(`/teams/${n}`, 2, 30000);
        cache[n] = { name: t.name || '', city: t.city || '', school: t.schoolName || '', rookie: t.rookieYear || null, avatar: t.avatar || null };
      } catch { /* bu takım atlanır */ }
      onProgress?.({ ...cache });
    }
  };
  await Promise.all([worker(), worker(), worker(), worker(), worker()]);
  try {
    localStorage.setItem(NAMES_KEY, JSON.stringify(cache));
  } catch { /* dolu */ }
  return cache;
}

/* ---------------- ödüller ve geçmiş sezonlar ---------------- */
function cacheGet(k) {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
}
function cacheSet(k, v) {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch { /* dolu */ }
}
export const cachedTeamAwards = (n) => cacheGet(`bb2.ftcaw.${n}`);
/** Takımın bütün sezonlardaki ödülleri */
export async function loadTeamAwards(n) {
  const list = (await get(`/teams/${n}/awards`, 2)) || [];
  const out = list.map((a) => ({ season: a.season, event: a.eventCode, type: a.type, place: a.placement, person: a.personName || null }));
  cacheSet(`bb2.ftcaw.${n}`, out);
  return out;
}
export const cachedEventAwards = (s, c) => cacheGet(`bb2.ftcevaw.${s}.${c}`);
export async function loadEventAwards(season, code) {
  const list = (await get(`/events/${season}/${code}/awards`, 2)) || [];
  const out = list.map((a) => ({ team: String(a.teamNumber), type: a.type, place: a.placement, person: a.personName || null }));
  cacheSet(`bb2.ftcevaw.${season}.${code}`, out);
  return out;
}
export const cachedPastSeasons = (n) => cacheGet(`bb2.ftcpast.${n}`);
/** Takımın geçmiş sezonları: dünya OPR sırası, etkinlik sayısı, G-M-B, en iyi sıra */
export async function loadPastSeasons(n, fromYear, toYear) {
  const years = [];
  for (let y = toYear; y >= fromYear && years.length < 8; y--) years.push(y);
  const rows = await Promise.all(
    years.map(async (y) => {
      const [q, e] = await Promise.allSettled([get(`/teams/${n}/quick-stats?season=${y}`, 1), get(`/teams/${n}/events/${y}`, 1)]);
      const qs = q.status === 'fulfilled' ? q.value : null;
      const evs = e.status === 'fulfilled' ? e.value || [] : [];
      if (!qs && !evs.length) return null;
      const sum = evs.reduce((a, x) => ({ w: a.w + (x.stats?.wins || 0), l: a.l + (x.stats?.losses || 0), t: a.t + (x.stats?.ties || 0) }), { w: 0, l: 0, t: 0 });
      const ranks = evs.map((x) => x.stats?.rank).filter((r) => r != null);
      return {
        season: y,
        opr: num(qs?.tot?.value),
        rank: qs?.tot?.rank ?? null,
        count: qs?.count ?? null,
        events: evs.length,
        ...sum,
        best: ranks.length ? Math.min(...ranks) : null,
      };
    }),
  );
  const out = rows.filter(Boolean);
  cacheSet(`bb2.ftcpast.${n}`, out);
  return out;
}
