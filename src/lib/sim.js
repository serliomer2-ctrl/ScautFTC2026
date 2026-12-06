/**
 * Simülasyonlar (saf fonksiyonlar):
 *  - teamModel: bir takımın maç başı beklenen puanı (oto / TeleOp) – FTCScout OPR'ı, yoksa ölçekli scouting
 *  - simulateRankings: kalan eleme maçlarını Monte Carlo ile oynatıp final sıralama dağılımı
 *  - draft: ittifak seçimi (kaptanlar sırayla en değerli takımı seçer; elle girilen seçimler esas alınır)
 *  - checkRecords: oynanmış maçlarda bizim kayıtlar ↔ resmi skor
 */
import { matchPoints } from './analytics.js';

/* ---------- rastgele ---------- */
export function rng(seed = Date.now()) {
  let s = seed >>> 0 || 1;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}
export function gauss(r) {
  let u = 0;
  while (!u) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}

/* ---------- takım modeli ---------- */
/**
 * Bizim puan modelini resmi ölçeğe çeviren katsayı (OPR / scouting puanı).
 * 3+ takımda medyan oran kullanılır: hatalı/abartılı kayıtlı birkaç takım katsayıyı bozmasın.
 */
export function scaleFactor(stats, ftcTeams) {
  const ratios = [];
  let a = 0;
  let b = 0;
  for (const t of stats) {
    const o = ftcTeams[t.num]?.opr;
    if (o != null && o > 0 && t.points > 0) {
      ratios.push(o / t.points);
      a += o;
      b += t.points;
    }
  }
  if (ratios.length >= 3) {
    ratios.sort((x, y) => x - y);
    const k = ratios.length >> 1;
    return ratios.length % 2 ? ratios[k] : (ratios[k - 1] + ratios[k]) / 2;
  }
  return a > 0 && b > 0 ? a / b : 1;
}

/** { num, auto, tele, total, sigma, src } – maç başı beklenen katkı */
export function teamModel(num, ftcTeams, byNum, scale) {
  const f = ftcTeams[num];
  const t = byNum[num];
  if (f?.opr != null) {
    const auto = Math.max(0, f.oprAuto ?? f.opr * 0.2);
    const tele = Math.max(0, (f.opr ?? 0) - auto);
    return { num, auto, tele, total: auto + tele, sigma: Math.max(8, 0.3 * Math.max(0, f.opr)), src: 'ftc' };
  }
  if (t) {
    const auto = t.autoPts * scale;
    const tele = (t.telePts + t.endPts) * scale;
    return { num, auto, tele, total: auto + tele, sigma: Math.max(8, (t.sigma || 0) * scale), src: 'scout' };
  }
  return { num, auto: 0, tele: 0, total: 0, sigma: 15, src: 'none' };
}

/** İki ittifaklı maçın kazanma ihtimali (Monte Carlo yerine normal yaklaşım) */
export function winProb(redModels, blueModels) {
  const mu = (l) => l.reduce((s, m) => s + m.total, 0);
  const v = (l) => l.reduce((s, m) => s + m.sigma ** 2, 0);
  const z = (mu(redModels) - mu(blueModels)) / Math.sqrt(v(redModels) + v(blueModels) || 1);
  return 1 / (1 + Math.exp(-1.702 * z));
}

/* ---------- final sıralama tahmini ---------- */
/**
 * ev: loadEvent çıktısı. Sıralama: ortalama RP (galibiyet 3, beraberlik 1 + bonus RP'ler), eşitlikte TB1 (ort. cezasız puan).
 * Dönüş: [{ num, now, mean, best, worst, pTop4, pFirst, dist }]
 */
export function simulateRankings(ev, modelOf, iterations = 2000, seed = 42) {
  const teams = (ev?.teams || []).filter((t) => t.played != null);
  if (!teams.length) return null;
  const remaining = (ev.matches || []).filter((m) => m.level === 'Quals' && !m.played && m.red.teams.length && m.blue.teams.length);
  const base = Object.fromEntries(
    teams.map((t) => [t.number, { rp: (t.rp ?? 0) * (t.played || 0), tb: (t.tb1 ?? 0) * (t.played || 0), n: t.played || 0 }]),
  );
  const bonusRate = (nums) => {
    // ittifak bonus RP'si: iki takımın ilgili oranlarının ortalaması
    const keys = new Set(nums.flatMap((n) => Object.keys(teams.find((t) => t.number === n)?.bonus || {})));
    const out = {};
    for (const k of keys) {
      const v = nums.map((n) => teams.find((t) => t.number === n)?.bonus?.[k]).filter((x) => typeof x === 'number');
      out[k] = v.length ? Math.min(1, v.reduce((a, b) => a + b, 0) / v.length) : 0;
    }
    return out;
  };
  const pre = remaining.map((m) => ({
    red: m.red.teams,
    blue: m.blue.teams,
    rm: m.red.teams.map(modelOf),
    bm: m.blue.teams.map(modelOf),
    rb: bonusRate(m.red.teams),
    bb: bonusRate(m.blue.teams),
  }));
  const r = rng(seed);
  const acc = Object.fromEntries(teams.map((t) => [t.number, { sum: 0, best: 999, worst: 0, top4: 0, first: 0, dist: Array(teams.length + 1).fill(0) }]));
  for (let it = 0; it < iterations; it++) {
    const cur = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, { ...v }]));
    for (const m of pre) {
      const sc = (ms) => ms.reduce((s, x) => s + Math.max(0, x.total + gauss(r) * x.sigma), 0);
      const R = sc(m.rm);
      const B = sc(m.bm);
      const bonus = (rates) => Object.values(rates).reduce((s, p) => s + (r() < p ? 1 : 0), 0);
      const rRP = (R > B ? 3 : R === B ? 1 : 0) + bonus(m.rb);
      const bRP = (B > R ? 3 : R === B ? 1 : 0) + bonus(m.bb);
      for (const n of m.red) if (cur[n]) (cur[n].rp += rRP), (cur[n].tb += R), cur[n].n++;
      for (const n of m.blue) if (cur[n]) (cur[n].rp += bRP), (cur[n].tb += B), cur[n].n++;
    }
    const order = Object.entries(cur)
      .map(([k, v]) => [k, v.n ? v.rp / v.n : 0, v.n ? v.tb / v.n : 0])
      .sort((a, b) => b[1] - a[1] || b[2] - a[2]);
    order.forEach(([k], i) => {
      const a = acc[k];
      const rank = i + 1;
      a.sum += rank;
      a.best = Math.min(a.best, rank);
      a.worst = Math.max(a.worst, rank);
      if (rank <= 4) a.top4++;
      if (rank === 1) a.first++;
      a.dist[rank]++;
    });
  }
  return {
    remaining: remaining.length,
    iterations,
    rows: teams
      .map((t) => {
        const a = acc[t.number];
        return { num: t.number, now: t.rank, rpNow: t.rp, mean: a.sum / iterations, best: a.best, worst: a.worst, pTop4: a.top4 / iterations, pFirst: a.first / iterations, dist: a.dist };
      })
      .sort((a, b) => a.mean - b.mean),
  };
}

/* ---------- ittifak seçimi ---------- */
/**
 * ranked: sıralamaya göre takım numaraları (1. önce). value(n): seçim değeri (büyük = iyi).
 * picks: { [num]: allianceIndex } elle girilmiş gerçek seçimler (kaptanlık dahil sırayla uygulanır: pickLog).
 * pickLog: [{ alliance, team }] gerçek seçim sırası. Kalan seçimler tahmin edilir.
 * FTC: kaptanlar sırayla seçer; seçilen takım daha alttaki bir kaptan adayıysa kaptanlar bir yukarı kayar.
 * 3 kişilik ittifaklarda 2. tur ters sırayla (yılan).
 */
export function draft({ ranked, value, alliances = 4, size = 2, pickLog = [], declined = [] }) {
  const pool = ranked.filter((n) => !declined.includes(n));
  const caps = [];
  const teamsOf = Array.from({ length: alliances }, () => []);
  const taken = new Set();
  const nextCaptain = () => pool.find((n) => !taken.has(n));
  const steps = [];
  for (let round = 1; round < size; round++) {
    const order = round % 2 === 1 ? [...Array(alliances).keys()] : [...Array(alliances).keys()].reverse();
    for (const a of order) steps.push({ a, round });
  }
  let logI = 0;
  const out = [];
  for (const st of steps) {
    // Kaptanı sırası gelince belirle (önceki seçimler kaptanları kaydırmış olabilir)
    for (let a = 0; a <= st.a; a++) {
      if (!caps[a]) {
        const c = nextCaptain();
        if (!c) break;
        caps[a] = c;
        taken.add(c);
        teamsOf[a].push(c);
      }
    }
    if (!caps[st.a]) break;
    const real = pickLog[logI] && pickLog[logI].alliance === st.a ? pickLog[logI] : null;
    let pick;
    if (real && !taken.has(real.team)) {
      pick = real.team;
      logI++;
    } else {
      const avail = pool.filter((n) => !taken.has(n));
      if (!avail.length) break;
      pick = avail.sort((x, y) => value(y) - value(x))[0];
    }
    taken.add(pick);
    teamsOf[st.a].push(pick);
    out.push({ alliance: st.a, round: st.round, team: pick, real: !!real, captain: caps[st.a] });
  }
  return { captains: caps, alliances: teamsOf, steps: out, nextIndex: logI, left: pool.filter((n) => !taken.has(n)) };
}

/* ---------- maç kaydı doğrulama ---------- */
const normLabel = (m) => String(m || '').toUpperCase().replace(/[\s-]/g, '');
export function checkRecords(ev, records, scoring, scale) {
  const out = [];
  const byLabel = new Map((ev?.matches || []).map((m) => [normLabel(m.label), m]));
  const seen = new Map();
  for (const r of records) {
    const lbl = normLabel(/^\d+$/.test(String(r.match?.matchNumber)) ? `Q${r.match.matchNumber}` : r.match?.matchNumber);
    const m = byLabel.get(lbl);
    if (!m) continue;
    const team = String(r.match.teamNumber);
    const side = m.red.teams.includes(team) ? 'red' : m.blue.teams.includes(team) ? 'blue' : null;
    if (!side) {
      out.push({ kind: 'team', r, m, msg: `#${team} bu maçta yok (Kırmızı ${m.red.teams.join('+')} · Mavi ${m.blue.teams.join('+')}) – takım ya da maç numarası yanlış girilmiş olabilir` });
      continue;
    }
    if (r.match.alliance && r.match.alliance !== side)
      out.push({ kind: 'color', r, m, msg: `#${team} bu maçta ${side === 'red' ? 'Kırmızı' : 'Mavi'} ittifakta, kayıtta ${r.match.alliance === 'red' ? 'Kırmızı' : 'Mavi'} seçilmiş` });
    if (!m.played || m[side].scoreNp == null) continue;
    const k = `${lbl}|${side}`;
    if (!seen.has(k)) seen.set(k, { m, side, recs: new Map() });
    seen.get(k).recs.set(team, r);
  }
  // İttifakın iki robotu da kayıtlıysa toplamı resmi (cezasız) skorla karşılaştır
  for (const { m, side, recs } of seen.values()) {
    if (recs.size < m[side].teams.length) continue;
    const ours = [...recs.values()].reduce((s, r) => s + matchPoints(r, scoring).total, 0) * scale;
    const real = m[side].scoreNp;
    const diff = ours - real;
    if (Math.abs(diff) >= Math.max(20, 0.35 * real))
      out.push({ kind: 'score', m, side, recs: [...recs.values()], ours, real, diff, msg: `${m.label} ${side === 'red' ? 'Kırmızı' : 'Mavi'}: bizim kayıtlar ≈${Math.round(ours)} · resmi ${real} (${diff > 0 ? '+' : ''}${Math.round(diff)})` });
  }
  const checked = seen.size;
  return { issues: out, checked };
}
