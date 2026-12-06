/**
 * Playoff (çift eleme) ağacı simülasyonu.
 * Kaynaklar: 'A3' = 3. ittifak, 'W2' = 2. maçın galibi, 'L2' = 2. maçın mağlubu. Son maç finaldir.
 *  - 4 ittifak: FTC standart çift eleme ağacı
 *  - 6 ittifak: FTCScout'taki gerçek etkinlik verisinden çıkarılan ağaç (TREYQ1)
 *  - 2 ittifak: yalnızca final
 */
import { gauss, rng } from './sim.js';

export const BRACKETS = {
  2: [['A1', 'A2']],
  4: [['A1', 'A4'], ['A2', 'A3'], ['L1', 'L2'], ['W1', 'W2'], ['L4', 'W3'], ['W4', 'W5']],
  6: [['A4', 'A5'], ['A3', 'A6'], ['A1', 'W1'], ['A2', 'W2'], ['L3', 'L2'], ['L4', 'L1'], ['W3', 'W4'], ['W6', 'W5'], ['L7', 'W8'], ['W7', 'W9']],
};
export const supported = (n) => !!BRACKETS[n];

/** Hangi maçlar alt tur (kaybeden elenir)? Bir ittifakın 2. mağlubiyeti elenmesidir. */
const LABEL = (i, n) => (i === n - 1 ? 'Final' : `M${i + 1}`);
export const matchLabel = LABEL;

/** FTCScout playoff maçlarından gerçek ittifakları ve sonuçları çıkar */
export function realPlayoffs(ev, n) {
  const br = BRACKETS[n];
  if (!br) return null;
  const po = (ev?.matches || []).filter((m) => m.level && m.level !== 'Quals');
  if (!po.length) return null;
  if (po.some((m) => (m.series || 0) > br.length)) return { alliances: null, winners: {} };
  const bySeries = new Map();
  for (const m of po) {
    const s = m.series || 0;
    if (!bySeries.has(s)) bySeries.set(s, []);
    bySeries.get(s).push(m);
  }
  const alliances = Array(n).fill(null);
  const winners = {};
  br.forEach(([r, b], i) => {
    const ms = bySeries.get(i + 1);
    if (!ms?.length) return;
    const first = ms[0];
    if (r[0] === 'A') alliances[+r.slice(1) - 1] = first.red.teams;
    if (b[0] === 'A') alliances[+b.slice(1) - 1] = first.blue.teams;
    // Seride oynanan son maç (berabere tekrarları dahil) sonucu belirler; finalde çoğunluk
    const played = ms.filter((m) => m.played && m.red.score != null);
    if (!played.length) return;
    if (i === br.length - 1) {
      const rw = played.filter((m) => m.red.score > m.blue.score).length;
      const bw = played.filter((m) => m.blue.score > m.red.score).length;
      if (rw >= 2 || bw >= 2 || (played.length === 1 && rw + bw === 1)) winners[i] = rw > bw ? 'red' : 'blue';
    } else {
      const last = played[played.length - 1];
      if (last.red.score !== last.blue.score) winners[i] = last.red.score > last.blue.score ? 'red' : 'blue';
    }
  });
  if (!alliances.every(Boolean)) return { alliances: null, winners };
  // Ağaç boyutu doğru mu? (6 ittifaklı etkinlikte 4'lük ağaç da "dolu" görünebilir)
  // 1) Kaptan sırası: k. ittifakın en iyi sıralı takımı, sonrakilerden daha iyi sıralı olmalı.
  const rankOf = Object.fromEntries((ev.teams || []).map((t) => [String(t.number), t.rank]));
  const best = alliances.map((a) => Math.min(...a.map((t) => rankOf[t] ?? Infinity)));
  if (best.every(Number.isFinite) && best.some((b, k) => k > 0 && b <= best[k - 1])) return { alliances: null, winners };
  // 2) Sonraki seriler W/L kaynaklarıyla tutarlı olmalı.
  const key = (a) => [...a].sort().join(',');
  const W = [];
  const L = [];
  const ok = br.every(([r, b], i) => {
    const res = (src) => (src[0] === 'A' ? +src.slice(1) - 1 : src[0] === 'W' ? W[+src.slice(1) - 1] : L[+src.slice(1) - 1]);
    const a = res(r);
    const c = res(b);
    const ms = bySeries.get(i + 1);
    if (ms?.length && a != null && c != null) {
      if (key(ms[0].red.teams) !== key(alliances[a]) || key(ms[0].blue.teams) !== key(alliances[c])) return false;
    }
    if (winners[i] && a != null && c != null) {
      W[i] = winners[i] === 'red' ? a : c;
      L[i] = winners[i] === 'red' ? c : a;
    }
    return true;
  });
  return ok ? { alliances, winners } : { alliances: null, winners };
}

/**
 * alliances: [[takım...], ...] (1. ittifak önce). modelOf(n) → { total, sigma }.
 * opts.finalBestOf3: final 3'te 2; opts.winners: { maçIndex: 'red'|'blue' } bilinen sonuçlar.
 */
export function simulateBracket(alliances, modelOf, { iterations = 3000, finalBestOf3 = false, winners = {}, seed = 7 } = {}) {
  const n = alliances.length;
  const br = BRACKETS[n];
  if (!br) return null;
  const r = rng(seed);
  const models = alliances.map((a) => a.map(modelOf));
  const play = (ai, bi) => {
    const s = (ms) => ms.reduce((t, m) => t + Math.max(0, m.total + gauss(r) * m.sigma), 0);
    const A = s(models[ai]);
    const B = s(models[bi]);
    return A === B ? r() < 0.5 : A > B;
  };
  const champ = Array(n).fill(0);
  const finals = Array(n).fill(0);
  const appear = br.map(() => ({ red: Array(n).fill(0), blue: Array(n).fill(0), win: Array(n).fill(0) }));
  const losses = Array(n).fill(0).map(() => Array(br.length + 1).fill(0)); // elendiği maç
  for (let it = 0; it < iterations; it++) {
    const W = [];
    const L = [];
    const res = (src) => (src[0] === 'A' ? +src.slice(1) - 1 : src[0] === 'W' ? W[+src.slice(1) - 1] : L[+src.slice(1) - 1]);
    const lossCount = Array(n).fill(0);
    br.forEach(([rs, bs], i) => {
      const a = res(rs);
      const b = res(bs);
      let redWins;
      if (winners[i]) redWins = winners[i] === 'red';
      else if (i === br.length - 1 && finalBestOf3) {
        let x = 0;
        let y = 0;
        while (x < 2 && y < 2) play(a, b) ? x++ : y++;
        redWins = x === 2;
      } else redWins = play(a, b);
      W[i] = redWins ? a : b;
      L[i] = redWins ? b : a;
      appear[i].red[a]++;
      appear[i].blue[b]++;
      appear[i].win[W[i]]++;
      lossCount[L[i]]++;
      if (i === br.length - 1) {
        finals[a]++;
        finals[b]++;
        champ[W[i]]++;
        losses[L[i]][i]++;
      } else if (lossCount[L[i]] >= 2 || br.slice(i + 1).every(([x, y]) => x !== `L${i + 1}` && y !== `L${i + 1}`)) losses[L[i]][i]++;
    });
  }
  return {
    n,
    iterations,
    bracket: br,
    alliances: alliances.map((a, i) => ({ i, teams: a, champ: champ[i] / iterations, final: finals[i] / iterations })),
    matches: br.map(([rs, bs], i) => ({
      i,
      label: LABEL(i, br.length),
      rs,
      bs,
      known: winners[i] || null,
      red: appear[i].red.map((c, k) => ({ k, p: c / iterations })).filter((x) => x.p > 0).sort((x, y) => y.p - x.p),
      blue: appear[i].blue.map((c, k) => ({ k, p: c / iterations })).filter((x) => x.p > 0).sort((x, y) => y.p - x.p),
      win: appear[i].win.map((c, k) => ({ k, p: c / iterations })).filter((x) => x.p > 0).sort((x, y) => y.p - x.p),
    })),
  };
}
