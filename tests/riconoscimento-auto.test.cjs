const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.join(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, f), 'utf8');
const m = require('../assets/migliorie.js');

test('automatico senza chiave è il primo metodo e il default', () => {
  assert.equal(Object.keys(m.aiProviders)[0], 'auto');
  assert.equal(m.aiProviders.auto.needsKey, false);
  assert.match(read('assets/wardrobe-app.js'), /return ArchivioMigliorie\.aiProviders\[p\]\?p:'auto'/);
  assert.match(read('index.html'), /value="auto" checked/);
  assert.match(read('index.html'), /Automatico, senza chiave \(consigliato\)/);
});
test('client chiama la funzione server e ripiega sul telefono', () => {
  const g = read('assets/gemini-app.js');
  assert.match(g, /functions\/v1\/riconosci-scarpa/);
  assert.match(g, /provider==='auto'/);
  assert.match(g, /Ripiego sul telefono/);
  assert.doesNotMatch(g + read('index.html'), /AIza[A-Za-z0-9_-]{20,}|sk-[A-Za-z0-9]{20,}/);
});
test('funzione server: chiave solo da secret, limiti anti-abuso, foto non salvata', () => {
  const f = read('supabase/functions/riconosci-scarpa/index.js');
  assert.match(f, /Deno\.env\.get\('GEMINI_API_KEY'\)/);
  assert.match(f, /NOT_CONFIGURED/);
  assert.match(f, /hits\.length >= 20/);
  assert.match(f, /RICONOSCIMENTO_MAX_GIORNO/);
  assert.doesNotMatch(f, /AIza[A-Za-z0-9_-]{20,}/);
});
test('finestra AI e Impostazioni scorrono, niente testo coperto', () => {
  const css = read('assets/migliorie.css');
  assert.match(css, /#apiKeyModal\{[^}]*overflow-y:auto/);
  assert.match(css, /#apiKeyModal>div\{[^}]*max-height:calc\(100dvh/);
  assert.match(css, /#apiKeyModal>div\{[^}]*overflow-y:auto/);
  assert.match(css, /#view-settings\{[^}]*padding-bottom/);
});

test('admin sezione 2: pulsanti social e unico blocco compatto', () => {
  const admin = read('admin/index.html');
  assert.match(admin, /2 · Traffico per social/);
  assert.equal([...admin.matchAll(/data-social="/g)].length, 6);
  assert.match(admin, /class="social-compact"/);
  assert.match(admin, /social-summary/);
  for (const label of ['Visite', 'Clic Awin', 'Quota visite', 'Andamento visite']) assert.match(admin, new RegExp(label));
  assert.doesNotMatch(admin, /id="tiktokPanel"[^>]*class="topic-block"|class="topic-block" id="tiktokPanel"/);
});

const vm = require('node:vm');
async function runFunction({ env, fetchImpl }) {
  let handler;
  const sandbox = {
    console, URL, AbortSignal, Response, Request, Headers, setTimeout,
    Deno: { env: { get: k => env[k] }, serve: fn => { handler = fn; } },
    fetch: fetchImpl,
  };
  vm.createContext(sandbox);
  vm.runInContext(read('supabase/functions/riconosci-scarpa/index.js'), sandbox);
  const req = new Request('https://example.test/riconosci-scarpa', {
    method: 'POST', headers: { 'content-type': 'application/json', 'x-forwarded-for': '1.2.3.4' },
    body: JSON.stringify({ image: 'data:image/jpeg;base64,/9j/abc=' }),
  });
  const res = await handler(req);
  return { status: res.status, body: await res.json() };
}
const jsonRes = (status, obj) => new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
const shoe = { marca: 'Nike', modello: 'Air', categoria: 'Sneakers', colori: 'bianco', sku: '', note: '', confidence: 'alta', uncertainFields: [] };

test('switch automatico: Gemini 3.5 Flash-Lite e 3.6 Flash esauriti (429) passa a GLM gratuito', async () => {
  const calls = [];
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async url => {
      calls.push(String(url));
      if (String(url).includes('generativelanguage')) return jsonRes(429, {});
      return jsonRes(200, { choices: [{ message: { content: JSON.stringify(shoe) } }] });
    },
  });
  assert.equal(status, 200);
  assert.equal(body.provider, 'glm');
  assert.equal(body.result.marca, 'Nike');
  assert.match(calls[0], /models\/gemini-3\.5-flash-lite:generateContent/);
  assert.match(calls[1], /models\/gemini-3\.6-flash:generateContent/);
  assert.match(calls[2], /api\.z\.ai\/api\/paas\/v4\/chat\/completions/);
});
test('prompt foto intera: silhouette, logo, suola, modelli iconici', () => {
  const f = read('supabase/functions/riconosci-scarpa/index.js');
  for (const s of ['SILHOUETTE', 'swoosh', 'suola', 'Air Force 1', 'modelli iconici']) assert.match(f, new RegExp(s));
  assert.match(f, /gemini-3\.5-flash-lite'/);
  assert.match(f, /gemini-3\.6-flash'/);
  assert.match(f, /gemini-flash/);
  assert.doesNotMatch(f, /'gemini-2\.5-flash/);
});
test('Gemini ok: GLM non viene chiamato', async () => {
  let glmCalls = 0;
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async url => {
      if (String(url).includes('api.z.ai')) { glmCalls++; return jsonRes(500, {}); }
      return jsonRes(200, { candidates: [{ content: { parts: [{ text: JSON.stringify(shoe) }] } }] });
    },
  });
  assert.equal(status, 200); assert.equal(body.provider, 'gemini'); assert.equal(glmCalls, 0);
});
test('tutti esauriti: QUOTA, il client ripiega sul telefono', async () => {
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async () => jsonRes(429, {}),
  });
  assert.equal(status, 429); assert.equal(body.code, 'QUOTA');
  assert.match(read('assets/gemini-app.js'), /Ripiego sul telefono/);
});
test('senza ZAI_API_KEY la catena resta Gemini poi telefono; nessuna chiave nel sito', async () => {
  const f = read('supabase/functions/riconosci-scarpa/index.js');
  assert.match(f, /Deno\.env\.get\('ZAI_API_KEY'\)/);
  assert.match(f, /glm-4\.6v-flash/);
  assert.doesNotMatch(read('index.html') + read('assets/gemini-app.js'), /ZAI_API_KEY|GEMINI_API_KEY/);
  const { status, body } = await runFunction({
    env: {},
    fetchImpl: async () => { throw new Error('non deve chiamare'); },
  });
  assert.equal(status, 503); assert.equal(body.code, 'NOT_CONFIGURED');
});
test('privacy dichiara Google e Z.AI, foto non salvata', () => {
  const p = read('privacy.html');
  assert.match(p, /Google Gemini/); assert.match(p, /Z\.AI/); assert.match(p, /non salva la foto/);
});

test('diagnostica sicura e risultato vuoto non è successo: passa al fornitore dopo', async () => {
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async url => String(url).includes('generativelanguage')
      ? jsonRes(200, { candidates: [{ finishReason: 'MAX_TOKENS', content: { parts: [] } }] })
      : jsonRes(200, { choices: [{ message: { content: JSON.stringify(shoe) } }] }),
  });
  assert.equal(status, 200); assert.equal(body.provider, 'glm');
  assert.deepEqual(body.attempts.map(a => a.reason), ['truncated', 'truncated']);
  assert.ok(!JSON.stringify(body).includes('"g"'));
});
test('tutti in quota: 429 con attempts provider+status, thinking disattivato', async () => {
  const bodies = [];
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async (url, opts) => { bodies.push(JSON.parse(opts.body)); return jsonRes(429, {}); },
  });
  assert.equal(status, 429); assert.equal(body.reason, 'provider_quota');
  assert.ok(body.attempts.length >= 3);
  assert.ok(body.attempts.every(a => a.status === 429 && a.provider && a.model));
  assert.equal(bodies[0].generationConfig.thinkingConfig.thinkingLevel, 'MINIMAL');
  assert.equal(bodies[0].generationConfig.thinkingConfig.thinkingBudget, undefined);
  assert.ok(bodies[0].generationConfig.maxOutputTokens >= 2048);
});
test('client: mai campi vuoti silenziosi, cache svuotata dopo errore', () => {
  const g = read('assets/gemini-app.js');
  assert.match(g, /risultato vuoto dai servizi gratuiti/);
  assert.match(g, /geminiResultCache\.delete\(analysisKey\)/);
  assert.match(g, /Ho compilato la nota/);
  assert.match(g, /servizi gratuiti momentaneamente pieni \(429\)/);
});

test('GLM 429 overloaded: 2 retry pazienti poi successo, attempts registrati', async () => {
  let glmCalls = 0;
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z' },
    fetchImpl: async url => {
      if (String(url).includes('generativelanguage')) return jsonRes(404, {});
      glmCalls++;
      return glmCalls < 3 ? jsonRes(429, {}) : jsonRes(200, { choices: [{ message: { content: JSON.stringify(shoe) } }] });
    },
  });
  assert.equal(status, 200); assert.equal(body.provider, 'glm'); assert.equal(glmCalls, 3);
  assert.deepEqual(body.attempts.map(a => a.status), [404, 404, 429, 429]);
});
test('client chiave personale: modelli 3.x, niente default 2.5', () => {
  const g = read('assets/gemini-app.js');
  assert.match(g, /gemini-3\.5-flash-lite/);
  assert.match(g, /gemini-3\.6-flash/);
  assert.doesNotMatch(g, /'gemini-2\.5-flash/);
  assert.match(g, /thinkingLevel: 'MINIMAL'/);
});

test('regressione 2026-12-13: vecchi secret modello ignorati, catena gratuita fissa', async () => {
  const calls = []; const bodies = [];
  const { status, body } = await runFunction({
    env: { GEMINI_API_KEY: 'g', ZAI_API_KEY: 'z',
      GEMINI_MODEL: 'gemini-1.5-flash', GEMINI_MODEL_FALLBACK: 'gemini-1.5-flash',
      GEMINI_MODEL_LITE: 'gemini-1.5-flash', ZAI_MODEL: 'glm-4.6v',
      ZAI_BASE_URL: 'https://api.z.ai/api/coding/paas/v4' },
    fetchImpl: async (url, opts) => {
      calls.push(String(url)); bodies.push(JSON.parse(opts.body));
      if (String(url).includes('generativelanguage')) return jsonRes(429, {});
      return jsonRes(200, { choices: [{ message: { content: JSON.stringify(shoe) } }] });
    },
  });
  assert.equal(status, 200); assert.equal(body.provider, 'glm');
  assert.match(calls[0], /models\/gemini-3\.5-flash-lite:generateContent/);
  assert.match(calls[1], /models\/gemini-3\.6-flash:generateContent/);
  assert.equal(calls[2], 'https://api.z.ai/api/paas/v4/chat/completions');
  assert.equal(bodies[2].model, 'glm-4.6v-flash');
  assert.ok(!calls.join(' ').includes('gemini-1.5'));
});
