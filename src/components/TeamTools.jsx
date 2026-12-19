import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * 🛠 Ekip sekmesi: takımın kendi işleri için araçlar. Hepsi oda kaydı olarak saklanır,
 * ekipçe senkronize olur ve çevrimdışı çalışır.
 *   🎨 Taktik tahtası  kind:'board'   – saha üstüne çizim + robot simgeleri, maç bazında
 *   🔋 Batarya         kind:'battery' – şarj durumu, voltaj, kullanım geçmişi
 *   ✅ Kontrol listesi kind:'check'   – turnuva günü listeleri
 */
const rand = () => Math.random().toString(36).slice(2, 10);
const now = () => new Date().toISOString();
const ago = (iso) => {
  if (!iso) return '—';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 60) return 'az önce';
  if (s < 3600) return `${Math.round(s / 60)} dk önce`;
  if (s < 86400) return `${Math.round(s / 3600)} sa önce`;
  return `${Math.round(s / 86400)} gün önce`;
};

/* ============================ 🎨 TAKTİK TAHTASI ============================ */
const COLORS = [
  ['#ef4444', 'Kırmızı'],
  ['#3b82f6', 'Mavi'],
  ['#facc15', 'Sarı'],
  ['#ffffff', 'Beyaz'],
  ['#22c55e', 'Yeşil'],
];
const TOKENS0 = [
  { t: 'K1', c: '#ef4444', x: 120, y: 880 },
  { t: 'K2', c: '#ef4444', x: 260, y: 880 },
  { t: 'M1', c: '#3b82f6', x: 740, y: 880 },
  { t: 'M2', c: '#3b82f6', x: 880, y: 880 },
];
const MAX_POINTS = 2400; // kayıt boyutu sınırı (~32 KB) için

function drawBoard(ctx, size, img, board, sel) {
  ctx.clearRect(0, 0, size, size);
  if (img?.complete) ctx.drawImage(img, 0, 0, size, size);
  else {
    ctx.fillStyle = '#1f2937';
    ctx.fillRect(0, 0, size, size);
  }
  const k = size / 1000;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const s of board.strokes) {
    const p = s.p;
    if (p.length < 2) continue;
    ctx.strokeStyle = s.c;
    ctx.lineWidth = s.w * k;
    ctx.beginPath();
    ctx.moveTo(p[0] * k, p[1] * k);
    for (let i = 2; i < p.length; i += 2) ctx.lineTo(p[i] * k, p[i + 1] * k);
    if (p.length === 2) ctx.lineTo(p[0] * k + 0.1, p[1] * k);
    ctx.stroke();
    // ok ucu
    if (s.a && p.length >= 4) {
      const n = p.length;
      const [x2, y2, x1, y1] = [p[n - 2], p[n - 1], p[Math.max(0, n - 8)], p[Math.max(1, n - 7)]];
      const ang = Math.atan2(y2 - y1, x2 - x1);
      const L = 26;
      ctx.beginPath();
      ctx.moveTo(x2 * k, y2 * k);
      ctx.lineTo((x2 - L * Math.cos(ang - 0.45)) * k, (y2 - L * Math.sin(ang - 0.45)) * k);
      ctx.moveTo(x2 * k, y2 * k);
      ctx.lineTo((x2 - L * Math.cos(ang + 0.45)) * k, (y2 - L * Math.sin(ang + 0.45)) * k);
      ctx.stroke();
    }
  }
  for (const t of board.tokens) {
    const r = 34 * k;
    ctx.fillStyle = t.c;
    ctx.strokeStyle = sel === t.t ? '#facc15' : '#000';
    ctx.lineWidth = (sel === t.t ? 6 : 3) * k;
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(t.x * k - r, t.y * k - r, r * 2, r * 2, 10 * k) : ctx.rect(t.x * k - r, t.y * k - r, r * 2, r * 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = `900 ${24 * k}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(t.t, t.x * k, t.y * k + 1);
  }
}

export function StrategyBoard({ boards, onSave, onDelete, by, flash }) {
  const empty = () => ({ id: `board:${rand()}`, kind: 'board', title: '', matchNo: '', note: '', strokes: [], tokens: TOKENS0.map((t) => ({ ...t })) });
  const [board, setBoard] = useState(empty);
  const [tool, setTool] = useState('pen'); // pen | arrow | move | erase
  const [color, setColor] = useState(COLORS[0][0]);
  const [width, setWidth] = useState(8);
  const [dirty, setDirty] = useState(false);
  const [hist, setHist] = useState([]);
  const wrap = useRef(null);
  const cv = useRef(null);
  const img = useRef(null);
  const drag = useRef(null);
  const [size, setSize] = useState(340);

  useEffect(() => {
    const i = new Image();
    i.src = new URL(`${import.meta.env.BASE_URL || '/'}field.png`, location.href).href;
    i.onload = () => redraw();
    img.current = i;
    const ro = new ResizeObserver(() => setSize(Math.min(720, wrap.current?.clientWidth || 340)));
    if (wrap.current) ro.observe(wrap.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const redraw = (b = board, sel = drag.current?.token) => {
    const c = cv.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(size * dpr)) {
      c.width = Math.round(size * dpr);
      c.height = Math.round(size * dpr);
    }
    const ctx = c.getContext('2d');
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawBoard(ctx, size, img.current, b, sel);
  };
  useEffect(() => redraw(), [board, size]); // eslint-disable-line react-hooks/exhaustive-deps

  const points = board.strokes.reduce((n, s) => n + s.p.length / 2, 0);
  const pos = (e) => {
    const r = cv.current.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * 1000), Math.round(((e.clientY - r.top) / r.height) * 1000)];
  };
  const change = (fn) => {
    setHist((h) => [...h.slice(-30), board]);
    setBoard(fn);
    setDirty(true);
  };
  const down = (e) => {
    e.preventDefault();
    cv.current.setPointerCapture?.(e.pointerId);
    const [x, y] = pos(e);
    if (tool === 'move') {
      const t = [...board.tokens].reverse().find((k) => Math.abs(k.x - x) < 45 && Math.abs(k.y - y) < 45);
      if (t) {
        setHist((h) => [...h.slice(-30), board]);
        drag.current = { token: t.t };
      }
      return;
    }
    if (tool === 'erase') {
      const hit = board.strokes.findLastIndex((s) => {
        for (let i = 0; i < s.p.length; i += 2) if (Math.hypot(s.p[i] - x, s.p[i + 1] - y) < 30) return true;
        return false;
      });
      if (hit >= 0) change((b) => ({ ...b, strokes: b.strokes.filter((_, i) => i !== hit) }));
      return;
    }
    if (points >= MAX_POINTS) {
      flash?.('Tahta dolu – bazı çizgileri silin ya da yeni tahta açın', 'error');
      return;
    }
    setHist((h) => [...h.slice(-30), board]);
    drag.current = { stroke: { c: color, w: width, a: tool === 'arrow' ? 1 : 0, p: [x, y] } };
  };
  const move = (e) => {
    const d = drag.current;
    if (!d) return;
    const [x, y] = pos(e);
    if (d.token) {
      const nb = { ...board, tokens: board.tokens.map((t) => (t.t === d.token ? { ...t, x: Math.max(30, Math.min(970, x)), y: Math.max(30, Math.min(970, y)) } : t)) };
      setBoard(nb);
      setDirty(true);
      return;
    }
    const p = d.stroke.p;
    if (Math.hypot(p[p.length - 2] - x, p[p.length - 1] - y) < 7) return; // sadeleştir
    p.push(x, y);
    redraw({ ...board, strokes: [...board.strokes, d.stroke] });
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.stroke) {
      setBoard((b) => ({ ...b, strokes: [...b.strokes, d.stroke] }));
      setDirty(true);
    } else redraw();
  };
  const undo = () => {
    if (!hist.length) return;
    setBoard(hist[hist.length - 1]);
    setHist((h) => h.slice(0, -1));
    setDirty(true);
  };
  const save = async () => {
    const rec = { ...board, title: board.title.trim() || (board.matchNo ? `Maç ${board.matchNo}` : 'Taktik'), by, updatedAt: now(), createdAt: board.createdAt || now() };
    if (JSON.stringify(rec).length > 30000) return flash?.('Tahta çok büyük – bazı çizgileri silin', 'error');
    await onSave(rec);
    setBoard(rec);
    setDirty(false);
    flash?.('Taktik tahtası kaydedildi ✓');
  };
  const open = (b) => {
    if (dirty && !confirm('Kaydedilmemiş çizim silinsin mi?')) return;
    setBoard({ ...b, strokes: b.strokes || [], tokens: b.tokens?.length ? b.tokens : TOKENS0.map((t) => ({ ...t })) });
    setHist([]);
    setDirty(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const fresh = () => {
    if (dirty && !confirm('Kaydedilmemiş çizim silinsin mi?')) return;
    setBoard(empty());
    setHist([]);
    setDirty(false);
  };
  const toolBtn = (id, label) => (
    <button type="button" aria-pressed={tool === id} className={`min-h-[44px] rounded-xl px-2 text-sm font-bold ${tool === id ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setTool(id)}>
      {label}
    </button>
  );
  const saved = boards.some((b) => b.id === board.id);

  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">🎨 Taktik tahtası</h2>
          <span className="text-xs text-muted">{saved ? (dirty ? '● kaydedilmedi' : '✓ kayıtlı') : 'yeni'}</span>
        </div>
        <div className="grid grid-cols-[1fr_6rem] gap-2">
          <input className="input" placeholder="Başlık (örn. Q14 planı)" value={board.title} onChange={(e) => (setBoard({ ...board, title: e.target.value }), setDirty(true))} aria-label="Tahta başlığı" />
          <input className="input" placeholder="Maç" value={board.matchNo || ''} onChange={(e) => (setBoard({ ...board, matchNo: e.target.value.toUpperCase().slice(0, 8) }), setDirty(true))} aria-label="Maç numarası" />
        </div>
        <div className="grid grid-cols-4 gap-1.5">
          {toolBtn('pen', '✏️ Kalem')}
          {toolBtn('arrow', '➜ Ok')}
          {toolBtn('move', '🤖 Taşı')}
          {toolBtn('erase', '🧽 Sil')}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {COLORS.map(([c, n]) => (
            <button key={c} type="button" aria-label={n} aria-pressed={color === c} onClick={() => (setColor(c), tool === 'move' || tool === 'erase' ? setTool('pen') : null)} className={`h-9 w-9 rounded-full border-2 ${color === c ? 'border-fg ring-2 ring-fg' : 'border-line'}`} style={{ background: c }} />
          ))}
          <select className="input min-h-[40px] w-auto py-1 text-sm" value={width} onChange={(e) => setWidth(Number(e.target.value))} aria-label="Kalınlık">
            <option value={5}>İnce</option>
            <option value={8}>Orta</option>
            <option value={14}>Kalın</option>
          </select>
        </div>
        <div ref={wrap} className="w-full">
          <canvas
            ref={cv}
            style={{ width: size, height: size, touchAction: 'none' }}
            className="mx-auto block rounded-xl border border-line"
            onPointerDown={down}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            aria-label="Saha çizim alanı"
            role="img"
          />
        </div>
        <p className="text-xs text-muted">{tool === 'move' ? 'Robot simgelerini (K1, K2, M1, M2) sürükleyin.' : tool === 'erase' ? 'Silmek istediğiniz çizgiye dokunun.' : 'Parmağınızla saha üstüne rota çizin.'} · {Math.round((points / MAX_POINTS) * 100)}% dolu</p>
        <textarea className="input min-h-[64px]" placeholder="Plan notu (örn. K1 otonomda sol Garden, K2 savunma)" value={board.note || ''} onChange={(e) => (setBoard({ ...board, note: e.target.value }), setDirty(true))} aria-label="Plan notu" />
        <div className="grid grid-cols-[1fr_1fr_2fr] gap-2">
          <button type="button" className="btn-ghost" onClick={undo} disabled={!hist.length}>↶ Geri</button>
          <button type="button" className="btn-ghost" onClick={() => confirm('Tüm çizimler silinsin mi?') && change((b) => ({ ...b, strokes: [], tokens: TOKENS0.map((t) => ({ ...t })) }))}>Temizle</button>
          <button type="button" className="btn-primary" onClick={save}>💾 Kaydet ve paylaş</button>
        </div>
      </section>

      <section className="card grid gap-2">
        <div className="flex items-center justify-between">
          <h3 className="font-bold">📚 Kayıtlı tahtalar ({boards.length})</h3>
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm" onClick={fresh}>➕ Yeni</button>
        </div>
        {!boards.length && <p className="text-sm text-muted">Henüz kayıtlı tahta yok. Çizip “Kaydet ve paylaş”a basınca ekipteki herkes görür.</p>}
        {[...boards].sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')).map((b) => (
          <div key={b.id} className={`flex items-center gap-2 rounded-xl p-2 ${b.id === board.id ? 'bg-accent/15' : 'bg-raised'}`}>
            <button type="button" className="min-w-0 flex-1 text-left" onClick={() => open(b)}>
              <div className="truncate font-semibold">{b.title}{b.matchNo ? ` · ${b.matchNo}` : ''}</div>
              <div className="truncate text-xs text-muted">{b.by || '?'} · {ago(b.updatedAt)}{b.note ? ` · ${b.note}` : ''}</div>
            </button>
            <button type="button" className="min-h-[40px] px-2 text-muted" aria-label={`${b.title} sil`} onClick={() => confirm(`“${b.title}” silinsin mi?`) && (onDelete(b), b.id === board.id && setBoard(empty()))}>🗑</button>
          </div>
        ))}
      </section>
    </div>
  );
}

/* ============================ 🔋 BATARYA ============================ */
const BSTATUS = {
  charged: { l: 'Dolu', tone: 'bg-ok text-black', icon: '🔋' },
  charging: { l: 'Şarjda', tone: 'bg-warn text-black', icon: '🔌' },
  used: { l: 'Boş', tone: 'bg-bad text-white', icon: '🪫' },
  retired: { l: 'Kullanım dışı', tone: 'bg-muted text-bg', icon: '⛔' },
};
const LOW_V = 12.8; // dolu sayılan bataryada bunun altı uyarı (FTC 12V NiMH)

export function Batteries({ batteries, onSave, onDelete, by, flash, nextMatch }) {
  const [name, setName] = useState('');
  const [useFor, setUseFor] = useState({});
  const list = useMemo(() => {
    const rank = { charged: 0, charging: 1, used: 2, retired: 3 };
    return [...batteries].sort((a, b) => rank[a.status] - rank[b.status] || (a.chargedAt || '').localeCompare(b.chargedAt || '') || a.name.localeCompare(b.name));
  }, [batteries]);
  const ready = list.filter((b) => b.status === 'charged');
  const pick = ready.find((b) => !(b.voltage && b.voltage < LOW_V)) || ready[0];

  const update = async (b, patch, ev) => {
    const log = ev ? [{ at: now(), by, ...ev }, ...(b.log || [])].slice(0, 40) : b.log || [];
    await onSave({ ...b, ...patch, log, updatedAt: now() });
  };
  const add = async () => {
    const n = name.trim().slice(0, 20);
    if (!n) return;
    if (batteries.some((b) => b.name.toLocaleLowerCase('tr') === n.toLocaleLowerCase('tr'))) return flash?.('Bu adda batarya var', 'error');
    await onSave({ id: `bat:${rand()}`, kind: 'battery', name: n, status: 'charged', voltage: null, cycles: 0, chargedAt: now(), log: [{ at: now(), by, ev: 'added' }], createdAt: now(), updatedAt: now() });
    setName('');
  };
  const EV = { used: 'maçta kullanıldı', charging: 'şarja takıldı', charged: 'doldu', added: 'eklendi', retired: 'kullanım dışı', volt: 'voltaj ölçüldü' };

  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">🔋 Batarya takibi</h2>
        <div className="grid grid-cols-4 gap-2 text-center">
          {Object.entries(BSTATUS).map(([k, s]) => (
            <div key={k} className="rounded-xl bg-raised p-2">
              <div className="text-2xl font-extrabold tabular-nums">{batteries.filter((b) => b.status === k).length}</div>
              <div className="text-[11px] text-muted">{s.icon} {s.l}</div>
            </div>
          ))}
        </div>
        {batteries.length > 0 && (
          <p className={`rounded-xl p-3 text-sm font-semibold ${pick ? 'bg-ok/15 text-ok' : 'bg-bad/15 text-bad'}`}>
            {pick ? (
              <>
                ✅ Sıradaki maç{nextMatch ? ` (${nextMatch})` : ''} için önerilen: <b>{pick.name}</b>
                {pick.voltage ? ` · ${pick.voltage} V` : ''} – en uzun süredir dolu bekleyen
              </>
            ) : (
              '⚠ Dolu batarya yok! Hemen birini şarja takın.'
            )}
          </p>
        )}
        <div className="grid grid-cols-[1fr_auto] gap-2">
          <input className="input" placeholder="Batarya adı (örn. B1, Sarı bant)" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} aria-label="Batarya adı" />
          <button type="button" className="btn-primary px-4" onClick={add} disabled={!name.trim()}>➕ Ekle</button>
        </div>
      </section>

      {list.map((b) => {
        const s = BSTATUS[b.status] || BSTATUS.charged;
        const low = b.status === 'charged' && b.voltage && b.voltage < LOW_V;
        return (
          <section key={b.id} className="card grid gap-2">
            <div className="flex items-center gap-2">
              <span className="text-2xl">{s.icon}</span>
              <b className="min-w-0 flex-1 truncate text-lg">{b.name}</b>
              <span className={`rounded-full px-3 py-1 text-xs font-bold ${s.tone}`}>{s.l}</span>
            </div>
            <div className="flex flex-wrap gap-x-3 text-xs text-muted">
              <span>{b.cycles || 0} maç</span>
              {b.chargedAt && b.status === 'charged' && <span>dolu: {ago(b.chargedAt)}</span>}
              {b.lastMatch && <span>son maç: {b.lastMatch}</span>}
              {b.voltage ? <span className={low ? 'font-bold text-bad' : ''}>{b.voltage} V{low ? ' ⚠ düşük' : ''}</span> : null}
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {b.status === 'charged' ? (
                <>
                  <input className="input min-h-[44px] py-1 text-sm" placeholder="Maç" value={useFor[b.id] || ''} onChange={(e) => setUseFor({ ...useFor, [b.id]: e.target.value.toUpperCase().slice(0, 8) })} aria-label={`${b.name} kullanılacağı maç`} />
                  <button type="button" className="btn min-h-[44px] col-span-2 bg-accent text-sm text-accent-fg" onClick={() => update(b, { status: 'used', cycles: (b.cycles || 0) + 1, lastMatch: useFor[b.id] || null, usedAt: now() }, { ev: 'used', match: useFor[b.id] || null }).then(() => setUseFor({ ...useFor, [b.id]: '' }))}>
                    🤖 Maçta kullanıldı
                  </button>
                </>
              ) : b.status === 'used' ? (
                <button type="button" className="btn min-h-[44px] col-span-3 bg-warn text-sm text-black" onClick={() => update(b, { status: 'charging', chargingAt: now() }, { ev: 'charging' })}>🔌 Şarja takıldı</button>
              ) : b.status === 'charging' ? (
                <button type="button" className="btn min-h-[44px] col-span-3 bg-ok text-sm text-black" onClick={() => update(b, { status: 'charged', chargedAt: now() }, { ev: 'charged' })}>
                  ⚡ Şarj oldu{b.chargingAt ? ` (${ago(b.chargingAt)} takıldı)` : ''}
                </button>
              ) : (
                <button type="button" className="btn min-h-[44px] col-span-3 bg-raised text-sm" onClick={() => update(b, { status: 'used' }, { ev: 'used' })}>↺ Tekrar kullanıma al</button>
              )}
            </div>
            <details className="text-sm">
              <summary className="cursor-pointer select-none text-xs text-muted">Voltaj, geçmiş, diğer</summary>
              <div className="mt-2 grid gap-2">
                <label className="flex items-center gap-2">
                  <span className="text-xs text-muted">Voltaj (V)</span>
                  <input
                    className="input min-h-[40px] w-24 py-1"
                    inputMode="decimal"
                    defaultValue={b.voltage || ''}
                    onBlur={(e) => {
                      const v = Number(String(e.target.value).replace(',', '.'));
                      if (v && v !== b.voltage && v > 5 && v < 20) update(b, { voltage: +v.toFixed(2) }, { ev: 'volt', v: +v.toFixed(2) });
                    }}
                    aria-label={`${b.name} voltaj`}
                  />
                </label>
                <ul className="grid gap-0.5 text-xs">
                  {(b.log || []).slice(0, 10).map((l, i) => (
                    <li key={i} className="text-muted">
                      {ago(l.at)} · {l.by || '?'} · {EV[l.ev] || l.ev}{l.match ? ` (${l.match})` : ''}{l.v ? ` ${l.v} V` : ''}
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => update(b, { status: b.status === 'retired' ? 'used' : 'retired' }, { ev: 'retired' })}>
                    {b.status === 'retired' ? '↺ Kullanıma al' : '⛔ Kullanım dışı'}
                  </button>
                  <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => confirm(`${b.name} silinsin mi?`) && onDelete(b)}>🗑 Sil</button>
                </div>
              </div>
            </details>
          </section>
        );
      })}
      {!batteries.length && <p className="card text-sm text-muted">Bataryalarınızı ekleyin (ör. B1, B2…). Maçta kullanılan, şarjda olan ve dolu bataryaları tüm ekip anlık görür.</p>}
    </div>
  );
}

/* ============================ ✅ KONTROL LİSTESİ ============================ */
export const CHECK_TEMPLATES = [
  {
    title: '🏁 Maç öncesi (sürücü ekibi)',
    items: ['Dolu batarya takıldı', 'Batarya kablosu ve şalter sağlam', 'Driver Hub ve Control Hub açık, bağlı', 'Doğru otonom seçildi', 'Robot başlangıç konumunda ve boyut içinde', 'Gamepad’ler şarjlı ve bağlı', 'Önceden yüklenen parçalar yerinde', 'Takım işaretleri (numara/renk) doğru ittifakta'],
  },
  {
    title: '🔧 Maç sonrası kontrol',
    items: ['Batarya çıkarıldı ve şarja takıldı', 'Vidalar ve zip bağları kontrol edildi', 'Kablolar ve konnektörler sağlam', 'Tekerlekler ve intake temiz', 'Sorunlar ekibe bildirildi'],
  },
  {
    title: '🧳 Turnuva çantası',
    items: ['Yedek bataryalar ve şarj cihazları', 'Driver Hub, Control Hub, yedek kablolar', 'Gamepad’ler ve şarj kabloları', 'Alet çantası (alyan, tornavida, pense)', 'Yedek parçalar (dişli, kayış, vida)', 'Zip bağı ve bant', 'Uzatma kablosu / çoklu priz', 'Takım tişörtleri ve gözlükler', 'Mühendislik portfolyosu'],
  },
];

export function Checklists({ lists, onSave, onDelete, by }) {
  const [openId, setOpenId] = useState(null);
  const [newItem, setNewItem] = useState({});
  const sorted = useMemo(() => [...lists].sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')), [lists]);
  const save = (l, items, extra = {}) => onSave({ ...l, ...extra, items, updatedAt: now() });
  const create = async (tpl) => {
    const id = `check:${rand()}`;
    await onSave({ id, kind: 'check', title: tpl?.title || 'Yeni liste', items: (tpl?.items || []).map((text) => ({ id: rand(), text, done: false })), createdAt: now(), updatedAt: now() });
    setOpenId(id);
  };
  const missing = CHECK_TEMPLATES.filter((t) => !lists.some((l) => l.title === t.title));

  return (
    <div className="grid gap-4">
      <section className="card grid gap-2">
        <h2 className="text-lg font-bold">✅ Kontrol listeleri</h2>
        <p className="text-sm text-muted">Ekipçe ortak: biri işaretleyince herkes görür. Her maçtan önce “↺ Sıfırla” ile listeyi yeniden başlatın.</p>
        <div className="flex flex-wrap gap-2">
          {missing.map((t) => (
            <button key={t.title} type="button" className="btn-ghost min-h-[40px] px-3 text-sm" onClick={() => create(t)}>➕ {t.title}</button>
          ))}
          <button type="button" className="btn-ghost min-h-[40px] px-3 text-sm" onClick={() => create(null)}>➕ Boş liste</button>
        </div>
      </section>
      {sorted.map((l) => {
        const done = l.items.filter((i) => i.done).length;
        const pct = l.items.length ? Math.round((done / l.items.length) * 100) : 0;
        const open = openId === l.id || sorted.length === 1;
        return (
          <section key={l.id} className="card grid gap-2">
            <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpenId(open ? null : l.id)} aria-expanded={open}>
              <b className="min-w-0 flex-1 truncate">{l.title}</b>
              <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${pct === 100 ? 'bg-ok text-black' : 'bg-raised'}`}>{done}/{l.items.length}</span>
              <span className="text-muted">{open ? '▴' : '▾'}</span>
            </button>
            <div className="h-2 overflow-hidden rounded-full bg-raised">
              <div className={`h-full rounded-full ${pct === 100 ? 'bg-ok' : 'bg-accent'}`} style={{ width: `${pct}%` }} />
            </div>
            {open && (
              <div className="grid gap-1.5">
                {l.items.map((it) => (
                  <div key={it.id} className="flex items-center gap-2 rounded-xl bg-raised px-2">
                    <label className="flex min-h-[48px] min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input
                        type="checkbox"
                        className="h-6 w-6 shrink-0 accent-[rgb(var(--accent))]"
                        checked={it.done}
                        onChange={() => save(l, l.items.map((x) => (x.id === it.id ? { ...x, done: !x.done, by: !x.done ? by : null, at: !x.done ? now() : null } : x)))}
                      />
                      <span className={`min-w-0 flex-1 ${it.done ? 'text-muted line-through' : ''}`}>
                        {it.text}
                        {it.done && it.by && <span className="block text-[11px] no-underline">✓ {it.by} · {ago(it.at)}</span>}
                      </span>
                    </label>
                    <button type="button" className="min-h-[40px] px-1 text-muted" aria-label={`${it.text} sil`} onClick={() => save(l, l.items.filter((x) => x.id !== it.id))}>✕</button>
                  </div>
                ))}
                <div className="grid grid-cols-[1fr_auto] gap-2">
                  <input
                    className="input min-h-[44px]"
                    placeholder="Madde ekle"
                    value={newItem[l.id] || ''}
                    onChange={(e) => setNewItem({ ...newItem, [l.id]: e.target.value })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && (newItem[l.id] || '').trim()) {
                        save(l, [...l.items, { id: rand(), text: newItem[l.id].trim().slice(0, 120), done: false }]);
                        setNewItem({ ...newItem, [l.id]: '' });
                      }
                    }}
                    aria-label={`${l.title} madde ekle`}
                  />
                  <button
                    type="button"
                    className="btn-primary px-4"
                    disabled={!(newItem[l.id] || '').trim()}
                    onClick={() => {
                      save(l, [...l.items, { id: rand(), text: newItem[l.id].trim().slice(0, 120), done: false }]);
                      setNewItem({ ...newItem, [l.id]: '' });
                    }}
                  >
                    ➕
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => save(l, l.items.map((x) => ({ ...x, done: false, by: null, at: null })))}>↺ Sıfırla</button>
                  <button
                    type="button"
                    className="btn-ghost min-h-[40px] text-xs"
                    onClick={() => {
                      const t = prompt('Liste adı', l.title);
                      if (t && t.trim()) save(l, l.items, { title: t.trim().slice(0, 60) });
                    }}
                  >
                    ✏️ Ad
                  </button>
                  <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => confirm(`“${l.title}” silinsin mi?`) && onDelete(l)}>🗑 Sil</button>
                </div>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

/* ============================ 🔧 ARIZA GÜNLÜĞÜ ============================ */
export const PARTS = ['Şasi', 'Intake', 'Kol / Lift', 'Atıcı', 'Elektronik', 'Yazılım', 'Diğer'];
const SEV = {
  high: { l: 'Ciddi', tone: 'bg-bad text-white' },
  mid: { l: 'Orta', tone: 'bg-warn text-black' },
  low: { l: 'Hafif', tone: 'bg-raised' },
};
const ISTATUS = {
  open: { l: 'Açık', tone: 'border-bad text-bad' },
  fixing: { l: 'Tamirde', tone: 'border-warn text-warn' },
  fixed: { l: 'Çözüldü', tone: 'border-ok text-ok' },
};
/** Alt menü rozeti için: açık ciddi arıza sayısı */
export const openCritical = (issues) => issues.filter((i) => i.severity === 'high' && i.status !== 'fixed').length;

export function IssueLog({ issues, onSave, onDelete, by }) {
  const blank = { title: '', part: PARTS[0], severity: 'mid', matchNo: '', note: '' };
  const [f, setF] = useState(blank);
  const [show, setShow] = useState('active'); // active | fixed | all
  const list = useMemo(() => {
    const rank = { high: 0, mid: 1, low: 2 };
    return [...issues]
      .filter((i) => (show === 'all' ? true : show === 'fixed' ? i.status === 'fixed' : i.status !== 'fixed'))
      .sort((a, b) => (a.status === 'fixed') - (b.status === 'fixed') || rank[a.severity] - rank[b.severity] || (b.createdAt || '').localeCompare(a.createdAt || ''));
  }, [issues, show]);
  const add = async () => {
    if (!f.title.trim()) return;
    await onSave({ id: `issue:${rand()}`, kind: 'issue', ...f, title: f.title.trim().slice(0, 100), status: 'open', by, log: [{ at: now(), by, ev: 'open' }], createdAt: now(), updatedAt: now() });
    setF(blank);
  };
  const setStatus = (i, status) => onSave({ ...i, status, fixedAt: status === 'fixed' ? now() : null, assignee: status === 'fixing' ? i.assignee || by : i.assignee, log: [{ at: now(), by, ev: status }, ...(i.log || [])].slice(0, 30), updatedAt: now() });
  const counts = { open: issues.filter((i) => i.status === 'open').length, fixing: issues.filter((i) => i.status === 'fixing').length, fixed: issues.filter((i) => i.status === 'fixed').length };
  // en çok sorun çıkaran parça
  const byPart = PARTS.map((p) => [p, issues.filter((i) => i.part === p).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1]);

  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">🔧 Arıza günlüğü</h2>
        <div className="grid grid-cols-3 gap-2 text-center">
          {Object.entries(ISTATUS).map(([k, s]) => (
            <div key={k} className="rounded-xl bg-raised p-2">
              <div className="text-2xl font-extrabold tabular-nums">{counts[k]}</div>
              <div className="text-[11px] text-muted">{s.l}</div>
            </div>
          ))}
        </div>
        {byPart.length > 0 && <p className="text-xs text-muted">En çok sorun: {byPart.slice(0, 3).map(([p, n]) => `${p} (${n})`).join(' · ')}</p>}
        <input className="input" placeholder="Sorun (örn. Sol intake motoru takılıyor)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Sorun" />
        <div className="grid grid-cols-2 gap-2">
          <select className="input" value={f.part} onChange={(e) => setF({ ...f, part: e.target.value })} aria-label="Parça">
            {PARTS.map((p) => <option key={p} value={p}>{p}</option>)}
          </select>
          <input className="input" placeholder="Maç (isteğe bağlı)" value={f.matchNo} onChange={(e) => setF({ ...f, matchNo: e.target.value.toUpperCase().slice(0, 8) })} aria-label="Arızanın görüldüğü maç" />
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          {Object.entries(SEV).map(([k, s]) => (
            <button key={k} type="button" aria-pressed={f.severity === k} className={`min-h-[44px] rounded-xl text-sm font-bold ${f.severity === k ? s.tone : 'bg-raised text-muted'}`} onClick={() => setF({ ...f, severity: k })}>{s.l}</button>
          ))}
        </div>
        <textarea className="input min-h-[60px]" placeholder="Ayrıntı / olası sebep" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Arıza ayrıntısı" />
        <button type="button" className="btn-primary" onClick={add} disabled={!f.title.trim()}>➕ Arızayı kaydet</button>
      </section>

      <div className="grid grid-cols-3 gap-1 rounded-2xl bg-surface p-1">
        {[['active', 'Açık / tamirde'], ['fixed', 'Çözülen'], ['all', 'Hepsi']].map(([k, l]) => (
          <button key={k} type="button" className={`min-h-[40px] rounded-xl text-sm font-bold ${show === k ? 'bg-accent text-accent-fg' : 'text-muted'}`} onClick={() => setShow(k)}>{l}</button>
        ))}
      </div>
      {!list.length && <p className="card text-sm text-muted">{show === 'active' ? 'Açık arıza yok 🎉' : 'Kayıt yok.'}</p>}
      {list.map((i) => (
        <section key={i.id} className={`card grid gap-2 ${i.status === 'fixed' ? 'opacity-70' : ''}`}>
          <div className="flex items-start gap-2">
            <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${SEV[i.severity]?.tone}`}>{SEV[i.severity]?.l}</span>
            <b className={`min-w-0 flex-1 ${i.status === 'fixed' ? 'line-through' : ''}`}>{i.title}</b>
            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-xs font-bold ${ISTATUS[i.status]?.tone}`}>{ISTATUS[i.status]?.l}</span>
          </div>
          <div className="text-xs text-muted">
            {i.part}{i.matchNo ? ` · ${i.matchNo}` : ''} · {i.by || '?'} · {ago(i.createdAt)}
            {i.assignee && i.status === 'fixing' ? ` · 🔧 ${i.assignee}` : ''}
            {i.status === 'fixed' && i.fixedAt ? ` · çözüldü ${ago(i.fixedAt)}` : ''}
          </div>
          {i.note && <p className="text-sm">{i.note}</p>}
          <div className="grid grid-cols-3 gap-1.5">
            {i.status !== 'fixing' && i.status !== 'fixed' && <button type="button" className="btn min-h-[40px] bg-warn text-xs text-black" onClick={() => setStatus(i, 'fixing')}>🔧 Üstleniyorum</button>}
            {i.status !== 'fixed' && <button type="button" className="btn min-h-[40px] bg-ok text-xs text-black" onClick={() => setStatus(i, 'fixed')}>✅ Çözüldü</button>}
            {i.status === 'fixed' && <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => setStatus(i, 'open')}>↺ Tekrar açıldı</button>}
            <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => confirm(`“${i.title}” silinsin mi?`) && onDelete(i)}>🗑 Sil</button>
          </div>
        </section>
      ))}
    </div>
  );
}

/* ============================ 📒 MAÇ SONRASI DEĞERLENDİRME ============================ */
const RES = {
  win: { l: 'Kazandık', tone: 'bg-ok text-black', s: 'G' },
  loss: { l: 'Kaybettik', tone: 'bg-bad text-white', s: 'M' },
  tie: { l: 'Berabere', tone: 'bg-warn text-black', s: 'B' },
};
const AUTO = { yes: 'Tam çalıştı', partial: 'Kısmen', no: 'Çalışmadı' };

export function Debriefs({ items, onSave, onDelete, by }) {
  const blank = { matchNo: '', result: null, ours: '', theirs: '', autoRes: null, penalties: 0, feel: 0, well: '', improve: '' };
  const [f, setF] = useState(blank);
  const [editId, setEditId] = useState(null);
  const sorted = useMemo(() => [...items].sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || '')), [items]);
  const stats = useMemo(() => {
    const n = items.length;
    const scores = items.map((d) => Number(d.ours)).filter((x) => Number.isFinite(x) && x > 0);
    const autoKnown = items.filter((d) => AUTO[d.autoRes]);
    return {
      n,
      w: items.filter((d) => d.result === 'win').length,
      l: items.filter((d) => d.result === 'loss').length,
      t: items.filter((d) => d.result === 'tie').length,
      avg: scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : null,
      best: scores.length ? Math.max(...scores) : null,
      autoPct: autoKnown.length ? Math.round((autoKnown.filter((d) => d.autoRes === 'yes').length / autoKnown.length) * 100) : null,
      pen: n ? +(items.reduce((a, d) => a + (Number(d.penalties) || 0), 0) / n).toFixed(1) : null,
    };
  }, [items]);
  const chrono = useMemo(() => [...items].filter((d) => Number(d.ours) > 0).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')).slice(-15), [items]);
  const maxS = Math.max(1, ...chrono.map((d) => Math.max(Number(d.ours) || 0, Number(d.theirs) || 0)));
  const [hi, setHi] = useState(null);

  const save = async () => {
    if (!f.matchNo.trim()) return;
    const base = editId ? items.find((d) => d.id === editId) : null;
    await onSave({ ...(base || { id: `deb:${rand()}`, kind: 'debrief', createdAt: now(), by }), ...f, matchNo: f.matchNo.trim(), updatedAt: now() });
    setF(blank);
    setEditId(null);
  };
  const edit = (d) => {
    setEditId(d.id);
    setF({ ...blank, ...d });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const seg = (key, opts) => (
    <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${Object.keys(opts).length}, minmax(0,1fr))` }}>
      {Object.entries(opts).map(([k, v]) => (
        <button key={k} type="button" aria-pressed={f[key] === k} className={`min-h-[44px] rounded-xl px-1 text-sm font-bold ${f[key] === k ? (v.tone || 'bg-accent text-accent-fg') : 'bg-raised text-muted'}`} onClick={() => setF({ ...f, [key]: f[key] === k ? null : k })}>
          {v.l || v}
        </button>
      ))}
    </div>
  );

  return (
    <div className="grid gap-4">
      {stats.n > 0 && (
        <section className="card grid gap-3">
          <h2 className="text-lg font-bold">📈 Kendi maçlarımız</h2>
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.w}-{stats.l}-{stats.t}</div><div className="text-[11px] text-muted">G-M-B</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.avg ?? '—'}</div><div className="text-[11px] text-muted">ort. ittifak skoru</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.best ?? '—'}</div><div className="text-[11px] text-muted">en yüksek</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.autoPct != null ? `%${stats.autoPct}` : '—'}</div><div className="text-[11px] text-muted">otonom tam çalıştı</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.pen ?? '—'}</div><div className="text-[11px] text-muted">maç başı ceza</div></div>
            <div className="rounded-xl bg-raised p-2"><div className="text-xl font-extrabold tabular-nums">{stats.n}</div><div className="text-[11px] text-muted">değerlendirme</div></div>
          </div>
          {chrono.length > 1 && (
            <div className="grid gap-1">
              <div className="h-5 text-xs font-semibold tabular-nums">{hi != null ? `${chrono[hi].matchNo}: ${chrono[hi].ours}${chrono[hi].theirs ? ` – ${chrono[hi].theirs}` : ''} ${RES[chrono[hi].result]?.l || ''}` : <span className="text-muted">Skorlarımız (son {chrono.length} maç) · çubuğa dokunun</span>}</div>
              <div className="flex h-28 items-end gap-1 border-b border-line" onPointerLeave={() => setHi(null)}>
                {chrono.map((d, i) => (
                  <button key={d.id} type="button" className="flex h-full min-w-0 flex-1 items-end" onPointerEnter={() => setHi(i)} onClick={() => setHi(i)} aria-label={`${d.matchNo}: ${d.ours}`}>
                    <span className={`block w-full rounded-t ${hi === i ? 'bg-fg' : d.result === 'loss' ? 'bg-bad' : d.result === 'win' ? 'bg-ok' : 'bg-accent'}`} style={{ height: `${Math.max(4, (Number(d.ours) / maxS) * 100)}%` }} />
                  </button>
                ))}
              </div>
              <div className="flex gap-1 text-[10px] text-muted">{chrono.map((d) => <span key={d.id} className="min-w-0 flex-1 truncate text-center">{d.matchNo}</span>)}</div>
              <p className="text-[11px] text-muted">Yeşil: kazandık · kırmızı: kaybettik · sarı: berabere ya da sonuç girilmedi</p>
            </div>
          )}
        </section>
      )}

      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📒 {editId ? 'Değerlendirmeyi düzenle' : 'Maç sonrası değerlendirme'}</h2>
        <p className="-mt-2 text-xs text-muted">Kendi maçımızdan hemen sonra sürücü ekibiyle doldurun.</p>
        <input className="input text-lg font-bold" placeholder="Maç (örn. Q14)" value={f.matchNo} onChange={(e) => setF({ ...f, matchNo: e.target.value.toUpperCase().slice(0, 8) })} aria-label="Değerlendirilen maç" />
        <span className="label mb-0">Sonuç</span>
        {seg('result', RES)}
        <div className="grid grid-cols-2 gap-2">
          <label className="grid gap-1"><span className="text-xs text-muted">Bizim ittifak skoru</span><input className="input" inputMode="numeric" value={f.ours} onChange={(e) => setF({ ...f, ours: e.target.value.replace(/\D/g, '').slice(0, 3) })} aria-label="Bizim skor" /></label>
          <label className="grid gap-1"><span className="text-xs text-muted">Rakip skoru</span><input className="input" inputMode="numeric" value={f.theirs} onChange={(e) => setF({ ...f, theirs: e.target.value.replace(/\D/g, '').slice(0, 3) })} aria-label="Rakip skor" /></label>
        </div>
        <span className="label mb-0">Otonomumuz</span>
        {seg('autoRes', AUTO)}
        <div className="grid grid-cols-2 gap-2">
          <div className="grid gap-1">
            <span className="text-xs text-muted">Aldığımız ceza</span>
            <div className="grid grid-cols-[auto_1fr_auto] items-center gap-1">
              <button type="button" className="btn-ghost min-h-[44px] px-3" onClick={() => setF({ ...f, penalties: Math.max(0, (f.penalties || 0) - 1) })} aria-label="Ceza azalt">−</button>
              <span className="text-center text-xl font-extrabold tabular-nums">{f.penalties || 0}</span>
              <button type="button" className="btn-ghost min-h-[44px] px-3" onClick={() => setF({ ...f, penalties: (f.penalties || 0) + 1 })} aria-label="Ceza artır">+</button>
            </div>
          </div>
          <div className="grid gap-1">
            <span className="text-xs text-muted">Sürüş hissi</span>
            <div className="flex justify-between">
              {[1, 2, 3, 4, 5].map((n) => (
                <button key={n} type="button" aria-label={`${n} yıldız`} className={`min-h-[44px] text-2xl ${n <= f.feel ? 'text-warn' : 'text-line'}`} onClick={() => setF({ ...f, feel: f.feel === n ? 0 : n })}>★</button>
              ))}
            </div>
          </div>
        </div>
        <textarea className="input min-h-[60px]" placeholder="İyi giden ne oldu?" value={f.well} onChange={(e) => setF({ ...f, well: e.target.value })} aria-label="İyi giden" />
        <textarea className="input min-h-[60px]" placeholder="Bir sonraki maçta neyi düzeltmeliyiz?" value={f.improve} onChange={(e) => setF({ ...f, improve: e.target.value })} aria-label="Düzeltilecek" />
        <div className={`grid gap-2 ${editId ? 'grid-cols-[1fr_2fr]' : ''}`}>
          {editId && <button type="button" className="btn-ghost" onClick={() => (setEditId(null), setF(blank))}>Vazgeç</button>}
          <button type="button" className="btn-primary" onClick={save} disabled={!f.matchNo.trim()}>💾 {editId ? 'Güncelle' : 'Kaydet'}</button>
        </div>
      </section>

      {sorted.map((d) => (
        <section key={d.id} className="card grid gap-1.5">
          <div className="flex items-center gap-2">
            <b className="text-lg">{d.matchNo}</b>
            {d.result && <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${RES[d.result].tone}`}>{RES[d.result].l}</span>}
            <span className="flex-1 text-right font-extrabold tabular-nums">{d.ours || '—'}{d.theirs ? ` – ${d.theirs}` : ''}</span>
          </div>
          <div className="text-xs text-muted">
            {AUTO[d.autoRes] ? `Otonom: ${AUTO[d.autoRes]} · ` : ''}{d.penalties ? `${d.penalties} ceza · ` : ''}{d.feel ? `${'★'.repeat(d.feel)} · ` : ''}{d.by || '?'} · {ago(d.createdAt)}
          </div>
          {d.well && <p className="text-sm">👍 {d.well}</p>}
          {d.improve && <p className="text-sm">🛠 {d.improve}</p>}
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => edit(d)}>✏️ Düzenle</button>
            <button type="button" className="btn-ghost min-h-[40px] text-xs" onClick={() => confirm(`${d.matchNo} değerlendirmesi silinsin mi?`) && onDelete(d)}>🗑 Sil</button>
          </div>
        </section>
      ))}
      {!items.length && <p className="card text-sm text-muted">Henüz değerlendirme yok. Her maçımızdan sonra kısa bir değerlendirme, takımın nerede geliştiğini gösterir.</p>}
    </div>
  );
}

/* ============================ 📣 EKİP DUYURULARI ============================ */
const SEEN_ANN = 'bb2.ann.seen';
export const loadSeenAnn = () => {
  try {
    return new Set(JSON.parse(localStorage.getItem(SEEN_ANN)) || []);
  } catch {
    return new Set();
  }
};
export const markAnnSeen = (ids) => {
  const s = loadSeenAnn();
  ids.forEach((i) => s.add(i));
  try {
    localStorage.setItem(SEEN_ANN, JSON.stringify([...s].slice(-300)));
  } catch { /* depolama yok */ }
};
/** Gösterilecek duyurular: süresi geçmemiş olanlar (sabitlenmiş olanlar hep) */
export const liveAnnouncements = (items) => {
  const t = Date.now();
  return items.filter((a) => a.pin || !a.expiresAt || Date.parse(a.expiresAt) > t).sort((a, b) => (b.urgent - a.urgent) || (b.createdAt || '').localeCompare(a.createdAt || ''));
};

/** Uygulamanın üstünde görünen bant: okunmamış ilk duyuru */
export function AnnouncementBanner({ items, by, onOpen }) {
  const [seen, setSeen] = useState(loadSeenAnn);
  const live = liveAnnouncements(items).filter((a) => !seen.has(a.id) && a.by !== by);
  if (!live.length) return null;
  const a = live[0];
  const ok = () => {
    markAnnSeen([a.id]);
    setSeen(loadSeenAnn());
  };
  return (
    <div role="status" className={`mt-3 flex items-start gap-3 rounded-2xl border-2 p-3 ${a.urgent ? 'border-bad bg-bad/15' : 'border-accent bg-accent/10'}`}>
      <span className="text-2xl">{a.urgent ? '🚨' : '📣'}</span>
      <div className="min-w-0 flex-1">
        <p className="whitespace-pre-wrap text-sm font-semibold">{a.text}</p>
        <p className="text-xs text-muted">{a.by || '?'} · {ago(a.createdAt)}{live.length > 1 ? ` · +${live.length - 1} duyuru daha` : ''}</p>
      </div>
      <div className="grid gap-1">
        <button type="button" className="btn-primary min-h-[40px] px-3 text-sm" onClick={ok}>Okudum</button>
        {live.length > 1 && <button type="button" className="btn-ghost min-h-[36px] px-2 text-xs" onClick={onOpen}>Tümü</button>}
      </div>
    </div>
  );
}

export function Announcements({ items, onSave, onDelete, by }) {
  const [text, setText] = useState('');
  const [urgent, setUrgent] = useState(false);
  const [pin, setPin] = useState(false);
  const [hours, setHours] = useState(6);
  const [, force] = useState(0);
  const seen = loadSeenAnn();
  const live = liveAnnouncements(items);
  const old = items.filter((a) => !live.includes(a)).sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
  useEffect(() => {
    // listeyi görmek = okumak
    markAnnSeen(live.map((a) => a.id));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length]);
  const post = async () => {
    const t = text.trim();
    if (!t) return;
    await onSave({ id: `ann:${rand()}`, kind: 'announce', text: t.slice(0, 500), urgent, pin, by, expiresAt: pin ? null : new Date(Date.now() + hours * 3600000).toISOString(), createdAt: now(), updatedAt: now() });
    setText('');
    setUrgent(false);
    setPin(false);
  };
  const row = (a) => (
    <section key={a.id} className={`card grid gap-2 ${a.urgent ? 'border-2 border-bad' : ''}`}>
      <div className="flex items-start gap-2">
        <span className="text-xl">{a.urgent ? '🚨' : a.pin ? '📌' : '📣'}</span>
        <p className="min-w-0 flex-1 whitespace-pre-wrap">{a.text}</p>
        {!seen.has(a.id) && a.by !== by && <span className="rounded-full bg-accent px-2 text-[10px] font-bold text-accent-fg">yeni</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span className="flex-1">{a.by || '?'} · {ago(a.createdAt)}{a.pin ? ' · sabitlendi' : a.expiresAt ? ` · ${Date.parse(a.expiresAt) > Date.now() ? 'süresi doluyor' : 'süresi doldu'} ${new Date(a.expiresAt).toLocaleTimeString('tr', { hour: '2-digit', minute: '2-digit' })}` : ''}</span>
        <button type="button" className="min-h-[36px] px-2" onClick={() => onSave({ ...a, pin: !a.pin, expiresAt: a.pin ? new Date(Date.now() + 3 * 3600000).toISOString() : null, updatedAt: now() }).then(() => force((n) => n + 1))}>{a.pin ? 'Sabitlemeyi kaldır' : '📌 Sabitle'}</button>
        <button type="button" className="min-h-[36px] px-2" aria-label="Duyuruyu sil" onClick={() => confirm('Duyuru silinsin mi?') && onDelete(a)}>🗑</button>
      </div>
    </section>
  );
  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📣 Ekip duyuruları</h2>
        <p className="-mt-2 text-xs text-muted">Yazdığınız duyuru ekipteki herkesin ekranının üstünde, “Okudum” diyene kadar görünür.</p>
        <textarea className="input min-h-[80px]" placeholder="örn. Q14 için 10:30’da kuyrukta olun, B3 bataryasını getirin" value={text} onChange={(e) => setText(e.target.value)} aria-label="Duyuru metni" />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" aria-pressed={urgent} className={`min-h-[44px] rounded-xl text-sm font-bold ${urgent ? 'bg-bad text-white' : 'bg-raised'}`} onClick={() => setUrgent(!urgent)}>🚨 Acil</button>
          <button type="button" aria-pressed={pin} className={`min-h-[44px] rounded-xl text-sm font-bold ${pin ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setPin(!pin)}>📌 Sabitle</button>
        </div>
        {!pin && (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted">Gösterim süresi</span>
            <select className="input min-h-[40px] w-auto py-1" value={hours} onChange={(e) => setHours(Number(e.target.value))} aria-label="Gösterim süresi">
              <option value={1}>1 saat</option>
              <option value={3}>3 saat</option>
              <option value={6}>6 saat</option>
              <option value={24}>1 gün</option>
              <option value={72}>3 gün</option>
            </select>
          </label>
        )}
        <button type="button" className="btn-primary" onClick={post} disabled={!text.trim()}>📣 Duyur</button>
      </section>
      {live.map(row)}
      {!live.length && <p className="card text-sm text-muted">Şu an geçerli duyuru yok.</p>}
      {old.length > 0 && (
        <details className="card">
          <summary className="cursor-pointer select-none text-sm font-bold text-muted">Süresi dolan duyurular ({old.length})</summary>
          <div className="mt-2 grid gap-2">{old.slice(0, 20).map(row)}</div>
        </details>
      )}
    </div>
  );
}

/* ============================ 🎤 JÜRİ MÜLAKAT PROVASI ============================ */
export const JUDGE_QS = [
  ['🛠 Mühendislik süreci', [
    'Robotunuzu tasarlarken hangi adımları izlediniz?',
    'Sezon boyunca robotunuzda yaptığınız en büyük değişiklik neydi ve neden yaptınız?',
    'Bir tasarım kararını verirken seçenekleri nasıl karşılaştırdınız?',
    'Başarısız olan bir fikirden ne öğrendiniz?',
    'Prototiplerinizi nasıl test ettiniz?',
  ]],
  ['🤖 Robot tasarımı', [
    'Robotunuzun en gurur duyduğunuz parçası hangisi ve neden?',
    'Intake mekanizmanızı nasıl geliştirdiniz?',
    'Robotunuzu sahadaki görevler için nasıl optimize ettiniz?',
    'Hangi parçaları kendiniz ürettiniz (3D baskı, CNC, kesim)?',
    'Robotun ağırlık ve boyut sınırlarını nasıl yönettiniz?',
  ]],
  ['💻 Yazılım ve kontrol', [
    'Otonom programınız nasıl çalışıyor?',
    'Hangi sensörleri kullanıyorsunuz ve ne için?',
    'Sürücüye yardımcı olan özellikleriniz neler?',
    'Yazılımda karşılaştığınız en zor sorun neydi, nasıl çözdünüz?',
    'Kodunuzu ekip içinde nasıl yönetiyor ve test ediyorsunuz?',
  ]],
  ['🤝 Takım ve topluluk', [
    'Takımınızda görevler nasıl paylaşılıyor?',
    'Yeni üyelere nasıl öğretiyorsunuz?',
    'Bu sezon topluluğa yönelik hangi etkinlikleri yaptınız?',
    'Başka takımlara nasıl yardım ettiniz?',
    'Takım içinde anlaşmazlıkları nasıl çözüyorsunuz?',
  ]],
  ['🎯 Strateji', [
    'Maç stratejinizi nasıl belirliyorsunuz?',
    'Scouting verisini nasıl topluyor ve kullanıyorsunuz?',
    'İttifak ortağınızla nasıl iş birliği yapıyorsunuz?',
    'Bir maçta işler planlandığı gibi gitmezse ne yapıyorsunuz?',
  ]],
  ['📒 Portfolyo ve gelecek', [
    'Mühendislik portfolyonuzu nasıl hazırladınız?',
    'Bu sezon kişisel olarak ne öğrendiniz?',
    'Takımınızın gelecek sezon için hedefleri neler?',
    'Sponsorluk ve kaynak bulma konusunda neler yaptınız?',
  ]],
];

export function JudgePrep({ answers, onSave, by }) {
  const all = useMemo(() => JUDGE_QS.flatMap(([cat, qs], ci) => qs.map((q, qi) => ({ id: `${ci}.${qi}`, cat, q }))), []);
  const byId = useMemo(() => new Map(answers.map((a) => [a.qid, a])), [answers]);
  const [cur, setCur] = useState(null);
  const [draft, setDraft] = useState('');
  const [mins, setMins] = useState(5);
  const [start, setStart] = useState(null);
  const [, tick] = useState(0);
  useEffect(() => {
    if (!start) return undefined;
    const t = setInterval(() => tick((n) => n + 1), 500);
    return () => clearInterval(t);
  }, [start]);
  const left = start ? Math.max(0, mins * 60 - Math.floor((Date.now() - start) / 1000)) : mins * 60;
  const done = answers.filter((a) => (a.text || '').trim()).length;
  const pickRandom = () => {
    const pool = all.filter((x) => x.id !== cur?.id);
    const q = pool[Math.floor(Math.random() * pool.length)];
    choose(q);
  };
  const choose = (q) => {
    setCur(q);
    setDraft(byId.get(q.id)?.text || '');
  };
  const saveAns = async () => {
    const ex = byId.get(cur.id);
    await onSave({ ...(ex || { id: `qa:${cur.id}`, kind: 'judgeqa', qid: cur.id, createdAt: now() }), q: cur.q, text: draft.trim().slice(0, 2000), by, updatedAt: now() });
  };
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-bold">🎤 Jüri mülakat provası</h2>
          <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-bold">{done}/{all.length} hazır</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-raised"><div className="h-full rounded-full bg-accent" style={{ width: `${(done / all.length) * 100}%` }} /></div>
        <div className="grid grid-cols-[1fr_auto] items-center gap-2 rounded-2xl bg-raised p-3">
          <div>
            <div className={`text-4xl font-black tabular-nums ${start && left === 0 ? 'text-bad' : start && left < 60 ? 'text-warn' : ''}`}>{mm}</div>
            <div className="text-xs text-muted">Sunum / cevap süresi</div>
          </div>
          <div className="grid gap-1">
            <select className="input min-h-[36px] py-0 text-sm" value={mins} onChange={(e) => (setMins(Number(e.target.value)), setStart(null))} aria-label="Süre">
              {[1, 2, 5, 10, 15].map((m) => <option key={m} value={m}>{m} dk</option>)}
            </select>
            <button type="button" className="btn-primary min-h-[40px] px-3 text-sm" onClick={() => setStart(start ? null : Date.now())}>{start ? '■ Durdur' : '▶ Başlat'}</button>
          </div>
        </div>
        <button type="button" className="btn-primary min-h-[52px]" onClick={pickRandom}>🎲 Rastgele soru</button>
      </section>

      {cur && (
        <section className="card grid gap-3 border-2 border-accent">
          <div className="text-xs font-bold text-muted">{cur.cat}</div>
          <p className="text-xl font-extrabold leading-snug">{cur.q}</p>
          <textarea className="input min-h-[120px]" placeholder="Ekip olarak cevabımız: anahtar noktalar, örnekler, rakamlar…" value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="Cevap notu" />
          {byId.get(cur.id)?.by && <p className="text-xs text-muted">Son düzenleyen: {byId.get(cur.id).by} · {ago(byId.get(cur.id).updatedAt)}</p>}
          <div className="grid grid-cols-[1fr_2fr] gap-2">
            <button type="button" className="btn-ghost" onClick={() => setCur(null)}>Kapat</button>
            <button type="button" className="btn-primary" onClick={saveAns}>💾 Cevabı kaydet</button>
          </div>
        </section>
      )}

      {JUDGE_QS.map(([cat], ci) => {
        const qs = all.filter((x) => x.id.startsWith(`${ci}.`));
        const ok = qs.filter((x) => (byId.get(x.id)?.text || '').trim()).length;
        return (
          <details key={cat} className="card">
            <summary className="flex cursor-pointer select-none items-center gap-2 font-bold">
              <span className="flex-1">{cat}</span>
              <span className={`rounded-full px-2 py-0.5 text-xs ${ok === qs.length ? 'bg-ok text-black' : 'bg-raised'}`}>{ok}/{qs.length}</span>
            </summary>
            <div className="mt-2 grid gap-1.5">
              {qs.map((x) => {
                const has = (byId.get(x.id)?.text || '').trim();
                return (
                  <button key={x.id} type="button" className={`flex items-start gap-2 rounded-xl p-2 text-left text-sm ${cur?.id === x.id ? 'bg-accent/15' : 'bg-raised'}`} onClick={() => (choose(x), window.scrollTo({ top: 0, behavior: 'smooth' }))}>
                    <span>{has ? '✅' : '⬜'}</span>
                    <span className="min-w-0 flex-1">{x.q}</span>
                  </button>
                );
              })}
            </div>
          </details>
        );
      })}
    </div>
  );
}

/* ============================ 📅 GÜN PLANI ============================ */
const PLAN_KINDS = [
  ['inspect', '🔍', 'Teknik kontrol'],
  ['judge', '🎤', 'Jüri mülakatı'],
  ['ceremony', '🎉', 'Tören'],
  ['meal', '🍽', 'Yemek / mola'],
  ['meeting', '👥', 'Takım toplantısı'],
  ['other', '📌', 'Diğer'],
];
const kindIcon = (k) => (PLAN_KINDS.find((x) => x[0] === k) || PLAN_KINDS[5])[1];
const hm = (iso) => {
  try {
    return new Date(iso).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};
const localInput = (d) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const untilText = (ms) => {
  const m = Math.round(ms / 60000);
  if (m <= 0) return 'şimdi';
  return m >= 60 ? `${Math.floor(m / 60)} sa ${m % 60} dk sonra` : `${m} dk sonra`;
};
/** Bizim takımın FTCScout programındaki maçları (önbellekten, internetsiz de) */
export function ourMatches(ev, myTeam) {
  if (!ev?.matches || !myTeam) return [];
  return ev.matches
    .filter((m) => m.time && [...m.red.teams, ...m.blue.teams].includes(String(myTeam)))
    .map((m) => ({ id: `m:${m.key}`, fromFtc: true, title: `${m.label} maçı`, kind: 'match', at: m.time, side: m.red.teams.includes(String(myTeam)) ? 'red' : 'blue', played: m.played, m }));
}
/** Plan + maçlar, zamana göre */
export function planTimeline(items, ev, myTeam) {
  return [...items.filter((i) => i.at), ...ourMatches(ev, myTeam)].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}

export function DayPlan({ items, onSave, onDelete, by, ev, myTeam }) {
  const blank = () => ({ title: '', kind: 'inspect', at: localInput(new Date(Date.now() + 30 * 60000)), place: '', who: '' });
  const [f, setF] = useState(blank);
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 30000);
    return () => clearInterval(t);
  }, []);
  const now = Date.now();
  const list = planTimeline(items, ev, myTeam);
  const next = list.find((x) => Date.parse(x.at) > now - 10 * 60000 && !x.done && !x.played);
  const add = async () => {
    if (!f.title.trim() || !f.at) return;
    await onSave({ id: `plan:${rand()}`, kind: 'plan', pkind: f.kind, title: f.title.trim().slice(0, 80), at: new Date(f.at).toISOString(), place: f.place.trim().slice(0, 60), who: f.who.trim().slice(0, 80), done: false, by, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    setF(blank());
  };
  // günlere ayır (bugünden önceki günler katlanır)
  const today0 = new Date(new Date().toDateString()).getTime();
  const [showPast, setShowPast] = useState(false);
  const pastCount = list.filter((x) => Date.parse(x.at) < today0).length;
  const days = [];
  for (const x of list.filter((y) => showPast || Date.parse(y.at) >= today0)) {
    const d = new Date(x.at).toLocaleDateString('tr-TR', { weekday: 'long', day: 'numeric', month: 'long' });
    if (!days.length || days[days.length - 1][0] !== d) days.push([d, []]);
    days[days.length - 1][1].push(x);
  }
  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📅 Gün planı</h2>
        {next ? (
          <div className={`rounded-2xl border-2 p-3 ${next.kind === 'match' ? (next.side === 'red' ? 'border-red-alliance' : 'border-blue-alliance') : 'border-accent'}`}>
            <div className="text-xs font-bold text-muted">SIRADAKİ</div>
            <div className="text-xl font-extrabold">{next.kind === 'match' ? '🤖' : kindIcon(next.pkind)} {next.title}</div>
            <div className="text-sm">{hm(next.at)} · <b>{untilText(Date.parse(next.at) - now)}</b>{next.place ? ` · 📍 ${next.place}` : ''}{next.who ? ` · 👥 ${next.who}` : ''}{next.side ? ` · ${next.side === 'red' ? 'Kırmızı' : 'Mavi'} ittifak` : ''}</div>
          </div>
        ) : (
          <p className="text-sm text-muted">Yaklaşan bir şey yok. Aşağıdan ekleyin; FTCScout’ta program varsa maçlarımız da kendiliğinden görünür.</p>
        )}
        <input className="input" placeholder="Ne? (örn. Teknik kontrol, jüri mülakatı)" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} aria-label="Plan başlığı" />
        <div className="flex flex-wrap gap-1">
          {PLAN_KINDS.map(([k, i, l]) => (
            <button key={k} type="button" aria-pressed={f.kind === k} className={`min-h-[40px] rounded-xl px-2 text-xs font-bold ${f.kind === k ? 'bg-accent text-accent-fg' : 'bg-raised'}`} onClick={() => setF({ ...f, kind: k, title: f.title || l })}>{i} {l}</button>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2">
          <input type="datetime-local" className="input" value={f.at} onChange={(e) => setF({ ...f, at: e.target.value })} aria-label="Zaman" />
          <input className="input" placeholder="Yer (örn. Pit alanı)" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} aria-label="Yer" />
        </div>
        <input className="input" placeholder="Kim gidecek? (isteğe bağlı)" value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })} aria-label="Kimler" />
        <button type="button" className="btn-primary" onClick={add} disabled={!f.title.trim() || !f.at}>➕ Plana ekle</button>
        <p className="text-xs text-muted">Her plan maddesinden 10 dakika önce ekipteki herkese hatırlatma çıkar.</p>
      </section>
      {pastCount > 0 && (
        <button type="button" className="btn-ghost min-h-[40px] text-sm" onClick={() => setShowPast(!showPast)}>
          {showPast ? 'Geçmiş günleri gizle' : `Geçmiş günleri göster (${pastCount})`}
        </button>
      )}
      {days.map(([d, xs]) => (
        <section key={d} className="card grid gap-1.5">
          <h3 className="font-bold capitalize">{d}</h3>
          {xs.map((x) => {
            const t = Date.parse(x.at);
            const past = x.done || x.played || t < now - 15 * 60000;
            const isNext = next && next.id === x.id;
            return (
              <div key={x.id} className={`flex items-center gap-2 rounded-xl p-2 ${isNext ? 'bg-accent/15' : 'bg-raised'} ${past ? 'opacity-55' : ''}`}>
                <span className="w-14 shrink-0 text-sm font-extrabold tabular-nums">{hm(x.at)}</span>
                <span className="text-xl">{x.kind === 'match' ? '🤖' : kindIcon(x.pkind)}</span>
                <div className="min-w-0 flex-1">
                  <div className={`truncate font-semibold ${x.done ? 'line-through' : ''}`}>{x.title}{x.kind === 'match' && <span className={`ml-1 text-xs ${x.side === 'red' ? 'text-red-alliance' : 'text-blue-alliance'}`}>{x.side === 'red' ? 'Kırmızı' : 'Mavi'}</span>}</div>
                  <div className="truncate text-xs text-muted">{[x.place && `📍 ${x.place}`, x.who && `👥 ${x.who}`, x.fromFtc && 'FTCScout', !past && untilText(t - now)].filter(Boolean).join(' · ')}</div>
                </div>
                {!x.fromFtc && (
                  <>
                    <button type="button" className="min-h-[40px] px-1 text-lg" aria-label={`${x.title} ${x.done ? 'geri al' : 'tamamlandı'}`} onClick={() => onSave({ ...x, done: !x.done, updatedAt: new Date().toISOString() })}>{x.done ? '↺' : '✅'}</button>
                    <button type="button" className="min-h-[40px] px-1 text-muted" aria-label={`${x.title} sil`} onClick={() => confirm(`“${x.title}” plandan silinsin mi?`) && onDelete(x)}>🗑</button>
                  </>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}

/** Uygulama açıkken plan maddelerinden 10 dk önce hatırlatır (her cihaz kendisi; bir kez) */
const WARNED_PLAN = 'bb2.plan.warned';
export function PlanReminder({ items, flash }) {
  useEffect(() => {
    const check = () => {
      let warned = [];
      try {
        warned = JSON.parse(localStorage.getItem(WARNED_PLAN)) || [];
      } catch { /* yok */ }
      const now = Date.now();
      for (const x of items) {
        if (!x.at || x.done) continue;
        const ms = Date.parse(x.at) - now;
        if (ms > 0 && ms <= 10 * 60000 && !warned.includes(x.id)) {
          const msg = `⏰ ${Math.max(1, Math.round(ms / 60000))} dk sonra: ${x.title}${x.place ? ` (${x.place})` : ''}`;
          flash?.(msg);
          try {
            if (typeof Notification !== 'undefined' && Notification.permission === 'granted' && document.visibilityState !== 'visible') new Notification('Biobuzz Scout', { body: msg });
          } catch { /* desteklenmiyor */ }
          warned.push(x.id);
        }
      }
      try {
        localStorage.setItem(WARNED_PLAN, JSON.stringify(warned.slice(-200)));
      } catch { /* yok */ }
    };
    check();
    const t = setInterval(check, 30000);
    return () => clearInterval(t);
  }, [items, flash]);
  return null;
}

/** Her ekranın üstünde: bizim sıradaki maçımıza 60 dk'dan az kaldıysa geri sayım */
export function NextMatchPill({ ev, myTeam, onOpen }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const now = Date.now();
  const m = ourMatches(ev, myTeam).find((x) => !x.played && Date.parse(x.at) > now - 5 * 60000);
  if (!m) return null;
  const ms = Date.parse(m.at) - now;
  if (ms > 60 * 60000) return null;
  const s = Math.max(0, Math.round(ms / 1000));
  const txt = s === 0 ? 'şimdi' : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const partner = (m.side === 'red' ? m.m.red.teams : m.m.blue.teams).filter((t) => t !== String(myTeam));
  const opp = m.side === 'red' ? m.m.blue.teams : m.m.red.teams;
  return (
    <button type="button" onClick={onOpen} className={`mt-3 flex w-full items-center gap-3 rounded-2xl border-2 p-2 text-left ${m.side === 'red' ? 'border-red-alliance bg-red-alliance/10' : 'border-blue-alliance bg-blue-alliance/10'} ${ms < 10 * 60000 ? 'animate-pulse' : ''}`}>
      <span className="text-2xl">⏰</span>
      <span className="min-w-0 flex-1 text-sm">
        <b>{m.m.label}</b> · {m.side === 'red' ? 'Kırmızı' : 'Mavi'}
        <span className="block truncate text-xs text-muted">partner #{partner.join(', #') || '—'} · rakip #{opp.join(', #')}</span>
      </span>
      <span className="text-2xl font-black tabular-nums">{txt}</span>
    </button>
  );
}

/* ============================ 📦 YEDEK PARÇA ============================ */
export function Parts({ parts, onSave, onDelete, by }) {
  const [f, setF] = useState({ name: '', qty: 1, min: 1, place: '' });
  const [q, setQ] = useState('');
  const list = useMemo(
    () =>
      [...parts]
        .filter((p) => !q.trim() || `${p.name} ${p.place || ''}`.toLocaleLowerCase('tr').includes(q.trim().toLocaleLowerCase('tr')))
        .sort((a, b) => Number(b.qty <= (b.min || 0)) - Number(a.qty <= (a.min || 0)) || a.name.localeCompare(b.name, 'tr')),
    [parts, q],
  );
  const low = parts.filter((p) => p.qty <= (p.min || 0));
  const add = async () => {
    const name = f.name.trim().slice(0, 60);
    if (!name) return;
    const ex = parts.find((p) => p.name.toLocaleLowerCase('tr') === name.toLocaleLowerCase('tr'));
    if (ex) return change(ex, Number(f.qty) || 1, 'eklendi');
    await onSave({ id: `part:${rand()}`, kind: 'part', name, qty: Math.max(0, Number(f.qty) || 0), min: Math.max(0, Number(f.min) || 0), place: f.place.trim().slice(0, 40), log: [{ at: new Date().toISOString(), by, d: Number(f.qty) || 0 }], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() });
    setF({ name: '', qty: 1, min: 1, place: '' });
  };
  const change = (p, d) => onSave({ ...p, qty: Math.max(0, (p.qty || 0) + d), log: [{ at: new Date().toISOString(), by, d }, ...(p.log || [])].slice(0, 30), updatedAt: new Date().toISOString() });
  return (
    <div className="grid gap-4">
      <section className="card grid gap-3">
        <h2 className="text-lg font-bold">📦 Yedek parça</h2>
        {low.length > 0 ? (
          <p className="rounded-xl bg-bad/15 p-2 text-sm font-semibold text-bad">⚠ Azalan: {low.map((p) => `${p.name} (${p.qty})`).join(', ')}</p>
        ) : parts.length > 0 ? (
          <p className="rounded-xl bg-ok/15 p-2 text-sm font-semibold text-ok">✓ Bütün parçalar yeterli</p>
        ) : null}
        <input className="input" placeholder="Parça (örn. Mecanum teker, 5203 motor, M4 vida)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Parça adı" />
        <div className="grid grid-cols-3 gap-2">
          <label className="grid gap-0.5 text-xs text-muted">Adet<input className="input" inputMode="numeric" value={f.qty} onChange={(e) => setF({ ...f, qty: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label="Adet" /></label>
          <label className="grid gap-0.5 text-xs text-muted">En az<input className="input" inputMode="numeric" value={f.min} onChange={(e) => setF({ ...f, min: e.target.value.replace(/\D/g, '').slice(0, 4) })} aria-label="En az adet" /></label>
          <label className="grid gap-0.5 text-xs text-muted">Yer<input className="input" placeholder="Kutu 2" value={f.place} onChange={(e) => setF({ ...f, place: e.target.value })} aria-label="Parçanın yeri" /></label>
        </div>
        <button type="button" className="btn-primary" onClick={add} disabled={!f.name.trim()}>➕ Ekle</button>
      </section>
      {parts.length > 4 && <input className="input" placeholder="🔍 Parça ara" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Parça ara" />}
      {list.map((p) => {
        const isLow = p.qty <= (p.min || 0);
        const last = (p.log || [])[0];
        return (
          <section key={p.id} className={`card grid gap-2 ${isLow ? 'border-2 border-bad' : ''}`}>
            <div className="flex items-center gap-2">
              <div className="min-w-0 flex-1">
                <b className="block truncate">{p.name}</b>
                <span className="text-xs text-muted">{p.place ? `📍 ${p.place} · ` : ''}en az {p.min || 0}{last ? ` · ${last.by || '?'} ${last.d > 0 ? `+${last.d}` : last.d} ${ago(last.at)}` : ''}</span>
              </div>
              <span className={`text-3xl font-black tabular-nums ${isLow ? 'text-bad' : ''}`}>{p.qty}</span>
            </div>
            <div className="grid grid-cols-[1fr_1fr_auto] gap-2">
              <button type="button" className="btn min-h-[44px] bg-raised text-sm" disabled={!p.qty} onClick={() => change(p, -1)} aria-label={`${p.name} bir tane aldım`}>➖ Aldım</button>
              <button type="button" className="btn min-h-[44px] bg-raised text-sm" onClick={() => change(p, 1)} aria-label={`${p.name} bir tane koydum`}>➕ Koydum</button>
              <button type="button" className="min-h-[44px] px-2 text-muted" aria-label={`${p.name} sil`} onClick={() => confirm(`${p.name} listeden silinsin mi?`) && onDelete(p)}>🗑</button>
            </div>
            {isLow && <p className="text-xs font-semibold text-bad">⚠ Azaldı{p.qty === 0 ? ' – hiç kalmadı' : ''}</p>}
          </section>
        );
      })}
      {!parts.length && <p className="card text-sm text-muted">Turnuvaya götürdüğünüz yedek parçaları ekleyin. Biri aldıkça adet düşer; azalan parça kırmızıya döner ve herkes görür.</p>}
    </div>
  );
}
