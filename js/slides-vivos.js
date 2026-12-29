// Motor de slides vivos do ProfeAi Studio adaptado para o navegador.
window.SlidesVivos = { async gerar(spec, PptxGenJS = window.PptxGenJS, JSZip = window.JSZip) {
// ---------- paleta e tipografia (mesma do docs/estilo-ti-ninja.md do VSCreatorApp)
const COR = {
  fundo: "0D1210", painel: "151C18", borda: "2A3A30", texto: "F2EAD8", apagado: "7D8A80",
  verde: "7CFF4F", vermelho: "FF4D5E", laranja: "FF8A3D", amarelo: "FFD23F",
  azul: "4DA3FF", roxo: "8B5CF6",
};
const CAMADAS = [COR.roxo, COR.laranja, COR.azul, COR.verde];
const TIPO = { ok: COR.verde, erro: COR.vermelho, alerta: COR.amarelo, info: COR.azul };
const ICONE = { ok: "✓", erro: "✗", alerta: "!", info: "●" };
const TIT = "Segoe UI Black";
const CORPO = "Segoe UI";
const MONO = "Consolas";
const W = 13.333, H = 7.5;
const cor = (c, padrao = COR.verde) => {
  if (!c) return padrao;
  if (TIPO[c]) return TIPO[c];
  if (COR[c]) return COR[c];
  return String(c).replace("#", "").toUpperCase();
};

// "**destaque**" vira trecho colorido; devolve runs do pptxgenjs.
function runs(texto, base = {}, corDestaque = COR.amarelo) {
  const partes = String(texto ?? "").split(/(\*\*[^*]+\*\*)/g).filter(Boolean);
  return partes.map((p) =>
    p.startsWith("**")
      ? { text: p.slice(2, -2), options: { ...base, color: corDestaque, bold: true } }
      : { text: p, options: { ...base } });
}
const semMarca = (t) => String(t ?? "").replace(/\*\*/g, "");

// ---------- registro de animações
// Cada slide guarda [{nome, passo, efeito, atraso, dur, caminho}].
// passo 0 = entra sozinho logo depois da transição; 1, 2, ... = um clique cada.
class Montador {
  constructor(slide, opcoes) {
    this.slide = slide;
    this.anims = [];
    this.n = 0;
    this.cliques = opcoes.cliques; // false = tudo em sequência, sem clique
    this.passo = 0;
  }
  nome() { return `vivo${++this.n}`; }
  // passo: número fixo, "+" = próximo clique, "=" = junto do último
  resolve(passo) {
    if (passo === "+") { this.passo += 1; return this.cliques ? this.passo : 0; }
    if (passo === "=" || passo == null) return this.cliques ? this.passo : 0;
    return this.cliques ? passo : 0;
  }
  anima(nome, a) {
    if (!a) return;
    const passo = this.resolve(a.passo);
    const doPasso = this.anims.filter((x) => x.passo === passo);
    const atraso = a.atraso ?? (doPasso.length ? Math.max(...doPasso.map((x) => x.atraso)) + (a.intervalo ?? 120) : 0);
    this.anims.push({ nome, passo, efeito: a.efeito || "subir", atraso: this.cliques ? atraso : atraso, dur: a.dur, caminho: a.caminho });
  }
  // Sem clique: passos viram tempo — cada grupo começa depois do anterior.
  linearizar() {
    if (this.cliques) return;
    let t = 0;
    for (const a of this.anims) {
      if (a.efeito === "caminho" || a.efeito === "sair") { a.atraso = t; t += a.dur || 300; continue; }
      a.atraso = t; t += 260;
    }
  }
  texto(t, o, a) { const nome = this.nome(); this.slide.addText(t, { ...o, objectName: nome }); this.anima(nome, a); return nome; }
  forma(tipo, o, a) { const nome = this.nome(); this.slide.addShape(tipo, { ...o, objectName: nome }); this.anima(nome, a); return nome; }
  imagem(o, a) { const nome = this.nome(); this.slide.addImage({ ...o, objectName: nome }); this.anima(nome, a); return nome; }
  midia(o, a) { const nome = this.nome(); this.slide.addMedia({ ...o, objectName: nome }); this.anima(nome, a); return nome; }
}

const pptx = new PptxGenJS();
pptx.layout = "LAYOUT_WIDE";
pptx.title = spec.titulo || "Slides";
const S = pptx.ShapeType;

// ---------- moldura comum: fundo, brilho, rótulo de seção, camadas, marca-d'água
function moldura(m, s, i, total, herdado) {
  const sl = m.slide;
  sl.background = { color: COR.fundo };
  // vinheta verde no topo
  sl.addShape(S.ellipse, { x: -2, y: -4.6, w: W + 4, h: 6.2, fill: { color: COR.verde, transparency: 93 }, line: { type: "none" } });
  sl.addShape(S.ellipse, { x: 1.5, y: -3.6, w: W - 3, h: 4.4, fill: { color: COR.verde, transparency: 90 }, line: { type: "none" } });
  // grade sutil
  for (let x = 0.5; x < W; x += 0.9) sl.addShape(S.line, { x, y: 0, w: 0, h: H, line: { color: COR.verde, width: 0.25, transparency: 94 } });
  for (let y = 0.4; y < H; y += 0.9) sl.addShape(S.line, { x: 0, y, w: W, h: 0, line: { color: COR.verde, width: 0.25, transparency: 94 } });
  // marca-d'água gigante no rodapé
  if (herdado.marca) {
    sl.addText(String(herdado.marca).toUpperCase(), {
      x: -0.3, y: H - 2.35, w: W + 0.6, h: 2.6, fontFace: TIT, fontSize: Math.min(150, Math.floor(1500 / Math.max(String(herdado.marca).length, 1))), color: "17241A", // verde 7% sobre o fundo, sólido (Google Slides ignora transparência de texto)
      align: "center", valign: "bottom", margin: 0, fit: "none", wrap: false,
    });
  }
  // rótulo de seção (canto superior esquerdo)
  if (herdado.secao) {
    sl.addShape(S.rect, { x: 0.55, y: 0.42, w: 0.07, h: 0.32, fill: { color: COR.verde }, line: { type: "none" } });
    sl.addText(String(herdado.secao).toUpperCase(), {
      x: 0.72, y: 0.36, w: 7, h: 0.44, fontFace: MONO, fontSize: 15, bold: true, color: COR.verde, charSpacing: 3, margin: 0,
    });
  }
  // indicador de camadas (canto superior direito)
  if (herdado.camada !== null && herdado.camada !== undefined) {
    CAMADAS.forEach((c, k) => {
      const ativa = k === herdado.camada;
      sl.addShape(S.roundRect, {
        x: W - 1.55, y: 0.36 + k * 0.17, w: 1.0, h: 0.12, rectRadius: 0.05,
        fill: { color: c, transparency: ativa ? 0 : 75 }, line: { type: "none" },
      });
    });
  }
  // número do slide
  sl.addText(`${String(i + 1).padStart(2, "0")} / ${String(total).padStart(2, "0")}`, {
    x: W - 2.1, y: H - 0.55, w: 1.6, h: 0.3, fontFace: MONO, fontSize: 10, color: COR.apagado, align: "right", margin: 0,
  });
  if (s.notas) sl.addNotes(s.notas);
}

// Título de slide padrão (fora de capa/frase)
function titulo(m, texto, y = 0.95) {
  if (!texto) return 0;
  m.texto(runs(texto, {}, COR.verde), {
    x: 0.55, y, w: W - 1.1, h: 0.85, fontFace: TIT,
    fontSize: Medida.maiorQueCabe(34, 16, (pt) => Medida.altura(texto, W - 1.1, pt, TIT) <= 0.85), color: COR.texto, margin: 0, valign: "middle",
  }, { passo: 0, efeito: "subir" });
  return y + 0.95;
}

// Janela de "app" com 3 bolinhas (terminal, documento, tabela)
function janela(m, { x, y, w, h, rotulo, fundo = COR.painel }, a) {
  const ns = [];
  ns.push(m.forma(S.roundRect, { x, y, w, h, rectRadius: 0.12, fill: { color: fundo }, line: { color: COR.borda, width: 1.25 },
    shadow: { type: "outer", color: "000000", blur: 18, offset: 6, angle: 90, opacity: 0.55 } }, a));
  ns.push(m.forma(S.rect, { x: x + 0.02, y: y + 0.02, w: w - 0.04, h: 0.42, fill: { color: "1C2620" }, line: { type: "none" } }, { ...a, passo: "=" }));
  [COR.vermelho, COR.amarelo, COR.verde].forEach((c, k) =>
    ns.push(m.forma(S.ellipse, { x: x + 0.2 + k * 0.24, y: y + 0.14, w: 0.15, h: 0.15, fill: { color: c }, line: { type: "none" } }, { ...a, passo: "=" })));
  if (rotulo) m.texto(rotulo, { x: x + 1.0, y: y + 0.05, w: w - 1.2, h: 0.34, fontFace: MONO, fontSize: 11, color: COR.apagado, margin: 0 }, { ...a, passo: "=" });
  return y + 0.55;
}

function pilula(m, { x, y, texto, tipo = "ok", tam = 13 }, a) {
  const c = cor(tipo);
  const txt = `${ICONE[tipo] ? ICONE[tipo] + " " : ""}${texto}`;
  const w = Math.max(1.1, 0.13 * txt.length * (tam / 13) + 0.45);
  m.texto(txt, { x, y, w, h: 0.42, shape: S.roundRect, rectRadius: 0.21, fontFace: MONO, fontSize: tam, bold: true,
    color: c, fill: { color: c, transparency: 85 }, line: { color: c, width: 1.25 }, align: "center", valign: "middle", margin: 0 }, a);
  return w;
}

// ---------- modelos
const MODELOS = {
  // Abertura de capítulo: número enorme + título. Também serve de capa.
  capitulo(m, s) {
    const num = s.numero ?? "";
    if (s.etiqueta) pilula(m, { x: 0.9, y: 1.55, texto: s.etiqueta, tipo: "ok" }, { passo: 0, efeito: "fade" });
    if (num !== "") m.texto(String(num), { x: 0.75, y: 2.0, w: 4.2, h: 2.8, fontFace: TIT, fontSize: 190, color: "17241A", // verde 7% sobre o fundo, sólido (Google Slides ignora transparência de texto)
      margin: 0, valign: "middle", glow: { size: 14, opacity: 0.35, color: COR.verde } }, { passo: 0, efeito: "zoom", atraso: 150 });
    const x = num !== "" ? 4.9 : 0.9;
    m.forma(S.rect, { x: x, y: 4.62, w: 1.6, h: 0.09, fill: { color: COR.verde }, line: { type: "none" } }, { passo: 0, efeito: "wipe" });
    m.texto(runs(s.titulo, {}, COR.verde), { x, y: 2.15, w: W - x - 0.7, h: 2.4, fontFace: TIT,
      fontSize: Medida.maiorQueCabe(num !== "" ? 54 : 60, 24, (pt) => Medida.altura(s.titulo, W - x - 0.7, pt, TIT) <= 2.4),
      color: COR.texto, margin: 0, valign: "bottom" }, { passo: 0, efeito: "subir" });
    if (s.subtitulo) m.texto(runs(s.subtitulo), { x, y: 4.85, w: W - x - 0.7, h: 1.0, fontFace: CORPO, fontSize: 22, color: COR.apagado,
      margin: 0, valign: "top" }, { passo: 0, efeito: "fade" });
  },

  // Frase de impacto centrada; **trecho** em cor e pulsa no clique.
  frase(m, s) {
    if (s.rotulo) m.texto(String(s.rotulo).toUpperCase(), { x: 1, y: 1.45, w: W - 2, h: 0.5, fontFace: MONO, fontSize: 16, bold: true,
      color: cor(s.cor), align: "center", charSpacing: 4, margin: 0 }, { passo: 0, efeito: "fade" });
    const n = m.texto(runs(s.texto, {}, cor(s.cor, COR.amarelo)), { x: 1, y: 2.0, w: W - 2, h: 3.2, fontFace: TIT, fontSize: s.tamanho || 46,
      color: COR.texto, align: "center", valign: "middle", margin: 0 }, { passo: 0, efeito: "zoom" });
    if (s.pulsar !== false && /\*\*/.test(s.texto || "")) m.anims.push({ nome: n, passo: m.cliques ? 1 : 0, efeito: "pulsar", atraso: m.cliques ? 0 : 900 });
    if (s.pilulas) {
      const larg = s.pilulas.map((p) => Math.max(1.1, 0.13 * (p.texto.length + 2) + 0.45));
      let x = (W - larg.reduce((a, b) => a + b + 0.25, -0.25)) / 2;
      s.pilulas.forEach((p, k) => { pilula(m, { x, y: 5.45, texto: p.texto, tipo: p.tipo }, { passo: "+", efeito: "subir" }); x += larg[k] + 0.25; });
    }
  },

  // Roteiro / lista numerada com item atual em destaque.
  roteiro(m, s) {
    const y0 = titulo(m, s.titulo);
    const itens = s.itens || [];
    // A altura de cada item sai do texto medido: com altura fixa, o item de
    // várias linhas passava por cima do seguinte.
    const larg = s.atual != null ? W - 3.4 : W - 1.8;
    const VAO = 0.12;
    const alturas = (pt) => itens.map((t) => Math.max(0.5, Medida.altura(t, larg - 1.3, pt, CORPO, 'marcas') + 0.16));
    const soma = (hs) => hs.reduce((a, b) => a + b + VAO, 0);
    const tam = Medida.maiorQueCabe(20, 11, (pt) => soma(alturas(pt)) <= H - y0 - 0.8);
    const hs = alturas(tam);
    let y = y0 + 0.1;
    itens.forEach((t, k) => {
      const atual = k === s.atual;
      const h = hs[k];
      const passo = s.atual != null ? 0 : "+";
      m.forma(S.roundRect, { x: 0.9, y, w: larg, h, rectRadius: 0.1,
        fill: { color: atual ? COR.verde : COR.painel, transparency: atual ? 86 : 0 },
        line: { color: atual ? COR.verde : COR.borda, width: atual ? 2 : 1 } }, { passo, efeito: "direita" });
      m.texto(String(k + 1).padStart(2, "0"), { x: 1.05, y, w: 0.8, h, fontFace: MONO, fontSize: Math.min(22, tam + 2), bold: true,
        color: atual ? COR.verde : COR.apagado, valign: "middle", margin: 0 }, { passo: "=", efeito: "direita" });
      m.texto(runs(t, {}, COR.verde), { x: 1.95, y, w: larg - 1.2, h, fontFace: CORPO, bold: atual, fontSize: tam,
        color: atual ? COR.texto : (s.atual != null ? COR.apagado : COR.texto), valign: "middle", margin: 0 }, { passo: "=", efeito: "direita" });
      if (atual) pilula(m, { x: W - 2.35, y: y + (h - 0.42) / 2, texto: "agora", tipo: "ok", tam: 11 }, { passo: m.cliques ? 1 : 0, efeito: "zoom" });
      y += h + VAO;
    });
  },

  // Checklist: ✓ verde, ✗ vermelho riscado, ! âmbar. Um item por clique.
  checklist(m, s) {
    const y0 = titulo(m, s.titulo);
    const itens = s.itens || [];
    const h = Math.min(0.85, (H - y0 - 0.9) / itens.length);
    itens.forEach((it, k) => {
      const item = typeof it === "string" ? { texto: it, estado: "ok" } : it;
      const c = cor(item.estado || "ok");
      const y = y0 + 0.1 + k * h;
      m.texto(ICONE[item.estado || "ok"] || "✓", { x: 1.0, y: y + (h - 0.62) / 2, w: 0.62, h: 0.62, shape: S.roundRect, rectRadius: 0.12,
        fontFace: TIT, fontSize: 22, color: c, fill: { color: c, transparency: 82 }, line: { color: c, width: 1.5 },
        align: "center", valign: "middle", margin: 0 }, { passo: "+", efeito: "zoom" });
      m.texto(runs(item.texto, { strike: item.estado === "erro" ? "sngStrike" : undefined }, c),
        { x: 1.85, y, w: W - 3.2, h, fontFace: CORPO, fontSize: 22, color: item.estado === "erro" ? COR.apagado : COR.texto,
          valign: "middle", margin: 0 }, { passo: "=", efeito: "direita" });
    });
  },

  // Tabela como janela; linhas entram uma a uma; linha realce ok/erro.
  tabela(m, s) {
    const y0 = titulo(m, s.titulo);
    const cab = s.cabecalho || [];
    const linhas = s.linhas || [];
    const nCol = Math.max(cab.length, ...linhas.map((l) => l.length));
    const larg = s.larguras || Array(nCol).fill(1);
    const totalW = W - 1.8;
    const ws = larg.map((l) => (l / larg.reduce((a, b) => a + b, 0)) * (totalW - 0.4));
    // Cada linha tem a altura da sua célula mais alta.
    const alturaLinha = (cells, pt, mono) => Math.max(0.42, ...cells.map((t, k) =>
      Medida.altura(t, ws[k] - 0.2, pt, (k === 0 && s.mono !== false) || mono ? MONO : CORPO, 'marcas') + 0.14));
    const todas = (pt) => [cab.length ? alturaLinha(cab, Math.min(14, pt), true) : 0, ...linhas.map((l) => alturaLinha(l, pt))];
    const tam = Medida.maiorQueCabe(17, 9, (pt) => todas(pt).reduce((a, b) => a + b, 0) <= H - y0 - 1.5);
    const alts = todas(tam);
    let y = janela(m, { x: 0.9, y: y0 + 0.05, w: totalW, h: alts.reduce((a, b) => a + b, 0) + 0.7, rotulo: s.janela || "tabela" }, { passo: 0, efeito: "fade" });
    const linha = (cells, yy, rh, estilo, a) => {
      let x = 1.1;
      cells.forEach((t, k) => {
        m.texto(runs(t, {}, estilo.destaque || COR.amarelo), { x, y: yy, w: ws[k], h: rh, fontFace: (k === 0 && s.mono !== false) || estilo.mono ? MONO : CORPO,
          fontSize: estilo.tam || tam, bold: !!estilo.negrito, color: estilo.cor || COR.texto, valign: "middle", margin: [0, 6, 0, 6] },
        k === 0 ? a : { ...a, passo: "=" });
        x += ws[k];
      });
    };
    if (cab.length) {
      const rh = alts[0];
      linha(cab, y, rh, { cor: COR.verde, negrito: true, mono: true, tam: Math.min(14, tam) }, { passo: 0, efeito: "fade" });
      m.forma(S.line, { x: 1.1, y: y + rh, w: totalW - 0.4, h: 0, line: { color: COR.borda, width: 1 } }, { passo: "=", efeito: "wipe" });
      y += rh;
    }
    linhas.forEach((l, k) => {
      const tipo = s.realce && s.realce.linha === k ? s.realce.tipo || "ok" : null;
      const rh = alts[k + 1];
      const a = { passo: s.passoAPasso === false ? 0 : "+", efeito: "direita" };
      if (tipo) m.forma(S.rect, { x: 1.0, y: y + 0.03, w: totalW - 0.2, h: rh - 0.06, fill: { color: cor(tipo), transparency: 80 },
        line: { color: cor(tipo), width: 1.5 } }, a);
      linha(l, y, rh, { cor: tipo === "erro" ? COR.vermelho : COR.texto }, tipo ? { ...a, passo: "=" } : a);
      y += rh;
    });
  },

  // Cartões neon com borda colorida, pílula à direita e símbolo entre eles.
  cartoes(m, s) {
    const y0 = titulo(m, s.titulo);
    const itens = s.itens || [];
    const porLinha = itens.length <= 3 ? itens.length : itens.length === 4 ? 2 : 3;
    const nLin = Math.ceil(itens.length / porLinha);
    const gap = s.entre ? 0.9 : 0.35;
    const cw = (W - 1.6 - gap * (porLinha - 1)) / porLinha;
    const ch = Math.min(2.7, (H - y0 - 1.0 - 0.3 * (nLin - 1)) / nLin);
    itens.forEach((it, k) => {
      const c = cor(it.cor || ["laranja", "amarelo", "azul", "roxo", "verde", "vermelho"][k % 6]);
      const col = k % porLinha, lin = Math.floor(k / porLinha);
      const x = 0.8 + col * (cw + gap), y = y0 + 0.15 + lin * (ch + 0.3);
      const a = { passo: "+", efeito: "subir" };
      m.forma(S.roundRect, { x, y, w: cw, h: ch, rectRadius: 0.14, fill: { color: COR.painel }, line: { color: c, width: 2.25 },
        glow: { size: 8, opacity: 0.3, color: c } }, a);
      m.forma(S.rect, { x: x + 0.3, y: y + 0.32, w: 0.55, h: 0.07, fill: { color: c }, line: { type: "none" } }, { passo: "=", efeito: "wipe" });
      if (it.pilula) pilula(m, { x: x + cw - Math.max(1.1, 0.13 * it.pilula.length + 0.45) - 0.25, y: y + 0.18, texto: it.pilula, tipo: it.estado || "info", tam: 12 }, { passo: "=", efeito: "fade" });
      m.texto(runs(it.titulo, {}, c), { x: x + 0.3, y: y + 0.5, w: cw - 0.6, h: 0.75, fontFace: TIT,
        fontSize: Medida.maiorQueCabe(cw > 4 ? 26 : 22, 11, (pt) => Medida.altura(it.titulo, cw - 0.6, pt, TIT) <= 0.75), color: c,
        valign: "middle", margin: 0 }, { passo: "=", efeito: "subir" });
      if (it.texto) m.texto(runs(it.texto), { x: x + 0.3, y: y + 1.25, w: cw - 0.6, h: ch - 1.4, fontFace: CORPO,
        fontSize: Medida.maiorQueCabe(cw > 4 ? 18 : 16, 9, (pt) => Medida.altura(it.texto, cw - 0.6, pt, CORPO, 'marcas') <= ch - 1.4),
        color: COR.texto, valign: "top", margin: 0 }, { passo: "=", efeito: "fade" });
      if (s.entre && col < porLinha - 1 && k < itens.length - 1)
        m.texto(s.entre, { x: x + cw, y: y + ch / 2 - 0.4, w: gap, h: 0.8, fontFace: TIT, fontSize: 30, color: COR.apagado,
          align: "center", valign: "middle", margin: 0 }, { passo: "=", efeito: "zoom" });
    });
  },

  // Pilha de camadas (OSI/TCP-IP...): entra de baixo pra cima, ativa acende, seta.
  pilha(m, s) {
    const y0 = titulo(m, s.titulo);
    const cs = s.camadas || [];
    const lado = !!s.seta;
    const w = lado ? 7.6 : 9.5;
    const x = lado ? 0.9 : (W - w) / 2;
    const h = Math.min(0.95, (H - y0 - 1.0) / cs.length);
    const ordem = [...cs.keys()].reverse(); // base primeiro
    ordem.forEach((k) => {
      const cam = typeof cs[k] === "string" ? { nome: cs[k] } : cs[k];
      const c = cor(cam.cor || (s.cores && s.cores[k]) || CAMADAS[k % 4]);
      const ativa = s.ativa == null || s.ativa === k;
      const y = y0 + 0.15 + k * h;
      m.forma(S.roundRect, { x, y, w, h: h - 0.14, rectRadius: 0.1, fill: { color: c, transparency: ativa ? 12 : 78 },
        line: { color: c, width: ativa ? 2 : 1 }, glow: s.ativa === k ? { size: 12, opacity: 0.45, color: c } : undefined },
      { passo: s.passoAPasso ? "+" : 0, efeito: "subir" });
      m.texto(`${cam.num ?? cs.length - k}`, { x: x + 0.2, y, w: 0.7, h: h - 0.14, fontFace: MONO, fontSize: 20, bold: true,
        color: ativa ? COR.fundo : COR.texto, valign: "middle", margin: 0 }, { passo: "=", efeito: "fade" });
      m.texto([{ text: cam.nome, options: { fontFace: TIT, fontSize: 22 } },
        ...(cam.sub ? [{ text: "   " + cam.sub, options: { fontFace: MONO, fontSize: 14 } }] : [])],
      { x: x + 0.9, y, w: w - 1.1, h: h - 0.14, color: ativa ? COR.fundo : COR.texto, valign: "middle", margin: 0 }, { passo: "=", efeito: "fade" });
    });
    if (lado) {
      const sobe = s.seta === "sobe";
      const yTop = y0 + 0.15, yBot = y0 + 0.15 + cs.length * h - 0.14;
      m.forma(sobe ? S.upArrow : S.downArrow, { x: x + w + 0.5, y: yTop, w: 0.9, h: yBot - yTop,
        fill: { color: COR.verde, transparency: 20 }, line: { type: "none" } }, { passo: "+", efeito: sobe ? "wipeCima" : "wipeBaixo", dur: 900 });
      if (s.seta_texto) m.texto(runs(s.seta_texto, {}, COR.verde), { x: x + w + 1.6, y: yTop, w: W - (x + w + 1.6) - 0.5, h: yBot - yTop,
        fontFace: CORPO, fontSize: 20, color: COR.texto, valign: "middle", margin: 0 }, { passo: "=", efeito: "fade", atraso: 500 });
    }
  },

  // Terminal: linhas "digitadas" em sequência; realce ok/erro na linha.
  terminal(m, s) {
    const y0 = titulo(m, s.titulo);
    const linhas = s.linhas || [];
    const lh = Math.min(0.48, (H - y0 - 1.6) / linhas.length);
    let y = janela(m, { x: 0.9, y: y0 + 0.05, w: W - 1.8, h: linhas.length * lh + 0.85, rotulo: s.janela || "PowerShell", fundo: "0A0F0C" }, { passo: 0, efeito: "fade" });
    linhas.forEach((l, k) => {
      const li = typeof l === "string" ? { texto: l } : l;
      const cmd = /^(PS |\$ |> |C:\\)/.test(li.texto);
      const c = li.realce ? cor(li.realce) : li.cor ? cor(li.cor) : cmd ? COR.verde : COR.texto;
      const passo = li.clique || (li.realce && s.clique_no_realce !== false) ? "+" : "=";
      if (li.realce) m.forma(S.rect, { x: 1.0, y, w: W - 2.0, h: lh, fill: { color: c, transparency: 82 }, line: { type: "none" } },
        { passo, efeito: "wipe", dur: 400 });
      m.texto(li.texto, { x: 1.15, y, w: W - 2.3, h: lh, fontFace: MONO, fontSize: 16, bold: cmd || !!li.realce, color: c,
        valign: "middle", margin: 0 }, { passo: li.realce ? "=" : passo, efeito: "wipe", dur: cmd ? 600 : 250 });
      y += lh;
    });
  },

  // Documento/página oficial: parágrafos; o realçado ganha marca-texto.
  documento(m, s) {
    const y0 = titulo(m, s.titulo);
    const ps = s.paragrafos || [];
    const hDoc = H - y0 - 1.15;
    let y = janela(m, { x: 1.4, y: y0 + 0.05, w: W - 2.8, h: hDoc, rotulo: s.url || "", fundo: "F4F1EA" }, { passo: 0, efeito: "fade" });
    if (s.cabecalho) { m.texto(s.cabecalho, { x: 1.8, y: y + 0.05, w: W - 3.6, h: 0.6, fontFace: TIT, fontSize: 22, color: "1A1F1C", margin: 0 }, { passo: 0, efeito: "fade" }); y += 0.7; }
    const resto = y0 + 0.05 + hDoc - y - 0.15;
    const pesos = ps.map((p) => Math.max(1, Math.ceil(semMarca(typeof p === "string" ? p : p.texto).length / 95)));
    const un = resto / pesos.reduce((a, b) => a + b, 0);
    ps.forEach((p, k) => {
      const par = typeof p === "string" ? { texto: p } : p;
      const ph = pesos[k] * un;
      if (par.realce) {
        const c = cor(par.realce === true ? "amarelo" : par.realce);
        m.forma(S.rect, { x: 1.7, y: y + 0.02, w: W - 3.4, h: ph - 0.04, fill: { color: c, transparency: 55 }, line: { type: "none" } },
          { passo: "+", efeito: "wipe", dur: 700 });
        m.forma(S.rect, { x: 1.6, y: y + 0.02, w: 0.07, h: ph - 0.04, fill: { color: c === COR.amarelo ? "C99A00" : c }, line: { type: "none" } }, { passo: "=", efeito: "fade" });
      }
      m.texto(runs(par.texto, {}, "1A1F1C"), { x: 1.8, y, w: W - 3.6, h: ph, fontFace: CORPO, fontSize: 16, color: "2B302D",
        valign: "middle", margin: 0 }, { passo: 0, efeito: "fade" });
      y += ph;
    });
    if (s.fonte) m.texto(`Fonte: ${s.fonte}`, { x: 1.4, y: H - 0.95, w: W - 2.8, h: 0.35, fontFace: MONO, fontSize: 12, color: COR.apagado, margin: 0 },
      { passo: 0, efeito: "fade" });
  },

  // Fluxo entre caixas com setas rotuladas; "pacote" dourado percorre tudo.
  fluxo(m, s) {
    const y0 = titulo(m, s.titulo);
    const cx = s.caixas || [];
    const n = cx.length;
    const gap = 0.75;
    const bw = Math.min(3.0, (W - 1.6 - gap * (n - 1)) / n);
    const bh = 1.6;
    const x0 = (W - (bw * n + gap * (n - 1))) / 2;
    const yb = y0 + (H - y0 - 1.0 - bh) / 2 - 0.2;
    const centros = [];
    cx.forEach((b, k) => {
      const c = cor(b.cor || ["azul", "laranja", "roxo", "verde", "amarelo"][k % 5]);
      const x = x0 + k * (bw + gap);
      centros.push([x + bw / 2, yb + bh / 2]);
      // caixa 0 já está na tela; as outras entram no clique da seta que chega nelas
      const a = { passo: k === 0 ? 0 : "=", efeito: "zoom", intervalo: 300 };
      m.forma(S.roundRect, { x, y: yb, w: bw, h: bh, rectRadius: 0.14, fill: { color: COR.painel }, line: { color: c, width: 2.25 },
        glow: { size: 8, opacity: 0.3, color: c } }, a);
      m.texto(runs(b.titulo, {}, c), { x: x + 0.1, y: yb + 0.15, w: bw - 0.2, h: 0.8, fontFace: TIT, fontSize: bw > 2.5 ? 22 : 18, color: c,
        align: "center", valign: "middle", margin: 0 }, { passo: "=", efeito: "zoom" });
      if (b.sub) m.texto(runs(b.sub), { x: x + 0.1, y: yb + 0.9, w: bw - 0.2, h: 0.6, fontFace: MONO, fontSize: 12, color: COR.texto,
        align: "center", valign: "top", margin: 0 }, { passo: "=", efeito: "fade" });
      if (k < n - 1) {
        // seta para a próxima caixa entra junto da próxima
        const setaA = { passo: "+", efeito: "wipe", dur: 400 };
        m.forma(S.rightArrow, { x: x + bw + 0.08, y: yb + bh / 2 - 0.18, w: gap - 0.16, h: 0.36, fill: { color: COR.texto, transparency: 15 },
          line: { type: "none" } }, setaA);
        const rot = (s.setas || [])[k];
        if (rot) m.texto(rot, { x: x + bw - 0.6, y: yb - 0.62, w: gap + 1.2, h: 0.45, fontFace: MONO, fontSize: 12, color: COR.amarelo,
          align: "center", valign: "bottom", margin: 0 }, { passo: "=", efeito: "fade" });
      }
    });
    if (s.pacote) pacote(m, centros, s.pacote);
    if (s.nota) m.texto(runs(s.nota, {}, COR.verde), { x: 1, y: yb + bh + 0.55, w: W - 2, h: 0.9, fontFace: CORPO, fontSize: 20, color: COR.texto,
      align: "center", valign: "top", margin: 0 }, { passo: "+", efeito: "subir" });
  },

  // Grafo de commits estilo git: bolinhas por ramo, linhas, merges, HEAD.
  grafo(m, s) {
    const y0 = titulo(m, s.titulo);
    const ramos = s.ramos || [{ nome: "main", cor: "verde" }];
    const commits = s.commits || [];
    const ly = (H - y0 - 1.2) / Math.max(ramos.length, 1);
    const yr = Object.fromEntries(ramos.map((r, k) => [r.nome, y0 + 0.5 + ly * k + ly / 2 - 0.35]));
    const cr = Object.fromEntries(ramos.map((r) => [r.nome, cor(r.cor)]));
    ramos.forEach((r) => m.texto(r.nome, { x: 0.55, y: yr[r.nome] - 0.22, w: 1.5, h: 0.44, shape: S.roundRect, rectRadius: 0.2,
      fontFace: MONO, fontSize: 13, bold: true, color: cr[r.nome], fill: { color: cr[r.nome], transparency: 85 },
      line: { color: cr[r.nome], width: 1.25 }, align: "center", valign: "middle", margin: 0 }, { passo: 0, efeito: "fade" }));
    const dx = (W - 3.0) / Math.max(commits.length, 1);
    const pos = {};
    const r = 0.2;
    commits.forEach((c, k) => {
      const x = 2.6 + (c.x ?? k) * dx;
      const y = yr[c.ramo];
      pos[c.id] = [x, y];
      const a = { passo: "+", efeito: "zoom" };
      const pais = [].concat(c.pai ?? (k > 0 ? commits[k - 1].id : [])).filter(Boolean);
      let primeiro = true;
      for (const p of pais) {
        const [px, py] = pos[p];
        // linha do pai até o commit (com cotovelo se trocar de ramo)
        const linhaCor = cr[c.ramo];
        if (py === y) m.forma(S.line, { x: px + r, y, w: x - px - 2 * r, h: 0, line: { color: linhaCor, width: 3 } }, primeiro ? { ...a, efeito: "wipe" } : { passo: "=", efeito: "wipe" });
        else m.forma(S.line, { x: px + r * 0.7, y: Math.min(py, y) + (py < y ? r * 0.7 : r * 0.7), w: x - px - r * 1.4, h: Math.abs(y - py) - r * 1.4,
          flipV: py > y, line: { color: linhaCor, width: 3 } }, primeiro ? { ...a, efeito: "wipe" } : { passo: "=", efeito: "wipe" });
        primeiro = false;
      }
      m.forma(S.ellipse, { x: x - r, y: y - r, w: 2 * r, h: 2 * r, fill: { color: COR.fundo }, line: { color: cr[c.ramo], width: 3.5 },
        glow: { size: 6, opacity: 0.4, color: cr[c.ramo] } }, primeiro ? a : { passo: "=", efeito: "zoom" });
      m.texto(c.id, { x: x - 0.6, y: y + r + 0.04, w: 1.2, h: 0.3, fontFace: MONO, fontSize: 11, color: COR.apagado, align: "center", margin: 0 }, { passo: "=", efeito: "fade" });
      if (c.msg) m.texto(c.msg, { x: x - 0.9, y: y - r - 0.42, w: 1.8, h: 0.36, fontFace: CORPO, fontSize: 12, color: COR.texto, align: "center",
        valign: "bottom", margin: 0 }, { passo: "=", efeito: "fade" });
    });
    if (s.head) {
      const [x, y] = pos[s.head];
      m.texto("HEAD", { x: x - 0.45, y: y - 1.15, w: 0.9, h: 0.36, shape: S.roundRect, rectRadius: 0.15, fontFace: MONO, fontSize: 12, bold: true,
        color: COR.fundo, fill: { color: COR.amarelo }, line: { type: "none" }, align: "center", valign: "middle", margin: 0 }, { passo: "+", efeito: "cair" });
    }
  },

  // Diagrama de rede: nós com ícone, cabos, pacote que viaja e falha (X).
  rede(m, s) {
    const y0 = titulo(m, s.titulo);
    const nos = s.nos || [];
    const area = { x: 0.9, y: y0 + 0.2, w: W - 1.8, h: H - y0 - 1.2 };
    const GL = { pc: "🖥", servidor: "🗄", switch: "🔀", roteador: "📡", nuvem: "☁", celular: "📱", firewall: "🧱",
      impressora: "🖨", camera: "📷", internet: "🌐", notebook: "💻" };
    const p = {};
    nos.forEach((n) => { p[n.id] = [area.x + (n.x / 100) * area.w, area.y + (n.y / 100) * area.h]; });
    (s.ligacoes || []).forEach(([a, b]) => {
      const [x1, y1] = p[a], [x2, y2] = p[b];
      m.forma(S.line, { x: Math.min(x1, x2), y: Math.min(y1, y2), w: Math.max(Math.abs(x2 - x1), 0.001), h: Math.max(Math.abs(y2 - y1), 0.001),
        flipV: (x2 - x1) * (y2 - y1) < 0, line: { color: COR.azul, width: 2.5, transparency: 25 } }, { passo: 0, efeito: "fade" });
    });
    const sz = 1.05;
    nos.forEach((n) => {
      const [x, y] = p[n.id];
      const c = cor(n.cor || "azul");
      m.forma(S.ellipse, { x: x - sz * 0.75, y: y + sz * 0.3, w: sz * 1.5, h: sz * 0.42, fill: { color: c, transparency: 85 },
        line: { color: c, width: 2 }, glow: { size: 10, opacity: 0.5, color: c } }, { passo: 0, efeito: "fade" });
      m.texto(GL[n.tipo] || "●", { x: x - sz / 2, y: y - sz / 2, w: sz, h: sz, shape: S.roundRect, rectRadius: 0.18, fontFace: "Segoe UI Emoji",
        fontSize: 30, fill: { color: COR.painel }, line: { color: c, width: 2 }, align: "center", valign: "middle", margin: 0 }, { passo: 0, efeito: "zoom" });
      m.texto(n.rotulo || n.id, { x: x - 1.2, y: y + sz * 0.62 + 0.12, w: 2.4, h: 0.36, fontFace: MONO, fontSize: 12, bold: true, color: COR.texto,
        align: "center", margin: 0 }, { passo: "=", efeito: "fade" });
    });
    for (const ev of s.eventos || []) {
      if (ev.pacote) pacote(m, ev.pacote.map((id) => p[id]), { cor: ev.cor, perde: ev.perde });
      if (ev.falha) {
        const [x, y] = p[ev.falha];
        m.texto("✗", { x: x - 0.55, y: y - 0.75, w: 1.1, h: 1.1, fontFace: TIT, fontSize: 64, color: COR.vermelho, align: "center", valign: "middle",
          margin: 0, glow: { size: 12, opacity: 0.6, color: COR.vermelho } }, { passo: "+", efeito: "zoom" });
      }
      if (ev.cartao) pilula(m, { x: ev.cartao.x ?? 0.9, y: H - 1.3, texto: ev.cartao.texto, tipo: ev.cartao.tipo || "info", tam: 15 },
        { passo: ev.falha || ev.pacote ? "=" : "+", efeito: "subir", atraso: ev.pacote ? 400 * ev.pacote.length : 0 });
    }
  },

  // Imagem ou vídeo (ex.: cena 3D renderizada no EffectCraft) com legenda.
  midia(m, s) {
    const y0 = titulo(m, s.titulo);
    const h = H - y0 - (s.legenda ? 1.5 : 0.8);
    const w = Math.min(W - 1.8, h * (s.proporcao || 16 / 9));
    const x = (W - w) / 2;
    m.forma(S.roundRect, { x: x - 0.06, y: y0 + 0.04, w: w + 0.12, h: h + 0.12, rectRadius: 0.1, fill: { color: COR.painel },
      line: { color: COR.verde, width: 1.5 }, glow: { size: 10, opacity: 0.3, color: COR.verde } }, { passo: 0, efeito: "fade" });
    m.imagem({ data: s.imagem, x, y: y0 + 0.1, w, h }, { passo: 0, efeito: "zoom" });
    if (s.legenda) m.texto(runs(s.legenda, {}, COR.verde), { x: 0.9, y: y0 + h + 0.3, w: W - 1.8, h: 0.6, fontFace: CORPO, fontSize: 20,
      color: COR.texto, align: "center", margin: 0 }, { passo: "+", efeito: "subir" });
  },
};
MODELOS.capa = MODELOS.capitulo;
MODELOS.lista = MODELOS.roteiro;

// Bolinha dourada que percorre os pontos (polegadas) num clique.
function pacote(m, pts, op = {}) {
  if (!pts || pts.length < 2) return;
  const c = cor(op.cor || "amarelo");
  const r = 0.17;
  const [x0, y0] = pts[0];
  const caminho = pts.map(([x, y]) => [(x - x0) / W, (y - y0) / H]);
  if (op.perde) caminho.push([caminho.at(-1)[0], caminho.at(-1)[1] + 0.12]);
  const n = m.forma(S.ellipse, { x: x0 - r, y: y0 - r, w: 2 * r, h: 2 * r, fill: { color: c }, line: { color: "FFFFFF", width: 1 },
    glow: { size: 10, opacity: 0.8, color: c } }, { passo: "+", efeito: "fade", dur: 200 });
  m.anims.push({ nome: n, passo: m.anims.at(-1).passo, efeito: "caminho", atraso: m.anims.at(-1).atraso + 200,
    dur: 700 * (pts.length - 1), caminho });
  if (op.perde !== undefined && op.perde) m.anims.push({ nome: n, passo: m.anims.at(-1).passo, efeito: "sair", atraso: m.anims.at(-1).atraso + 700 * (pts.length - 1) });
}

// ---------- monta os slides
let herdado = { secao: "", marca: "", camada: null };
const registro = [];
const total = spec.slides.length;
for (const [i, s] of spec.slides.entries()) {
  for (const k of ["secao", "marca", "camada"]) if (k in s) herdado[k] = s[k];
  const modelo = MODELOS[s.tipo];
  if (!modelo) throw new Error(`slide ${i + 1}: tipo desconhecido "${s.tipo}" (use: ${Object.keys(MODELOS).join(", ")})`);
  const slide = pptx.addSlide();
  const m = new Montador(slide, { cliques: (s.cliques ?? spec.cliques ?? true) !== false });
  moldura(m, s, i, total, herdado);
  modelo(m, s);
  m.linearizar();
  registro.push({ anims: m.anims, transicao: s.transicao || (["capitulo", "capa"].includes(s.tipo) ? "empurrar" : spec.transicao || "esmaecer") });
}

const buf = await pptx.write({ outputType: "arraybuffer" });

// ---------- pós-processo: injeta <p:transition> e <p:timing> no XML de cada slide
const zip = await JSZip.loadAsync(buf);
let idCtn;
const ctn = (extra = "", filhos = "") => `<p:cTn id="${++idCtn}"${extra}>${filhos}</p:cTn>`;
const alvo = (spid) => `<p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>`;
const set = (spid, vis) => `<p:set><p:cBhvr>${ctn(' dur="1" fill="hold"', '<p:stCondLst><p:cond delay="0"/></p:stCondLst>')}${alvo(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${vis}"/></p:to></p:set>`;
const anim = (spid, attr, de, ate, dur) => `<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base">${ctn(` dur="${dur}" fill="hold"`)}${alvo(spid)}<p:attrNameLst><p:attrName>${attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst><p:tav tm="0"><p:val><p:strVal val="${de}"/></p:val></p:tav><p:tav tm="100000"><p:val><p:strVal val="${ate}"/></p:val></p:tav></p:tavLst></p:anim>`;
const filtro = (spid, f, dur, sentido = "in") => `<p:animEffect transition="${sentido}" filter="${f}"><p:cBhvr>${ctn(` dur="${dur}"`)}${alvo(spid)}</p:cBhvr></p:animEffect>`;

// efeito -> [presetClass, presetID, presetSubtype, corpo(spid, dur)]
const EFEITOS = {
  fade: ["entr", 10, 0, (s, d = 500) => set(s, "visible") + filtro(s, "fade", d)],
  subir: ["entr", 42, 0, (s, d = 600) => set(s, "visible") + filtro(s, "fade", d) + anim(s, "ppt_y", "#ppt_y+.1", "#ppt_y", d)],
  direita: ["entr", 42, 0, (s, d = 500) => set(s, "visible") + filtro(s, "fade", d) + anim(s, "ppt_x", "#ppt_x-.05", "#ppt_x", d)],
  cair: ["entr", 42, 0, (s, d = 500) => set(s, "visible") + filtro(s, "fade", d) + anim(s, "ppt_y", "#ppt_y-.08", "#ppt_y", d)],
  zoom: ["entr", 53, 16, (s, d = 450) => set(s, "visible") + anim(s, "ppt_w", "0", "#ppt_w", d) + anim(s, "ppt_h", "0", "#ppt_h", d) + filtro(s, "fade", d)],
  wipe: ["entr", 22, 8, (s, d = 500) => set(s, "visible") + filtro(s, "wipe(left)", d)],
  wipeCima: ["entr", 22, 4, (s, d = 500) => set(s, "visible") + filtro(s, "wipe(up)", d)],
  wipeBaixo: ["entr", 22, 1, (s, d = 500) => set(s, "visible") + filtro(s, "wipe(down)", d)],
  pulsar: ["emph", 6, 0, (s, d = 350) => `<p:animScale><p:cBhvr>${ctn(` dur="${d}" autoRev="1" fill="hold"`)}${alvo(s)}</p:cBhvr><p:by x="112000" y="112000"/></p:animScale>`],
  sair: ["exit", 10, 0, (s, d = 300) => filtro(s, "fade", d, "out") + `<p:set><p:cBhvr>${ctn(` dur="1" fill="hold"`, `<p:stCondLst><p:cond delay="${d - 1}"/></p:stCondLst>`)}${alvo(s)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="hidden"/></p:to></p:set>`],
};

function efeitoXml(a, spid, nodeType) {
  if (a.efeito === "caminho") {
    const d = a.caminho.map(([x, y], k) => `${k ? "L" : "M"} ${x.toFixed(4)} ${y.toFixed(4)}`).join(" ") + " E";
    return `<p:par>${ctn(` presetID="0" presetClass="path" presetSubtype="0" accel="30000" decel="30000" fill="hold" nodeType="${nodeType}"`,
      `<p:stCondLst><p:cond delay="${Math.round(a.atraso)}"/></p:stCondLst><p:childTnLst><p:animMotion origin="layout" path="${d}" pathEditMode="relative"><p:cBhvr>${ctn(` dur="${a.dur}" fill="hold"`)}${alvo(spid)}<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion></p:childTnLst>`)}</p:par>`;
  }
  const [cls, pid, sub, corpo] = EFEITOS[a.efeito] || EFEITOS.fade;
  return `<p:par>${ctn(` presetID="${pid}" presetClass="${cls}" presetSubtype="${sub}" fill="hold" grpId="0" nodeType="${nodeType}"`,
    `<p:stCondLst><p:cond delay="${Math.round(a.atraso)}"/></p:stCondLst><p:childTnLst>${corpo(spid, a.dur)}</p:childTnLst>`)}</p:par>`;
}

function timingXml(anims, ids, comTexto) {
  idCtn = 2;
  const passos = [...new Set(anims.map((a) => a.passo))].sort((a, b) => a - b);
  const grupos = passos.map((p) => {
    const lista = anims.filter((a) => a.passo === p && ids[a.nome]).sort((a, b) => a.atraso - b.atraso);
    if (!lista.length) return "";
    const efeitos = lista.map((a, k) => efeitoXml(a, ids[a.nome], k === 0 ? (p === 0 ? "afterEffect" : "clickEffect") : "withEffect")).join("");
    const inicio = p === 0
      ? '<p:cond delay="indefinite"/><p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond>'
      : '<p:cond delay="indefinite"/>';
    return `<p:par>${ctn(' fill="hold"', `<p:stCondLst>${inicio}</p:stCondLst><p:childTnLst><p:par>${ctn(' fill="hold"', `<p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>${efeitos}</p:childTnLst>`)}</p:par></p:childTnLst>`)}</p:par>`;
  }).join("");
  const animados = [...new Set(anims.filter((a) => ids[a.nome] && comTexto.has(a.nome)).map((a) => ids[a.nome]))];
  const bld = animados.length ? `<p:bldLst>${animados.map((id) => `<p:bldP spid="${id}" grpId="0" animBg="1"/>`).join("")}</p:bldLst>` : "";
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>${grupos}</p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst>${bld}</p:timing>`;
}

const TRANS = {
  esmaecer: '<p:transition spd="med"><p:fade/></p:transition>',
  empurrar: '<p:transition spd="slow"><p:push dir="u"/></p:transition>',
  cobrir: '<p:transition spd="med"><p:cover dir="l"/></p:transition>',
  nenhuma: "",
};

for (const [i, r] of registro.entries()) {
  const nome = `ppt/slides/slide${i + 1}.xml`;
  let xml = await zip.file(nome).async("string");
  const ids = {};
  const comTexto = new Set();
  // <p:sp> com nome vivoN -> id; marca os que têm texto (para o bldLst)
  for (const mm of xml.matchAll(/<p:(sp|pic|graphicFrame)>([\s\S]*?)<\/p:\1>/g)) {
    const c = mm[2].match(/<p:cNvPr id="(\d+)" name="(vivo\d+)"/);
    if (!c) continue;
    ids[c[2]] = c[1];
    if (mm[1] === "sp" && /<a:t>/.test(mm[2])) comTexto.add(c[2]);
  }
  let n = 0;
  const timing = r.anims.length ? timingXml(r.anims, ids, comTexto).replace(/<p:cTn id="\d+"/g, () => `<p:cTn id="${++n}"`) : "";
  const extra = (TRANS[r.transicao] ?? TRANS.esmaecer) + timing;
  xml = xml.replace(/<p:timing>[\s\S]*?<\/p:timing>/, "").replace("</p:clrMapOvr>", "</p:clrMapOvr>" + extra);
  if (!xml.includes("</p:clrMapOvr>")) throw new Error("slide sem clrMapOvr: " + nome);
  zip.file(nome, xml);
}
return zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation", compression: "DEFLATE" }); } };