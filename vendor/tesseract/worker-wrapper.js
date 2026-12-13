/* Archivio Scarpe - avvio locale del worker OCR Tesseract 5.1.1.
   I dati lingua inglese stanno nel repository come testo base64
   (lang/eng.traineddata.gz.b64): qui vengono decodificati e consegnati
   al worker senza scaricare nulla da siti esterni. */
(function () {
  var fetchOriginale = self.fetch.bind(self);
  self.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || '';
    if (url.indexOf('/eng.traineddata.gz') !== -1) {
      var percorso = new URL('lang/eng.traineddata.gz.b64', self.location.href).href;
      return fetchOriginale(percorso).then(function (risposta) {
        if (!risposta.ok) throw new Error('Dati lingua OCR locali non disponibili');
        return risposta.text();
      }).then(function (base64) {
        var binario = atob(base64.trim());
        var bytes = new Uint8Array(binario.length);
        for (var i = 0; i < binario.length; i++) bytes[i] = binario.charCodeAt(i);
        return new Response(bytes, { headers: { 'Content-Type': 'application/gzip' } });
      });
    }
    return fetchOriginale(input, init);
  };
  importScripts('./worker.min.js');
})();
