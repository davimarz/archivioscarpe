const test=require('node:test');const assert=require('node:assert');const fs=require('fs');
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('assets/wardrobe-app.js','utf8'),gem=fs.readFileSync('assets/gemini-app.js','utf8'),srv=fs.readFileSync('supabase/functions/riconosci-scarpa/index.js','utf8');
test('Aggiungi e Confronta: solo Scatta/Galleria/A mano, nessuna scelta tipo foto',()=>{
 for(const mode of ['add','check']){
  assert.ok(html.includes(`id="${mode}PhotoSubmenu" class="space-y-2.5"`),mode+' submenu visibile');
  assert.ok(!html.includes(`id="${mode}PhotoChoice"`),mode+' nessuna scelta');
 }
 assert.ok(!html.includes('Etichetta scarpa</button>'));
 assert.ok(!html.includes('Etichetta scatola</button>'));
 for(const t of ['📷 Scatta','🖼️ Galleria','✏️ A mano']) assert.equal(html.split(t).length-1,2,t);
});
test('dati e anteprima nascosti prima della foto',()=>{
 assert.match(html,/id="addDataSection" class="hidden/);
 assert.match(html,/id="addDropZone" class="hidden/);
 assert.match(html,/id="checkDropZone" class="hidden/);
 assert.match(html,/id="checkDetailed" class="hidden/);
});
test('AI identifica il tipo di foto da sola',()=>{
 assert.match(js,/photoKindByMode = \{ add: 'auto', check: 'auto' \}/);
 assert.match(gem,/tipoFoto/);
 assert.match(gem,/etichetta-scarpa/);
 assert.match(srv,/tipoFoto/);
 assert.ok(!srv.includes('PROMPT_ETICHETTA'));
});
