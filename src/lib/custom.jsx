import React, { createContext, useContext, useState } from 'react';

/**
 * Arayüz özelleştirme altyapısı (Ayarlar → 🎨 Görünüm → ✏️ Ekranları düzenle).
 * Ekrandaki öğelere `cid` verilir; kullanıcı düzenleme modunda her öğeyi taşıyabilir, gizleyebilir,
 * yeniden adlandırabilir, ikonunu ve seçenek yazılarını değiştirebilir.
 *
 * cfg = { labels: {cid: 'yazı'}, icons: {cid: '🙂'}, hidden: {cid: true}, order: {grup: [cid...]} }
 * Seçenek yazıları: labels[`${cid}.opt.${değer}`]
 */
export const EMPTY_CUSTOM = { labels: {}, icons: {}, hidden: {}, order: {} };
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

/** Ekranın üstünde düzenleme modu çubuğu */
export function EditBar({ onDone, onReset }) {
  return (
    <div className="sticky top-0 z-40 -mx-4 mb-3 flex items-center gap-2 border-b-2 border-accent bg-bg/95 px-4 py-2 backdrop-blur">
      <span className="flex-1 text-sm leading-tight">
        <b>✏️ Düzenleme modu</b>
        <span className="block text-xs text-muted">↑ ↓ taşı · ✏️ ad/ikon · 🙈 gizle · sekmeler arasında gezinebilirsiniz</span>
      </span>
      <button type="button" className="btn-ghost min-h-[40px] px-3 text-xs" onClick={onReset}>↺</button>
      <button type="button" className="btn-primary min-h-[40px] px-4 text-sm" onClick={onDone}>Bitti</button>
    </div>
  );
}
