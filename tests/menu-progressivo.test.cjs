const test=require('node:test');const assert=require('node:assert');const fs=require('fs');
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('assets/wardrobe-app.js','utf8');
test('Aggiungi e Confronta: stessi tre pulsanti iniziali',()=>{
 for(const mode of ['add','check']) for(const kind of ['EtichettaScarpa','EtichettaScatola','Scarpa'])
  assert.ok(html.includes(`id="${mode}Kind${kind}"`),mode+kind);
 assert.ok(html.includes('id="checkPhotoChoice"'));assert.ok(html.includes('id="addPhotoChoice"'));
});
test('dati e anteprima nascosti prima della foto',()=>{
 assert.match(html,/id="addDataSection" class="hidden/);
 assert.match(html,/id="addDropZone" class="hidden/);
 assert.match(html,/id="checkDropZone" class="hidden/);
 assert.match(html,/id="checkDetailed" class="hidden/);
 assert.match(html,/id="addPhotoSubmenu" class="hidden/);
 assert.match(html,/id="checkPhotoSubmenu" class="hidden/);
});
test('fasi: scelta, poi Scatta/Galleria/A mano, dati dopo foto',()=>{
 assert.match(js,/setPhotoStage\(mode, 'source'\)/);
 assert.match(js,/function processSelectedPhoto\(file, mode\) \{\s*setPhotoStage\(mode, 'data'\)/);
 assert.match(js,/function manualPhotoFlow/);
 assert.match(js,/resetPhotoFlow\(tabId\)/);
 for(const t of ['📷 Scatta','🖼️ Galleria','✏️ A mano']) assert.equal(html.split(t).length-1,2,t);
});
