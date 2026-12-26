/**
 * OPR ile maç tahmini: ittifak puanı ≈ takımların OPR toplamı (cezasız).
 * Kazanma ihtimali, etkinlikte oynanmış maçlardaki tahmin hatasının dağılımından (normal dağılım) hesaplanır.
 */

/** Standart normal dağılım fonksiyonu (Abramowitz–Stegun yaklaşımı) */
function phi(x) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

const oprMap = (ev) => Object.fromEntries((ev?.teams || []).map((t) => [t.number, t.opr]));

export function allianceGuess(teams, opr) {
  const v = teams.map((t) => opr[t]);
  if (!v.length || v.some((x) => x == null)) return null;
  return Math.round(v.reduce((a, b) => a + b, 0));
}

/** Etkinlikte tahmin hatasının standart sapması (ittifak puanı başına) */
export function eventSigma(ev) {
  const opr = oprMap(ev);
  const errs = [];
  for (const m of ev?.matches || []) {
    if (!m.played || m.red.score == null) continue;
    for (const side of [m.red, m.blue]) {
      const g = allianceGuess(side.teams, opr);
      // Skor cezalı olabilir; cezayı çıkararak karşılaştır
      if (g != null) errs.push(side.score - (side.pen || 0) - g);
    }
  }
  if (errs.length < 6) return 30;
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  return Math.max(8, Math.sqrt(errs.reduce((a, b) => a + (b - mean) ** 2, 0) / errs.length));
}

/** { red, blue, pRed } – kırmızının kazanma ihtimali 0–1 */
export function predictTeams(redTeams, blueTeams, ev, sigma = eventSigma(ev)) {
  const opr = oprMap(ev);
  const red = allianceGuess(redTeams, opr);
  const blue = allianceGuess(blueTeams, opr);
  if (red == null || blue == null) return null;
  const pRed = phi((red - blue) / (sigma * Math.SQRT2));
  return { red, blue, pRed };
}
export const predictMatch = (m, ev, sigma) => predictTeams(m.red.teams, m.blue.teams, ev, sigma);

/** Etkinliğin tahmin isabeti: oynanmış maçlarda kazananı doğru bilme oranı */
export function predictionAccuracy(ev) {
  const sigma = eventSigma(ev);
  let n = 0;
  let ok = 0;
  for (const m of ev?.matches || []) {
    if (!m.played || m.red.score == null || m.red.score === m.blue.score) continue;
    const p = predictMatch(m, ev, sigma);
    if (!p || p.red === p.blue) continue;
    n++;
    if (p.red > p.blue === m.red.score > m.blue.score) ok++;
  }
  return n ? { n, ok, pct: Math.round((ok / n) * 100) } : null;
}
