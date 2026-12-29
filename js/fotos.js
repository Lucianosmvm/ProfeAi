/* Fotos reais para os slides, buscadas no Wikimedia Commons (grátis, sem chave,
   licença livre). A IA escreve `[imagem: ethernet cable | Cabo de rede]`; aqui o
   termo vira uma foto guardada no IndexedDB (js/imagens.js) com o crédito do
   autor, que a licença exige mostrar. Só o termo da busca sai do navegador. */
window.Fotos = (function () {
  'use strict';

  const API = 'https://commons.wikimedia.org/w/api.php';
  const buscas = {};      // termo → promessa da lista de resultados

  const semHtml = t => new DOMParser().parseFromString(String(t || ''), 'text/html').body.textContent.replace(/\s+/g, ' ').trim();

  async function consultar(termo) {
    const q = new URLSearchParams({
      origin: '*', action: 'query', format: 'json',
      generator: 'search', gsrnamespace: '6', gsrlimit: '20', gsrsearch: `${termo} filetype:bitmap`,
      prop: 'imageinfo', iiprop: 'url|extmetadata|size|mime', iiurlwidth: '960',
      iiextmetadatafilter: 'Artist|LicenseShortName',
    });
    const r = await fetch(`${API}?${q}`);
    if (!r.ok) throw new Error('commons');
    const j = await r.json();
    return Object.values((j.query && j.query.pages) || {})
      .sort((a, b) => a.index - b.index)
      .map(p => ({ titulo: p.title, ...(p.imageinfo || [])[0] }))
      // Documentos digitalizados e miniaturas não servem de ilustração.
      .filter(i => /^image\/(jpeg|png|webp)$/.test(i.mime || '') && i.width >= 500 && i.height >= 350
        && i.width / i.height < 2.6 && !/\bEFTA\d+|\.pdf|scan|page \d/i.test(i.titulo))
      .map(i => ({
        url: i.thumburl || i.url,
        credito: [semHtml(i.extmetadata?.Artist?.value).slice(0, 40), i.extmetadata?.LicenseShortName?.value, 'Wikimedia']
          .filter(Boolean).join(' · '),
      }));
  }

  /* Resultados do termo. Sem nada, tenta de novo só com as duas primeiras
     palavras: a IA às vezes descreve a cena inteira. */
  function buscar(termo) {
    const t = String(termo || '').trim();
    if (!t) return Promise.resolve([]);
    if (!buscas[t]) {
      buscas[t] = (async () => {
        const lista = await consultar(t);
        const curto = t.split(/\s+/).slice(0, 2).join(' ');
        return lista.length || curto === t ? lista : consultar(curto);
      })();
      buscas[t].catch(() => { delete buscas[t]; });
    }
    return buscas[t];
  }

  /* Baixa o resultado n (dá a volta no fim da lista). null = não achou. */
  async function baixar(termo, n) {
    try {
      const lista = await buscar(termo);
      for (let k = 0; k < Math.min(3, lista.length); k++) {
        const i = (n + k) % lista.length;
        const r = await fetch(lista[i].url);
        if (!r.ok) continue;
        const rec = await Imagens.adicionar(await r.blob(), { credito: lista[i].credito });
        if (rec) return { rec, n: i };
      }
    } catch { /* sem internet: o slide fica sem foto */ }
    return null;
  }

  /* Recorte central na proporção pedida (largura/altura), para o PPTX: lá a
     imagem não tem object-fit. */
  function recortar(dataUrl, proporcao) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const w = Math.min(img.naturalWidth, img.naturalHeight * proporcao);
        const h = w / proporcao;
        const c = document.createElement('canvas');
        c.width = Math.round(w);
        c.height = Math.round(h);
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(img, (img.naturalWidth - w) / 2, (img.naturalHeight - h) / 2, w, h, 0, 0, c.width, c.height);
        resolve(c.toDataURL('image/jpeg', 0.88));
      };
      img.onerror = () => resolve('');
      img.src = dataUrl;
    });
  }

  return { buscar, baixar, recortar };
})();
