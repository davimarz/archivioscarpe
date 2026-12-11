// Riconoscimento scarpa senza chiave per l'utente, con switch automatico.
// Catena: 1) Gemini gratuito (secret GEMINI_API_KEY) -> se quota/token
// finiscono (429) o il servizio non risponde, 2) GLM-4.6V-Flash gratuito
// di Z.AI (secret ZAI_API_KEY, solo se configurata) -> 3) il client ripiega
// sul riconoscimento OCR sul telefono. Le chiavi stanno SOLO nei secret
// Supabase Edge Functions: mai nel sito pubblico, mai nel repo.
// Limiti anti-abuso invariati: prompt fisso lato server (non è un'AI
// generica), immagine max ~1,2 MB, max 8 foto/ora per IP, tetto giornaliero
// globale (env RICONOSCIMENTO_MAX_GIORNO, default 200). I contatori sono in
// memoria: si azzerano al riavvio della funzione, i tetti veri restano le
// quote gratuite dei fornitori. La foto non viene salvata né loggata.
const headers = {
  'Access-Control-Allow-Origin': 'https://davimarz.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, x-client-info, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json',
};
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers });
const PROMPT = `Sei un esperto di scarpe e di etichette di scatole. Leggi le scritte visibili e considera l'aspetto della scarpa. Non inventare. Rispondi SOLO JSON con chiavi marca, modello, categoria (Sport / Running|Sneakers|Eleganti|Stivali|Casual / Altro), colori, sku, note, confidence (alta|media|bassa), uncertainFields (array).`;
const perIp = new Map();
let day = '', dayCount = 0;
function limited(ip) {
  const now = Date.now();
  const today = new Date(now).toISOString().slice(0, 10);
  if (today !== day) { day = today; dayCount = 0; perIp.clear(); }
  const maxDay = Number(Deno.env.get('RICONOSCIMENTO_MAX_GIORNO') || 200);
  if (dayCount >= maxDay) return true;
  const hits = (perIp.get(ip) || []).filter(t => now - t < 3600000);
  if (hits.length >= 8) { perIp.set(ip, hits); return true; }
  hits.push(now); perIp.set(ip, hits); dayCount++;
  return false;
}
function parseResult(text) {
  try {
    const result = JSON.parse(String(text || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, ''));
    return result && typeof result === 'object' && !Array.isArray(result) ? result : null;
  } catch { return null; }
}
// Ogni fornitore restituisce {result} oppure {quota:true} / {unavailable:true}:
// la catena passa al successivo in entrambi i casi di errore.
async function tryGemini(key, mime, data) {
  const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash-lite';
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    signal: AbortSignal.timeout(20000),
    body: JSON.stringify({
      contents: [{ parts: [{ text: PROMPT }, { inlineData: { mimeType: mime, data } }] }],
      generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 800 },
    }),
  });
  if (r.status === 429) return { quota: true };
  if (!r.ok) return { unavailable: true };
  const body = await r.json().catch(() => ({}));
  const text = (body.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  const result = parseResult(text);
  return result ? { result } : { unavailable: true };
}
async function tryGlm(key, mime, data) {
  // GLM-4.6V-Flash: vision gratuita Z.AI (Zhipu), API compatibile OpenAI.
  const base = (Deno.env.get('ZAI_BASE_URL') || 'https://api.z.ai/api/paas/v4').replace(/\/$/, '');
  const model = Deno.env.get('ZAI_MODEL') || 'glm-4.6v-flash';
  const r = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      model, temperature: 0, max_tokens: 800,
      messages: [{ role: 'user', content: [
        { type: 'text', text: PROMPT },
        { type: 'image_url', image_url: { url: `data:${mime};base64,${data}` } },
      ] }],
    }),
  });
  if (r.status === 429) return { quota: true };
  if (!r.ok) return { unavailable: true };
  const body = await r.json().catch(() => ({}));
  const result = parseResult(body.choices?.[0]?.message?.content);
  return result ? { result } : { unavailable: true };
}
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { code: 'METHOD_NOT_ALLOWED' });
  const providers = [];
  const geminiKey = Deno.env.get('GEMINI_API_KEY');
  if (geminiKey) providers.push({ name: 'gemini', run: (mime, data) => tryGemini(geminiKey, mime, data) });
  const zaiKey = Deno.env.get('ZAI_API_KEY');
  if (zaiKey) providers.push({ name: 'glm', run: (mime, data) => tryGlm(zaiKey, mime, data) });
  if (!providers.length) return reply(503, { code: 'NOT_CONFIGURED' });
  let input;
  try { input = await req.json(); } catch { return reply(400, { code: 'INVALID_IMAGE' }); }
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(input?.image || ''));
  if (!match || match[2].length > 1600000) return reply(400, { code: 'INVALID_IMAGE' });
  const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (limited(ip)) return reply(429, { code: 'QUOTA' });
  let sawQuota = false;
  for (const provider of providers) {
    try {
      const outcome = await provider.run('image/' + match[1], match[2]);
      if (outcome.result) return reply(200, { result: outcome.result, provider: provider.name });
      if (outcome.quota) sawQuota = true;
      // quota finita o servizio non disponibile: switch automatico al prossimo
    } catch { /* timeout/rete: switch automatico al prossimo */ }
  }
  // Tutti i fornitori server esauriti: il client ripiega sull'OCR sul telefono.
  return sawQuota ? reply(429, { code: 'QUOTA' }) : reply(502, { code: 'AI_UNAVAILABLE' });
});
