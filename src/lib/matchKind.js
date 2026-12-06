/**
 * Maç türü: pratik / eleme (qualification) / playoff.
 * FTCScout pratik maçlarını yayımlamaz; pratik maçları uygulama maç numarasından tanır:
 *   P3, P-3, PR3, PRAC 3, PRACTICE3, PRATİK 3, ANT3, ANTRENMAN 3  → pratik
 *   3, Q3, Q-3                                                    → eleme
 *   P1-2 (FTCScout playoff etiketi), SF1-1, F1, M2, E1 …          → playoff
 */
const norm = (m) => String(m ?? '').trim().toLocaleUpperCase('tr').replace(/İ/g, 'I');
const PRACTICE = /^(P-?\d+|(PR|PRAC|PRACTICE|PRAT|PRATIK|ANT|ANTRENMAN)[\s-]*\d*)$/;

export function matchKind(m) {
  const s = norm(m);
  if (!s) return 'unknown';
  if (PRACTICE.test(s)) return 'practice';
  if (/^Q?[\s-]*\d+$/.test(s)) return 'qual';
  return 'playoff';
}
export const isPractice = (m) => matchKind(m) === 'practice';

/** Maç numarası kutusuna yazılanı türüne göre biçimler: pratikte "3" → "P3", elemede "3" → "Q3" */
export function formatMatchInput(v, practice) {
  const s = String(v || '').toUpperCase().slice(0, 10);
  if (/^\d+$/.test(s)) return `${practice ? 'P' : 'Q'}${s}`;
  return s;
}

/** Pratik ↔ eleme geçişi: numarayı koruyarak öneki değiştirir */
export function switchKind(m, practice) {
  const digits = String(m || '').replace(/\D/g, '');
  if (!digits) return practice ? 'P' : '';
  return `${practice ? 'P' : 'Q'}${digits}`;
}
