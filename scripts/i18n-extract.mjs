/**
 * Arayüz yazılarını kaynak koddan çıkarır → public/i18n/_src.json
 *   { exact: ['Kaydet', ...], tpl: ['⟦0⟧ maç kaydı', ...] }
 * JSX metinleri, yazı içeren string'ler ve ${} içeren şablonlar (⟦n⟧ yer tutucuyla) alınır;
 * sınıf adları (className), anahtarlar ve kod benzeri değerler atlanır.
 * Kullanım: node scripts/i18n-extract.mjs   (sonra: node scripts/i18n-translate.mjs)
 */
import fs from 'node:fs';
import path from 'node:path';
import { parse } from '@babel/parser';
import traverseMod from '@babel/traverse';

const traverse = traverseMod.default || traverseMod;
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'src');
const SKIP_ATTR = new Set([
  'className', 'class', 'key', 'id', 'type', 'href', 'src', 'inputMode', 'autoComplete', 'accept', 'capture', 'role', 'rel', 'target',
  'name', 'method', 'd', 'viewBox', 'fill', 'stroke', 'transform', 'cid', 'group', 'lang', 'dir', 'htmlFor', 'pattern', 'mode', 'kind',
  'editClass', 'tone', 'style', 'width', 'height', 'points', 'x', 'y', 'cx', 'cy', 'r', 'strokeWidth', 'strokeLinecap', 'strokeLinejoin',
  'preserveAspectRatio', 'xmlns', 'download', 'enterKeyHint', 'autoCapitalize', 'spellCheck', 'aria-hidden', 'aria-pressed', 'aria-expanded',
  'aria-controls', 'aria-describedby', 'translate', 'loading', 'decoding', 'allow', 'sandbox', 'referrerPolicy', 'frameBorder', 'textAnchor',
  'dominantBaseline', 'fontFamily', 'fontSize', 'fontWeight', 'value', 'defaultValue', 'step', 'min', 'max',
]);
const SKIP_CALL = new Set(['require', 'import', 'getItem', 'setItem', 'removeItem', 'querySelector', 'querySelectorAll', 'closest', 'matches', 'getPropertyValue', 'setProperty', 'removeProperty', 'addEventListener', 'removeEventListener', 'createElement', 'getContext', 'toLocaleString', 'toLocaleDateString', 'toLocaleTimeString', 'localeCompare', 'toLocaleLowerCase', 'toLocaleUpperCase', 'split', 'join', 'replace', 'startsWith', 'endsWith', 'includes', 'padStart', 'setAttribute', 'getAttribute', 'removeAttribute', 'toggleAttribute', 'fetch', 'postMessage', 'Intl']);
const CODE_TOKEN = /^[!@a-z0-9:[\]/().%_#=,&+*>~|$^{}"'<?-]+$/;

const hasWord = (s) => /\p{L}{2,}/u.test(s);
function isUi(s) {
  const t = s.trim();
  if (!t || t.length > 400 || !hasWord(t)) return false;
  if (/^(https?:|data:|blob:|mailto:|\/|\.\/|#)/i.test(t)) return false;
  if (/^[\w.-]+\.(js|jsx|json|css|png|svg|webp|jpg|wasm|gz)$/i.test(t)) return false;
  if (/^[A-Z0-9_]+$/.test(t) && t.length > 1 && !/[AEIOU].*[AEIOU]/.test(t)) return false; // SABİT_ADI
  const toks = t.split(/\s+/);
  const codey = toks.every((x) => CODE_TOKEN.test(x));
  if (codey && (toks.length === 1 || toks.some((x) => /[-:[\]/_.#=]/.test(x)))) return false;
  if (/^[a-z]+[A-Z]\w*$/.test(t)) return false; // camelCase anahtar
  return true;
}
const clean = (s) => s.replace(/\s+/g, ' ').trim();

function attrName(p) {
  const a = p.findParent((x) => x.isJSXAttribute());
  return a ? (a.node.name.name?.name ? `${a.node.name.namespace?.name}:${a.node.name.name.name}` : a.node.name.name) : null;
}
function skipContext(p) {
  const an = attrName(p);
  if (an && (SKIP_ATTR.has(an) || /^data-/.test(an))) return true;
  const par = p.parentPath;
  if (!par) return false;
  if (par.isImportDeclaration() || par.isExportAllDeclaration() || par.isExportNamedDeclaration()) return true;
  if ((par.isObjectProperty() || par.isObjectMethod()) && par.node.key === p.node && !par.node.computed) return true;
  if (par.isMemberExpression() && par.node.property === p.node) return true;
  if (par.isBinaryExpression() && ['===', '!==', '==', '!='].includes(par.node.operator)) return true;
  if (par.isSwitchCase()) return true;
  const call = p.findParent((x) => x.isCallExpression() || x.isNewExpression());
  if (call && call.node.arguments?.includes(p.node)) {
    const c = call.node.callee;
    const nm = c.type === 'Identifier' ? c.name : c.property?.name;
    if (SKIP_CALL.has(nm) || nm === 'RegExp') return true;
  }
  if (par.isTaggedTemplateExpression()) return true;
  return false;
}

const exact = new Set();
const tpl = new Set();
function walk(dir) {
  for (const f of fs.readdirSync(dir)) {
    const p = path.join(dir, f);
    if (fs.statSync(p).isDirectory()) walk(p);
    else if (/\.(jsx?|mjs)$/.test(f) && f !== 'languages.js') file(p);
  }
}
function file(p) {
  const code = fs.readFileSync(p, 'utf8');
  const ast = parse(code, { sourceType: 'module', plugins: ['jsx'] });
  traverse(ast, {
    JSXText(q) {
      const t = clean(q.node.value);
      if (t && hasWord(t)) exact.add(t);
    },
    StringLiteral(q) {
      if (skipContext(q)) return;
      const t = clean(q.node.value);
      if (isUi(t)) exact.add(t);
    },
    TemplateLiteral(q) {
      if (skipContext(q)) return;
      const parts = q.node.quasis.map((x) => x.value.cooked ?? x.value.raw);
      const n = q.node.expressions.length;
      if (!n) {
        const t = clean(parts[0]);
        if (isUi(t)) exact.add(t);
        return;
      }
      const stat = parts.join(' ');
      if (!isUi(stat) || !/\p{L}{3,}/u.test(stat)) return;
      let s = '';
      parts.forEach((x, i) => {
        s += x;
        if (i < n) s += `⟦${i}⟧`;
      });
      s = clean(s);
      // her tarafı yer tutucu olan / kod benzeri şablonlar (ör. `${a}-${b}`) atlanır
      if (s.replace(/⟦\d+⟧/g, '').replace(/[\s\p{P}\p{S}\d]/gu, '').length < 3) return;
      tpl.add(s);
      // her statik parça da ayrıca (JSX içinde ayrı metin düğümü olabilir)
      for (const x of parts) {
        const t = clean(x);
        if (isUi(t) && /\p{L}{3,}/u.test(t)) exact.add(t);
      }
    },
  });
}
walk(SRC);
const out = { exact: [...exact].sort(), tpl: [...tpl].sort() };
fs.mkdirSync(path.join(ROOT, 'public/i18n'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'public/i18n/_src.json'), JSON.stringify(out));
console.log(`exact: ${out.exact.length}, tpl: ${out.tpl.length}, chars: ${[...out.exact, ...out.tpl].join('\n').length}`);
