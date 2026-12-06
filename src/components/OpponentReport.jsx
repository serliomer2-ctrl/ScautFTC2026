import React from 'react';
import { ABILITIES } from '../schema.js';

/**
 * Sıradaki maç için tek sayfalık, yazdırılabilir rakip raporu (🖨 → "PDF olarak kaydet").
 * Kaynak: bizim scouting verimiz (brifing özeti) + FTCScout resmi istatistikleri.
 */
const f1 = (v) => (v == null || !Number.isFinite(v) ? '—' : Math.round(v * 10) / 10);
const pct = (v) => (v == null ? '—' : `%${Math.round(v * 100)}`);
const PH = { autoPts: 'Otonom', telePts: 'TeleOp', endPts: 'Endgame' };

function TeamBlock({ n, role, b, f, pit }) {
  const t = b?.t;
  const phases = t ? Object.keys(PH).sort((x, y) => t[y] - t[x]) : [];
  const can = t ? ABILITIES.filter((a) => (t.abilities?.[a.key] ?? 0) >= 0.5).map((a) => a.label.replace(/ yapabiliyor| alabiliyor| çalabiliyor/, '')) : [];
  return (
    <section className="rounded-xl border-2 border-line p-3">
      <div className="flex items-baseline gap-2">
        <span className="text-2xl font-black">#{n}</span>
        <span className="font-semibold">{t?.name || pit?.team?.name || ''}</span>
        <span className="ml-auto rounded-full bg-raised px-2 py-0.5 text-xs font-bold">{role}</span>
      </div>
      {f && (
        <p className="mt-1 text-sm">
          <b>Resmi (FTCScout):</b> {f.rank ? `${f.rank}. sıra` : ''} · {f.wins ?? 0}-{f.losses ?? 0}-{f.ties ?? 0} · OPR <b>{f1(f.opr)}</b> (oto {f1(f.oprAuto)} / TeleOp {f1(f.oprDc)}){f.avg != null ? ` · ort. ittifak skoru ${f1(f.avg)}` : ''}
        </p>
      )}
      {t ? (
        <div className="mt-1 grid gap-0.5 text-sm">
          <p><b>Scouting:</b> ort {f1(t.points)} p ({t.n} maç) · Oto {f1(t.autoPts)} / TeleOp {f1(t.telePts)} / Endgame {f1(t.endPts)}</p>
          <p><b>Güçlü:</b> {b.danger || PH[phases[0]]} · <b>Zayıf:</b> {PH[phases[phases.length - 1]]}</p>
          <p><b>Otonom:</b> {pct(t.autoRate)} yapıyor, başarı {pct(t.autoSuccess)} · başlangıç {b.start} · {b.route}</p>
          <p><b>Endgame Flower:</b> {pct(t.flowerRate)} · <b>Sürücü:</b> {t.driver ? `${f1(t.driver)}/5` : '—'} · <b>Yapabildikleri:</b> {can.join(', ') || '—'}</p>
          {t.pit?.drivetrain && <p><b>Robot:</b> {t.pit.drivetrain}{t.pit.intake ? ` · ${t.pit.intake}` : ''}</p>}
          {b.warns?.length > 0 && <p className="font-bold text-bad">⚠ {b.warns.join(' · ')}</p>}
        </div>
      ) : (
        <p className="mt-1 text-sm text-muted">Scouting verisi yok{f ? '; yalnızca resmi istatistik' : ''}.</p>
      )}
    </section>
  );
}

export function OpponentReport({ ev, match, red, blue, mine, ourColor, briefs, ftcTeams, pitByTeam, pred, oprPred, actions, onClose }) {
  const ours = ourColor === 'red' ? red : ourColor === 'blue' ? blue : [];
  const opp = ourColor === 'red' ? blue : ourColor === 'blue' ? red : [...red, ...blue];
  const role = (n) => (n === mine ? 'Biz' : ours.includes(n) ? 'Partner' : 'Rakip');
  const order = [...opp, ...ours.filter((n) => n !== mine), ...ours.filter((n) => n === mine)];
  const ourP = pred && ourColor ? (ourColor === 'red' ? pred.pRed : pred.pBlue) : null;
  const ourOprP = oprPred && ourColor ? (ourColor === 'red' ? oprPred.pRed : 1 - oprPred.pRed) : null;
  return (
    <div className="fixed inset-0 z-[80] overflow-y-auto bg-surface p-4 pt-[max(1rem,env(safe-area-inset-top))]">
      <div className="no-print mb-3 grid grid-cols-2 gap-2">
        <button className="btn-primary min-h-[52px]" onClick={() => window.print()}>🖨 Yazdır / PDF</button>
        <button className="btn-ghost min-h-[52px]" onClick={onClose}>Kapat</button>
      </div>
      <div className="print-area grid gap-3">
        <header>
          <h1 className="text-2xl font-black">Rakip Raporu {match?.label || ''}</h1>
          <p className="text-sm text-muted">
            {ev?.code ? `${ev.code} ${ev.name || ''} · ` : ''}
            {match?.time ? new Date(match.time).toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) + ' · ' : ''}
            Kırmızı #{red.join(' + #')} vs Mavi #{blue.join(' + #')}
            {ourColor ? ` · Biz: ${ourColor === 'red' ? 'Kırmızı' : 'Mavi'}` : ''}
          </p>
          <p className="text-xs text-muted">Hazırlanma: {new Date().toLocaleString('tr-TR')}</p>
        </header>
        {(pred || oprPred) && (
          <section className="rounded-xl border-2 border-line p-3 text-sm">
            <b>Tahmin:</b>{' '}
            {pred && <>scouting'e göre Kırmızı {Math.round(pred.red.mu)} – Mavi {Math.round(pred.blue.mu)}{ourP != null ? ` (kazanma ihtimalimiz %${Math.round(ourP * 100)})` : ''}</>}
            {pred && oprPred && ' · '}
            {oprPred && <>FTCScout OPR'ına göre {Math.round(oprPred.red)} – {Math.round(oprPred.blue)}{ourOprP != null ? ` (%${Math.round(ourOprP * 100)})` : ''}</>}
          </section>
        )}
        {order.map((n) => (
          <TeamBlock key={n} n={n} role={role(n)} b={briefs[n]} f={ftcTeams[n]} pit={pitByTeam[n]} />
        ))}
        {actions?.length > 0 && (
          <section className="rounded-xl border-2 border-warn p-3">
            <h2 className="font-black">Stratejimiz</h2>
            <ol className="mt-1 grid list-decimal gap-1 pl-5 text-sm">
              {actions.map((a, i) => <li key={i}>{a}</li>)}
            </ol>
          </section>
        )}
        <p className="text-[11px] text-muted">Kaynak: takımımızın scouting kayıtları ve FTCScout resmi sonuçları (OPR = maç başına tahmini puan katkısı, cezasız).</p>
      </div>
    </div>
  );
}
