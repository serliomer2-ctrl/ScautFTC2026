/**
 * Biobuzz Scout – Cloudflare Worker (senkronizasyon ara sunucusu)
 * ================================================================
 * GitHub anahtarı SADECE burada, Cloudflare'in şifreli "Secret" alanında durur.
 * Uygulama anahtarı hiç görmez; bu Worker'a iki istek atar:
 *
 *   GET  /data            → { data }            scouting_data.json'un güncel hali
 *   POST /sync  {ops:[]}  → { data, applied }   işlemleri birleştirip depoya yazar
 *
 * Güvenlik: Worker dosyanın üzerine körü körüne yazmaz. Her işlemi doğrular ve sunucuda
 * birleştirir (id bazlı, yeni updatedAt kazanır, var olan oda asla ezilmez). Yani adresi
 * bilen biri dosyayı silemez/boşaltamaz; en fazla kayıt ekleyebilir. Ayrıca yalnızca
 * ALLOWED_ORIGIN'den (GitHub Pages sitesi) gelen tarayıcı isteklerine izin verilir.
 *
 * Cloudflare'de tanımlanacak değişkenler (Settings → Variables and Secrets):
 *   GITHUB_TOKEN    (Secret)  fine-grained token, veri deposunda Contents: Read and write
 *   DATA_OWNER      (Text)    örn. serliomer2-ctrl
 *   DATA_REPO       (Text)    örn. ScautFTC2026-data
 *   DATA_PATH       (Text)    isteğe bağlı, varsayılan scouting_data.json
 *   DATA_BRANCH     (Text)    isteğe bağlı, boş = varsayılan dal
 *   ALLOWED_ORIGIN  (Text)    örn. https://serliomer2-ctrl.github.io  (virgülle birden fazla)
 */

const MAX_OPS = 200;
const MAX_ITEM_BYTES = 32 * 1024;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const ROOM_ID = /^(pub|prv):[a-z0-9-]{1,48}$/;

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    // Sondaki "/" ve büyük/küçük harf farkı hata sebebi olmasın
    const clean = (o) => o.trim().replace(/\/+$/, '').toLowerCase();
    const allowed = (env.ALLOWED_ORIGIN || '').split(',').map(clean).filter(Boolean);
    const originOk = !allowed.length || allowed.includes(clean(origin)) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    // Hata mesajı da tarayıcıda okunabilsin diye CORS başlığı her zaman gelen origin'i yansıtır;
    // izin kontrolü aşağıda 403 ile yapılır.
    const cors = {
      'Access-Control-Allow-Origin': origin || '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (body, status = 200) =>
      new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    const raw = (body, status = 200) =>
      new Response(body, { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (origin && !originOk) return json({ error: `Bu siteden erişime izin yok (${origin}). Cloudflare'de ALLOWED_ORIGIN değerini kontrol edin.` }, 403);
    const url = new URL(request.url);
    try {
      if (url.pathname === '/' || url.pathname === '/health')
        return json({ ok: true, app: 'biobuzz-scout-sync', version: 7, yt: true, config: { token: !!env.GITHUB_TOKEN, owner: env.DATA_OWNER || null, repo: env.DATA_REPO || null, allowedOrigin: env.ALLOWED_ORIGIN || null } });
      if (request.method === 'GET' && url.pathname === '/yt') {
        // Etkinlik videosu bulma: YouTube izleme ve arama sayfalarını getirir (yalnızca bu iki sayfa).
        // Tarayıcı CORS yüzünden YouTube'u doğrudan okuyamaz; ayrıştırma uygulamada yapılır.
        const v = url.searchParams.get('v');
        const q = url.searchParams.get('q');
        let target = null;
        if (v && /^[\w-]{6,20}$/.test(v)) target = `https://www.youtube.com/watch?v=${v}&hl=en`;
        else if (q && q.length <= 120) target = `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}&hl=en`;
        if (!target) return json({ error: 'v veya q gerekli' }, 400);
        const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124 Safari/537.36';
        const cacheOk = { cacheTtlByStatus: { '200-299': 600, '300-599': 0 } };
        const blocked = (t) => !/ytInitial|"videoDetails"/.test(t);
        if (v) {
          // Önce YouTube'un veri arayüzü (HTML sayfası bulut IP'lerinde sık sık "olağandışı trafik" engeline takılıyor)
          const clients = [
            { clientName: 'WEB', clientVersion: '2.20241210.01.00' },
            { clientName: 'MWEB', clientVersion: '2.20241210.01.00' },
            { clientName: 'TVHTML5_SIMPLY_EMBEDDED_PLAYER', clientVersion: '2.0' },
          ];
          for (const client of clients) {
            try {
              const pr = await fetch('https://www.youtube.com/youtubei/v1/player?prettyPrint=false', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'User-Agent': UA, Origin: 'https://www.youtube.com' },
                body: JSON.stringify({ context: { client: { ...client, hl: 'en', gl: 'US' } }, videoId: v }),
              });
              const t = await pr.text();
              if (pr.ok && /"videoDetails"/.test(t) && /"microformat"/.test(t)) return new Response(t, { headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
            } catch { /* sıradaki istemci */ }
          }
        }
        let last = null;
        for (let i = 0; i < 2; i++) {
          const r = await fetch(target, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', Cookie: 'CONSENT=YES+1; SOCS=CAI' }, cf: cacheOk });
          const t = await r.text();
          if (r.ok && !blocked(t)) return new Response(t, { headers: { ...cors, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=600' } });
          last = r.status;
        }
        return json({ error: `YouTube isteği engelledi (${last})` }, 502);
      }
      if (!env.GITHUB_TOKEN || !env.DATA_OWNER || !env.DATA_REPO) return json({ error: 'Worker ayarları eksik (GITHUB_TOKEN / DATA_OWNER / DATA_REPO)' }, 500);
      if (request.method === 'GET' && url.pathname === '/data') {
        // Dosyayı okumadan/ayrıştırmadan akış olarak ilet (CPU ≈ 0); uygulama zaten normalize ediyor
        const q = env.DATA_BRANCH ? `?ref=${encodeURIComponent(env.DATA_BRANCH)}` : '';
        const res = await gh(env, `/contents/${filePath(env)}${q}`, { headers: { Accept: 'application/vnd.github.raw' }, cf: { cacheTtl: 0 } });
        if (res.status === 404 || !res.body || res.headers.get('content-length') === '0') return raw('{"data":null}');
        if (!res.ok) await ghFail(res);
        const enc = new TextEncoder();
        const { readable, writable } = new TransformStream();
        (async () => {
          const w = writable.getWriter();
          try {
            await w.write(enc.encode('{"data":'));
            const r = res.body.getReader();
            for (;;) {
              const { done, value } = await r.read();
              if (done) break;
              await w.write(value);
            }
            await w.write(enc.encode('}'));
            await w.close();
          } catch (e) {
            await w.abort(e).catch(() => {});
          }
        })();
        return raw(readable);
      }
      if (request.method === 'POST' && url.pathname === '/sync') {
        const body = await request.json().catch(() => null);
        const ops = validateOps(body?.ops);
        const { body: out } = await commit(env, ops);
        return raw(out);
      }
      return json({ error: 'Bulunamadı' }, 404);
    } catch (e) {
      return json({ error: e.message || String(e) }, e.status || 500);
    }
  },
};

/* ------------------------------ doğrulama ------------------------------ */
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
const isStr = (v, max = 200) => typeof v === 'string' && v.length > 0 && v.length <= max;

function validateOps(ops) {
  if (!Array.isArray(ops) || !ops.length) throw new HttpError(400, 'ops boş');
  if (ops.length > MAX_OPS) throw new HttpError(413, `Tek seferde en fazla ${MAX_OPS} işlem`);
  return ops.map((op) => {
    if (op?.type === 'roomDelete') {
      if (!ROOM_ID.test(op.roomId) || op.roomId.startsWith('pub:sys-') || op.roomId === 'pub:team-accounts') throw new HttpError(400, 'Bu oda silinemez');
      return { type: 'roomDelete', roomId: op.roomId, at: new Date().toISOString(), by: typeof op.by === 'string' ? op.by.slice(0, 80) : null };
    }
    if (op?.type === 'room') {
      const r = op.room;
      if (!r || !ROOM_ID.test(r.id) || !isStr(r.name, 80) || !['public', 'private'].includes(r.type)) throw new HttpError(400, 'Geçersiz oda');
      if ((r.type === 'private') !== r.id.startsWith('prv:')) throw new HttpError(400, 'Oda tipi uyuşmuyor');
      if (r.type === 'private' && (!r.kdf?.salt || !r.verifier?.ct)) throw new HttpError(400, 'Özel oda anahtar bilgisi eksik');
      if (JSON.stringify(r).length > 4096) throw new HttpError(413, 'Oda verisi çok büyük');
      return { type: 'room', room: r };
    }
    if (op?.type === 'record') {
      const it = op.item;
      if (!ROOM_ID.test(op.roomId) || !it || !isStr(it.id, 64) || !isStr(it.updatedAt, 40)) throw new HttpError(400, 'Geçersiz kayıt');
      if (JSON.stringify(it).length > MAX_ITEM_BYTES) throw new HttpError(413, 'Kayıt çok büyük');
      if (op.roomId.startsWith('prv:') && !it.enc) throw new HttpError(400, 'Özel oda kaydı şifreli olmalı');
      return { type: 'record', roomId: op.roomId, item: it };
    }
    throw new HttpError(400, 'Bilinmeyen işlem tipi');
  });
}

/* ------------------------------ birleştirme ------------------------------ */
const emptyDB = () => ({ schemaVersion: 2, app: 'ftc-biobuzz-2026', updatedAt: null, rooms: {}, records: {} });
const normalize = (d) => ({ ...emptyDB(), ...(d || {}), rooms: { ...(d?.rooms || {}) }, records: { ...(d?.records || {}) }, deletedRooms: { ...(d?.deletedRooms || {}) } });

function applyOps(db, ops) {
  const next = normalize(structuredClone(db));
  let applied = 0;
  // Dosyaya elle eklenen "silindi" işaretleri: işaretli odanın tanımı ve kayıtları bu yazımda kalkar
  for (const id of Object.keys(next.deletedRooms)) {
    if (id.startsWith('pub:sys-') || id === 'pub:team-accounts') continue;
    if (next.rooms[id] || next.records[id]) applied++;
    delete next.rooms[id];
    delete next.records[id];
  }
  for (const op of ops) {
    if (op.type === 'roomDelete') {
      if (next.rooms[op.roomId] || next.records[op.roomId]) applied++;
      delete next.rooms[op.roomId];
      delete next.records[op.roomId];
      next.deletedRooms[op.roomId] = { at: op.at, by: op.by };
      continue;
    }
    if (op.type === 'room') {
      delete next.deletedRooms[op.room.id];
      if (!next.rooms[op.room.id]) {
        next.rooms[op.room.id] = op.room;
        applied++;
      }
      next.records[op.room.id] ||= [];
    } else {
      if (!next.rooms[op.roomId] || next.deletedRooms[op.roomId]) continue; // var olmayan / silinmiş odaya kayıt yazılamaz
      const arr = (next.records[op.roomId] ||= []);
      const i = arr.findIndex((r) => r.id === op.item.id);
      if (i < 0) arr.push(op.item), applied++;
      else if (op.item.updatedAt > (arr[i].updatedAt || '')) (arr[i] = op.item), applied++;
    }
  }
  return { next, applied };
}

/* ------------------------------ GitHub ------------------------------ */
const gh = (env, path, init = {}) =>
  fetch(`https://api.github.com/repos/${env.DATA_OWNER}/${env.DATA_REPO}${path}`, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'biobuzz-scout-worker',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init.headers || {}),
    },
  });
const filePath = (env) => (env.DATA_PATH || 'scouting_data.json').split('/').map(encodeURIComponent).join('/');

// Not: Ücretsiz planda istek başına ~10 ms CPU var. Büyük dosyada base64 çözme/kodlama bu sınırı
// aşıyordu (istek kesilir → tarayıcıda CORS hatası gibi görünür). Bu yüzden dosya HAM metin olarak
// okunur, yazma da Git Data API ile düz metin gönderilerek yapılır; base64 hiç kullanılmaz.

async function ghFail(res) {
  const msg = (await res.json().catch(() => ({}))).message || res.statusText;
  throw new HttpError(502, `GitHub ${res.status}: ${msg}`);
}

let defaultBranch = null; // isolate ömrü boyunca önbellek
async function branchName(env) {
  if (env.DATA_BRANCH) return env.DATA_BRANCH;
  if (defaultBranch) return defaultBranch;
  const res = await gh(env, '');
  if (!res.ok) await ghFail(res);
  return (defaultBranch = (await res.json()).default_branch || 'main');
}

/** Dosyanın ham metni ('' = dosya yok). ref verilirse o commit'teki hali. */
async function getText(env, ref) {
  const r = ref || env.DATA_BRANCH;
  const q = r ? `?ref=${encodeURIComponent(r)}` : '';
  const res = await gh(env, `/contents/${filePath(env)}${q}`, { headers: { Accept: 'application/vnd.github.raw' }, cf: { cacheTtl: 0 } });
  if (res.status === 404) return '';
  if (!res.ok) await ghFail(res);
  return new TextDecoder().decode(await res.arrayBuffer());
}

async function ghJson(env, path, init) {
  const res = await gh(env, path, init);
  if (!res.ok) {
    if (res.status === 409 || res.status === 422) return { conflict: true, status: res.status };
    await ghFail(res);
  }
  return res.json();
}

/** Optimistic concurrency: dal ucunu oku → birleştir → yeni commit → dalı ileri sar (fast-forward değilse tekrar) */
async function commit(env, ops) {
  const branch = await branchName(env);
  const ref = `/git/ref/heads/${branch.split('/').map(encodeURIComponent).join('/')}`;
  for (let attempt = 1; attempt <= 6; attempt++) {
    const head = await ghJson(env, ref);
    const headSha = head.object.sha;
    const text = await getText(env, headSha);
    const { next, applied } = applyOps(normalize(text.length ? JSON.parse(text) : null), ops);
    if (!applied) return { body: `{"data":${text.length ? text : 'null'},"applied":0}` };
    next.updatedAt = new Date().toISOString();
    const content = JSON.stringify(next, null, 2) + '\n';
    if (content.length > MAX_FILE_BYTES) throw new HttpError(507, 'Veri dosyası boyut sınırına ulaştı');
    const scouters = [...new Set(ops.map((o) => o.item?.scouter || o.room?.createdBy).filter((s) => typeof s === 'string'))].slice(0, 5);
    const parent = await ghJson(env, `/git/commits/${headSha}`);
    const tree = await ghJson(env, '/git/trees', {
      method: 'POST',
      body: JSON.stringify({ base_tree: parent.tree.sha, tree: [{ path: env.DATA_PATH || 'scouting_data.json', mode: '100644', type: 'blob', content }] }),
    });
    const c = await ghJson(env, '/git/commits', {
      method: 'POST',
      body: JSON.stringify({ message: `scout: ${applied} değişiklik${scouters.length ? ` (${scouters.join(', ')})` : ''}`, tree: tree.sha, parents: [headSha] }),
    });
    const upd = await ghJson(env, `/git/refs/heads/${branch.split('/').map(encodeURIComponent).join('/')}`, {
      method: 'PATCH',
      body: JSON.stringify({ sha: c.sha, force: false }),
    });
    if (!upd.conflict) return { body: `{"data":${content},"applied":${applied}}` };
    await new Promise((r) => setTimeout(r, 200 * attempt + Math.random() * 300));
  }
  throw new HttpError(503, 'Çok fazla eşzamanlı yazma, tekrar deneyin');
}
