/**
 * Uygulama dilleri. Türkçe asıl dildir (kaynak); diğerleri public/i18n/<kod>.json çeviri dosyalarından gelir
 * (scripts/i18n-extract.mjs + scripts/i18n-translate.mjs ile üretilir, makine çevirisi).
 * Dil adları cihazın kendi diliyle değil, o dilin kendi adıyla gösterilir (Intl.DisplayNames).
 */
export const LANGS = [
  'tr', 'en', 'de', 'fr', 'es', 'it', 'pt', 'nl', 'ru', 'uk', 'pl', 'ar', 'fa', 'zh-CN', 'zh-TW', 'ja', 'ko', 'hi', 'bn', 'ur',
  'az', 'kk', 'ky', 'uz', 'tk', 'tt', 'ug', 'ba', 'cv', 'crh', 'sah',
  'af', 'sq', 'am', 'hy', 'as', 'ay', 'eu', 'be', 'bm', 'bho', 'bs', 'bg', 'ca', 'ceb', 'ny', 'co', 'hr', 'cs', 'da', 'dv', 'doi',
  'eo', 'et', 'ee', 'tl', 'fi', 'fy', 'gl', 'ka', 'el', 'gn', 'gu', 'ht', 'ha', 'haw', 'iw', 'hmn', 'hu', 'is', 'ig', 'ilo', 'id',
  'ga', 'jw', 'kn', 'km', 'rw', 'gom', 'kri', 'ku', 'ckb', 'lo', 'la', 'lv', 'ln', 'lt', 'lg', 'lb', 'mk', 'mai', 'mg', 'ms', 'ml',
  'mt', 'mi', 'mr', 'mni-Mtei', 'lus', 'mn', 'my', 'ne', 'no', 'or', 'om', 'ps', 'pa', 'qu', 'ro', 'sm', 'sa', 'gd', 'nso', 'sr',
  'st', 'sn', 'sd', 'si', 'sk', 'sl', 'so', 'su', 'sw', 'sv', 'tg', 'ta', 'te', 'th', 'ti', 'ts', 'ak', 'vi', 'cy', 'xh', 'yi',
  'yo', 'zu', 'ber', 'ce', 'fo', 'fj', 'ff', 'kl', 'iu', 'ks', 'kg', 'mh', 'nr', 'oc', 'os', 'pap', 'rom', 'sg', 'tn', 'to', 'tyv',
  've', 'wo', 'yua',
];
export const RTL = new Set(['ar', 'fa', 'ur', 'iw', 'ps', 'sd', 'ug', 'yi', 'dv', 'ckb', 'ks']);
/** Google kodu → BCP-47 (lang özniteliği ve dil adı için) */
export const bcp = (c) => ({ iw: 'he', jw: 'jv', 'mni-Mtei': 'mni', gom: 'kok', ber: 'tzm' }[c] || c);

/** Cihazın dil verisinde bulunmayabilecek dillerin kendi adları */
const NATIVE = {
  ba: 'Башҡорт', cv: 'Чӑвашла', crh: 'Qırımtatarca', sah: 'Саха тыла', tt: 'Татарча', ug: 'ئۇيغۇرچە', tk: 'Türkmençe', bm: 'Bamanankan',
  bho: 'भोजपुरी', doi: 'डोगरी', ee: 'Eʋegbe', gn: 'Avañeʼẽ', ilo: 'Ilokano', kri: 'Krio', ckb: 'کوردیی ناوەندی', lg: 'Luganda', ln: 'Lingála',
  mai: 'मैथिली', 'mni-Mtei': 'ꯃꯤꯇꯩꯂꯣꯟ', lus: 'Mizo ṭawng', om: 'Afaan Oromoo', qu: 'Runa Simi', sa: 'संस्कृतम्', nso: 'Sepedi', ti: 'ትግርኛ',
  ts: 'Xitsonga', ak: 'Akan', ber: 'ⵜⴰⵎⴰⵣⵉⵖⵜ', ce: 'Нохчийн', fo: 'Føroyskt', fj: 'Na Vosa Vakaviti', ff: 'Fulfulde', kl: 'Kalaallisut',
  iu: 'ᐃᓄᒃᑎᑐᑦ', ks: 'کٲشُر', kg: 'Kikongo', mh: 'Kajin M̧ajeļ', nr: 'isiNdebele', oc: 'Occitan', os: 'Ирон', pap: 'Papiamentu', rom: 'Romani',
  sg: 'Sängö', tn: 'Setswana', to: 'Lea faka-Tonga', tyv: 'Тыва дыл', ve: 'Tshivenḓa', wo: 'Wolof', yua: 'Maaya tʼaan', hmn: 'Hmoob',
  haw: 'ʻŌlelo Hawaiʻi', ceb: 'Cebuano', gom: 'कोंकणी', ay: 'Aymar aru', dv: 'ދިވެހި', as: 'অসমীয়া', sq: 'Shqip', hy: 'Հայերեն', am: 'አማርኛ',
  az: 'Azərbaycan', eu: 'Euskara', be: 'Беларуская', bs: 'Bosanski', ny: 'Chichewa', co: 'Corsu', eo: 'Esperanto', fy: 'Frysk', gl: 'Galego',
  ht: 'Kreyòl ayisyen', ha: 'Hausa', ig: 'Igbo', jw: 'Basa Jawa', rw: 'Kinyarwanda', ku: 'Kurdî', ky: 'Кыргызча', lo: 'ລາວ', la: 'Latina',
  lb: 'Lëtzebuergesch', mg: 'Malagasy', mi: 'Te Reo Māori', mn: 'Монгол', my: 'မြန်မာ', ps: 'پښتو', sm: 'Gagana Samoa', gd: 'Gàidhlig',
  st: 'Sesotho', sn: 'chiShona', sd: 'سنڌي', si: 'සිංහල', so: 'Soomaali', su: 'Basa Sunda', tg: 'Тоҷикӣ', xh: 'isiXhosa', yi: 'ייִדיש',
  yo: 'Yorùbá', zu: 'isiZulu', or: 'ଓଡ଼ିଆ', ka: 'ქართული', km: 'ខ្មែរ', kk: 'Қазақ', uz: 'Oʻzbek', tl: 'Filipino', cy: 'Cymraeg', ga: 'Gaeilge',
  mt: 'Malti', is: 'Íslenska', mk: 'Македонски', sw: 'Kiswahili', af: 'Afrikaans', iw: 'עברית',
};

export function langName(code) {
  const tag = bcp(code);
  let own = '';
  let tr = '';
  try {
    own = new Intl.DisplayNames([tag], { type: 'language' }).of(tag) || '';
  } catch { /* desteklenmiyor */ }
  try {
    tr = new Intl.DisplayNames(['tr'], { type: 'language' }).of(tag) || '';
  } catch { /* desteklenmiyor */ }
  if (own && own.toLowerCase() === tag.toLowerCase()) own = '';
  if (tr && tr.toLowerCase() === tag.toLowerCase()) tr = '';
  const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase(tag) + s.slice(1) : s);
  own = cap(own);
  tr = cap(tr);
  if (NATIVE[code] && (!own || /^[A-Za-z ]+$/.test(own) && own === cap(new Intl.DisplayNames(['en'], { type: 'language' }).of(tag) || ''))) own = NATIVE[code];
  if (own && tr && own !== tr) return `${own} · ${tr}`;
  return own || tr || code;
}
