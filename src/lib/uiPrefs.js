/**
 * Kişiselleştirilebilir görünüm (cihaza özel, prefs.ui içinde saklanır).
 * Tema renk tokenlarının üzerine yazar; tema seçimi (OLED/Koyu/Saha/Açık) ayrı kalır.
 */
export const ACCENTS = [
  { id: 'theme', name: 'Tema', rgb: null },
  { id: 'emerald', name: 'Zümrüt', rgb: '16 185 129' },
  { id: 'bee', name: 'Arı sarısı', rgb: '250 204 21' },
  { id: 'orange', name: 'Turuncu', rgb: '249 115 22' },
  { id: 'red', name: 'Kırmızı', rgb: '239 68 68' },
  { id: 'pink', name: 'Pembe', rgb: '236 72 153' },
  { id: 'purple', name: 'Mor', rgb: '168 85 247' },
  { id: 'blue', name: 'Mavi', rgb: '59 130 246' },
  { id: 'cyan', name: 'Turkuaz', rgb: '6 182 212' },
];
export const TEXT_SIZES = [
  ['sm', 'Küçük', '14px'],
  ['md', 'Normal', ''],
  ['lg', 'Büyük', '18px'],
  ['xl', 'Çok büyük', '20px'],
];
export const DEFAULT_UI = {
  accent: 'theme',
  customAccent: '#10b981',
  textSize: 'md',
  radius: 'normal',
  density: 'comfy',
  motion: 'full',
  navLabels: true,
  hiddenTabs: [],
  startTab: 'match',
};

export const hexToRgb = (hex) => {
  const m = String(hex).match(/^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i);
  return m ? `${parseInt(m[1], 16)} ${parseInt(m[2], 16)} ${parseInt(m[3], 16)}` : null;
};
/** Vurgu rengi üstündeki yazı: açık renkte siyah, koyu renkte beyaz */
const fgFor = (rgb) => {
  const [r, g, b] = rgb.split(' ').map(Number);
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? '15 15 15' : '255 255 255';
};

export function accentRgb(ui) {
  if (ui.accent === 'custom') return hexToRgb(ui.customAccent);
  return ACCENTS.find((a) => a.id === ui.accent)?.rgb || null;
}

export function applyUi(raw) {
  const ui = { ...DEFAULT_UI, ...raw };
  const root = document.documentElement;
  const rgb = accentRgb(ui);
  if (rgb) {
    root.style.setProperty('--accent', rgb);
    root.style.setProperty('--accent-fg', fgFor(rgb));
  } else {
    root.style.removeProperty('--accent');
    root.style.removeProperty('--accent-fg');
  }
  root.style.fontSize = (TEXT_SIZES.find((t) => t[0] === ui.textSize) || TEXT_SIZES[1])[2];
  root.dataset.radius = ui.radius;
  root.dataset.density = ui.density;
  root.dataset.motion = ui.motion;
}
