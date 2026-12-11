import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { KIND_NAMES, candidatesAt, kindOf, sigOf, startDomCustom } from './domCustom.js';
import { loadLang, patchDialogs } from './i18n.js';
import { RTL, bcp } from './languages.js';

let CUR_DICT = null;

/**
 * Arayüz özelleştirme altyapısı (Ayarlar → 🎨 Görünüm → ✏️ Ekranları düzenle).
 * Ekrandaki öğelere `cid` verilir; kullanıcı düzenleme modunda her öğeyi taşıyabilir, gizleyebilir,
 * yeniden adlandırabilir, ikonunu ve seçenek yazılarını değiştirebilir.
 *
 * cfg = { labels: {cid: 'yazı'}, icons: {cid: '🙂'}, hidden: {cid: true}, order: {grup: [cid...]} }
 * Seçenek yazıları: labels[`${cid}.opt.${değer}`]
 */
export const EMPTY_CUSTOM = { labels: {}, icons: {}, hidden: {}, order: {}, texts: {}, hides: [], styles: {} };
const Ctx = createContext({ cfg: EMPTY_CUSTOM, editing: false, setCfg: () => {} });

export function CustomProvider({ cfg, setCfg, editing, children }) {
  return <Ctx.Provider value={{ cfg: { ...EMPTY_CUSTOM, ...cfg }, setCfg, editing }}>{children}</Ctx.Provider>;
}
export const useCustom = () => useContext(Ctx);

/** Yazı: kullanıcı değiştirdiyse onunki */
export function useLbl(cid, def) {
  const { cfg } = useCustom();
  return (cid && cfg.labels[cid]) || def;
}
export function useIcon(cid, def) {
  const { cfg } = useCustom();
  return (cid && cfg.icons[cid]) || def;
}
/** Seçenek listesinin yazılarını uygular */
export function useOpts(cid, options) {
  const { cfg } = useCustom();
  if (!cid || !options) return options;
  return options.map((o) => {
    const l = cfg.labels[`${cid}.opt.${String(o.value)}`];
    return l ? { ...o, label: l } : o;
  });
}
export function isHidden(cfg, cid) {
  return !!(cid && cfg?.hidden?.[cid]);
}

/** Bir grubun öğelerini kayıtlı sıraya göre dizer (yeni öğeler varsayılan yerinde kalır) */
export function sortByOrder(ids, order) {
  if (!order?.length) return ids;
  const pos = new Map(order.map((id, i) => [id, i]));
  const known = ids.filter((id) => pos.has(id)).sort((a, b) => pos.get(a) - pos.get(b));
  let k = 0;
  return ids.map((id) => (pos.has(id) ? known[k++] : id));
}

/** Özelleştirilebilir sarmalayıcı div (cid/cname/clock DOM'a gitmez) */
// eslint-disable-next-line no-unused-vars
export function Box({ cid, cname, clock, label, icon, options, ...rest }) {
  return <div {...rest} />;
}

const childName = (el) => el.props.cname || el.props.label || el.props.title || el.props.cid;

/**
 * Doğrudan çocukları `cid`'e göre sıralar ve gizler. `cid`'i olmayan çocuklar yerinde kalır.
 * Düzenleme modunda her öğe araç çubuklu bir kutuya sarılır ve liste düzenine geçilir.
 * Çocuk prop'ları: cid, cname (araç çubuğunda görünen ad), clock (gizlenemez)
 */
export function Arrange({ group, children, editClass = '' }) {
  const { cfg, setCfg, editing } = useCustom();
  const kids = React.Children.toArray(children).filter(Boolean);
  const ids = kids.filter((k) => k.props?.cid).map((k) => k.props.cid);
  const sorted = sortByOrder(ids, cfg.order[group]);
  const byId = new Map(kids.filter((k) => k.props?.cid).map((k) => [k.props.cid, k]));
  let i = 0;
  const arranged = kids.map((k) => (k.props?.cid ? byId.get(sorted[i++]) : k));

  if (!editing) return <>{arranged.filter((k) => !isHidden(cfg, k.props?.cid))}</>;

  const move = (cid, d) => {
    const cur = sortByOrder(ids, cfg.order[group]);
    const at = cur.indexOf(cid);
    const to = at + d;
    if (to < 0 || to >= cur.length) return;
    const next = [...cur];
    [next[at], next[to]] = [next[to], next[at]];
    setCfg((c) => ({ ...c, order: { ...c.order, [group]: next } }));
  };
  return (
    <div className={`col-span-full grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2 ${editClass}`}>
      {arranged.map((k, n) =>
        k.props?.cid ? (
          <EditBox key={k.props.cid} el={k} first={sorted[0] === k.props.cid} last={sorted[sorted.length - 1] === k.props.cid} onMove={(d) => move(k.props.cid, d)} />
        ) : (
          <React.Fragment key={`fixed-${n}`}>{k}</React.Fragment>
        ),
      )}
    </div>
  );
}

function EditBox({ el, first, last, onMove }) {
  const { cfg, setCfg } = useCustom();
  const [open, setOpen] = useState(false);
  const cid = el.props.cid;
  const hidden = isHidden(cfg, cid);
  const locked = !!el.props.clock;
  const name = cfg.labels[cid] || childName(el);
  const setMap = (key, k, v) =>
    setCfg((c) => {
      const m = { ...(c[key] || {}) };
      if (v === '' || v == null || v === false) delete m[k];
      else m[k] = v;
      return { ...c, [key]: m };
    });
  const opts = Array.isArray(el.props.options) ? el.props.options : null;
  return (
    <div className={`min-w-0 rounded-2xl border-2 border-dashed ${hidden ? 'border-line opacity-50' : 'border-accent'} p-1.5`}>
      <div className="mb-1 flex items-center gap-1">
        <span className="min-w-0 flex-1 truncate px-1 text-xs font-bold">{hidden ? '🙈 ' : ''}{name}</span>
        <button type="button" className="h-9 w-9 rounded-lg bg-raised text-sm disabled:opacity-30" disabled={first} onClick={() => onMove(-1)} aria-label={`${name} yukarı taşı`}>↑</button>
        <button type="button" className="h-9 w-9 rounded-lg bg-raised text-sm disabled:opacity-30" disabled={last} onClick={() => onMove(1)} aria-label={`${name} aşağı taşı`}>↓</button>
        <button type="button" className={`h-9 w-9 rounded-lg text-sm ${open ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setOpen(!open)} aria-label={`${name} adını değiştir`}>✏️</button>
        <button
          type="button"
          className="h-9 w-9 rounded-lg bg-raised text-sm disabled:opacity-30"
          disabled={locked}
          title={locked ? 'Zorunlu alan gizlenemez' : ''}
          onClick={() => setMap('hidden', cid, !hidden)}
          aria-label={`${name} ${hidden ? 'göster' : 'gizle'}`}
        >
          {hidden ? '👁' : '🙈'}
        </button>
      </div>
      {open && (
        <div className="mb-2 grid gap-1.5 rounded-xl bg-raised p-2 text-sm">
          <label className="grid gap-0.5">
            <span className="text-xs text-muted">Yazı (boş = varsayılan: {childName(el)})</span>
            <input className="input min-h-[40px] py-1" value={cfg.labels[cid] || ''} placeholder={String(childName(el))} onChange={(e) => setMap('labels', cid, e.target.value)} />
          </label>
          {el.props.icon !== undefined && (
            <label className="grid gap-0.5">
              <span className="text-xs text-muted">İkon (emoji)</span>
              <input className="input min-h-[40px] py-1" value={cfg.icons[cid] || ''} placeholder={el.props.icon} onChange={(e) => setMap('icons', cid, e.target.value.slice(0, 4))} />
            </label>
          )}
          {opts && (
            <div className="grid gap-1">
              <span className="text-xs text-muted">Seçenek yazıları</span>
              <div className="grid grid-cols-2 gap-1">
                {opts.map((o) => (
                  <input
                    key={String(o.value)}
                    className="input min-h-[40px] py-1"
                    placeholder={o.label}
                    value={cfg.labels[`${cid}.opt.${String(o.value)}`] || ''}
                    onChange={(e) => setMap('labels', `${cid}.opt.${String(o.value)}`, e.target.value)}
                  />
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <div className={`min-w-0 ${hidden ? 'pointer-events-none' : ''}`}>{el}</div>
    </div>
  );
}

/** Düzenleme modu çubuğu: ekranın altında yüzen küçük panel (maç ekranında da görünür) */
export function EditBar({ onDone, onReset, picking, setPicking }) {
  return (
    <div data-noedit className="fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+150px)] z-[60] flex justify-center px-2 pointer-events-none">
      <div className="pointer-events-auto flex max-w-full items-center gap-1.5 rounded-full border-2 border-accent bg-bg/95 py-1 pl-3 pr-1 shadow-2xl backdrop-blur">
        <span className="text-xs font-bold leading-tight">
          ✏️ Düzenleme modu
          <span className="block text-[10px] font-normal text-muted">{picking ? 'Bir yazıya/öğeye dokunun' : '↑ ↓ ✏️ 🙈 · 👆 ile her şey'}</span>
        </span>
        <button type="button" aria-pressed={picking} className={`min-h-[40px] rounded-full px-3 text-xs font-bold ${picking ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setPicking(!picking)}>
          👆 {picking ? 'Seçiliyor' : 'Seç'}
        </button>
        <button type="button" className="min-h-[40px] rounded-full bg-raised px-3 text-xs" onClick={onReset} aria-label="Tüm düzenlemeleri sıfırla">↺</button>
        <button type="button" className="min-h-[40px] rounded-full bg-accent px-4 text-sm font-bold text-accent-fg" onClick={onDone}>Bitti</button>
      </div>
    </div>
  );
}

/** Yazı/gizleme/stil kurallarını ve dil çevirisini tüm sayfaya uygulayan tek motor */
let ENGINE = null;
const engine = () => (ENGINE ||= startDomCustom({}));

/**
 * Uygulamanın en üstünde (giriş ekranı dahil) çağrılır: ekran özelleştirmeleri + seçili dil.
 * lang: 'tr' (asıl dil) ya da languages.js'teki bir kod.
 */
export function useUiEngine(cfg, lang = 'tr', onLangError) {
  useEffect(() => {
    engine().update({ ...EMPTY_CUSTOM, ...cfg });
  }, [cfg]);
  useEffect(() => {
    let off = false;
    const root = document.documentElement;
    const apply = (d) => {
      if (off) return;
      CUR_DICT = d;
      engine().setDict(d);
      root.lang = d ? bcp(lang) : 'tr';
      root.dir = d && RTL.has(lang) ? 'rtl' : 'ltr';
    };
    patchDialogs(() => CUR_DICT);
    if (!lang || lang === 'tr') apply(null);
    else loadLang(lang).then(apply, (e) => !off && onLangError?.(e));
    return () => {
      off = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);
}

/** Düzenleme modunda gizlenen öğeler soluk görünsün diye sayfaya işaret koyar */
export function DomCustomizer({ editing }) {
  useEffect(() => {
    document.documentElement.classList.toggle('bb-editing', !!editing);
    return () => document.documentElement.classList.remove('bb-editing');
  }, [editing]);
  return null;
}

function TextRow({ orig, label, cfg, setText }) {
  return (
    <label className="grid gap-0.5">
      <span className="text-xs text-muted">{label}: <b className="text-fg" data-noedit-text>{orig}</b></span>
      <input className="input min-h-[40px] py-1" defaultValue={cfg.texts?.[orig] || ''} placeholder="Yeni yazı (boş = orijinal)" onChange={(e) => setText(orig, e.target.value)} aria-label="Yeni yazı" />
    </label>
  );
}

const SIZES = [['', 'Normal'], ['0.85', 'Küçük'], ['1.15', 'Büyük'], ['1.35', 'Çok büyük']];

/** Seçim modu: dokunulan yazıyı değiştir; düğme/kart/bölümü gizle, rengini ve boyutunu değiştir */
export function PickLayer({ cfg, setCfg }) {
  const [sel, setSel] = useState(null); // { text, placeholder, boxes:[{sig, kind}] , pick }
  const selEl = useRef([]);
  useEffect(() => {
    document.documentElement.classList.add('bb-picking');
    const block = (e) => {
      if (e.target.closest?.('[data-noedit]')) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onClick = (e) => {
      if (e.target.closest?.('[data-noedit]')) return;
      e.preventDefault();
      e.stopPropagation();
      const c = candidatesAt(e.target);
      selEl.current.forEach((el) => el.removeAttribute('data-bb-sel'));
      selEl.current = c.boxes;
      const boxes = c.boxes.map((el) => ({ sig: sigOf(el), kind: kindOf(el) }));
      if (c.boxes[0]) c.boxes[0].setAttribute('data-bb-sel', '');
      setSel({ texts: c.texts, placeholder: c.placeholder, boxes, pick: 0 });
    };
    const evs = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'dblclick', 'submit'];
    evs.forEach((t) => document.addEventListener(t, block, { capture: true, passive: false }));
    document.addEventListener('click', onClick, true);
    return () => {
      document.documentElement.classList.remove('bb-picking');
      evs.forEach((t) => document.removeEventListener(t, block, { capture: true }));
      document.removeEventListener('click', onClick, true);
      selEl.current.forEach((el) => el.removeAttribute('data-bb-sel'));
    };
  }, []);
  if (!sel) return null;
  const choose = (i) => {
    selEl.current.forEach((el) => el.removeAttribute('data-bb-sel'));
    selEl.current[i]?.setAttribute('data-bb-sel', '');
    setSel({ ...sel, pick: i });
  };
  const setText = (orig, v) =>
    setCfg((c) => {
      const t = { ...c.texts };
      if (v) t[orig] = v;
      else delete t[orig];
      return { ...c, texts: t };
    });
  const box = sel.boxes[sel.pick];
  const hidden = box && (cfg.hides || []).includes(box.sig);
  const st = (box && cfg.styles?.[box.sig]) || {};
  const setStyle = (k, v) =>
    setCfg((c) => {
      const cur = { ...(c.styles?.[box.sig] || {}) };
      if (v) cur[k] = v;
      else delete cur[k];
      const styles = { ...c.styles };
      if (Object.keys(cur).length) styles[box.sig] = cur;
      else delete styles[box.sig];
      return { ...c, styles };
    });
  const toggleHide = () =>
    setCfg((c) => ({ ...c, hides: hidden ? (c.hides || []).filter((x) => x !== box.sig) : [...(c.hides || []), box.sig] }));
  const close = () => {
    selEl.current.forEach((el) => el.removeAttribute('data-bb-sel'));
    setSel(null);
  };
  return (
    <div data-noedit className="fixed inset-x-0 bottom-0 z-[61] max-h-[60vh] overflow-y-auto rounded-t-3xl border-t-2 border-accent bg-surface p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-2xl">
      <div className="mx-auto grid max-w-3xl gap-2">
        <div className="flex items-center justify-between">
          <b className="text-sm">👆 Seçilen öğe</b>
          <button type="button" className="min-h-[36px] rounded-lg bg-raised px-3 text-sm" onClick={close}>Kapat</button>
        </div>
        {sel.texts.map((tx) => <TextRow key={`t-${tx}`} orig={tx} label="Yazı" cfg={cfg} setText={setText} />)}
        {sel.placeholder && <TextRow key={`p-${sel.placeholder}`} orig={sel.placeholder} label="İpucu yazısı" cfg={cfg} setText={setText} />}
        {sel.boxes.length > 0 && (
          <>
            <div className="flex flex-wrap gap-1">
              {sel.boxes.map((b, i) => (
                <button key={i} type="button" className={`min-h-[36px] rounded-lg px-2 text-xs font-bold ${i === sel.pick ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => choose(i)}>
                  {KIND_NAMES[b.kind] || b.kind}
                </button>
              ))}
            </div>
            <div className="truncate text-xs text-muted">{box.sig.split('|').slice(1).join('|') || '—'}</div>
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={`min-h-[44px] rounded-xl text-sm font-bold ${hidden ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={toggleHide}>
                {hidden ? '👁 Göster' : '🙈 Gizle'}
              </button>
              <select className="input min-h-[44px] py-1 text-sm" value={st.size || ''} onChange={(e) => setStyle('size', e.target.value)} aria-label="Boyut">
                {SIZES.map(([v, l]) => <option key={v} value={v}>{`Boyut: ${l}`}</option>)}
              </select>
              {[['color', 'Yazı rengi'], ['bg', 'Arka plan']].map(([k, l]) => (
                <div key={k} className="flex items-center gap-2 rounded-xl bg-raised px-2">
                  <label className="relative h-8 w-8 shrink-0 overflow-hidden rounded-lg border-2 border-line" style={{ background: st[k] || 'transparent' }}>
                    <input type="color" className="absolute inset-0 h-full w-full cursor-pointer opacity-0" value={st[k] || '#888888'} onChange={(e) => setStyle(k, e.target.value)} aria-label={l} />
                  </label>
                  <span className="flex-1 text-xs">{l}</span>
                  {st[k] && <button type="button" className="text-xs text-muted" onClick={() => setStyle(k, '')} aria-label={`${l} sıfırla`}>↺</button>}
                </div>
              ))}
            </div>
          </>
        )}
        {!sel.texts.length && !sel.placeholder && !sel.boxes.length && <p className="text-sm text-muted">Bu nokta düzenlenemiyor – bir yazıya, düğmeye ya da karta dokunun.</p>}
      </div>
    </div>
  );
}
