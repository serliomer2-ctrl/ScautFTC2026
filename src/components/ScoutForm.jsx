import React from 'react';
import { ABILITIES, OPTIONS } from '../schema.js';
import { Counter, Field, Section, Segmented, Slider, Stars, YesNoRow } from './ui.jsx';
import { isPractice, switchKind } from '../lib/matchKind.js';
import { Arrange, Box, useLbl } from '../lib/custom.jsx';

const allianceTone = (v) =>
  v === 'red'
    ? 'border-red-alliance bg-red-alliance text-white'
    : 'border-blue-alliance bg-blue-alliance text-white';

/**
 * Detaylı scout formu. Her bölüm ve alan bir `cid` taşır: Ayarlar → 🎨 Görünüm → ✏️ Ekranları düzenle
 * ile sırası, yazısı, ikonu ve görünürlüğü değiştirilebilir (zorunlu alanlar gizlenemez: clock).
 */
export default function ScoutForm({ rec, update, errors }) {
  // update(section, key, value) -> rec[section][key] = value
  const m = rec.match, r = rec.robot, a = rec.auto, t = rec.teleop, e = rec.endgame;
  const autoOff = a.hasAuto === false;
  const abilitiesTitle = useLbl('form.robot.abilities', 'Yetenekler');

  return (
    <div className="grid gap-4">
      <Arrange group="form">
        {/* ---------- MAÇ BİLGİLERİ ---------- */}
        <Section cid="form.match" title="Maç Bilgileri" icon="🏁">
          <Arrange group="form.match">
            <Box cid="form.match.ids" cname="Takım ve maç numarası" clock className="grid grid-cols-2 gap-3">
              <Arrange group="form.match.ids">
                <Field cid="form.match.team" clock label="Takım Numarası *" error={errors.teamNumber}>
                  <input
                    className="input text-xl font-bold"
                    inputMode="numeric"
                    placeholder="örn. 23456"
                    value={m.teamNumber}
                    onChange={(ev) => update('match', 'teamNumber', ev.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </Field>
                <Field cid="form.match.no" clock label="Maç Numarası *" error={errors.matchNumber}>
                  <input
                    className="input text-xl font-bold"
                    placeholder="örn. Q12 · pratik: P3"
                    value={m.matchNumber}
                    onChange={(ev) => update('match', 'matchNumber', ev.target.value.toUpperCase().slice(0, 10))}
                  />
                  <button
                    type="button"
                    aria-pressed={isPractice(m.matchNumber)}
                    className={`mt-1 min-h-[36px] w-full rounded-xl px-2 text-xs font-bold ${isPractice(m.matchNumber) ? 'bg-accent text-accent-fg' : 'bg-raised text-muted'}`}
                    onClick={() => update('match', 'matchNumber', switchKind(m.matchNumber, !isPractice(m.matchNumber)))}
                  >
                    🧪 {isPractice(m.matchNumber) ? 'Pratik maçı ✓' : 'Pratik maçı mı?'}
                  </button>
                </Field>
              </Arrange>
            </Box>
            <Field cid="form.match.name" label="Takım Adı">
              <input className="input" placeholder="örn. BeeBots" value={m.teamName} onChange={(ev) => update('match', 'teamName', ev.target.value)} />
            </Field>
            <Field cid="form.match.alliance" clock label="İttifak Rengi *" error={errors.alliance} options={OPTIONS.alliance}>
              <Segmented cid="form.match.alliance" options={OPTIONS.alliance} value={m.alliance} onChange={(v) => update('match', 'alliance', v)} tone={allianceTone} />
            </Field>
            <Field cid="form.match.scouter" label="Gözlemci Adı">
              <input className="input" placeholder="Kim gözlemliyor?" value={rec.scouter} onChange={(ev) => update(null, 'scouter', ev.target.value)} />
            </Field>
            <Field cid="form.match.notes" label="Gözlemci Notları">
              <textarea
                className="input min-h-[96px]"
                placeholder="Dikkat çeken her şey: arızalar, faul, strateji, ittifak uyumu…"
                value={m.notes}
                onChange={(ev) => update('match', 'notes', ev.target.value)}
              />
            </Field>
          </Arrange>
        </Section>

        {/* ---------- ROBOT ÖZELLİKLERİ ---------- */}
        <Section cid="form.robot" title="Robot Özellikleri" icon="🤖">
          <Arrange group="form.robot">
            <Field cid="form.robot.drivetrain" label="Şasi Tipi" options={OPTIONS.drivetrain}>
              <Segmented cid="form.robot.drivetrain" options={OPTIONS.drivetrain} value={r.drivetrain} onChange={(v) => update('robot', 'drivetrain', v)} cols={2} />
            </Field>
            {r.drivetrain === 'other' && (
              <Field cid="form.robot.drivetrainOther" label="Diğer şasi tipi">
                <input className="input" placeholder="örn. H-Drive, Omni" value={r.drivetrainOther} onChange={(ev) => update('robot', 'drivetrainOther', ev.target.value)} />
              </Field>
            )}
            <Field cid="form.robot.intake" label="Intake (Top Alma) Yapısı" options={OPTIONS.intake}>
              <Segmented cid="form.robot.intake" options={OPTIONS.intake} value={r.intake} onChange={(v) => update('robot', 'intake', v)} />
            </Field>
            <Box cid="form.robot.abilities" cname="Yetenekler" label="Yetenekler" className="grid gap-3">
              <span className="label mb-0">{abilitiesTitle}</span>
              <Arrange group="form.robot.abilities">
                {ABILITIES.map((ab) => (
                  <YesNoRow
                    key={ab.key}
                    cid={`form.robot.ab.${ab.key}`}
                    label={ab.label}
                    value={r.abilities[ab.key]}
                    onChange={(v) => update('robot', 'abilities', { ...r.abilities, [ab.key]: v })}
                  />
                ))}
              </Arrange>
            </Box>
          </Arrange>
        </Section>

        {/* ---------- OTONOM ---------- */}
        <Section cid="form.auto" title="Otonom Dönemi" icon="🧠">
          <Arrange group="form.auto">
            <YesNoRow cid="form.auto.has" label="Otonom var mı?" value={a.hasAuto} onChange={(v) => update('auto', 'hasAuto', v)} />
            {autoOff && (
              <p className="rounded-xl bg-raised p-3 text-sm text-muted">Otonom yok olarak işaretlendi — otonom detayları kaydedilmeyecek.</p>
            )}
            {!autoOff && (
              <Field cid="form.auto.success" label="Otonom Başarı Durumu" options={OPTIONS.autoSuccess}>
                <Segmented
                  cid="form.auto.success"
                  options={OPTIONS.autoSuccess}
                  value={a.success}
                  onChange={(v) => update('auto', 'success', v)}
                  tone={(v) => (v === 'success' ? 'border-ok bg-ok text-black' : v === 'fail' ? 'border-bad bg-bad text-white' : 'border-accent bg-accent text-accent-fg')}
                />
              </Field>
            )}
            {!autoOff && (
              <Field cid="form.auto.desc" label="Otonom nasıl çalışıyor? (kısa açıklama)">
                <textarea
                  className="input min-h-[80px]"
                  placeholder="örn. Önce ön yüklü polen, sonra Garden'dan 2 nektar…"
                  value={a.performance}
                  onChange={(ev) => update('auto', 'performance', ev.target.value)}
                />
              </Field>
            )}
            {!autoOff && <YesNoRow cid="form.auto.odometry" label="Odometri kullanıyor mu?" value={a.odometry} onChange={(v) => update('auto', 'odometry', v)} />}
            {!autoOff && <YesNoRow cid="form.auto.vision" label="Görüntü işleme (Vision) ile topa gidiyor mu?" value={a.vision} onChange={(v) => update('auto', 'vision', v)} />}
            {!autoOff && (
              <Field cid="form.auto.start" label="Başlangıç Konumu" options={OPTIONS.startPosition}>
                <Segmented cid="form.auto.start" options={OPTIONS.startPosition} value={a.startPosition} onChange={(v) => update('auto', 'startPosition', v)} />
              </Field>
            )}
            {!autoOff && (
              <Field cid="form.auto.pickup" label="Topu nereden alıyor?" options={OPTIONS.pickupSource}>
                <Segmented cid="form.auto.pickup" options={OPTIONS.pickupSource} value={a.pickupSource} onChange={(v) => update('auto', 'pickupSource', v)} cols={2} />
              </Field>
            )}
            {!autoOff && (
              <Field cid="form.auto.routes" label="Kayıtlı otonom rota sayısı">
                <Counter value={a.routeCount} onChange={(v) => update('auto', 'routeCount', v)} max={20} />
              </Field>
            )}
            {!autoOff && (
              <Field cid="form.auto.tips" label="Otonomda kaç “Tip” yapıyor?">
                <Counter value={a.tipCount} onChange={(v) => update('auto', 'tipCount', v)} />
              </Field>
            )}
            {!autoOff && <YesNoRow cid="form.auto.solo" label="Kendi başına (yardımsız) Tip yapabiliyor mu?" value={a.soloTip} onChange={(v) => update('auto', 'soloTip', v)} />}
          </Arrange>
        </Section>

        {/* ---------- TELEOP ---------- */}
        <Section cid="form.teleop" title="TeleOp / Sürücü Kontrolü" icon="🎮">
          <Arrange group="form.teleop">
            <YesNoRow cid="form.teleop.aim" label="Otomatik hizalama (Hive'a robot kendi mi bakıyor?)" value={t.autoAim} onChange={(v) => update('teleop', 'autoAim', v)} />
            <YesNoRow cid="form.teleop.assist" label="Sürücü asistanı (assist) var mı?" value={t.driverAssist} onChange={(v) => update('teleop', 'driverAssist', v)} />
            {t.driverAssist && (
              <Field cid="form.teleop.assistDesc" label="Asistan nasıl çalışıyor?">
                <textarea
                  className="input min-h-[80px]"
                  placeholder="örn. Tek tuşla Hive'a hizalanıp atış yapıyor…"
                  value={t.assistDescription}
                  onChange={(ev) => update('teleop', 'assistDescription', ev.target.value)}
                />
              </Field>
            )}
            <Field cid="form.teleop.driver" label="Sürücü (Driver) hakimiyeti">
              <Stars value={t.driverRating} onChange={(v) => update('teleop', 'driverRating', v)} />
            </Field>
            <Field cid="form.teleop.carry" label="Tek seferde kaç Nektar/Polen taşıyor?">
              <Counter value={t.carryCapacity} onChange={(v) => update('teleop', 'carryCapacity', v)} max={20} />
            </Field>
            <Field cid="form.teleop.tips" label="TeleOp boyunca kaç “Tip” yaptı?">
              <Counter value={t.tipCount} onChange={(v) => update('teleop', 'tipCount', v)} />
            </Field>
            <Field cid="form.teleop.accuracy" label="Atış isabet oranı">
              <Slider value={t.accuracy} onChange={(v) => update('teleop', 'accuracy', v)} />
            </Field>
          </Arrange>
        </Section>

        {/* ---------- END GAME ---------- */}
        <Section cid="form.end" title="Oyun Sonu (End Game)" icon="🌸">
          <Arrange group="form.end">
            <YesNoRow cid="form.end.plan" label="End Game Flower yapmayı planlıyor mu?" value={e.flowerPlanned} onChange={(v) => update('endgame', 'flowerPlanned', v)} />
            <Field cid="form.end.result" label="End Game Flower sonucu" options={OPTIONS.flowerResult}>
              <Segmented
                cid="form.end.result"
                options={OPTIONS.flowerResult}
                value={e.flowerResult}
                onChange={(v) => update('endgame', 'flowerResult', v)}
                tone={(v) => (v === 'done' ? 'border-ok bg-ok text-black' : v === 'failed' ? 'border-bad bg-bad text-white' : 'border-muted bg-muted text-bg')}
              />
            </Field>
          </Arrange>
        </Section>
      </Arrange>
    </div>
  );
}
