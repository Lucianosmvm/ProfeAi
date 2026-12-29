/* Mede quanto espaço um texto ocupa no PowerPoint.

   O PPTX não tem fluxo de texto como o HTML: cada caixa vai para uma posição
   fixa, e quem monta precisa saber a altura ANTES de escrever a próxima. Contar
   letras errava e um texto saía por cima do outro — aqui a quebra de linha é
   feita com a largura real de cada palavra na fonte usada. */
window.Medida = (function () {
  'use strict';

  const ctx = document.createElement('canvas').getContext('2d');
  // Altura da linha de cada fonte, em múltiplos do corpo.
  const ENTRELINHA = { Arial: 1.17, Poppins: 1.5, Montserrat: 1.24, 'Segoe UI': 1.34, 'Segoe UI Black': 1.34, Consolas: 1.18 };
  // Folga para a diferença entre o navegador e o PowerPoint (e fonte trocada).
  const FOLGA = 0.95;

  /* Nº de linhas do texto numa largura em polegadas, com a fonte em pontos.
     negrito: true = tudo em negrito; 'marcas' = só o que está entre **. */
  function linhas(texto, largura, pt, fonte, negrito) {
    const util = Math.max(0.2, largura) * 72 * FOLGA;
    const familia = `${pt}px "${fonte || 'Arial'}", Arial, sans-serif`;
    const peso = forte => { ctx.font = (forte ? '700 ' : '') + familia; };
    const marcas = negrito === 'marcas';
    let dentro = false;                        // entre um ** e o outro
    let total = 0;
    peso(negrito && !marcas);
    String(texto == null ? '' : texto).split('\n').forEach(par => {
      let atual = 0;
      let n = 1;
      const espaco = ctx.measureText(' ').width;
      par.split(/\s+/).filter(Boolean).forEach(bruta => {
        const partes = bruta.split('**');
        const palavra = partes.join('');
        if (marcas) {
          peso(dentro || partes.length > 1);
          if (partes.length % 2 === 0) dentro = !dentro;
        }
        const lw = ctx.measureText(palavra).width;
        if (atual && atual + espaco + lw > util) { n += 1; atual = 0; }
        if (lw > util) {                       // palavra maior que a linha: parte
          n += Math.ceil(lw / util) - 1;
          atual = lw % util;
        } else atual += (atual ? espaco : 0) + lw;
      });
      total += n;
    });
    return total;
  }

  /* Altura em polegadas. */
  function altura(texto, largura, pt, fonte, negrito) {
    return linhas(texto, largura, pt, fonte, negrito) * pt * (ENTRELINHA[fonte] || 1.3) / 72;
  }

  /* Maior corpo entre max e min em que `cabe(pt)` é verdadeiro. */
  function maiorQueCabe(max, min, cabe) {
    for (let pt = max; pt > min; pt -= 1) if (cabe(pt)) return pt;
    return min;
  }

  return { linhas, altura, maiorQueCabe };
})();
