const test=require('node:test');const assert=require('node:assert');const fs=require('fs');
const html=fs.readFileSync('index.html','utf8'),js=fs.readFileSync('assets/wardrobe-app.js','utf8'),gem=fs.readFileSync('assets/gemini-app.js','utf8');
test('wrapper per ogni campo e pulsante Aggiungi altri dati',()=>{
 for(const id of ['addBrandWrap','addModelWrap','addCategoryWrap','addColorsWrap','addShoeSizeWrap','addShoePriceWrap','addPurchaseDateWrap','addShoeStoreWrap','addSkuWrap','addNotesWrap','addPurchaseDetails','addOtherDetails','addShowAllFields'])
  assert.ok(html.includes(`id="${id}"`),id);
 assert.ok(html.includes('Aggiungi altri dati'));
});
test('dopo scansione solo campi trovati',()=>{
 assert.match(gem,/setAddFieldsVisibility\(\[/);
 assert.match(gem,/data\.tagliaEu \? \['addShoeSize'\]/);
 assert.match(gem,/sku \? \['addSku'\]/);
 assert.match(js,/function setAddFieldsVisibility/);
 assert.match(js,/function showAllAddFields/);
 // A mano mostra tutti i campi
 assert.match(js,/function manualPhotoFlow\(mode\) \{\s*if \(mode === 'add'\) showAllAddFields\(\);/);
});
