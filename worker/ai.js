/**
 * /ai – canlı yayın karelerini Claude ile okur (Anthropic API anahtarı yalnızca burada, Secret olarak durur).
 *
 *   POST /ai { task: 'score', model, images: [jpegBase64] }            → yayındaki skor bandı / ekran durumu
 *   POST /ai { task: 'match', model, images: [...], context: {...} }   → maç boyunca robot bazlı tahmini kayıt
 *
 * Cloudflare'de: ANTHROPIC_API_KEY (Secret). İsteğe bağlı AI_DAILY_LIMIT (Text, varsayılan 3000 istek/gün).
 * Gerçek harcama sınırı için Claude Console'da aylık limit de koyun.
 */
import Anthropic from '@anthropic-ai/sdk';

const MODELS = { opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' };
const MAX_IMAGES = { score: 1, match: 10 };
const MAX_IMG_B64 = 400 * 1024;
const MAX_TOTAL_B64 = 2.5 * 1024 * 1024;

const nullable = (t) => ({ anyOf: [t, { type: 'null' }] });
const obj = (properties) => ({ type: 'object', properties, required: Object.keys(properties), additionalProperties: false });
const side = obj({ score: nullable({ type: 'integer' }), teams: { type: 'array', items: { type: 'string' } } });

const SCORE_SCHEMA = obj({
  screen: { type: 'string', enum: ['match_live', 'match_results', 'pre_match', 'other'] },
  match_label: nullable({ type: 'string' }),
  phase: { type: 'string', enum: ['auto', 'transition', 'teleop', 'endgame', 'none'] },
  timer: nullable({ type: 'string' }),
  red: side,
  blue: side,
});

const ROBOT = obj({
  team: { type: 'string' },
  moved_in_auto: nullable({ type: 'boolean' }),
  auto_scored: { type: 'integer' },
  auto_result: { type: 'string', enum: ['success', 'partial', 'fail', 'none'] },
  start_position: { type: 'string', enum: ['hive', 'flower', 'middle', 'unknown'] },
  teleop_scored: { type: 'integer' },
  endgame_flower: { type: 'string', enum: ['done', 'failed', 'not_attempted', 'unknown'] },
  defense: { type: 'boolean' },
  confidence: { type: 'string', enum: ['low', 'medium', 'high'] },
  notes_tr: { type: 'string' },
});
const MATCH_SCHEMA = obj({ robots: { type: 'array', items: ROBOT }, summary_tr: { type: 'string' } });

const SCORE_PROMPT = `This is one frame from a FIRST Tech Challenge (FTC) event live stream.
Read the on-screen score overlay if there is one. Report:
- screen: "match_live" while a match is being played (timer/score bar visible), "match_results" for the final results screen after a match, "pre_match" for a match-intro/lineup screen, otherwise "other".
- match_label: the match name exactly as an FTC short code: "Q12" for Qualification 12, "P3" for practice 3, playoff matches as shown (e.g. "SF1-2", "F1", "M5"). null if not visible.
- phase: auto / transition / teleop / endgame (last 30 s of teleop) / none.
- timer: the clock text as shown, or null.
- red/blue: alliance total score (integer, null if not visible) and team numbers shown for that alliance (digits only, empty list if not visible).
Only report what is actually legible; never guess numbers.`;

const MATCH_PROMPT = (ctx) => `These ${ctx.frames} frames were captured in order from an FTC (FIRST Tech Challenge) live stream during match ${ctx.label}${ctx.times ? ` at match times ${ctx.times}` : ''}.
Red alliance: ${ctx.red.join(', ') || 'unknown'} (final score ${ctx.redScore ?? 'unknown'}). Blue alliance: ${ctx.blue.join(', ') || 'unknown'} (final score ${ctx.blueScore ?? 'unknown'}).
Our scouting form for this season's game tracks, per robot:
- moved_in_auto: whether the robot ran an autonomous routine (moved on its own in the first 30 s).
- auto_scored: how many game pieces it scored during autonomous.
- auto_result: success / partial / fail, or none when it had no autonomous.
- start_position: where it started: near the "hive" (alliance scoring structure), near the "flower" (endgame structure), "middle", or unknown.
- teleop_scored: game pieces scored during the driver-controlled period.
- endgame_flower: whether it completed the endgame "flower" task: done / failed / not_attempted / unknown.
- defense: whether it mainly played defense.
Identify robots by bumper numbers/colours and starting stations where visible. Give one entry per listed team (use the team numbers above).
These are estimates from sparse frames: when something is not visible, use 0 / unknown and confidence "low". Make the alliance totals plausible against the final scores.
Write notes_tr and summary_tr in Turkish, one short sentence each.`;

async function underDailyLimit(env) {
  const limit = Number(env.AI_DAILY_LIMIT || 3000);
  const key = new Request(`https://ai-limit.local/${new Date().toISOString().slice(0, 10)}`);
  const cache = caches.default;
  const hit = await cache.match(key);
  const n = hit ? Number(await hit.text()) || 0 : 0;
  if (n >= limit) return false;
  await cache.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=90000' } }));
  return true;
}

export async function handleAi(request, env, json) {
  if (!env.ANTHROPIC_API_KEY)
    return json({ error: "Yapay zekâ anahtarı tanımlı değil. Cloudflare'de Worker → Settings → Variables and Secrets → ANTHROPIC_API_KEY (Secret) ekleyin." }, 501);
  const len = Number(request.headers.get('content-length') || 0);
  if (len > MAX_TOTAL_B64 + 64 * 1024) return json({ error: 'İstek çok büyük' }, 413);
  const body = await request.json().catch(() => null);
  const task = body?.task;
  if (!MAX_IMAGES[task]) return json({ error: 'Bilinmeyen görev' }, 400);
  const images = Array.isArray(body.images) ? body.images : [];
  if (!images.length || images.length > MAX_IMAGES[task] || images.some((b) => typeof b !== 'string' || b.length > MAX_IMG_B64 || !/^[A-Za-z0-9+/=]+$/.test(b.slice(0, 64))))
    return json({ error: 'Görüntüler geçersiz' }, 400);
  if (!(await underDailyLimit(env))) return json({ error: 'Günlük yapay zekâ istek sınırı doldu (AI_DAILY_LIMIT)' }, 429);

  const model = MODELS[body.model] || MODELS.opus;
  let prompt = SCORE_PROMPT;
  if (task === 'match') {
    const c = body.context || {};
    const teams = (a) => (Array.isArray(a) ? a.map(String).filter((t) => /^\d{1,6}$/.test(t)).slice(0, 4) : []);
    const num = (v) => (Number.isFinite(v) ? Math.round(v) : null);
    prompt = MATCH_PROMPT({
      frames: images.length,
      label: String(c.label || '?').slice(0, 16),
      times: Array.isArray(c.times) ? c.times.map((t) => String(t).slice(0, 8)).join(', ') : '',
      red: teams(c.red),
      blue: teams(c.blue),
      redScore: num(c.redScore),
      blueScore: num(c.blueScore),
    });
  }
  const params = {
    model,
    max_tokens: task === 'score' ? 4000 : 16000,
    output_config: { effort: task === 'score' ? 'low' : 'medium', format: { type: 'json_schema', schema: task === 'score' ? SCORE_SCHEMA : MATCH_SCHEMA } },
    messages: [
      {
        role: 'user',
        content: [...images.map((data) => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })), { type: 'text', text: prompt }],
      },
    ],
  };
  const client = new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1, timeout: task === 'score' ? 45000 : 150000 });
  try {
    // Opus'ta güvenlik reddi olursa sunucu tarafında yedek modele düşsün
    const res =
      model === MODELS.opus
        ? await client.beta.messages.create({ ...params, betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' })
        : await client.messages.create(params);
    if (res.stop_reason === 'refusal') return json({ error: 'Model bu kareyi işlemeyi reddetti', usage: res.usage, model }, 422);
    if (res.stop_reason === 'max_tokens') return json({ error: 'Yanıt yarıda kesildi', usage: res.usage, model }, 502);
    const text = res.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let result;
    try {
      result = JSON.parse(text);
    } catch {
      return json({ error: 'Model yanıtı okunamadı', usage: res.usage, model }, 502);
    }
    return json({ result, usage: { input: res.usage.input_tokens, output: res.usage.output_tokens }, model: res.model || model });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return json({ error: 'Anthropic API anahtarı geçersiz' }, 502);
    if (e instanceof Anthropic.RateLimitError) return json({ error: 'Yapay zekâ hız sınırı – birazdan tekrar' }, 429);
    if (e instanceof Anthropic.BadRequestError && /credit balance/i.test(e.message))
      return json({ error: 'Anthropic hesabında kredi yok – console.anthropic.com → Plans & Billing bölümünden kredi yükleyin' }, 402);
    if (e instanceof Anthropic.PermissionDeniedError) return json({ error: 'Anthropic API anahtarının bu modele erişimi yok' }, 403);
    if (e instanceof Anthropic.BadRequestError) return json({ error: `Yapay zekâ isteği reddedildi: ${e.message}` }, 400);
    if (e instanceof Anthropic.APIError) return json({ error: `Yapay zekâ hatası (${e.status ?? '?'})` }, 502);
    throw e;
  }
}
