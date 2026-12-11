// Riconoscimento scarpa senza chiave per l'utente.
// La chiave Gemini gratuita di Davide sta SOLO nel secret GEMINI_API_KEY
// di Supabase Edge Functions: mai nel sito pubblico, mai nel repo.
// Limiti anti-abuso: prompt fisso lato server (non è un'AI generica),
// immagine max ~1,2 MB, max 8 foto/ora per IP, tetto giornaliero globale
// (env RICONOSCIMENTO_MAX_GIORNO, default 200). I contatori sono in memoria:
// si azzerano al riavvio della funzione, il tetto vero resta la quota
// gratuita Google del progetto. La foto non viene salvata né loggata.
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
Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply(405, { code: 'METHOD_NOT_ALLOWED' });
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return reply(503, { code: 'NOT_CONFIGURED' });
  let input;
  try { input = await req.json(); } catch { return reply(400, { code: 'INVALID_IMAGE' }); }
  const match = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(input?.image || ''));
  if (!match || match[2].length > 1600000) return reply(400, { code: 'INVALID_IMAGE' });
  const ip = (req.headers.get('x-forwarded-for') || 'unknown').split(',')[0].trim();
  if (limited(ip)) return reply(429, { code: 'QUOTA' });
  try {
    const model = Deno.env.get('GEMINI_MODEL') || 'gemini-2.5-flash-lite';
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
      signal: AbortSignal.timeout(20000),
      body: JSON.stringify({
        contents: [{ parts: [{ text: PROMPT }, { inlineData: { mimeType: 'image/' + match[1], data: match[2] } }] }],
        generationConfig: { temperature: 0, responseMimeType: 'application/json', maxOutputTokens: 800 },
      }),
    });
    const data = await r.json().catch(() => ({}));
    if (r.status === 429) return reply(429, { code: 'QUOTA' });
    if (!r.ok) return reply(502, { code: 'AI_UNAVAILABLE' });
    const text = (data.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
    let result;
    try { result = JSON.parse(text.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')); }
    catch { return reply(502, { code: 'AI_UNAVAILABLE' }); }
    if (!result || typeof result !== 'object' || Array.isArray(result)) return reply(502, { code: 'AI_UNAVAILABLE' });
    return reply(200, { result });
  } catch { return reply(502, { code: 'AI_UNAVAILABLE' }); }
});
