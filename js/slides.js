/* Editor de Slides — portado do app "Gerador de Slides".

   Recebe o texto dos slides (o mesmo formato que o app original espera),
   mostra a preview slide a slide e exporta em PPTX e PDF.

   Formato de entrada:
     Título do slide
     ---
     Próximo título
     - bullet
     - bullet
     ---
     Título
     Parágrafo com **negrito**

     | col | col |
     | --- | --- |
     | a   | b   |

   Regras: separador de slide numa linha só (`---`, `===` ou `[slide]`); a
   primeira linha do bloco é o título; blocos separados por linha em branco
   viram lista, tabela, bloco de código ou parágrafos. Um bloco só com título
   vira slide de capa (centralizado).

   O que ficou de fora do app original: biblioteca de imagens, imagem de fundo
   e abrir/salvar .txt — no Professor+ o texto vem da aula e fica no histórico. */
window.Deck = (function () {
  'use strict';

  const BASE_W = 900;
  const BASE_H = 506;
  const BAR_COLORS = ['E02020', 'EA5B1F', 'F4A300', 'F7BD12', 'F5D400', 'C6D92E', '9DC23A', '3FA63F'];

  let slides = [];
  let current = 0;
  let onChange = null;      // avisa o app quando o texto é editado aqui dentro
  let titulo = 'Slides';
  let els = null;           // preenchido no primeiro open()
  let imageLibrary = {};    // { id: {dataUrl, w, h} } das imagens usadas neste material
  let base = null;          // base (template) do slide, vinda do Storage

  /* Zonas do slide, em % — as mesmas coordenadas usadas na exportação PPTX.
     São elas que o montador de base desenha por cima, para o professor ver
     onde o título e o conteúdo vão cair antes de escolher fundo e formas. */
  const ZONAS = {
    titulo: { x: 4.5, y: 6, w: 90.75, h: 13.33 },
    conteudo: { x: 4.5, y: 20.67, w: 90.75, h: 74.53 },
    barra: { x: 0, y: 97.86, w: 100, h: 2.14 },
  };

  /* ===================== Parser ===================== */

  function escapeHtml(t) {
    return t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function inlineFormat(text) {
    return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  }

  /* Caracteres aceitos como "régua" separadora. O ChatGPT renderiza --- (e ***
     e ___) como linha horizontal, então ao copiar da interface o separador some.
     Por isso aceitamos várias formas. */
  const RULE_CHARS = '-*_=—–─═▬';

  /* Marcadores de lista: além de "- ", aparecem "* ", "+ " e bullets unicode.
     "* " não conflita com **negrito**, que nunca tem espaço após o asterisco. */
  const BULLET_RE = /^[-*+•‣◦⁃–—]\s+/;

  /* ---------- Blocos de código ----------
     Retirados do texto ANTES de qualquer outra análise: assim --- , | e * que
     estejam dentro do código não viram separador, tabela ou lista. */
  // ```python  ou  ```python main.py {2,4-5}  (linguagem e, opcionais, nome do
  // arquivo e linhas em destaque). ```saida é o que aparece na tela ao rodar.
  const FENCE_RE = /^(?:`{3,}|~{3,})\s*(?:[A-Za-z0-9_+#.-]*(?:\s+[\w.\/-]+)?(?:\s*\{[\d,\s-]+\})?)?$/;
  const FENCE_INFO_RE = /^(?:`{3,}|~{3,})\s*([A-Za-z0-9_+#.-]*)(?:\s+([\w.\/-]+))?(?:\s*\{([\d,\s-]+)\})?$/;
  const CODE_TOKEN_RE = /^\u0000CODE(\d+)\u0000$/;

  /* "2,4-5" → [2, 4, 5] */
  function lerLinhas(t) {
    const out = [];
    String(t || '').split(',').forEach(p => {
      const m = p.trim().match(/^(\d+)(?:\s*-\s*(\d+))?$/);
      if (m) for (let i = +m[1]; i <= Math.min(+(m[2] || m[1]), +m[1] + 40); i++) out.push(i);
    });
    return out;
  }

  /* Numera as linhas de programa (para o professor dizer "olhem a linha 3");
     comando de terminal e saída não levam número. */
  function numeraCodigo(code, lang) {
    return code.split('\n').length >= 3 && !/^(|saida|text|txt|bash|sh|shell|powershell|ps1|cmd|bat|console|cisco)$/.test(lang || '');
  }

  function rotuloCodigo(lang, arquivo) {
    return arquivo || (lang === 'saida' ? 'Resultado na tela' : lang) || '';
  }

  function extractCodeBlocks(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    const codes = [];
    const out = [];
    let i = 0;
    while (i < lines.length) {
      if (FENCE_RE.test(lines[i].trim())) {
        let j = i + 1;
        while (j < lines.length && !FENCE_RE.test(lines[j].trim())) j++;
        if (j < lines.length) {                    // só trata como código se fechar
          const body = lines.slice(i + 1, j).join('\n').replace(/^\s*\n+|\n+\s*$/g, '');
          if (body.trim()) {
            out.push('', '\u0000CODE' + codes.length + '\u0000', '');
            const info = lines[i].trim().match(FENCE_INFO_RE) || [];
            codes.push({ text: body, lang: (info[1] || '').toLowerCase(), arquivo: info[2] || '', destaques: lerLinhas(info[3]) });
          }
          i = j + 1;
          continue;
        }
      }
      out.push(lines[i]);
      i++;
    }
    return { text: out.join('\n'), codes };
  }

  /* Cores do código (fundo escuro, como num editor). */
  const COR_CODIGO = { fundo: '1E293B', texto: 'E2E8F0', k: 'C4B5FD', s: '86EFAC', c: '94A3B8', n: 'FDBA74', f: '7DD3FC' };

  const PALAVRAS = new Set(('def class return if elif else for while in not and or is import from as try except finally raise with '
    + 'lambda pass break continue yield global del assert async await function var let const new this typeof instanceof '
    + 'switch case default do throw catch extends implements interface public private protected static void int float double '
    + 'char long boolean bool string String true false null undefined None True False self super print fn mut use impl struct '
    + 'enum match pub func package select where join group order by insert into values update delete create table '
    + 'echo fi then done').split(' '));

  const PALAVRAS_LANG = {
    cisco: new Set(('enable configure terminal interface range vlan name hostname switchport mode access trunk ip address '
      + 'default-gateway router network shutdown no exit end show running-config write memory copy ping dhcp pool line password login').split(' ')),
  };
  PALAVRAS_LANG.powershell = PALAVRAS_LANG.ps1 = new Set('if else elseif foreach for while function param return try catch switch'.split(' '));

  /* Quebra o código em linhas de pedaços {t, k}: k = tipo (k palavra, s texto,
     c comentário, n número, f chamada de função) ou '' para o resto. */
  function tokensCodigo(code, lang) {
    const semCor = /^(html|xml|text|txt|plain|json|saida)$/.test(lang);
    const hash = /^(py|python|sh|bash|shell|powershell|ps1|ruby|rb|yaml|yml|r|perl)$/.test(lang);
    const barra = /^(js|javascript|ts|typescript|java|c|cpp|c\+\+|cs|csharp|go|rust|rs|php|kotlin|swift|css|scss|dart)$/.test(lang);
    const sql = lang === 'sql';
    const palavras = PALAVRAS_LANG[lang] || PALAVRAS;
    const com = hash ? '#[^\\n]*' : lang === 'cisco' ? '![^\\n]*' : sql ? '--[^\\n]*' : barra ? '\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/'
      : '#[^\\n]*|\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?\\*\\/';
    const re = new RegExp('(' + com + ')|("(?:\\\\.|[^"\\\\\\n])*"|\'(?:\\\\.|[^\'\\\\\\n])*\'|`(?:\\\\.|[^`\\\\])*`)'
      + '|\\b(\\d+(?:\\.\\d+)?)\\b|([A-Za-z_]\\w*)', 'g');
    const pecas = [];
    let ult = 0, m;
    const resto = ate => { if (ate > ult) pecas.push({ t: code.slice(ult, ate), k: '' }); };
    while (!semCor && (m = re.exec(code))) {
      resto(m.index);
      let k = '';
      if (m[1] !== undefined) k = 'c';
      else if (m[2] !== undefined) k = 's';
      else if (m[3] !== undefined) k = 'n';
      else if (palavras.has(m[4]) || (sql && PALAVRAS.has(m[4].toLowerCase()))) k = 'k';
      else if (code[m.index + m[0].length] === '(') k = 'f';
      pecas.push({ t: m[0], k });
      ult = m.index + m[0].length;
    }
    resto(code.length);
    // Divide nas quebras de linha (comentário e texto de várias linhas inclusos).
    const linhas = [[]];
    pecas.forEach(p => p.t.split('\n').forEach((parte, i) => {
      if (i > 0) linhas.push([]);
      if (parte) linhas[linhas.length - 1].push({ t: parte, k: p.k });
    }));
    return linhas;
  }

  function codeHtml(code, lang, arquivo, destaques) {
    const num = numeraCodigo(code, lang);
    const corpo = tokensCodigo(code, lang || '').map((l, i) => {
      const linha = l.map(p => p.k ? `<span class="tk-${p.k}">${escapeHtml(p.t)}</span>` : escapeHtml(p.t)).join('') || ' ';
      return `<span class="ln${(destaques || []).includes(i + 1) ? ' ln-hl' : ''}"${num ? ` data-n="${i + 1}"` : ''}>${linha}</span>`;
    }).join('');
    const rotulo = rotuloCodigo(lang, arquivo);
    return `<div class="slide-code-wrap${lang === 'saida' ? ' saida' : ''}"><div class="slide-code-bar"><i></i><i></i><i></i>`
      + `${rotulo ? `<span>${escapeHtml(rotulo)}</span>` : ''}</div>`
      + `<pre class="slide-code"><code>${corpo}</code></pre></div>`;
  }

  /* ---------- Imagens ----------
     No texto a imagem é `![id]` (entra no fluxo, entre os parágrafos) ou
     `![id x=35 y=40 w=30 k=ab12]` (solta, arrastável). O `k` é uma marca única
     por inserção: é por ele que o arrasto sabe qual tag reescrever quando a
     mesma imagem aparece duas vezes no mesmo slide. */
  function parseImgTagInner(inner) {
    const m = inner.match(/^([\w-]+)(?:\s+x=(-?[\d.]+)\s+y=(-?[\d.]+)\s+w=(-?[\d.]+)\s+k=([A-Za-z0-9]+))?$/);
    if (!m) return null;
    const [, id, x, y, w, k] = m;
    if (x !== undefined) {
      return { id, positioned: true, x: parseFloat(x), y: parseFloat(y), w: parseFloat(w), k };
    }
    return { id, positioned: false };
  }

  function imgTagHtml(id) {
    const img = imageLibrary[id];
    if (!img) {
      return `<p style="color:#b23b3b;font-style:italic;">[imagem "${escapeHtml(id)}" não encontrada]</p>`;
    }
    return `<img src="${img.dataUrl}" alt="${escapeHtml(id)}" class="slide-img">`;
  }

  /* Ids de imagem citados num texto — usado para carregar do IndexedDB só o
     que este material usa. */
  function idsNoTexto(txt) {
    const ids = [];
    (txt || '').replace(/!\[([\w-]+)(?:\s[^\]]*)?\]/g, (_, id) => { ids.push(id); return ''; });
    for (const m of (txt || '').matchAll(new RegExp(FOTO_RE.source, 'gim'))) if (m[3]) ids.push(m[3]);
    return ids;
  }

  /* ---------- Tabelas ----------
     Ao copiar uma tabela renderizada do chat, cada célula cai numa linha própria
     separada por "|" soltos. repairTables() remonta esse formato (e também aceita
     a tabela markdown normal) na forma canônica "| a | b |" por linha. */
  const DELIM_CELL_RE = /^:?-{1,}:?$/;

  function isPipeLine(l) { return l.trim().startsWith('|'); }

  function cellsFromFlat(flat) {
    const inner = flat.trim().replace(/^\|/, '').replace(/\|$/, '');
    const tokens = inner.split('|').map(t => t.trim());
    // largura da tabela = maior sequência de células delimitadoras (--- | --- | ---)
    let n = 0, run = 0;
    tokens.forEach(t => {
      if (DELIM_CELL_RE.test(t)) { run++; if (run > n) n = run; }
      else run = 0;
    });
    if (n < 1) return null;
    const rows = [];
    for (let i = 0; i < tokens.length;) {
      const row = tokens.slice(i, i + n);
      if (row.length < n) break;
      rows.push(row);
      i += n;
      if (tokens[i] === '') i++;          // token vazio = fronteira entre linhas
    }
    const clean = rows.filter(r => !r.every(c => DELIM_CELL_RE.test(c)));
    return clean.length ? clean : null;
  }

  function cellsFromLines(lines) {
    const rows = lines.map(l =>
      l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim())
    );
    const clean = rows.filter(r => !r.every(c => DELIM_CELL_RE.test(c)));
    return clean.length ? clean : null;
  }

  function repairTables(text) {
    const lines = text.split('\n');
    const out = [];
    let i = 0;
    const nextNonBlank = k => { while (k < lines.length && !lines[k].trim()) k++; return k; };
    const isProperRow = l => { const t = l.trim(); return t.startsWith('|') && t.endsWith('|') && t.length > 2; };

    while (i < lines.length) {
      if (!isPipeLine(lines[i])) { out.push(lines[i]); i++; continue; }

      let end = i;
      while (end < lines.length && lines[end].trim() && isPipeLine(lines[end])) end++;
      const tight = lines.slice(i, end).map(l => l.trim());
      // tabela markdown bem formada não atravessa linha em branco: assim duas
      // tabelas seguidas continuam sendo duas
      const clean = tight.every(isProperRow);

      let region, consumedEnd;
      if (clean) {
        region = tight;
        consumedEnd = end;
      } else {
        region = [];
        let j = i;
        consumedEnd = i;
        while (j < lines.length) {
          if (!lines[j].trim()) { j++; continue; }
          if (isPipeLine(lines[j])) { region.push(lines[j].trim()); j++; consumedEnd = j; continue; }
          const k = nextNonBlank(j + 1);
          if (k < lines.length && isPipeLine(lines[k])) { region.push(lines[j].trim()); j++; consumedEnd = j; continue; }
          break;
        }
      }

      let rows = clean ? cellsFromLines(region) : cellsFromFlat(region.join(' '));
      if (!rows && region.length && region.every(isProperRow)) rows = cellsFromLines(region);

      if (rows && rows.length) {
        // isola a tabela com linhas em branco: vira um "chunk" próprio
        if (out.length && out[out.length - 1].trim()) out.push('');
        rows.forEach(r => out.push('| ' + r.join(' | ') + ' |'));
        out.push('');
        i = consumedEnd;
      } else {
        out.push(lines[i]); i++;
      }
    }
    return out.join('\n');
  }

  function tableHtml(head, rows) {
    const th = head.map(c => `<th>${inlineFormat(c)}</th>`).join('');
    const tb = rows.map(r => `<tr>${r.map(c => `<td>${inlineFormat(c)}</td>`).join('')}</tr>`).join('');
    return `<table class="slide-table"><thead><tr>${th}</tr></thead><tbody>${tb}</tbody></table>`;
  }

  /* ---------- Separação em slides ---------- */
  function isSlideSeparator(line) {
    const t = line.trim();
    if (!t) return false;
    if (/^(?:<!--\s*slide\s*-->|[[{]\s*slide\s*[\]}])$/i.test(t)) return true;
    const compact = t.replace(/[ \t]/g, '');   // aceita "- - -" além de "---"
    if (compact.length < 3) return false;
    const c = compact[0];
    if (RULE_CHARS.indexOf(c) === -1) return false;
    return compact.split('').every(ch => ch === c);
  }

  /* Se o separador sumiu mas o texto tem vários títulos markdown (## Slide),
     usa os títulos como quebra. */
  function splitByHeadings(text) {
    const lines = text.split('\n');
    const isHeading = l => /^#{1,6}\s+\S/.test(l);
    if (lines.filter(isHeading).length < 2) return null;
    const out = [];
    let cur = [];
    lines.forEach(line => {
      if (isHeading(line)) { if (cur.length) out.push(cur.join('\n')); cur = [line]; }
      else cur.push(line);
    });
    if (cur.length) out.push(cur.join('\n'));
    return out.map(b => b.trim()).filter(Boolean);
  }

  /* ---------- Separação automática (último recurso) ----------
     Sem separador nenhum, deduz onde cada slide começa pelo formato: título =
     linha curta, sem pontuação final, logo depois de uma frase terminada em
     ponto (ou logo antes de uma lista). */
  const SENTENCE_END_RE = /[.!?]["')\]]?$/;

  function findTitleLines(lines) {
    const meaningful = [];
    lines.forEach((l, i) => { if (l.trim()) meaningful.push(i); });
    const isBulletLine = l => BULLET_RE.test((l || '').trim());
    const titleLike = raw => {
      const t = raw.trim();
      if (!t || t.length > 70) return false;
      if (isBulletLine(t) || isPipeLine(t)) return false;
      if (SENTENCE_END_RE.test(t)) return false;
      const c = t.indexOf(':');
      if (c > 0) {
        const tail = t.slice(c + 1).trim();
        const letras = (tail.match(/[A-Za-zÀ-ÿ]/g) || []).length;
        if (tail && letras / tail.length < 0.5) return false;
      }
      return true;
    };

    const titles = new Set();
    let prevWasTitle = false;
    meaningful.forEach((li, k) => {
      const l = lines[li];
      let yes = false;
      if (titleLike(l)) {
        const prev = k > 0 ? lines[meaningful[k - 1]].trim() : null;
        const next = k < meaningful.length - 1 ? lines[meaningful[k + 1]].trim() : null;
        if (k === 0) yes = true;                                 // primeira linha
        else if (next && isBulletLine(next)) yes = true;          // título antes de uma lista
        else if (!prevWasTitle && (SENTENCE_END_RE.test(prev) || isBulletLine(prev))) yes = true;
      }
      if (yes) titles.add(li);
      prevWasTitle = yes;
    });
    return titles;
  }

  function autoSplitBlocks(text) {
    const lines = text.replace(/\r\n?/g, '\n').split('\n');
    if (lines.filter(l => l.trim()).length < 12) return null;   // texto curto: não arrisca
    const titles = findTitleLines(lines);
    if (titles.size < 3) return null;
    const out = [];
    let cur = [];
    lines.forEach((l, i) => {
      if (titles.has(i) && cur.length) { out.push(cur.join('\n')); cur = []; }
      cur.push(l);
    });
    if (cur.length) out.push(cur.join('\n'));
    const blocks = out.map(b => b.trim()).filter(Boolean);
    return blocks.length > 1 ? blocks : null;
  }

  /* Mesma dedução, mas escrevendo --- no texto para o professor revisar. */
  function autoSplitToText(raw) {
    const lines = raw.replace(/\r\n?/g, '\n').split('\n');
    const titles = findTitleLines(lines);
    const out = [];
    lines.forEach((l, i) => {
      if (titles.has(i) && out.some(x => x.trim())) out.push('---');
      out.push(l);
    });
    return out.join('\n').replace(/\n{3,}/g, '\n\n');
  }

  function splitSlideBlocks(raw) {
    const lines = raw.replace(/\r\n?/g, '\n').split('\n');   // normaliza CRLF
    const out = [];
    let cur = [];
    lines.forEach(line => {
      if (isSlideSeparator(line)) { out.push(cur.join('\n')); cur = []; }
      else cur.push(line);
    });
    out.push(cur.join('\n'));
    const blocks = out.map(b => b.trim()).filter(Boolean);
    if (blocks.length > 1) return blocks;
    const only = blocks[0] || '';
    return splitByHeadings(only) || autoSplitBlocks(only) || blocks;
  }

  /* Marcador de continuação no fim do título: "(1/2)", "[2/3]", "(parte 1)",
     "(cont.)". Materiais antigos do histórico ainda trazem isso. */
  const CONTINUACAO_RE = /\s*[([]\s*(?:parte\s*\d+(?:\s*(?:\/|de)\s*\d+)?|\d+\s*(?:\/|de)\s*\d+|cont\.?|continua[çc][ãa]o)\s*[)\]]$/i;

  /* Limpa "## ", "1. ", "**" e o marcador de continuação do título. */
  function cleanTitle(line) {
    return (line || '').trim()
      .replace(/^#{1,6}\s+/, '')
      .replace(/^\d+[.)]\s+/, '')
      .replace(/^\*\*(.+?)\*\*$/, '$1')
      .replace(CONTINUACAO_RE, '')
      .trim();
  }

  /* Crase de código inline (`192.168.1.5`, ``ping``) vira negrito: no slide as
     crases só poluem. Roda depois de extractCodeBlocks, então os blocos ```
     ficam intactos. O \*{4,} desfaz o **`x`** que viraria ****x****. */
  function crasesParaNegrito(text) {
    return text.replace(/`+([^`\n]+?)`+/g, '**$1**').replace(/\*{4,}/g, '**');
  }

  /* Título sem as marcas de negrito — para onde não há formatação (PPTX, miniatura). */
  function semMarcas(t) {
    return (t || '').replace(/\*\*(.+?)\*\*/g, '$1');
  }

  /* "** termo **" vira "**termo**" e o ** sem par some — senão o asterisco
     aparece no slide, na miniatura e no PPTX (é comum em texto colado do
     ChatGPT e em célula de tabela). Mesma regra de Seguro.negrito, mas o
     resultado continua em **…**, que é o que o resto do parser lê.
     A régua "***" entre slides fica intacta. O marcador provisório é o caractere
     U+E000 (uso privado), não o U+0000 — esse já marca os blocos de código. */
  function negritoPareado(text) {
    return text.split('\n').map(linha => {
      if (/^\s*\*{3,}\s*$/.test(linha)) return linha;
      return linha
        .replace(/\*\*\s*([^*\n]*?[^*\s][^*\n]*?)\s*\*\*/g, '\uE000$1\uE000')
        .replace(/\*\*/g, '')
        .replace(/\uE000/g, '**');
    }).join('\n');
  }

  /* `[mascote: pensando]`, `[mascote: placa "Faça no lab!"]` ou
     `[mascote: nenhum]`, numa linha própria em qualquer ponto do slide. */
  const MASCOTE_RE = /^\[\s*mascote\s*:\s*([a-zà-ú]+)(?:\s+["“'](.+?)["”'])?\s*\]$/i;

  /* `[imagem: ethernet cable | Cabo de rede]` numa linha própria: foto na
     lateral do slide (js/fotos.js). Depois de encontrada, a tag ganha o id da
     foto guardada e o nº do resultado: `… | @img123#0]`. */
  const FOTO_RE = /^\s*\[\s*imagem\s*:\s*([^\]|]+?)\s*(?:\|\s*([^\]|@]*?)\s*)?(?:\|\s*@([\w-]+)#(\d+)\s*)?\]\s*$/i;
  /* Linhas próprias da capa e das aberturas de capítulo. */
  const CAPA_RE = /^\[\s*(cap[ií]tulo|subt[ií]tulo|etiquetas)\s*:\s*([^\]]+?)\s*\]$/i;
  const ETAPA_RE = /^\d+[.)]\s+/;
  const AVISO_RE = /^(?:\*\*)?(?:importante|aten[çc][ãa]o|dica|resumindo|lembre(?:-se)?|cuidado)\b/i;

  /* Lista numerada de 2 a 6 itens com título em negrito → etapas numeradas. */
  function lerEtapas(linhas) {
    if (linhas.length < 2 || linhas.length > 6 || !linhas.every(l => ETAPA_RE.test(l))) return null;
    const itens = linhas.map(l => semIcone(l.replace(ETAPA_RE, '')).match(/^\*\*(.+?)\*\*\s*[—–:-]?\s*(.*)$/));
    return itens.every(Boolean) ? itens.map(m => ({ titulo: m[1].replace(/:$/, ''), texto: m[2] })) : null;
  }

  /* [comparar] + 2 ou 3 colunas: uma linha **Título** e os itens dela. */
  function lerComparar(linhas) {
    if (!/^\[\s*comparar\s*\]$/i.test(linhas[0] || '')) return null;
    const cols = [];
    linhas.slice(1).forEach(l => {
      const cab = l.match(/^\*\*(.+?)\*\*:?$/);
      if (cab) cols.push({ titulo: cab[1], itens: [] });
      else if (cols.length) cols[cols.length - 1].itens.push(semIcone(l.replace(BULLET_RE, '')));
    });
    return cols.length >= 2 && cols.length <= 3 ? cols : null;
  }

  /* `[icone: rede]` numa linha própria: ícone ao lado do título (js/icones.js). */
  const ICONE_RE = /^\[\s*[ií]cone\s*:\s*([^\]]+?)\s*\]$/i;
  // Tag que sobrou no meio do texto (lista que não virou cards, título,
  // parágrafo): sai do texto em vez de aparecer escrita no slide.
  const ICONE_SOLTO_RE = /\[\s*[ií]cone\s*:[^\]]*\]\s*/gi;
  const semIcone = t => String(t).replace(ICONE_SOLTO_RE, '').trim();
  // Nome que a lista não tem: o card fica com um ícone genérico.
  const iconeOu = nome => (window.Icones && Icones.resolver(nome)) || 'estrela';

  function iconeHtml(s) {
    if (!s.icone || !window.Icones || !Icones.existe(s.icone)) return '';
    return `<span class="slide-icone">${Icones.svg(s.icone)}</span>`;
  }

  /* ---------- Cards ----------
     Lista de 2 a 6 itens em que TODOS começam com ícone vira cards lado a lado:
       - [icone: escudo] **Segurança** — Isola setores e limita ataques
     O título do card é o **negrito** do começo (ou o que vem antes de " — " ou
     ": "); o resto é a descrição. Item sem ícone: continua lista comum. */
  const CARD_RE = /^\[\s*[ií]cone\s*:\s*([^\]]+?)\s*\]\s*(.*)$/i;

  function lerCards(items) {
    if (items.length < 2 || items.length > 6 || !window.Icones) return null;
    const cards = [];
    for (const item of items) {
      const m = item.match(CARD_RE);
      if (!m) return null;
      const resto = m[2].trim();
      let titulo, texto;
      const neg = resto.match(/^\*\*(.+?)\*\*\s*[—–:-]?\s*(.*)$/);
      const sep = resto.match(/^(.+?)\s+[—–-]\s+(.*)$/) || resto.match(/^([^:]{1,40}):\s+(.*)$/);
      if (neg) [titulo, texto] = [neg[1], neg[2]];
      else if (sep) [titulo, texto] = [sep[1], sep[2]];
      else [titulo, texto] = [resto, ''];
      cards.push({ icone: iconeOu(m[1]), titulo: titulo.trim(), texto: texto.trim() });
    }
    return cards;
  }

  /* 2, 3 colunas; 4 vira 2x2; 5 e 6, 3 colunas. */
  function colunasCards(n, estreito) {
    if (estreito) return n < 3 ? 1 : 2;       // ao lado da foto sobra menos largura
    return n === 4 ? 2 : Math.min(n, 3);
  }

  function etapasHtml(items, estreito) {
    return `<div class="slide-etapas" style="--cols:${colunasCards(items.length, estreito)}">`
      + items.map((e, i) => `<div class="slide-etapa"><i>${String(i + 1).padStart(2, '0')}</i>`
        + `<b>${inlineFormat(e.titulo)}</b>${e.texto ? `<span>${inlineFormat(e.texto)}</span>` : ''}</div>`).join('') + '</div>';
  }

  function compararHtml(cols) {
    return `<div class="slide-comparar" style="--cols:${cols.length}">`
      + cols.map(c => `<div class="slide-coluna"><b>${inlineFormat(c.titulo)}</b><ul>`
        + c.itens.map(t => `<li>${inlineFormat(t)}</li>`).join('') + '</ul></div>').join('') + '</div>';
  }

  function cardsHtml(items, estreito) {
    return `<div class="slide-cards" style="--cols:${colunasCards(items.length, estreito)}">`
      + items.map(c => `<div class="slide-card">${Icones.svg(c.icone)}`
        + `<b>${inlineFormat(c.titulo)}</b>${c.texto ? `<span>${inlineFormat(c.texto)}</span>` : ''}</div>`).join('')
      + '</div>';
  }

  function parseSlides(raw) {
    const extraido = extractCodeBlocks(raw || '');
    const codes = extraido.codes;
    // Roda depois de extractCodeBlocks: um 2**3 dentro de ``` não é mexido.
    const semCodigo = negritoPareado(crasesParaNegrito(extraido.text));
    return splitSlideBlocks(semCodigo).map(block => {
      // A linha do mascote sai do texto em qualquer estilo: nos que não têm o
      // personagem ela só some, em vez de aparecer escrita no slide.
      let mascote = null;
      let icone = '';
      let foto = null;
      const capa = {};
      const lines = block.split('\n').filter(l => {
        const ic = l.trim().match(ICONE_RE);
        if (ic) { icone = (window.Icones && Icones.resolver(ic[1])) || ''; return false; }
        const ft = l.match(FOTO_RE);
        if (ft) { foto = { termo: ft[1], legenda: ft[2] || '', id: ft[3] || '', n: Number(ft[4] || 0) }; return false; }
        const cp = l.trim().match(CAPA_RE);
        if (cp) { capa[cp[1].toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')] = cp[2]; return false; }
        const m = l.trim().match(MASCOTE_RE);
        if (!m) return true;
        const pose = m[1].toLowerCase();
        mascote = pose === 'nenhum' ? { nenhum: true } : { pose, placa: (m[2] || '').trim() };
        return false;
      });
      // Ícone escrito na própria linha do título: vale como o ícone do slide.
      const tituloIc = (lines[0] || '').match(/\[\s*[ií]cone\s*:\s*([^\]]+?)\s*\]/i);
      if (tituloIc && !icone && window.Icones) icone = Icones.resolver(tituloIc[1]);
      const title = cleanTitle(semIcone(lines.shift() || ''));
      const notas = [];
      const conteudo = lines.filter(linha => {
        const nota = linha.match(/^\s*\[NOTAS DO PROFESSOR\]\s*(.*)$/i);
        if (!nota) return true;
        if (nota[1]) notas.push(nota[1]);
        return false;
      });
      const rest = repairTables(conteudo.join('\n').trim());

      const chunks = rest.split(/\n\s*\n/).filter(c => c.trim().length);
      const blocks = [];
      chunks.forEach(chunk => {
        const chunkLines = chunk.split('\n').map(l => l.trim()).filter(Boolean);

        const codeMatch = chunkLines.length === 1 && chunkLines[0].match(CODE_TOKEN_RE);
        if (codeMatch) {
          blocks.push({ type: 'code', ...codes[Number(codeMatch[1])] });
          return;
        }

        const tagImg = chunkLines.length === 1 && chunkLines[0].match(/^!\[(.+?)\]$/);
        const imgInfo = tagImg ? parseImgTagInner(tagImg[1].trim()) : null;
        if (imgInfo) {
          blocks.push({ type: 'img', ...imgInfo });
          return;
        }

        if (window.Icones && Icones.ehDiagrama(chunkLines)) {
          const dg = Icones.lerDiagrama(chunkLines);
          if (dg) { blocks.push({ type: 'diagrama', ...dg }); return; }
          // Diagrama inválido: some em vez de aparecer como texto cru.
          return;
        }

        const etapas = lerEtapas(chunkLines);
        if (etapas) { blocks.push({ type: 'etapas', items: etapas }); return; }

        const colunas = lerComparar(chunkLines);
        if (colunas) { blocks.push({ type: 'comparar', cols: colunas }); return; }

        if (chunkLines.every(l => /^>\s*/.test(l))) {
          blocks.push({ type: 'citacao', text: chunkLines.map(l => semIcone(l.replace(/^>\s*/, ''))).join(' ') });
          return;
        }

        const isTable = chunkLines.length > 1 && chunkLines.every(isPipeLine);
        if (isTable) {
          const rows = cellsFromLines(chunkLines);
          if (rows && rows.length) {
            blocks.push({ type: 'table', head: rows[0], rows: rows.slice(1) });
            return;
          }
        }

        if (chunkLines.every(l => BULLET_RE.test(l))) {
          const items = chunkLines.map(l => l.replace(BULLET_RE, ''));
          const cards = lerCards(items);
          blocks.push(cards ? { type: 'cards', items: cards } : { type: 'ul', items: items.map(semIcone) });
          return;
        }

        // Parágrafo logo depois de uma lista é a explicação dos tópicos: vai
        // para a caixa de destaque, junto com os parágrafos que o seguem.
        const anterior = blocks[blocks.length - 1];
        const callout = !!anterior && (anterior.type === 'ul' || (anterior.type === 'p' && anterior.callout));
        const aviso = AVISO_RE.test(chunkLines[0]);
        chunkLines.filter(l => !/^\[\s*comparar\s*\]$/i.test(l)).map(semIcone).filter(Boolean).forEach(l => {
          blocks.push({ type: 'p', text: l, callout: callout || aviso });
        });
      });

      const isTitleSlide = chunks.length === 0;
      // Subtítulo num slide com conteúdo é só o primeiro parágrafo dele.
      if (!isTitleSlide && capa.subtitulo) blocks.unshift({ type: 'p', text: capa.subtitulo });
      if (foto) blocks.forEach(b => { if (b.items) b.estreito = true; });
      return { foto, capa, title, notas: notas.join('\n'), bodyHtml: blocksHtml(blocks), blocks, isTitleSlide, mascote, icone };
    });
  }

  /* HTML do corpo. Os parágrafos seguidos da caixa de destaque saem numa
     <div> só, para a caixa não virar uma pilha de caixinhas. */
  let dgSeq = 0;   // id do marcador de seta: único por diagrama na página

  function blocksHtml(blocks) {
    let html = '';
    let caixa = '';
    const fechaCaixa = () => {
      if (caixa) html += `<div class="slide-callout">${caixa}</div>`;
      caixa = '';
    };
    blocks.forEach(b => {
      if (b.type === 'p' && b.callout) { caixa += `<p>${inlineFormat(b.text)}</p>`; return; }
      fechaCaixa();
      if (b.type === 'code') html += codeHtml(b.text, b.lang, b.arquivo, b.destaques);
      // A imagem posicionada não entra no fluxo: é desenhada solta por cima.
      else if (b.type === 'img') { if (!b.positioned) html += imgTagHtml(b.id); }
      else if (b.type === 'table') html += tableHtml(b.head, b.rows);
      else if (b.type === 'cards') html += cardsHtml(b.items, b.estreito);
      else if (b.type === 'etapas') html += etapasHtml(b.items, b.estreito);
      else if (b.type === 'comparar') html += compararHtml(b.cols);
      else if (b.type === 'citacao') html += `<blockquote class="slide-citacao">${inlineFormat(b.text)}</blockquote>`;
      else if (b.type === 'diagrama') {
        html += `<div class="slide-diagrama">${Icones.svgDiagrama(b, 'var(--slide-destaque,#3d4a5c)', 'var(--slide-titulo,#3d4a5c)', ++dgSeq)}</div>`;
      }
      else if (b.type === 'ul') html += '<ul>' + b.items.map(t => `<li>${inlineFormat(t)}</li>`).join('') + '</ul>';
      else html += `<p>${inlineFormat(b.text)}</p>`;
    });
    fechaCaixa();
    return html;
  }

  /* ===================== Base (template) do slide ===================== */

  const BASE_SVG_W = 1600;
  const BASE_SVG_H = 900;

  /* Hachura diagonal do fundo padrão, em três direções — é o desenho do app
     original, refeito em <pattern> para poder ser rasterizado junto do fundo. */
  function hachuraSvg(cor) {
    const p = (id, ang, passo) => `<pattern id="${id}" width="${passo}" height="${passo}"
        patternUnits="userSpaceOnUse" patternTransform="rotate(${ang})">
        <line x1="0" y1="0" x2="0" y2="${passo}" stroke="${cor}" stroke-width="1.4"/></pattern>`;
    return `<defs>${p('h1', 60, 46)}${p('h2', -60, 46)}${p('h3', 90, 40)}</defs>
      <rect width="100%" height="100%" fill="url(#h1)"/>
      <rect width="100%" height="100%" fill="url(#h2)"/>
      <rect width="100%" height="100%" fill="url(#h3)"/>`;
  }

  function formasSvg(b) {
    const W = BASE_SVG_W, H = BASE_SVG_H, d = b.destaque;
    switch (b.forma) {
      case 'grade':
        return hachuraSvg(d + '2b');                       // ~17% de opacidade
      case 'faixa':
        return `<rect x="0" y="0" width="${W * 0.055}" height="${H}" fill="${d}"/>`;
      case 'topo':
        return `<rect x="0" y="0" width="${W}" height="${H * 0.09}" fill="${d}"/>`;
      case 'canto':
        return `<path d="M${W * 0.78},0 L${W},0 L${W},${H * 0.30} Z" fill="${d}"/>`
          + `<circle cx="${W * 0.055}" cy="${H * 0.93}" r="${H * 0.045}" fill="${d}" opacity="0.35"/>`;
      case 'diagonal':
        return `<path d="M0,${H} L${W * 0.5},${H} L0,${H * 0.5} Z" fill="${d}" opacity="0.16"/>`
          + `<path d="M${W},0 L${W},${H * 0.42} L${W * 0.66},0 Z" fill="${d}" opacity="0.10"/>`;
      default:
        return '';                                          // 'limpo'
    }
  }

  /* Elementos desenhados pelo professor. Ficam guardados em % do slide: o mesmo
     número serve para a preview (qualquer tamanho de tela) e para este SVG de
     1600x900, então o que ele posiciona no painel é o que sai no PPTX. */
  const EL_PADRAO = { cor: '#4f46e5', opacidade: 100, texto: 'Texto', tamanho: 5, negrito: false, align: 'left' };

  /* Da caixa do texto até a linha de base da primeira linha, em múltiplos do
     corpo da fonte. É o que alinha o <text> do SVG com a <div> da preview. */
  const EL_QUEBRA = /\r?\n/;
  const EL_BASELINE = 0.95;
  const EL_ENTRELINHA = 1.2;

  function elementoSvg(f) {
    const x = f.x / 100 * BASE_SVG_W, y = f.y / 100 * BASE_SVG_H;
    const w = f.w / 100 * BASE_SVG_W, h = f.h / 100 * BASE_SVG_H;
    const op = (f.opacidade == null ? 100 : f.opacidade) / 100;
    const cor = f.cor || EL_PADRAO.cor;

    if (f.tipo === 'texto') {
      const fs = (f.tamanho || EL_PADRAO.tamanho) / 100 * BASE_SVG_H;
      const anchor = f.align === 'center' ? 'middle' : f.align === 'right' ? 'end' : 'start';
      const tx = f.align === 'center' ? x + w / 2 : f.align === 'right' ? x + w : x;
      // Linha vazia viraria tspan sem altura: o espaço segura o espaçamento.
      const tspans = String(f.texto || '').split(EL_QUEBRA)
        .map((l, i) => `<tspan x="${tx}" dy="${i === 0 ? 0 : fs * EL_ENTRELINHA}">${escapeHtml(l) || ' '}</tspan>`)
        .join('');
      return `<text x="${tx}" y="${y + fs * EL_BASELINE}" fill="${cor}" opacity="${op}"
        font-family="Arial, Helvetica, sans-serif" font-size="${fs}"
        font-weight="${f.negrito ? 700 : 400}" text-anchor="${anchor}">${tspans}</text>`;
    }
    if (f.tipo === 'ellipse') {
      return `<ellipse cx="${x + w / 2}" cy="${y + h / 2}" rx="${w / 2}" ry="${h / 2}"
        fill="${cor}" opacity="${op}"/>`;
    }
    if (f.tipo === 'triangle') {
      return `<polygon points="${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}"
        fill="${cor}" opacity="${op}"/>`;
    }
    return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${cor}" opacity="${op}"/>`;
  }

  function elementosSvg(b) {
    return (b.elementos || []).map(elementoSvg).join('');
  }

  /* Fundo: a imagem enviada OU a cor + a forma pronta. Os elementos vêm sempre
     por cima dos dois — é o que permite escrever sobre uma imagem de fundo. */
  function baseSvg(b, semElementos, capa, comAcento) {
    const img = b.origem === 'imagem' && (b.imgPng || b.png);
    let fundo;
    if (img) {
      fundo = `<image href="${img}" x="0" y="0" width="${BASE_SVG_W}" height="${BASE_SVG_H}"
          preserveAspectRatio="xMidYMid slice"/>`;
    } else if (b.tema && window.Temas && Temas.get(b.tema)) {
      fundo = Temas.desenho(b.tema, b, capa, comAcento);
    } else {
      fundo = `<rect width="100%" height="100%" fill="${b.fundo}"/>${formasSvg(b)}`;
    }
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${BASE_SVG_W}" height="${BASE_SVG_H}"
      viewBox="0 0 ${BASE_SVG_W} ${BASE_SVG_H}">${fundo}${semElementos ? '' : elementosSvg(b)}</svg>`;
  }

  /* Um estilo pronto tem dois fundos: o de conteúdo e o da capa (o slide que só
     tem título). Sem estilo pronto, a capa usa o mesmo fundo dos demais. */
  function temCapaPropria(b) {
    return !!(b.pngCapa && b.tema && b.origem !== 'imagem');
  }

  /* A base atual é um dos estilos de cartões (visual do Gamma)? */
  function usaCartoes(b) {
    return !!(b.origem !== 'imagem' && window.Temas && Temas.ehCartoes(b.tema));
  }

  /* Texto legível em cima de uma cor cheia. */
  function corSobre(c) {
    const n = parseInt(hex(c), 16);
    return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150 ? '#14162b' : '#ffffff';
  }

  /* Foto do slide já carregada, ou null. Nas capas ela só cabe no painel
     lateral dos estilos de cartões. */
  function fotoDoSlide(s) {
    if (!s.foto || !s.foto.id || !imageLibrary[s.foto.id]) return null;
    if (s.isTitleSlide && !usaCartoes(baseAtual())) return null;
    return imageLibrary[s.foto.id];
  }
  const FOTO_W = 34;       // largura da foto no slide de conteúdo, em %
  const PAINEL_PCT = 38;   // painel da capa nos estilos de cartões, em %

  function painelHtml(s) {
    const capa = s.isTitleSlide;
    const foto = fotoDoSlide(s);
    if (foto) {
      const lado = capa ? `left:0;width:${PAINEL_PCT}%` : `right:0;width:${FOTO_W}%`;
      return `<div class="slide-foto" style="${lado}"><img src="${foto.dataUrl}" alt="${escapeHtml(s.foto.legenda)}">`
        + `<div>${s.foto.legenda ? `<b>${escapeHtml(s.foto.legenda)}</b>` : ''}<small>${escapeHtml(foto.credito || '')}</small></div></div>`;
    }
    if (!capa || !usaCartoes(baseAtual()) || !window.Icones) return '';
    const cor = baseAtual().destaque;
    return `<div class="slide-painel" style="width:${PAINEL_PCT}%;color:${cor}">${Icones.svg(iconePainel(s))}</div>`;
  }

  function iconePainel(s) {
    return s.icone && Icones.existe(s.icone) ? s.icone : 'livro';
  }

  const listaEtiquetas = s => String(s.capa.etiquetas || '').split('|').map(t => t.trim()).filter(Boolean).slice(0, 4);

  /* Cor do texto no slide: na capa o fundo é o gradiente inteiro, então vale a
     cor de capa do tema. */
  function coresDoSlide(b, capa) {
    return (capa && temCapaPropria(b))
      ? { titulo: b.capaCor || '#ffffff', texto: b.capaCor || '#ffffff' }
      : { titulo: b.corTitulo, texto: b.corTexto };
  }

  function svgDataUrl(svg) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg.replace(/\s+/g, ' '));
  }

  /* O PPTX precisa de bitmap: SVG não é formato de imagem aceito pelo
     PowerPoint. Rasteriza uma vez, na hora de aplicar a base. */
  function svgParaPng(svg, jpeg, q) {
    return new Promise(resolve => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = BASE_SVG_W;
        c.height = BASE_SVG_H;
        const ctx = c.getContext('2d');
        // JPEG não tem transparência: sem este fundo a foto sai sobre preto.
        if (jpeg) { ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, BASE_SVG_W, BASE_SVG_H); }
        ctx.drawImage(img, 0, 0, BASE_SVG_W, BASE_SVG_H);
        resolve(jpeg ? c.toDataURL('image/jpeg', q || 0.88) : c.toDataURL('image/png'));
      };
      img.onerror = () => resolve('');
      img.src = svgDataUrl(svg);
    });
  }

  function baseAtual() {
    return base || (base = Storage.getBase());
  }

  /* Rasteriza a base e guarda. Estilo pronto e imagem de fundo saem em JPEG:
     são gradientes de ponta a ponta e em PNG passariam de 1 MB, estourando a
     cota do localStorage. A base montada à mão continua PNG. */
  /* Sobe quando o desenho dos temas muda: a base salva com o bitmap antigo é
     redesenhada na próxima abertura. 2 = barra de acento saiu do fundo. */
  const DESENHO_VERSAO = 2;

  async function rasterizarBase(b) {
    b.desenhoVersao = DESENHO_VERSAO;
    const chapado = b.origem === 'imagem' || !!b.tema;
    const composto = await svgParaPng(baseSvg(b), chapado, 0.94);
    if (composto) b.png = composto;
    b.pngCapa = (b.tema && b.origem !== 'imagem')
      ? (await svgParaPng(baseSvg(b, false, true), true, 0.94) || '')
      : '';
    return b;
  }

  function salvarBase(b) {
    try {
      Storage.setBase(b);
    } catch (err) {
      alert('Não foi possível salvar a base do slide: o armazenamento do navegador está cheio. '
        + 'Apague materiais antigos do histórico e tente de novo.');
      return false;
    }
    base = Storage.getBase();
    return true;
  }

  /* Base salva sem o bitmap (estilo padrão de fábrica, ou troca de versão):
     desenha uma vez, na primeira abertura. */
  async function garantirBasePng() {
    const b = Storage.getBase();
    if (b.origem === 'imagem' || !b.tema) return;
    if (b.png && b.pngCapa && b.desenhoVersao === DESENHO_VERSAO) return;
    await rasterizarBase(b);
    salvarBase(b);
  }

  /* ---------- API para o resto do app (painel de geração) ---------- */

  async function aplicarTema(id) {
    const patch = window.Temas ? Temas.patchBase(id) : null;
    if (!patch) return false;
    const b = { ...Storage.getBase(), ...patch, imgPng: '' };
    await rasterizarBase(b);
    if (!salvarBase(b)) return false;
    if (els && !els.overlay.hidden) renderStage();
    return true;
  }

  async function usarImagemBase(file) {
    const rec = await Imagens.adicionar(file);
    if (!rec) return false;
    // A imagem de fundo não entra na galeria: ela é a base, não um elemento.
    Imagens.remover(rec.id);
    const b = { ...Storage.getBase(), origem: 'imagem', imgPng: rec.dataUrl, png: rec.dataUrl };
    await rasterizarBase(b);
    if (!salvarBase(b)) return false;
    if (els && !els.overlay.hidden) renderStage();
    return true;
  }

  /* O que está aplicado agora — o painel de geração usa para marcar o cartão. */
  function baseInfo() {
    const b = Storage.getBase();
    return { tema: b.tema, origem: b.origem, forma: b.forma };
  }

  /* Estilo do fundo de um slide: a base do professor, ou nada (o CSS cai na
     hachura padrão quando não há imagem). */
  function bgStyle(capa) {
    const b = baseAtual();
    const png = (capa && temCapaPropria(b)) ? b.pngCapa : b.png;
    return png
      ? ` style="background-image:url('${png}');background-size:cover;background-position:center;"`
      : '';
  }

  /* ===================== Mascote (estilo Dev Sobrevivente) =====================
     Só aparece no estilo que tem `mascote: true` em js/temas.js. As poses são
     as do blog (BloggerPostCreator), reduzidas, em assets/mascote/. O número é
     largura/altura do PNG — o PPTX precisa dele para não achatar a figura. */
  const MASCOTE_POSES = {
    apontando: 0.645, explicando: 0.559, pensando: 0.406, ideia: 0.321,
    comemorando: 0.590, lupa: 0.592, placa: 0.572, digitando: 0.493,
    surpreso: 0.608, confiante: 0.457, acenando: 0.510, cafe: 0.415,
  };
  const MASCOTE_AUTO = ['explicando', 'pensando', 'ideia', 'lupa', 'digitando', 'confiante'];
  /* Área branca da placa em placa.png, em % da figura (igual ao blog). */
  const PLACA = { x: 5.4, y: 37.4, w: 88.8, h: 37.9 };
  /* Altura da figura e coluna que ela ocupa, em % do slide (iguais ao CSS). */
  const MASCOTE_H = 82;
  const MASCOTE_COLUNA = 31;
  /* Acima disso o texto não cabe na coluna estreita: o mascote automático sai. */
  const MASCOTE_MAX_CHARS = 380;

  function mascoteUrl(pose) {
    // Endereço absoluto: a janela de impressão é about:blank.
    return new URL('assets/mascote/' + pose + '.png', location.href).href;
  }

  /* Pose do slide i, ou null. Sem a linha [mascote: …], a capa aponta para o
     título e os slides só de texto curto ganham uma pose em rodízio; tabela,
     código e imagem precisam da largura toda e ficam sem. */
  function mascoteDoSlide(s, i) {
    const b = baseAtual();
    if (b.origem === 'imagem' || !window.Temas || !Temas.temMascote(b.tema)) return null;
    const m = s.mascote;
    if (m && m.nenhum) return null;
    if (m && m.placa) return { pose: 'placa', placa: m.placa };
    if (m && MASCOTE_POSES[m.pose]) return { pose: m.pose, placa: '' };
    if (fotoDoSlide(s)) return null;
    if (s.isTitleSlide) return { pose: 'apontando', placa: '' };
    if (s.blocks.some(x => x.type === 'table' || x.type === 'code' || x.type === 'img' || ['cards', 'diagrama', 'etapas', 'comparar'].includes(x.type))) return null;
    const chars = s.blocks.reduce((n, x) => n + (x.text || '').length
      + (x.items || []).reduce((k, t) => k + (t.length || 0), 0), 0);
    if (chars > MASCOTE_MAX_CHARS) return null;
    return { pose: MASCOTE_AUTO[i % MASCOTE_AUTO.length], placa: '' };
  }

  /* Texto da placa encolhe conforme o tamanho, para caber na área branca. */
  function placaFonte(txt) {
    return Math.min(1.6, 11 / Math.max(6, txt.length));
  }

  function mascoteHtml(m) {
    if (!m) return '';
    const placa = m.placa
      ? `<div class="mascote-placa" style="font-size:${placaFonte(m.placa).toFixed(2)}em">${escapeHtml(m.placa)}</div>`
      : '';
    return `<div class="slide-mascote"><img src="${mascoteUrl(m.pose)}" alt="">${placa}</div>`;
  }

  /* ===================== Preview ===================== */

  function barHtml() {
    if (!baseAtual().barra) return '';
    return '<div class="bar">'
      + BAR_COLORS.map(c => `<div style="background:#${c}"></div>`).join('')
      + '</div>';
  }

  /* Imagens soltas: ficam fora do fluxo do texto, nas coordenadas guardadas. */
  function posicionadasHtml(s) {
    return s.blocks.filter(b => b.type === 'img' && b.positioned).map(b => {
      const img = imageLibrary[b.id];
      if (!img) return '';
      return `<img src="${img.dataUrl}" alt="${escapeHtml(b.id)}"
        style="position:absolute;left:${b.x}%;top:${b.y}%;width:${b.w}%;height:auto;z-index:5;border-radius:4px;">`;
    }).join('');
  }

  /* Na preview as imagens soltas são elementos interativos, montados à parte
     (arrastar/redimensionar); no PDF elas entram já aqui, estáticas. */
  /* Barra de acento sob o título: só nos estilos prontos, que a tinham no
     fundo. null = sem barra (base montada à mão, imagem de fundo, capa). */
  function acentoDoSlide(b, capa) {
    if (capa || !b.tema || b.origem === 'imagem' || !window.Temas) return null;
    return Temas.acentoInfo(b.tema, b);
  }

  /* Largura útil do slide (.slide-content tem 7% de padding de cada lado). */
  const CONTEUDO_W_PCT = 86;

  /* "3 / 14" no rodapé; a capa não leva número. */
  function numeroHtml(opts, capa, comMascote) {
    if (capa || !opts || !opts.total) return '';
    const b = baseAtual();
    const fundo = b.origem === 'imagem' ? '#ffffff' : (b.fundo || '#ffffff');
    // Com a faixa colorida do rodapé, o número sobe para não ficar em cima dela.
    const bottom = (b.barra ? 'bottom:6.5%;' : '') + (comMascote ? 'left:3%;right:auto;' : '');
    return `<div class="slide-num" style="background:${fundo};color:${b.corTexto};${bottom}">`
      + `${opts.num}<span> / ${opts.total}</span></div>`;
  }

  /* Na preview as imagens soltas são elementos interativos, montados à parte
     (arrastar/redimensionar); no PDF elas entram já aqui, estáticas.
     opts: { comPosicionadas, num, total }. */
  let temaApresentacao = '';
  function slideHtml(s, opts) {
    if (temaApresentacao === 'vivo') return `<div class="slide-bg" style="background:#0D1210"></div>
      <div class="slide-content slide-vivo" style="--slide-titulo:#7CFF4F;--slide-texto:#F2EAD8;--slide-destaque:#7CFF4F">
        <h1 class="slide-title">${inlineFormat(s.title)}</h1><div class="slide-body">${s.bodyHtml}</div>
      </div>${opts?.comPosicionadas ? posicionadasHtml(s) : ''}`;
    const b = baseAtual();
    const soltas = (opts && opts.comPosicionadas) ? posicionadasHtml(s) : '';
    const capa = !!s.isTitleSlide;
    const png = (capa && temCapaPropria(b)) ? b.pngCapa : b.png;
    // As cores vão inline no slide: a capa pode ter cor própria, e assim a
    // janela de impressão herda a mesma regra sem depender do :root.
    const c = coresDoSlide(b, capa);
    const ac = acentoDoSlide(b, capa);
    const m = mascoteDoSlide(s, opts && opts.num ? opts.num - 1 : slides.indexOf(s));
    const cartoes = usaCartoes(b);
    const classes = (m ? ' com-mascote' : '') + (cartoes ? ' cartoes' : '') + (!capa && fotoDoSlide(s) ? ' com-foto' : '');
    const vars = ` style="--slide-sobre:${corSobre(b.destaque || c.titulo)};--slide-titulo:${c.titulo};--slide-texto:${c.texto};--slide-destaque:${b.destaque || c.titulo};`
      + (ac ? `--acento-w:${(ac.largura / CONTEUDO_W_PCT * 100).toFixed(2)}%;--acento-1:${ac.d1};--acento-2:${ac.d2};` : '')
      + '"';
    return `<div class="slide-bg"${png ? ' data-base="1"' : ''}${bgStyle(capa)}></div>
      <div class="slide-content${classes}"${vars}>
        ${capa && s.capa.capitulo ? `<div class="slide-chips"><span class="cheio">${escapeHtml(s.capa.capitulo)}</span></div>` : ''}
        <h1 class="slide-title${ac ? ' com-acento' : ''}">${capa || cartoes ? '' : iconeHtml(s)}${inlineFormat(s.title)}</h1>
        ${capa && s.capa.subtitulo ? `<p class="slide-sub">${inlineFormat(s.capa.subtitulo)}</p>` : ''}
        ${capa && listaEtiquetas(s).length ? `<div class="slide-chips">${listaEtiquetas(s).map(t => `<span>${escapeHtml(t)}</span>`).join('')}</div>` : ''}
        <div class="slide-body">${s.bodyHtml}</div>
      </div>
      ${painelHtml(s)}
      ${mascoteHtml(m)}
      ${soltas}
      ${numeroHtml(opts, capa, !!m || !!fotoDoSlide(s))}
      ${barHtml()}`;
  }

  /* CSS dos blocos visuais e do estilo de cartões. Um texto só, usado na
     preview (injetado em bind) e na janela de impressão, para as duas baterem. */
  const BLOCOS_CSS = `
  .slide-body .slide-citacao{margin:.2em 0 .9em 0;padding:.5em 1.1em;border-left:3px solid var(--slide-destaque,#3d4a5c);font-size:1.18em;line-height:1.45;color:var(--slide-titulo,#3d4a5c);}
  .slide-etapas{display:grid;grid-template-columns:repeat(var(--cols,3),1fr);gap:1.1em 1.2em;margin:.4em 0 .9em 0;}
  .slide-etapa{line-height:1.35;}
  .slide-etapa i{display:block;font-style:normal;font-size:.88em;font-weight:600;color:var(--slide-destaque,#3d4a5c);border-bottom:2px solid var(--slide-destaque,#3d4a5c);padding-bottom:.3em;margin-bottom:.55em;}
  .slide-etapa b,.slide-coluna>b{display:block;font-family:Poppins,"Segoe UI",Arial,sans-serif;font-size:1.1em;font-weight:700;color:var(--slide-titulo,#3d4a5c);margin-bottom:.25em;}
  .slide-etapa span{display:block;font-size:.94em;}
  .slide-comparar{display:grid;grid-template-columns:repeat(var(--cols,2),1fr);gap:.9em;margin:.4em 0 .9em 0;}
  .slide-coluna{border:1.5px solid rgba(127,127,127,.35);border-color:color-mix(in srgb,var(--slide-destaque,#3d4a5c) 35%,transparent);border-radius:.5em;padding:.85em 1em;line-height:1.4;}
  .slide-body .slide-coluna ul{margin:0;}
  .slide-coluna:first-child{background:var(--slide-destaque,#3d4a5c);border-color:var(--slide-destaque,#3d4a5c);color:var(--slide-sobre,#fff);}
  .slide-body .slide-coluna:first-child>b,.slide-body .slide-coluna:first-child strong{color:inherit;}
  .slide-body .slide-coluna:first-child li::before{background:currentColor;}
  .slide-sub{margin:0;font-size:1.25em;line-height:1.45;color:var(--slide-texto,#3d4a5c);}
  .slide-chips{display:flex;flex-wrap:wrap;gap:.5em;}
  .title-slide .slide-content:not(.cartoes) .slide-chips{justify-content:center;}
  .slide-chips span{font-size:.85em;font-weight:600;padding:.25em .8em;border-radius:.35em;border:1.5px solid currentColor;color:var(--slide-titulo,#3d4a5c);}
  .cartoes .slide-chips span{color:var(--slide-destaque);}
  .cartoes .slide-chips .cheio{background:var(--slide-destaque);border-color:var(--slide-destaque);color:var(--slide-sobre,#fff);}
  .slide-painel{position:absolute;left:0;top:0;bottom:0;z-index:1;display:flex;align-items:center;justify-content:center;}
  .slide-painel svg{width:48%;height:auto;stroke-width:1.1;}
  .slide-foto{position:absolute;top:0;bottom:0;z-index:1;overflow:hidden;background:#dfe3ec;}
  .slide-foto img{width:100%;height:100%;object-fit:cover;display:block;}
  .slide-foto div{position:absolute;left:0;right:0;bottom:0;padding:.35em .7em;background:rgba(15,18,35,.72);color:#fff;line-height:1.3;}
  .slide-foto b{display:block;font-size:.85em;font-weight:600;}
  .slide-foto small{display:block;font-size:.55em;opacity:.8;}
  .slide-content.com-foto{padding-right:39%;}
  .slide-body .slide-code .ln{display:block;position:relative;white-space:pre-wrap;overflow-wrap:anywhere;padding:0 .4em;border-radius:3px;}
  .slide-body .slide-code .ln[data-n]{padding-left:2.4em;}
  .slide-body .slide-code .ln[data-n]::before{content:attr(data-n);position:absolute;left:0;width:1.6em;text-align:right;color:#64748b;}
  .slide-body .slide-code .ln-hl{background:rgba(250,204,21,.2);box-shadow:inset 3px 0 0 #facc15;}
  .slide-body .slide-code-wrap.saida{background:#0b1220;}
  .cartoes.slide-content{padding-bottom:6.5%;}
  .cartoes .slide-title{font-family:Montserrat,"Segoe UI",Arial,sans-serif;font-weight:600;font-size:2.2em;letter-spacing:-.01em;}
  .cartoes .slide-body{font-size:1.18em;}
  .cartoes .slide-card,.cartoes .slide-coluna:not(:first-child){background:color-mix(in srgb,var(--slide-destaque) 3%,transparent);}
  .cartoes .slide-card{border-width:1.5px;border-radius:.35em;padding:.9em 1.05em;}
  .cartoes .slide-card b,.cartoes .slide-etapa b,.cartoes .slide-coluna>b{font-family:Montserrat,"Segoe UI",Arial,sans-serif;font-weight:600;}
  .cartoes .slide-card span strong,.cartoes .slide-body strong{color:var(--slide-titulo);}
  .slide-body .slide-coluna:first-child strong{color:inherit;}
  .cartoes .slide-body .slide-callout{border-left:0;border-radius:.35em;background:color-mix(in srgb,var(--slide-destaque) 11%,transparent);}
  .cartoes .slide-body li::before{border-radius:50%;width:.4em;height:.4em;top:.58em;}
  .cartoes .slide-body .slide-table{border:0;}
  .cartoes .slide-body .slide-table th,.cartoes .slide-body .slide-table td{border:0;border-bottom:1px solid rgba(127,127,127,.3);padding:.5em .7em;background:none;}
  .cartoes .slide-body .slide-table thead th{background:var(--slide-destaque);color:var(--slide-sobre,#fff);}
  .title-slide .slide-content.cartoes{align-items:flex-start;text-align:left;padding-left:44%;padding-right:6%;gap:18px;}
  .title-slide .cartoes .slide-title{font-size:2.6em;}
  .cartoes .slide-body:empty{display:none;}`;

  /* Texto que não cabe encolhe até caber, em vez de sair do slide ou passar por
     cima do rodapé. Também roda, como texto, na janela de impressão. */
  function ajustarAltura(raiz) {
    const c = raiz.querySelector('.slide-content');
    if (!c) return;
    const corpo = c.querySelector('.slide-body');
    const titulo = c.querySelector('.slide-title');
    const capa = raiz.classList.contains('title-slide');
    const alvo = capa ? titulo : corpo;
    if (!alvo) return;
    alvo.style.fontSize = '';
    // Em "em", não em px: ao imprimir, a página muda de largura e o texto acompanha.
    const base = parseFloat(getComputedStyle(alvo).fontSize) / parseFloat(getComputedStyle(alvo.parentElement).fontSize);
    const limite = c.classList.contains('cartoes') ? c.clientHeight * 0.93   // logo acima do número do slide
      : c.clientHeight - parseFloat(getComputedStyle(c).paddingBottom);
    // Nos cartões, slide com pouco texto também cresce: a turma lê de longe.
    let k = !capa && c.classList.contains('cartoes') && !corpo.querySelector('.slide-img') ? 1.3 : 1;
    const passa = () => capa ? c.scrollHeight > c.clientHeight + 1
      : corpo.offsetTop + corpo.offsetHeight > limite * (k > 1 ? 0.9 : 1) + 1;
    if (k > 1) alvo.style.fontSize = (base * k) + 'em';
    while (k > 0.5 && passa()) { k -= 0.05; alvo.style.fontSize = (base * k) + 'em'; }
  }

  let lastScale = -1;
  function scaleStage() {
    const outer = els.stageOuter;
    if (!outer || !els.stageFrame) return;
    /* clientWidth/Height incluem o padding: precisa descontar, senão o frame
       fica maior que a área útil, aparece scrollbar, o clientWidth encolhe e a
       preview fica tremendo. */
    const cs = getComputedStyle(outer);
    const padX = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
    const padY = parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom);
    const availW = outer.clientWidth - padX - 2;
    const availH = outer.clientHeight - padY - 2;
    if (availW <= 0 || availH <= 0) return;
    const scale = Math.max(0.05, Math.min(availW / BASE_W, availH / BASE_H));
    if (Math.abs(scale - lastScale) < 0.0005) return;
    lastScale = scale;
    els.stage.style.transform = `scale(${scale})`;
    /* floor: evita meio pixel de sobra que reintroduz a scrollbar */
    els.stageFrame.style.width = Math.floor(BASE_W * scale) + 'px';
    els.stageFrame.style.height = Math.floor(BASE_H * scale) + 'px';
  }

  let scaleRaf = 0;
  function requestScaleStage() {
    if (scaleRaf) return;
    scaleRaf = requestAnimationFrame(() => { scaleRaf = 0; scaleStage(); });
  }

  function renderThumbs() {
    els.thumbs.innerHTML = '';
    slides.forEach((s, i) => {
      const t = document.createElement('div');
      t.className = 'deck-thumb' + (i === current ? ' active' : '');
      t.innerHTML = `<span class="num">${i + 1}</span>${escapeHtml(semMarcas(s.title).slice(0, 40))}`;
      t.onclick = () => { current = i; renderStage(); };
      els.thumbs.appendChild(t);
    });
  }

  function renderStage() {
    if (!slides.length) {
      els.stage.className = 'deck-stage';
      els.stage.innerHTML = '<div class="slide-content"><p class="slide-body">Sem conteúdo para exibir.</p></div>';
      els.page.textContent = '0 / 0';
      els.thumbs.innerHTML = '';
      scaleStage();
      return;
    }
    if (current >= slides.length) current = slides.length - 1;
    if (current < 0) current = 0;
    const s = slides[current];

    els.stage.className = 'deck-stage' + (s.isTitleSlide ? ' title-slide' : '');
    aplicarCoresTexto(els.stage, s.isTitleSlide);
    els.stage.innerHTML = slideHtml(s, { num: current + 1, total: slides.length });
    els.page.textContent = `${current + 1} / ${slides.length}`;
    els.prev.disabled = current === 0;
    els.next.disabled = current === slides.length - 1;
    renderThumbs();
    renderPosicionadas(s);
    ajustarAltura(els.stage);
    els.fotoTrocar.hidden = els.fotoTirar.hidden = !s.foto;
    scaleStage();
  }

  /* As cores do texto vêm da base e entram como variáveis CSS. */
  function aplicarCoresTexto(el, capa) {
    const c = coresDoSlide(baseAtual(), capa);
    el.style.setProperty('--slide-titulo', c.titulo);
    el.style.setProperty('--slide-texto', c.texto);
  }

  /* ===================== Imagens soltas: arrastar e redimensionar ===================== */

  function renderPosicionadas(s) {
    s.blocks.filter(b => b.type === 'img' && b.positioned).forEach(b => {
      const img = imageLibrary[b.id];
      const wrap = document.createElement('div');
      wrap.className = 'floating-wrap';
      wrap.dataset.k = b.k;
      wrap.style.left = b.x + '%';
      wrap.style.top = b.y + '%';
      wrap.style.width = b.w + '%';

      const imgEl = document.createElement('img');
      imgEl.src = img ? img.dataUrl : '';
      imgEl.alt = b.id;
      imgEl.draggable = false;
      wrap.appendChild(imgEl);

      const handle = document.createElement('div');
      handle.className = 'resize-handle';
      wrap.appendChild(handle);

      arrastar(wrap, b);
      redimensionar(handle, wrap, b);
      els.stage.appendChild(wrap);
    });
  }

  function arrastar(el, block) {
    let startX, startY, startPctX, startPctY, dragging = false;

    el.addEventListener('pointerdown', e => {
      if (e.target.classList.contains('resize-handle')) return;
      e.preventDefault();
      dragging = true;
      el.setPointerCapture(e.pointerId);
      startX = e.clientX;
      startY = e.clientY;
      startPctX = block.x;
      startPctY = block.y;
      el.classList.add('dragging');
    });

    el.addEventListener('pointermove', e => {
      if (!dragging) return;
      const rect = els.stage.getBoundingClientRect();
      const dxPct = ((e.clientX - startX) / rect.width) * 100;
      const dyPct = ((e.clientY - startY) / rect.height) * 100;
      el._x = Math.max(0, Math.min(100 - block.w, startPctX + dxPct));
      el._y = Math.max(0, Math.min(95, startPctY + dyPct));
      el.style.left = el._x + '%';
      el.style.top = el._y + '%';
    });

    el.addEventListener('pointerup', () => {
      if (!dragging) return;
      dragging = false;
      el.classList.remove('dragging');
      if (el._x !== undefined) gravarPosicao(block.k, el._x, el._y, block.w);
    });
  }

  function redimensionar(handle, wrap, block) {
    let startX, startW, resizing = false;

    handle.addEventListener('pointerdown', e => {
      e.stopPropagation();
      e.preventDefault();
      resizing = true;
      handle.setPointerCapture(e.pointerId);
      startX = e.clientX;
      startW = block.w;
      wrap.classList.add('resizing');
    });

    handle.addEventListener('pointermove', e => {
      if (!resizing) return;
      const rect = els.stage.getBoundingClientRect();
      const dxPct = ((e.clientX - startX) / rect.width) * 100;
      wrap._w = Math.max(5, Math.min(100 - block.x, startW + dxPct));
      wrap.style.width = wrap._w + '%';
    });

    handle.addEventListener('pointerup', () => {
      if (!resizing) return;
      resizing = false;
      wrap.classList.remove('resizing');
      if (wrap._w !== undefined) gravarPosicao(block.k, block.x, block.y, wrap._w);
    });
  }

  /* A posição mora no texto, não num estado paralelo: assim o que o professor
     arrasta some junto com o material se ele apagar a linha, e o histórico
     guarda tudo num campo só. */
  function gravarPosicao(k, x, y, w) {
    const n = v => Math.round(v * 10) / 10;
    const re = new RegExp('(!\\[[\\w-]+\\s+x=)(-?[\\d.]+)(\\s+y=)(-?[\\d.]+)(\\s+w=)(-?[\\d.]+)(\\s+k=' + k + '\\])');
    els.src.value = els.src.value.replace(re, `$1${n(x)}$3${n(y)}$5${n(w)}$7`);
    update();
    if (onChange) onChange(els.src.value);
  }

  function update() {
    slides = parseSlides(els.src.value);
    renderStage();
    // Ícone fora da lista local vem do Iconify; quando chega, redesenha. Espera
    // a digitação parar para não buscar nome pela metade.
    if (!window.Icones) return;
    clearTimeout(timerIcones);
    timerIcones = setTimeout(() => {
      const texto = els.src.value;
      Icones.carregarRemotos(texto).then(n => {
        if (n && els.src.value === texto) { slides = parseSlides(texto); renderStage(); }
      });
    }, 700);
  }
  let timerIcones = 0;

  /* ===================== Exportar PDF (impressão) ===================== */

  /* Estilos do slide numa janela própria: o navegador imprime uma página por
     slide, em paisagem, sem a interface em volta. */
  const PRINT_CSS = `
  *{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;color-adjust:exact;}
  html,body{margin:0;padding:0;}
  body{font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#3d4a5c;background:#ddd;}
  .pageBox{width:100%;max-width:1280px;aspect-ratio:16/9;margin:0 auto;page-break-after:always;break-after:page;background:#fff;container-type:inline-size;}
  .pageBox:last-child{page-break-after:auto;break-after:auto;}
  .pslide{position:relative;width:100%;height:100%;overflow:hidden;background:#fff;display:flex;flex-direction:column;font-size:1.7778cqw;}
  .slide-bg{position:absolute;inset:0;}
  .slide-bg:not([data-base]){background-image:
    repeating-linear-gradient(60deg, rgba(200,205,215,.35) 0px, rgba(200,205,215,.35) 1.5px, transparent 1.5px, transparent 46px),
    repeating-linear-gradient(-60deg, rgba(200,205,215,.35) 0px, rgba(200,205,215,.35) 1.5px, transparent 1.5px, transparent 46px),
    repeating-linear-gradient(0deg, rgba(200,205,215,.3) 0px, rgba(200,205,215,.3) 1.5px, transparent 1.5px, transparent 40px);}
  .slide-img{display:block;max-width:100%;max-height:35%;object-fit:contain;margin:.4em auto;border-radius:6px;}
  .slide-content{position:relative;flex:1;padding:6% 7% 4% 7%;display:flex;flex-direction:column;gap:14px;z-index:1;min-height:0;}
  .slide-title{font-family:Poppins,"Segoe UI",Arial,sans-serif;font-size:2.4em;font-weight:800;color:var(--slide-titulo,#3d4a5c);margin:0 0 .1em 0;line-height:1.15;}
  .slide-icone{display:inline-block;width:.95em;height:.95em;margin-right:.35em;vertical-align:-.12em;color:var(--slide-destaque,currentColor);}
  .slide-icone svg{width:100%;height:100%;display:block;}
  .slide-cards{display:grid;grid-template-columns:repeat(var(--cols,3),1fr);gap:.8em;margin:.4em 0 .9em 0;}
  .slide-card{background:rgba(127,127,127,.06);background:color-mix(in srgb,var(--slide-destaque,#3d4a5c) 8%,transparent);border:1px solid rgba(127,127,127,.25);border-color:color-mix(in srgb,var(--slide-destaque,#3d4a5c) 32%,transparent);border-radius:.6em;padding:.8em .9em;line-height:1.3;}
  .slide-diagrama{margin:.4em 0 .9em 0;}
  .slide-diagrama svg{display:block;width:100%;height:auto;max-height:15em;margin:0 auto;}
  .slide-card svg{width:1.7em;height:1.7em;display:block;margin-bottom:.45em;color:var(--slide-destaque,currentColor);}
  .slide-card b{display:block;font-family:Poppins,"Segoe UI",Arial,sans-serif;font-size:1.1em;font-weight:800;color:var(--slide-titulo,#3d4a5c);margin-bottom:.2em;}
  .slide-card span{display:block;font-size:.92em;color:var(--slide-texto,#3d4a5c);}
  .slide-card span strong{color:var(--slide-destaque,var(--slide-texto,#3d4a5c));}
  .slide-body{font-size:1.05em;color:var(--slide-texto,#3d4a5c);line-height:1.55;}
  .slide-body p{margin:0 0 .7em 0;}
  .slide-body ul{margin:.2em 0 .9em 0;padding-left:0;list-style:none;}
  .slide-body li{position:relative;padding-left:1.3em;margin-bottom:.6em;}
  .slide-body li:last-child{margin-bottom:0;}
  .slide-body li::before{content:'';position:absolute;left:.1em;top:.53em;width:.48em;height:.48em;border-radius:2px;background:var(--slide-destaque,var(--slide-titulo,#3d4a5c));}
  .slide-body strong{color:var(--slide-destaque,var(--slide-texto,#3d4a5c));}
  .slide-title.com-acento::after{content:'';display:block;width:var(--acento-w,8%);height:.13em;margin-top:.26em;border-radius:.07em;background:linear-gradient(90deg,var(--acento-1),var(--acento-2));}
  .slide-body .slide-callout{background:rgba(0,0,0,.035);background:color-mix(in srgb,var(--slide-destaque,#3d4a5c) 9%,transparent);border-left:4px solid var(--slide-destaque,#3d4a5c);border-radius:0 8px 8px 0;padding:.6em 1em;margin:.3em 0 .7em 0;}
  .slide-body .slide-callout p:last-child{margin-bottom:0;}
  .slide-num{position:absolute;right:3%;bottom:2.4%;z-index:2;font-size:.78em;font-weight:700;line-height:1.4;padding:.15em .7em;border-radius:999px;box-shadow:0 0 0 1px rgba(0,0,0,.07);}
  .slide-num span{font-weight:400;opacity:.6;}
  .slide-body .slide-code-wrap{background:#1e293b;border-radius:8px;margin:.5em 0 .8em 0;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,.18);}
  .slide-body .slide-code-bar{display:flex;align-items:center;gap:.35em;background:#0f172a;padding:.35em .7em;}
  .slide-body .slide-code-bar i{width:.6em;height:.6em;border-radius:50%;background:#475569;display:block;}
  .slide-body .slide-code-bar i:nth-child(1){background:#f87171;}.slide-body .slide-code-bar i:nth-child(2){background:#fbbf24;}.slide-body .slide-code-bar i:nth-child(3){background:#4ade80;}
  .slide-body .slide-code-bar span{margin-left:.6em;font-family:Consolas,"Courier New",monospace;font-size:.78em;color:#94a3b8;}
  .slide-body .slide-code{background:transparent;border:0;margin:0;padding:.6em .9em;overflow-x:auto;}
  .slide-body .slide-code code{font-family:Consolas,"Courier New",monospace;font-size:.92em;line-height:1.5;white-space:pre;color:#e2e8f0;display:block;}
  .slide-body .tk-k{color:#c4b5fd;}.slide-body .tk-s{color:#86efac;}.slide-body .tk-c{color:#94a3b8;font-style:italic;}.slide-body .tk-n{color:#fdba74;}.slide-body .tk-f{color:#7dd3fc;}
  .slide-body .slide-table{width:100%;border-collapse:collapse;margin:.5em 0 .8em 0;font-size:.92em;line-height:1.35;}
  .slide-body .slide-table th,.slide-body .slide-table td{border:1px solid #d8dde4;padding:.38em .6em;text-align:left;vertical-align:top;}
  .slide-body .slide-table thead th{background:#eef1f5;font-weight:700;color:#2f3b4c;border-bottom:2px solid #b9c2cf;}
  .slide-body .slide-table tbody tr:nth-child(even) td{background:rgba(127,127,127,.06);}
  .title-slide .slide-content{align-items:center;justify-content:center;text-align:center;}
  .title-slide .slide-title{font-size:2.7em;}
  .slide-mascote{position:absolute;right:3%;bottom:0;height:82%;z-index:2;filter:drop-shadow(0 .6em .8em rgba(0,0,0,.45));}
  .slide-mascote img{height:100%;display:block;}
  .mascote-placa{position:absolute;left:5.4%;top:37.4%;width:88.8%;height:37.9%;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:900;color:#1d2416;line-height:1.05;overflow-wrap:anywhere;}
  .slide-content.com-mascote{padding-right:33%;}
  .title-slide .slide-content.com-mascote{align-items:flex-start;text-align:left;padding-right:40%;}
  .title-slide .com-mascote .slide-title{font-size:3em;}
  .bar{height:5%;width:100%;display:flex;z-index:1;flex:0 0 auto;}
  .bar div{flex:1;}
  @media print{body{background:#fff;}.pageBox{max-width:none;}}
  @page{size:1280px 720px;margin:0;}`;

  function exportPrint() {
    if (!slides.length) { alert('Sem slides para exportar.'); return; }
    const b = baseAtual();
    const corpo = slides.map((s, i) =>
      `<div class="pageBox"><section class="pslide${s.isTitleSlide ? ' title-slide' : ''}">`
      + slideHtml(s, { comPosicionadas: true, num: i + 1, total: slides.length }) + '</section></div>'
    ).join('\n');

    // As cores da base entram como variáveis no :root da janela de impressão.
    const vars = `:root{--slide-titulo:${b.corTitulo};--slide-texto:${b.corTexto};}`;
    const doc = `<!DOCTYPE html><html lang="pt-BR"><head><meta charset="UTF-8">
<title>${escapeHtml(titulo)}</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Montserrat:wght@600;700&family=Poppins:wght@700;800&display=swap"><style>${vars}${PRINT_CSS}${BLOCOS_CSS}</style></head><body>
${corpo}
<script>${ajustarAltura.toString()}
window.onload=function(){(document.fonts?document.fonts.ready:Promise.resolve()).then(function(){document.querySelectorAll('.pslide').forEach(ajustarAltura);setTimeout(function(){window.print();},250);});};<\/script>
</body></html>`;

    const win = window.open('', '_blank');
    if (!win) {
      alert('Não foi possível abrir a janela de exportação. Verifique se pop-ups estão bloqueados para este site.');
      return;
    }
    win.document.open();
    win.document.write(doc);
    win.document.close();
  }

  /* ===================== Exportar PPTX ===================== */

  function mdRuns(text) {
    return text.split(/(\*\*.+?\*\*)/g).filter(Boolean).map(part => {
      if (part.startsWith('**') && part.endsWith('**')) return { text: part.slice(2, -2), bold: true };
      return { text: part, bold: false };
    });
  }

  /* O pptx não tem fluxo automático de texto como o HTML: os blocos são
     empilhados de cima para baixo, com a altura estimada linha a linha. */
  /* '#4f46e5' -> '4F46E5' — o pptxgenjs quer hex sem '#'. */
  function hex(c) { return String(c || '').replace('#', '').toUpperCase() || '3D4A5C'; }

  const VAZIO = { addText() {}, addShape() {}, addImage() {}, addTable() {} };
  const PPTX_FIM = 6.95;          // o corpo termina aqui: abaixo ficam o número e o rodapé

  /* Desenha o corpo no maior tamanho em que ele cabe. O ensaio usa um slide
     vazio: mesma conta do desenho de verdade, sem escrever nada. */
  function renderPptxBody(slide, blocks, x, y, w) {
    // Slide com pouco texto cresce (a turma lê do fundo da sala); com muito, encolhe.
    let k = usaCartoes(baseAtual()) && !blocks.some(b => b.type === 'img') ? 1.3 : 1;
    const fim = () => k > 1 ? PPTX_FIM * 0.9 : PPTX_FIM;
    while (k > 0.5 && desenharCorpo(VAZIO, blocks, x, y, w, k) > fim()) k = Math.round(k * 20 - 1) / 20;
    return desenharCorpo(slide, blocks, x, y, w, k);
  }

  /* Peso de cada coluna da tabela: "Tipo" fica estreita e sobra espaço para a
     explicação, como o navegador já faz na tela. */
  function pesosColunas(head, rows) {
    return head.map((h, i) => {
      const celulas = [h, ...rows.map(r => r[i] || '')].map(semMarcas);
      const palavra = Math.max(...celulas.flatMap(t => t.split(/\s+/).map(p => p.length)));
      return Math.max(11, palavra * 2, Math.min(36, Math.max(...celulas.map(t => t.length))));
    });
  }

  /* Empilha os blocos com a altura MEDIDA de cada texto (js/medida.js).
     k = escala. Devolve o y logo abaixo do último bloco. */
  function desenharCorpo(slide, blocks, x, y, w, k) {
    const b = baseAtual();
    const cartoes = usaCartoes(b);
    const PT = (cartoes ? 18 : 15) * k;
    const GAP = 0.16 * k;
    const ITEM_GAP = 9 * k;                        // respiro entre tópicos, em pontos
    const INSET = cartoes ? 0 : 0.1, INSET_V = 0.05; // nos cartões tudo alinha na mesma margem
    const corTexto = hex(b.corTexto);
    const corTitulo = hex(b.corTitulo);
    const destaque = hex(b.destaque || b.corTitulo);
    const sobre = hex(corSobre('#' + destaque));
    const fonteTit = cartoes ? 'Montserrat' : 'Poppins';
    const corForte = cartoes ? corTitulo : destaque;
    const alt = (t, larg, pt, fonte, neg) => Medida.altura(t, larg, pt, fonte || 'Arial', neg);
    let cursorY = y;
    let caixa = [];

    /* Runs de um texto com **negrito**. */
    function runs(t, pt, cor, forte, fimOpts) {
      const segs = mdRuns(t);
      return segs.map((seg, i) => ({
        text: seg.text,
        options: {
          bold: seg.bold, color: seg.bold ? forte : cor, fontSize: pt, fontFace: 'Arial',
          breakLine: i === segs.length - 1, ...(fimOpts || {}),
        },
      }));
    }

    function paragrafo(t) {
      const h = alt(t, w - INSET * 2, PT, 'Arial', 'marcas') + INSET_V * 2;
      slide.addText(runs(t, PT, corTexto, corForte), { x: x + INSET, y: cursorY + INSET_V, w: w - INSET * 2, h: h - INSET_V * 2, valign: 'top', margin: 0 });
      cursorY += h + GAP * 0.6;
    }

    /* Uma caixa por item: o marcador e a altura de cada um não dependem de
       como o PowerPoint quebra os outros. Devolve a altura total. */
    function lista(itens, lx, ly, lw, pt, cor, forte, marca) {
      const RECUO = 0.28 * k;
      let yy = ly;
      itens.forEach(t => {
        const h = alt(t, lw - RECUO, pt, 'Arial', 'marcas');
        const lado = pt / 72 * 0.38;
        slide.addShape(cartoes ? 'ellipse' : 'rect', {
          x: lx + 0.02, y: yy + pt / 72 * 0.42, w: lado, h: lado, fill: { color: marca }, line: { type: 'none' },
        });
        slide.addText(runs(t, pt, cor, forte), { x: lx + RECUO, y: yy, w: lw - RECUO, h, valign: 'top', margin: 0 });
        yy += h + ITEM_GAP / 72;
      });
      return yy - ly;
    }

    /* Caixa de destaque, espelhando o .slide-callout da tela. */
    function flushCaixa() {
      if (!caixa.length) return;
      const BORDA = cartoes ? 0 : 0.055, PAD = 0.14 * k, PADX = 0.2;
      const lw = w - BORDA - PADX * 2;
      const alturas = caixa.map(t => alt(t, lw, PT, 'Arial', 'marcas'));
      const h = alturas.reduce((s, v) => s + v + 0.08 * k, -0.08 * k) + PAD * 2;
      slide.addShape(cartoes ? 'roundRect' : 'rect', {
        x: x + BORDA, y: cursorY, w: w - BORDA, h, ...(cartoes ? { rectRadius: 0.06 } : {}),
        fill: { color: destaque, transparency: 90 }, line: { type: 'none' },
      });
      if (BORDA) slide.addShape('rect', { x, y: cursorY, w: BORDA, h, fill: { color: destaque }, line: { type: 'none' } });
      let yy = cursorY + PAD;
      caixa.forEach((t, i) => {
        slide.addText(runs(t, PT, corTexto, corForte), { x: x + BORDA + PADX, y: yy, w: lw, h: alturas[i], valign: 'top', margin: 0 });
        yy += alturas[i] + 0.08 * k;
      });
      cursorY += h + GAP;
      caixa = [];
    }

    /* Grade de caixas (cards e etapas): cada fileira tem a altura da mais alta. */
    function grade(itens, cols, desenhar) {
      const VAO = 0.2;
      const cw = (w - VAO * (cols - 1)) / cols;
      for (let i = 0; i < itens.length; i += cols) {
        const fila = itens.slice(i, i + cols);
        const h = Math.max(...fila.map(c => desenhar(VAZIO, c, x, cursorY, cw, 0, 0)));
        fila.forEach((c, n) => desenhar(slide, c, x + n * (cw + VAO), cursorY, cw, h, i + n));
        cursorY += h + VAO;
      }
      cursorY += GAP - VAO + 0.04;
    }

    /* Título + texto empilhados; devolve a altura usada. */
    function tituloTexto(sl, c, cx, cy, cw) {
      const ptT = PT * 1.07, ptC = PT * 0.9;
      const hT = alt(c.titulo, cw, ptT, fonteTit, true);
      sl.addText(semMarcas(c.titulo), { x: cx, y: cy, w: cw, h: hT, fontSize: ptT, bold: true, color: corTitulo, fontFace: fonteTit, valign: 'top', margin: 0 });
      if (!c.texto) return hT;
      const hC = alt(c.texto, cw, ptC, 'Arial', 'marcas');
      sl.addText(runs(c.texto, ptC, corTexto, corForte), { x: cx, y: cy + hT + 0.05 * k, w: cw, h: hC, valign: 'top', margin: 0 });
      return hT + 0.05 * k + hC;
    }

    function card(sl, c, cx, cy, cw, h) {
      const PAD = 0.18 * k, ICONE = 0.42 * k;
      if (h) {
        sl.addShape('roundRect', {
          x: cx, y: cy, w: cw, h, rectRadius: cartoes ? 0.05 : 0.1,
          fill: { color: destaque, transparency: cartoes ? 97 : 92 }, line: { color: destaque, transparency: 65, width: cartoes ? 1.25 : 0.75 },
        });
        const png = Icones.pngPronto(c.icone, '#' + destaque);
        if (png) sl.addImage({ data: png, x: cx + PAD, y: cy + PAD, w: ICONE, h: ICONE });
      }
      return PAD * 2 + ICONE + 0.1 * k + tituloTexto(sl, c, cx + PAD, cy + PAD + ICONE + 0.1 * k, cw - PAD * 2);
    }

    function etapa(sl, e, cx, cy, cw, h, n) {
      const pt = PT * 0.85, hN = pt * 1.3 / 72;
      if (h) {
        sl.addText(String(n + 1).padStart(2, '0'), { x: cx, y: cy, w: cw, h: hN, fontSize: pt, bold: true, color: destaque, fontFace: fonteTit, valign: 'top', margin: 0 });
        sl.addShape('line', { x: cx, y: cy + hN + 0.05 * k, w: cw, h: 0, line: { color: destaque, width: 1.5 } });
      }
      return hN + 0.17 * k + tituloTexto(sl, e, cx, cy + hN + 0.17 * k, cw) + 0.06 * k;
    }

    function comparar(cols) {
      const VAO = 0.22, PAD = 0.2 * k, ptT = PT * 1.07, pt = PT * 0.95;
      const cw = (w - VAO * (cols.length - 1)) / cols.length;
      const lw = cw - PAD * 2;
      const hT = Math.max(...cols.map(c => alt(c.titulo, lw, ptT, fonteTit, true))) + 0.1 * k;
      const hL = Math.max(...cols.map(c => c.itens.reduce((s, t) => s + alt(t, lw - 0.28 * k, pt, 'Arial', 'marcas') + ITEM_GAP / 72, 0)));
      const h = PAD * 2 + hT + hL;
      cols.forEach((c, i) => {
        const cx = x + i * (cw + VAO), cheia = i === 0;
        slide.addShape('roundRect', {
          x: cx, y: cursorY, w: cw, h, rectRadius: 0.06,
          fill: cheia ? { color: destaque } : { color: destaque, transparency: 97 },
          line: { color: destaque, transparency: cheia ? 0 : 65, width: 1.25 },
        });
        slide.addText(semMarcas(c.titulo), {
          x: cx + PAD, y: cursorY + PAD, w: lw, h: hT, margin: 0, valign: 'top',
          fontSize: ptT, bold: true, fontFace: fonteTit, color: cheia ? sobre : corTitulo,
        });
        lista(c.itens, cx + PAD, cursorY + PAD + hT, lw, pt, cheia ? sobre : corTexto, cheia ? sobre : corForte, cheia ? sobre : destaque);
      });
      cursorY += h + GAP;
    }

    function codigo(block) {
      const pt = 13 * k, MARGEM = 0.14, lang = block.lang || '';
      const num = numeraCodigo(block.text, lang);
      const rotulo = rotuloCodigo(lang, block.arquivo);
      const linhas = tokensCodigo(block.text, lang);
      const largura = String(linhas.length).length;
      const runsCod = [];
      const cru = [];
      linhas.forEach((linha, n) => {
        const hl = (block.destaques || []).includes(n + 1) ? { highlight: '5B5320' } : {};
        const pedacos = linha.length ? linha : [{ t: ' ', k: '' }];
        const prefixo = num ? String(n + 1).padStart(largura) + '  ' : '';
        if (prefixo) runsCod.push({ text: prefixo, options: { color: '64748B' } });
        pedacos.forEach((p, i) => runsCod.push({
          text: p.t,
          options: { color: COR_CODIGO[p.k] || COR_CODIGO.texto, italic: p.k === 'c', breakLine: i === pedacos.length - 1, ...hl },
        }));
        cru.push((prefixo + pedacos.map(p => p.t).join('')).replace(/ /g, '\u00b7'));   // mede os espaços do recuo
      });
      const hR = rotulo ? 0.3 * k : 0;
      const hC = alt(cru.join('\n'), w - MARGEM * 2, pt, 'Consolas') + 0.2 * k;
      slide.addShape('roundRect', {
        x, y: cursorY, w, h: hR + hC, rectRadius: 0.06, fill: { color: lang === 'saida' ? '0B1220' : COR_CODIGO.fundo }, line: { type: 'none' },
      });
      if (rotulo) slide.addText(rotulo, { x: x + MARGEM, y: cursorY + 0.04, w: w - MARGEM * 2, h: hR, margin: 0, valign: 'middle', fontSize: 10 * k, fontFace: 'Consolas', color: '94A3B8' });
      slide.addText(runsCod, { x: x + MARGEM, y: cursorY + hR + 0.1 * k, w: w - MARGEM * 2, h: hC - 0.2 * k, margin: 0, valign: 'top', fontSize: pt, fontFace: 'Consolas', color: COR_CODIGO.texto });
      cursorY += hR + hC + GAP;
    }

    function tabela(block) {
      const pt = (cartoes ? 15 : 13) * k;
      const nCols = Math.max(1, block.head.length);
      const pesos = pesosColunas(block.head, block.rows), soma = pesos.reduce((a, v) => a + v, 0);
      const larg = pesos.map(p => p / soma * w);
      const MARGEM = 5;                            // pontos
      const altura = (cells, neg) => Math.max(...cells.map((c, i) => alt(c, (larg[i] || w / nCols) - MARGEM * 2 / 72, pt, 'Arial', neg))) + (MARGEM * 2 + 4) / 72;
      const rowH = [altura(block.head, true), ...block.rows.map(r => altura(r, 'marcas'))];
      const escuro = corSobre(b.fundo) === '#ffffff';
      const head = block.head.map(c => ({
        text: semMarcas(c),
        options: { bold: true, valign: 'middle', color: cartoes ? sobre : '2F3B4C', fill: { color: cartoes ? destaque : 'EEF1F5' } },
      }));
      const rows = block.rows.map(r => r.map(c => ({
        text: mdRuns(c).map(seg => ({ text: seg.text, options: { bold: seg.bold } })),
        options: { valign: 'middle', color: cartoes || escuro ? corTexto : '3D4A5C' },
      })));
      slide.addTable([head, ...rows], {
        x, y: cursorY, w, colW: larg, rowH,
        fontSize: pt, fontFace: 'Arial', align: 'left',
        border: { type: 'solid', pt: 0.5, color: 'C9CFDA' },
        margin: MARGEM, autoPage: false,
      });
      cursorY += rowH.reduce((s, v) => s + v, 0) + GAP;
    }

    blocks.forEach(block => {
      if (block.type === 'p' && block.callout) { caixa.push(block.text); return; }
      flushCaixa();
      if (block.type === 'img') {
        // As soltas são posicionadas à parte, em coordenadas absolutas.
        const img = !block.positioned && imageLibrary[block.id];
        if (!img) return;
        const dispH = Math.min(2.6 * k, w * (img.h / img.w)), dispW = dispH * (img.w / img.h);
        slide.addImage({ data: img.dataUrl, x: x + (w - dispW) / 2, y: cursorY, w: dispW, h: dispH });
        cursorY += dispH + GAP;
      } else if (block.type === 'code') codigo(block);
      else if (block.type === 'table') tabela(block);
      else if (block.type === 'cards') grade(block.items, colunasCards(block.items.length, block.estreito), card);
      else if (block.type === 'etapas') grade(block.items, colunasCards(block.items.length, block.estreito), etapa);
      else if (block.type === 'comparar') comparar(block.cols);
      else if (block.type === 'citacao') {
        const pt = PT * 1.15, h = alt(block.text, w - 0.35, pt, 'Arial', 'marcas') + 0.2 * k;
        slide.addShape('rect', { x: x + INSET, y: cursorY, w: 0.04, h, fill: { color: destaque }, line: { type: 'none' } });
        slide.addText(runs(block.text, pt, corTitulo, corTitulo), { x: x + INSET + 0.25, y: cursorY, w: w - 0.35, h, valign: 'middle', margin: 0 });
        cursorY += h + GAP;
      } else if (block.type === 'diagrama') {
        const png = Icones.pngDiagramaPronto(block, '#' + destaque, '#' + corTitulo);
        if (!png) return;
        const prop = Icones.proporcaoDiagrama(block);
        const dh = Math.min(3.4 * k, w * prop), dw = dh / prop;
        slide.addImage({ data: png, x: x + (w - dw) / 2, y: cursorY, w: dw, h: dh });
        cursorY += dh + GAP;
      } else if (block.type === 'ul') {
        cursorY += lista(block.items, x + INSET, cursorY + INSET_V, w - INSET * 2, PT, corTexto, corForte, destaque) + GAP * 0.6;
      } else paragrafo(block.text);
    });
    flushCaixa();
    return cursorY - GAP;
  }

  /* Capa e abertura de capítulo dos estilos de cartões: painel à esquerda,
     textos empilhados e centralizados na vertical, à direita. */
  function renderPptxCapaCartoes(slide, s) {
    const b = baseAtual();
    const X = 13.333 * 0.44, LW = 13.333 * 0.5;
    const destaque = hex(b.destaque), cor = hex(b.capaCor || b.corTitulo);
    if (!fotoDoSlide(s)) {
      const lado = 13.333 * PAINEL_PCT / 100 * 0.48;
      const png = Icones.pngPronto(iconePainel(s), '#' + destaque);
      if (png) slide.addImage({ data: png, x: (13.333 * PAINEL_PCT / 100 - lado) / 2, y: (7.5 - lado) / 2, w: lado, h: lado });
    }
    const titulo = semMarcas(s.title);
    const pt = Medida.maiorQueCabe(38, 20, p => Medida.altura(titulo, LW, p, 'Montserrat', true) <= 3.4);
    const hT = Medida.altura(titulo, LW, pt, 'Montserrat', true);
    const hS = s.capa.subtitulo ? Medida.altura(s.capa.subtitulo, LW, 20, 'Arial') : 0;
    const etiquetas = listaEtiquetas(s);
    const CHIP = 0.36;
    let y = (7.5 - (hT + (s.capa.capitulo ? CHIP + 0.25 : 0) + (hS ? hS + 0.25 : 0) + (etiquetas.length ? CHIP + 0.3 : 0))) / 2;
    const chips = (textos, cheio) => {
      let cx = X;
      textos.forEach(t => {
        const cw = t.length * 0.105 + 0.35;
        if (cx > X && cx + cw > 13.1) { cx = X; y += CHIP + 0.1; }
        slide.addText(t, {
          shape: 'roundRect', rectRadius: 0.06, x: cx, y, w: cw, h: CHIP, margin: 0, align: 'center', valign: 'middle',
          fontSize: 13, bold: true, fontFace: 'Arial', color: cheio ? hex(corSobre(b.destaque)) : destaque,
          line: { color: destaque, width: 1.25 }, ...(cheio ? { fill: { color: destaque } } : {}),
        });
        cx += cw + 0.12;
      });
      y += CHIP;
    };
    if (s.capa.capitulo) { chips([s.capa.capitulo], true); y += 0.25; }
    slide.addText(titulo, { x: X, y, w: LW, h: hT, margin: 0, valign: 'top', fontSize: pt, bold: true, fontFace: 'Montserrat', color: cor });
    y += hT + 0.25;
    if (hS) {
      slide.addText(semMarcas(s.capa.subtitulo), { x: X, y, w: LW, h: hS, margin: 0, valign: 'top', fontSize: 20, fontFace: 'Arial', color: hex(b.corTexto) });
      y += hS + 0.3;
    }
    if (etiquetas.length) chips(etiquetas, false);
  }

  /* Foto lateral, já recortada em prepararIcones, com legenda e crédito. */
  function renderPptxFoto(slide, s) {
    const f = fotoDoSlide(s);
    const pct = larguraFoto(s);
    const data = f && f['corte' + pct];
    if (!data) return;
    const w = 13.333 * pct / 100, x = s.isTitleSlide ? 0 : 13.333 - w;
    slide.addImage({ data, x, y: 0, w, h: 7.5, altText: s.foto.legenda || s.foto.termo });
    const texto = [];
    if (s.foto.legenda) texto.push({ text: s.foto.legenda, options: { fontSize: 13, bold: true, breakLine: true } });
    if (f.credito) texto.push({ text: f.credito, options: { fontSize: 8 } });
    if (!texto.length) return;
    const h = (s.foto.legenda ? Medida.altura(s.foto.legenda, w - 0.3, 13, 'Arial', true) : 0)
      + (f.credito ? Medida.altura(f.credito, w - 0.3, 8, 'Arial') : 0) + 0.14;
    slide.addText(texto, {
      x, y: 7.5 - h, w, h, margin: [10, 10, 4, 4], valign: 'middle', color: 'FFFFFF', fontFace: 'Arial',
      fill: { color: '0F1223', transparency: 28 },
    });
  }

  function sanitizeFilename(name) {
    return (name || 'slides').replace(/[\\/:*?"<>|]/g, '-').slice(0, 80);
  }

  /* Imagens arrastadas: x/y/w em % viram polegadas no slide de 13,333 x 7,5. */
  function renderPptxPosicionadas(slide, blocks) {
    const SLIDE_W = 13.333, SLIDE_H = 7.5;
    blocks.filter(b => b.type === 'img' && b.positioned).forEach(b => {
      const img = imageLibrary[b.id];
      if (!img) return;
      const wIn = (b.w / 100) * SLIDE_W;
      slide.addImage({
        data: img.dataUrl,
        x: (b.x / 100) * SLIDE_W,
        y: (b.y / 100) * SLIDE_H,
        w: wIn,
        h: wIn * (img.h / img.w),
      });
    });
  }

  /* Mascote no canto direito, apoiado na borda de baixo, como na tela. */
  function renderPptxMascote(slide, m) {
    const SLIDE_W = 13.333, SLIDE_H = 7.5;
    const h = SLIDE_H * MASCOTE_H / 100;
    const w = h * MASCOTE_POSES[m.pose];
    const x = SLIDE_W * 0.97 - w, y = SLIDE_H - h;
    slide.addImage({ path: mascoteUrl(m.pose), x, y, w, h });
    if (m.placa) {
      slide.addText(m.placa, {
        x: x + w * PLACA.x / 100, y: y + h * PLACA.y / 100,
        w: w * PLACA.w / 100, h: h * PLACA.h / 100,
        align: 'center', valign: 'middle', margin: 2,
        fontSize: Math.round(16 * placaFonte(m.placa)), bold: true, color: '1D2416', fontFace: 'Arial',
      });
    }
  }

  async function montarVivo(lista, imagens, titulo) {
    const modelos = [];
    for (const slide of lista) {
      const titulo = slide.title || 'Slide';
      if (slide.isTitleSlide) {
        modelos.push({ tipo: 'capa', titulo, etiqueta: slide.capa.capitulo, subtitulo: slide.capa.subtitulo, notas: slide.notas });
        continue;
      }
      const inicio = modelos.length;
      const itens = [];
      const incluirTexto = () => {
        // Enche o slide pela altura do texto (18 pt), não pelo nº de itens:
        // cinco parágrafos longos não cabem numa tela, cinco tópicos cabem.
        while (itens.length) {
          let usado = 0, n = 0;
          while (n < Math.min(6, itens.length)) {
            usado += Math.max(0.5, Medida.altura(itens[n], 10.23, 18, 'Segoe UI', 'marcas') + 0.16) + 0.12;
            if (n && usado > 4.7) break;
            n += 1;
          }
          modelos.push({ tipo: 'roteiro', titulo, itens: itens.splice(0, n) });
        }
      };
      for (const bloco of slide.blocks) {
        if (bloco.type === 'p' || bloco.type === 'ul') {
          itens.push(...(bloco.items || [bloco.text]));
          continue;
        }
        if (bloco.type === 'citacao') { itens.push(bloco.text); continue; }
        if (bloco.type === 'etapas') { itens.push(...bloco.items.map(e => `**${e.titulo}**${e.texto ? ' — ' + e.texto : ''}`)); continue; }
        incluirTexto();
        if (bloco.type === 'comparar') {
          const n = Math.max(...bloco.cols.map(c => c.itens.length));
          modelos.push({ tipo: 'tabela', titulo, janela: 'comparação', mono: false, cabecalho: bloco.cols.map(c => c.titulo),
            linhas: Array.from({ length: n }, (_, i) => bloco.cols.map(c => c.itens[i] || '')) });
        } else if (bloco.type === 'table') {
          for (let i = 0; i < Math.max(1, bloco.rows.length); i += 6) {
            modelos.push({ tipo: 'tabela', titulo, cabecalho: bloco.head, larguras: pesosColunas(bloco.head, bloco.rows), linhas: bloco.rows.slice(i, i + 6) });
          }
        } else if (bloco.type === 'cards') {
          modelos.push({ tipo: 'cartoes', titulo, itens: bloco.items });
        } else if (bloco.type === 'code') {
          const linhas = (bloco.text || '').split('\n');
          while (linhas.length) modelos.push({ tipo: 'terminal', titulo, janela: rotuloCodigo(bloco.lang || '', bloco.arquivo) || 'terminal', linhas: linhas.splice(0, 12) });
        } else if (bloco.type === 'img' && imagens[bloco.id]?.dataUrl) {
          modelos.push({ tipo: 'midia', titulo, imagem: imagens[bloco.id].dataUrl });
        } else if (bloco.type === 'diagrama') {
          const imagem = await Icones.pngDiagrama(bloco, '#7CFF4F', '#F2EAD8');
          if (imagem) modelos.push({ tipo: 'midia', titulo, imagem, proporcao: 1 / Icones.proporcaoDiagrama(bloco) });
        }
      }
      incluirTexto();
      const foto = slide.foto && imagens[slide.foto.id];
      if (foto) modelos.push({ tipo: 'midia', titulo, imagem: foto.dataUrl, proporcao: foto.w / foto.h, legenda: [slide.foto.legenda, foto.credito].filter(Boolean).join(' — ') });
      const primeiro = modelos[inicio];
      if (primeiro) primeiro.notas = slide.notas;
    }
    return window.SlidesVivos.gerar({ titulo, cliques: true, slides: modelos });

  }

  async function exportPptxVivo(button = els.pptxVivoBtn) {
    if (!slides.length) return;
    button.disabled = true;
    try {
      const blob = await montarVivo(slides, imageLibrary, titulo);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = sanitizeFilename(titulo) + ' (vivo).pptx';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
    } catch (err) {
      console.error(err);
      alert('Não foi possível gerar o PPTX animado.');
    } finally {
      button.disabled = false;
    }
  }

  function exportPptx() {
    if (temaApresentacao === 'vivo') return exportPptxVivo(els.pptxBtn);
    if (!slides.length) { alert('Sem slides para exportar.'); return; }
    if (!window.PptxGenJS) { alert('A biblioteca de exportação PPTX não carregou.'); return; }

    const btn = els.pptxBtn;
    const label = btn.innerHTML;          // ícone + rótulo
    btn.disabled = true;
    btn.textContent = 'Gerando…';

    const restaura = () => { btn.disabled = false; btn.innerHTML = label; };

    try {
      prepararIcones(slides)
        .then(() => montarPptx(slides).writeFile({ fileName: sanitizeFilename(titulo) + '.pptx' }))
        .then(restaura)
        .catch(() => { restaura(); alert('Não foi possível gerar o arquivo PPTX.'); });
    } catch (err) {
      restaura();
      alert('Não foi possível gerar o arquivo PPTX.');
    }
  }

  /* PPTX de um texto de slides sem abrir o editor — usado para salvar os
     slides no Google Drive. Carrega as imagens do material e a base atual. */
  async function pptxBlob(texto, modelo) {
    if (modelo === 'vivo') return montarVivo(parseSlides(texto), await Imagens.carregar(idsNoTexto(texto)), 'Slides');
    if (!window.PptxGenJS) throw new Error('A biblioteca de exportação PPTX não carregou.');
    await garantirBasePng();
    base = Storage.getBase();
    if (window.Icones) await Icones.carregarRemotos(texto);
    const lista = parseSlides(texto);
    if (!lista.length) throw new Error('Sem slides para exportar.');
    const imgs = await Imagens.carregar(idsNoTexto(texto));
    // A montagem lê `imageLibrary`; troca só durante a montagem (síncrona),
    // para não mexer nas imagens do editor se ele estiver aberto.
    const doEditor = imageLibrary;
    imageLibrary = imgs;
    await prepararIcones(lista);
    let pptx;
    try { pptx = montarPptx(lista); } finally { imageLibrary = doEditor; }
    return pptx.write({ outputType: 'blob' });
  }

  const larguraFoto = s => s.isTitleSlide ? PAINEL_PCT : FOTO_W;

  /* Rasteriza os ícones usados (título e cards) antes da montagem, que é
     síncrona e só lê o cache. */
  function prepararIcones(lista) {
    if (!window.Icones) return Promise.resolve();
    const b = baseAtual();
    const cor = '#' + hex(b.destaque || b.corTitulo);
    const nomes = new Set();
    lista.forEach(s => {
      if (s.icone && Icones.existe(s.icone)) nomes.add(s.icone);
      if (s.isTitleSlide && usaCartoes(b)) nomes.add(iconePainel(s));
      s.blocks.forEach(x => { if (x.type === 'cards') x.items.forEach(c => nomes.add(c.icone)); });
    });
    const tit = '#' + hex(b.corTitulo);
    const diagramas = [];
    lista.forEach(s => s.blocks.forEach(x => { if (x.type === 'diagrama') diagramas.push(Icones.pngDiagrama(x, cor, tit)); }));
    const fotos = lista.map(async s => {
      const f = fotoDoSlide(s);
      if (f && window.Fotos) f['corte' + larguraFoto(s)] = await Fotos.recortar(f.dataUrl, 13.333 * larguraFoto(s) / 100 / 7.5);
    });
    return Promise.all([...[...nomes].map(n => Icones.png(n, cor)), ...diagramas, ...fotos]);
  }

  function montarPptx(slides) {
      const pptx = new window.PptxGenJS();
      pptx.defineLayout({ name: 'WIDE', width: 13.333, height: 7.5 });
      pptx.layout = 'WIDE';

      const b = baseAtual();

      slides.forEach((s, i) => {
        const slide = pptx.addSlide();
        if (s.notas) slide.addNotes(s.notas);
        const capa = !!s.isTitleSlide;
        const m = mascoteDoSlide(s, i);
        const foto = fotoDoSlide(s);
        const larguraUtil = 13.333 - 1.2 - (foto && !capa ? 13.333 * FOTO_W / 100 - 0.2 : 0) - (m ? 13.333 * (MASCOTE_COLUNA - 3) / 100 : 0);
        const corDoTitulo = hex(coresDoSlide(b, capa).titulo);
        slide.background = { color: hex(b.fundo) };

        // A base montada (ou a imagem de fundo) entra como imagem de página
        // inteira; a capa tem a sua, quando o estilo pronto define uma.
        const fundoPng = (capa && temCapaPropria(b)) ? b.pngCapa : b.png;
        if (fundoPng) slide.addImage({ data: fundoPng, x: 0, y: 0, w: 13.333, h: 7.5 });

        // faixa colorida do rodapé (espelha o template da tela)
        if (b.barra) {
          const barY = 7.5 - 0.16;
          const segW = 13.333 / BAR_COLORS.length;
          BAR_COLORS.forEach((cor, i) => {
            slide.addShape('rect', {
              x: i * segW, y: barY, w: segW, h: 0.16,
              fill: { color: cor }, line: { type: 'none' },
            });
          });
        }

        const tituloTxt = semMarcas(s.title);   // título já sai todo em negrito
        const cartoes = usaCartoes(b);
        renderPptxFoto(slide, s);
        if (capa && cartoes) {
          renderPptxCapaCartoes(slide, s);
        } else if (capa) {
          const lw = m ? 13.333 * 0.56 : 13.333 - 1.2;
          const pt = Medida.maiorQueCabe(m ? 44 : 40, 20, p => Medida.altura(tituloTxt, lw - 0.2, p, 'Poppins', true) <= 4.4);
          const extra = (t, fontSize, bold) => t ? [{ text: semMarcas(t), options: { fontSize, bold, breakLine: true, fontFace: 'Arial' } }] : [];
          slide.addText([
            ...extra(s.capa.capitulo, 18, true),
            { text: tituloTxt, options: { fontSize: pt, bold: true, breakLine: true } },
            ...extra(s.capa.subtitulo, 20, false),
            ...extra(listaEtiquetas(s).join('  ·  '), 14, false),
          ], {
            x: m ? 0.9 : 0.6, y: 0, w: lw, h: 7.5 - 0.16,
            align: m ? 'left' : 'center', valign: 'middle', color: corDoTitulo, fontFace: 'Poppins',
          });
        } else {
          // A altura do título é medida: a barra de acento e o corpo descem
          // junto quando ele quebra em mais de uma linha.
          const fonte = cartoes ? 'Montserrat' : 'Poppins';
          const icone = !cartoes && s.icone && window.Icones ? Icones.pngPronto(s.icone, '#' + hex(b.destaque || b.corTitulo)) : '';
          const ICONE = 0.5, iconeDx = icone ? ICONE + 0.18 : 0;
          const lw = larguraUtil - iconeDx - 0.2;
          const pt = Medida.maiorQueCabe(30, 20, p => Medida.linhas(tituloTxt, lw, p, fonte, true) <= 2);
          const tituloH = Medida.altura(tituloTxt, lw, pt, fonte, true) + 0.1;
          if (icone) slide.addImage({ data: icone, x: 0.62, y: 0.53, w: ICONE, h: ICONE });
          slide.addText(tituloTxt, {
            x: 0.6 + iconeDx, y: 0.45, w: larguraUtil - iconeDx, h: tituloH,
            fontSize: pt, bold: true, color: corDoTitulo, fontFace: fonte, valign: 'top', ...(cartoes ? { margin: 0 } : {}),
          });
          let corpoY = 0.45 + tituloH + (cartoes ? 0.22 : 0.3);
          const ac = acentoDoSlide(b, capa);
          if (ac) {
            // O PPTX não faz gradiente em forma: a barra sai na primeira cor.
            const acY = 0.45 + tituloH + 0.02;
            slide.addShape('roundRect', {
              x: 0.7, y: acY, w: ac.largura / 100 * 13.333, h: 0.06, rectRadius: 0.03,
              fill: { color: hex(ac.d1) }, line: { type: 'none' },
            });
            corpoY = acY + 0.3;
          }
          renderPptxBody(slide, s.blocks, 0.6, corpoY, larguraUtil);

          // Número do slide no rodapé, como na tela.
          const NUM_W = 0.95, NUM_H = 0.3;
          slide.addText([
            { text: String(i + 1), options: { bold: true } },
            { text: ` / ${slides.length}`, options: { bold: false } },
          ], {
            shape: 'roundRect', rectRadius: NUM_H / 2,
            x: m || foto ? 13.333 * 0.03 : 13.333 * 0.97 - NUM_W, y: 7.5 * (b.barra ? 0.935 : 0.976) - NUM_H, w: NUM_W, h: NUM_H,
            align: 'center', valign: 'middle', margin: 0,
            fontSize: 11, color: hex(b.corTexto), fontFace: 'Arial',
            fill: { color: b.origem === 'imagem' ? 'FFFFFF' : hex(b.fundo) },
            line: { color: 'DDDDDD', width: 0.5 },
          });
        }
        if (m) renderPptxMascote(slide, m);
        renderPptxPosicionadas(slide, s.blocks);
      });

      return pptx;
  }

  /* ===================== Galeria de imagens ===================== */

  function montarGaleria() {
    const ids = Object.keys(imageLibrary).filter(id => !imageLibrary[id].credito);   // foto buscada não é da galeria
    els.galeria.hidden = !ids.length;
    els.galeriaRow.innerHTML = '';
    ids.forEach(id => {
      const chip = document.createElement('div');
      chip.className = 'img-chip';
      chip.innerHTML = `<img src="${imageLibrary[id].dataUrl}" alt="${escapeHtml(id)}">`
        + '<span class="img-del" title="remover">\u00d7</span>';
      chip.querySelector('img').addEventListener('click', () => inserirTagImagem(id));
      chip.querySelector('.img-del').addEventListener('click', ev => {
        ev.stopPropagation();
        if (!confirm('Remover esta imagem? Ela sai dos slides que a usam.')) return;
        delete imageLibrary[id];
        Imagens.remover(id);
        // Tira do texto as tags que apontavam para ela.
        els.src.value = els.src.value.replace(
          new RegExp('^\\s*!\\[' + id + '(?:\\s[^\\]]*)?\\]\\s*$\n?', 'gm'), '');
        montarGaleria();
        update();
        if (onChange) onChange(els.src.value);
      });
      els.galeriaRow.appendChild(chip);
    });
  }

  /* Insere a imagem como bloco próprio no ponto onde o cursor está. Nasce
     posicionada (x/y/w) para poder ser arrastada logo em seguida. */
  function inserirTagImagem(id) {
    const k = Math.random().toString(36).slice(2, 8);
    const tag = `![${id} x=35 y=38 w=30 k=${k}]`;
    const ta = els.src;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    const antes = ta.value.slice(0, start);
    const depois = ta.value.slice(end);
    const quebra = antes.length && !antes.endsWith('\n') ? '\n\n' : '';
    const insercao = quebra + tag + '\n\n';
    ta.value = antes + insercao + depois;
    const caret = (antes + insercao).length;
    ta.focus();
    ta.setSelectionRange(caret, caret);
    update();
    if (onChange) onChange(ta.value);
  }

  async function adicionarImagens(files) {
    for (const file of files) {
      const rec = await Imagens.adicionar(file);
      if (rec) imageLibrary[rec.id] = rec;
    }
    montarGaleria();
    update();
  }

  /* ===================== Montador da base ===================== */

  let baseRascunho = null;   // cópia editada enquanto o painel está aberto

  function abrirBase() {
    // Copia profunda: o rascunho nao pode alterar a base ja aplicada nos
    // slides enquanto o professor ainda pode cancelar.
    const b = baseAtual();
    baseRascunho = { ...b, elementos: (b.elementos || []).map(f => ({ ...f })) };
    // Base salva antes do montador de elementos: a imagem crua so existia em `png`.
    if (baseRascunho.origem === 'imagem' && !baseRascunho.imgPng) {
      baseRascunho.imgPng = baseRascunho.png;
    }
    elFerramenta = null;
    elSel = null;
    els.baseVerCapa.checked = false;
    els.baseFundo.value = baseRascunho.fundo;
    els.baseDestaque.value = baseRascunho.destaque;
    els.baseCorTitulo.value = baseRascunho.corTitulo;
    els.baseCorTexto.value = baseRascunho.corTexto;
    els.baseBarra.checked = !!baseRascunho.barra;
    els.baseModal.hidden = false;
    renderTemas();
    renderBasePreview();
  }

  function fecharBase() {
    els.baseModal.hidden = true;
    baseRascunho = null;
    elFerramenta = null;
    elSel = null;
    elDrag = null;
  }

  function lerControles() {
    baseRascunho.fundo = els.baseFundo.value;
    baseRascunho.destaque = els.baseDestaque.value;
    baseRascunho.corTitulo = els.baseCorTitulo.value;
    baseRascunho.corTexto = els.baseCorTexto.value;
    baseRascunho.barra = els.baseBarra.checked;
  }

  /* ---------- Galeria de estilos do painel ----------
     Um cartão por estilo pronto (js/temas.js) e um por forma básica. Escolher
     um cartão é também o jeito de sair de uma imagem de fundo sem resetar tudo. */
  const FORMAS_BASICAS = [
    { forma: 'grade', nome: 'Hachura' },
    { forma: 'limpo', nome: 'Sem formas' },
    { forma: 'faixa', nome: 'Faixa lateral' },
    { forma: 'topo', nome: 'Barra no topo' },
    { forma: 'canto', nome: 'Bloco no canto' },
    { forma: 'diagonal', nome: 'Diagonais' },
  ];

  function miniaturaBasica(forma) {
    const b = baseRascunho || baseAtual();
    return svgDataUrl(baseSvg({ ...b, tema: '', origem: 'formas', forma }, true));
  }

  function cartaoTema(sel, url, nome, dataset) {
    return `<button type="button" class="tema-card${sel ? ' sel' : ''}" ${dataset}
      title="${escapeHtml(nome)}">${url.startsWith('data:') ? `<img src="${url}" alt="">` : url}<span>${escapeHtml(nome)}</span></button>`;
  }

  function renderTemas() {
    const b = baseRascunho;
    const usandoImagem = b.origem === 'imagem';
    const prontos = (window.Temas ? Temas.LISTA : []).map(t => cartaoTema(
      !usandoImagem && b.tema === t.id,
      Temas.miniaturasModelo(t.id),
      t.nome,
      `data-tema="${t.id}"`,
    )).join('');
    const basicas = FORMAS_BASICAS.map(f => cartaoTema(
      !usandoImagem && !b.tema && b.forma === f.forma,
      miniaturaBasica(f.forma),
      f.nome,
      `data-forma="${f.forma}"`,
    )).join('');
    els.baseTemas.innerHTML =
      `<div class="tema-grupo"><span class="tema-grupo-nome">Profissionais (cores vivas)</span>
        <div class="tema-grade">${prontos}</div></div>
       <div class="tema-grupo"><span class="tema-grupo-nome">Básicos</span>
        <div class="tema-grade">${basicas}</div></div>`;
  }

  /* Escolher um estilo troca as cores junto: é o pacote fechado do tema. O
     professor pode ajustar as cores logo depois, nos seletores ao lado. */
  function escolherTema(id) {
    const patch = window.Temas ? Temas.patchBase(id) : null;
    if (!patch) return;
    Object.assign(baseRascunho, patch);
    els.baseFundo.value = baseRascunho.fundo;
    els.baseDestaque.value = baseRascunho.destaque;
    els.baseCorTitulo.value = baseRascunho.corTitulo;
    els.baseCorTexto.value = baseRascunho.corTexto;
    els.baseBarra.checked = !!baseRascunho.barra;
    renderTemas();
    renderBasePreview();
  }

  function escolherForma(forma) {
    baseRascunho.tema = '';
    baseRascunho.forma = forma;
    baseRascunho.origem = 'formas';
    renderTemas();
    renderBasePreview();
  }

  /* Preview do painel: mostra a base com as zonas de título e conteúdo por
     cima. As zonas são só guia — nunca entram no slide. */
  function renderBasePreview() {
    const b = baseRascunho;
    // A capa só existe nos estilos prontos; nos demais o botão não muda nada.
    const capa = els.baseVerCapa.checked && !!b.tema && b.origem !== 'imagem';
    const corT = capa ? (b.capaCor || '#ffffff') : b.corTitulo;
    const corC = capa ? (b.capaCor || '#ffffff') : b.corTexto;
    // Fundo sem os elementos: eles entram como HTML, para poderem ser arrastados.
    els.baseCanvas.style.backgroundImage = `url('${svgDataUrl(baseSvg(b, true, capa, true))}')`;

    const zona = (z, classe, rotulo) =>
      `<div class="base-zona ${classe}" style="left:${z.x}%;top:${z.y}%;width:${z.w}%;height:${z.h}%">`
      + `<span>${rotulo}</span></div>`;

    els.baseCanvas.innerHTML =
      `<div class="base-amostra" style="left:${ZONAS.titulo.x}%;top:${ZONAS.titulo.y}%;`
      + `width:${ZONAS.titulo.w}%;color:${corT}">Título do slide</div>`
      + `<div class="base-amostra base-amostra-corpo" style="left:${ZONAS.conteudo.x}%;`
      + `top:${ZONAS.conteudo.y}%;width:${ZONAS.conteudo.w}%;color:${corC}">`
      + 'Texto do conteúdo, bullets e tabelas caem aqui.</div>'
      + zona(ZONAS.titulo, 'z-titulo', 'ÁREA DO TÍTULO')
      + zona(ZONAS.conteudo, 'z-conteudo', 'ÁREA DO CONTEÚDO')
      + (b.barra ? zona(ZONAS.barra, 'z-barra', '') : '')
      + elementosHtml();

    els.baseBarraPreview.hidden = !b.barra;
    renderElUI();
  }


  /* ----- Elementos da base: desenhar, mover, redimensionar ----- */

  let elFerramenta = null;   // ferramenta armada ('rect', 'texto'...) ou null = selecionar
  let elSel = null;          // id do elemento selecionado
  let elDrag = null;         // arrasto em curso

  const EL_MIN = 2;          // % — menor que isso o elemento some e nao da para pegar

  function clampPct(v, min, max) { return Math.max(min, Math.min(max, v)); }

  function elLista() {
    if (!Array.isArray(baseRascunho.elementos)) baseRascunho.elementos = [];
    return baseRascunho.elementos;
  }

  function elAtual() {
    return baseRascunho ? elLista().find(f => f.id === elSel) || null : null;
  }

  function novoElId() {
    return 'e' + Date.now().toString(36) + Math.floor(Math.random() * 46656).toString(36);
  }

  /* Um elemento por vez no DOM: e o mesmo retangulo em % que vai para o SVG. */
  function elementoHtml(f, alturaPx) {
    const op = (f.opacidade == null ? 100 : f.opacidade) / 100;
    const cor = f.cor || EL_PADRAO.cor;
    let interno;
    if (f.tipo === 'texto') {
      const fs = (f.tamanho || EL_PADRAO.tamanho) / 100 * alturaPx;
      interno = `<div class="base-el-txt" style="color:${cor};font-size:${fs}px;`
        + `font-weight:${f.negrito ? 700 : 400};text-align:${f.align || 'left'};`
        + `line-height:${EL_ENTRELINHA}">${escapeHtml(f.texto || '')}</div>`;
    } else {
      const molde = f.tipo === 'ellipse' ? 'border-radius:50%'
        : f.tipo === 'triangle' ? 'clip-path:polygon(50% 0,100% 100%,0 100%)' : '';
      interno = `<div class="base-el-fill" style="background:${cor};${molde}"></div>`;
    }
    const sel = f.id === elSel;
    const alcas = sel
      ? ['nw', 'ne', 'sw', 'se'].map(h => `<i class="base-el-h h-${h}" data-h="${h}"></i>`).join('')
      : '';
    return `<div class="base-el${sel ? ' sel' : ''}" data-id="${f.id}"`
      + ` style="left:${f.x}%;top:${f.y}%;width:${f.w}%;height:${f.h}%;opacity:${op}">`
      + `${interno}${alcas}</div>`;
  }

  function elementosHtml() {
    const alturaPx = els.baseCanvas.clientHeight || 300;
    return elLista().map(f => elementoHtml(f, alturaPx)).join('');
  }

  /* Ponto do ponteiro em % da base — a mesma unidade em que o elemento vive. */
  function elPonto(e) {
    const r = els.baseCanvas.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / r.width * 100,
      y: (e.clientY - r.top) / r.height * 100,
    };
  }

  /* Durante o arrasto mexe so no style do no: refazer o painel inteiro a cada
     pixel picotaria o movimento. O modelo ja esta atualizado. */
  function elAplicarEstilo(f) {
    const no = els.baseCanvas.querySelector('.base-el[data-id="' + f.id + '"]');
    if (!no) return;
    no.style.left = f.x + '%';
    no.style.top = f.y + '%';
    no.style.width = f.w + '%';
    no.style.height = f.h + '%';
  }

  function elPointerDown(e) {
    if (!baseRascunho || e.button !== 0) return;
    const p = elPonto(e);

    if (elFerramenta) {
      const f = Object.assign({}, EL_PADRAO, {
        id: novoElId(), tipo: elFerramenta,
        x: p.x, y: p.y, w: 0, h: 0,
        cor: baseRascunho.destaque || EL_PADRAO.cor,
      });
      elLista().push(f);
      elSel = f.id;
      elDrag = { modo: 'novo', id: f.id, x0: p.x, y0: p.y };
    } else {
      const alca = e.target.closest('.base-el-h');
      const alvo = e.target.closest('.base-el');
      if (!alvo) {
        if (elSel === null) return;
        elSel = null;
        renderBasePreview();
        return;
      }
      const f = elLista().find(x => x.id === alvo.dataset.id);
      if (!f) return;
      elSel = f.id;
      elDrag = alca
        ? { modo: 'redim', id: f.id, canto: alca.dataset.h, orig: Object.assign({}, f) }
        : { modo: 'mover', id: f.id, dx: p.x - f.x, dy: p.y - f.y };
    }
    e.preventDefault();
    try { els.baseCanvas.setPointerCapture(e.pointerId); } catch { /* ponteiro ja solto */ }
    renderBasePreview();
  }

  function elPointerMove(e) {
    if (!elDrag || !baseRascunho) return;
    const f = elLista().find(x => x.id === elDrag.id);
    if (!f) { elDrag = null; return; }
    const p = elPonto(e);

    if (elDrag.modo === 'novo') {
      f.x = clampPct(Math.min(elDrag.x0, p.x), 0, 100);
      f.y = clampPct(Math.min(elDrag.y0, p.y), 0, 100);
      f.w = clampPct(Math.abs(p.x - elDrag.x0), 0, 100 - f.x);
      f.h = clampPct(Math.abs(p.y - elDrag.y0), 0, 100 - f.y);
    } else if (elDrag.modo === 'mover') {
      f.x = clampPct(p.x - elDrag.dx, 0, 100 - f.w);
      f.y = clampPct(p.y - elDrag.dy, 0, 100 - f.h);
    } else {
      // Redimensionar: o canto oposto ao puxado fica parado.
      const o = elDrag.orig;
      const fixoX = (elDrag.canto === 'nw' || elDrag.canto === 'sw') ? o.x + o.w : o.x;
      const fixoY = (elDrag.canto === 'nw' || elDrag.canto === 'ne') ? o.y + o.h : o.y;
      const px = clampPct(p.x, 0, 100), py = clampPct(p.y, 0, 100);
      f.x = Math.min(px, fixoX);
      f.y = Math.min(py, fixoY);
      f.w = Math.min(Math.max(EL_MIN, Math.abs(px - fixoX)), 100 - f.x);
      f.h = Math.min(Math.max(EL_MIN, Math.abs(py - fixoY)), 100 - f.y);
    }
    elAplicarEstilo(f);
  }

  function elPointerUp() {
    if (!elDrag || !baseRascunho) { elDrag = null; return; }
    const f = elLista().find(x => x.id === elDrag.id);
    if (elDrag.modo === 'novo' && f) {
      // Clique sem arrastar: entrega um elemento ja em tamanho utilizavel.
      if (f.w < EL_MIN || f.h < EL_MIN) {
        const d = f.tipo === 'texto' ? { w: 40, h: 9 } : { w: 20, h: 14 };
        f.w = Math.min(d.w, 100 - f.x);
        f.h = Math.min(d.h, 100 - f.y);
      }
      elFerramenta = null;    // uma forma por clique no botao: evita desenhar sem querer
    }
    elDrag = null;
    renderBasePreview();
  }

  function elRemover() {
    const f = elAtual();
    if (!f) return;
    baseRascunho.elementos = elLista().filter(x => x.id !== f.id);
    elSel = null;
    renderBasePreview();
  }

  function elDuplicar() {
    const f = elAtual();
    if (!f) return;
    const copia = Object.assign({}, f, {
      id: novoElId(),
      x: clampPct(f.x + 3, 0, 100 - f.w),
      y: clampPct(f.y + 3, 0, 100 - f.h),
    });
    elLista().push(copia);
    elSel = copia.id;
    renderBasePreview();
  }

  /* Ordem no array = ordem de desenho: o ultimo fica por cima. */
  function elOrdem(paraFrente) {
    const f = elAtual();
    if (!f) return;
    const lista = elLista();
    const i = lista.indexOf(f);
    if (i < 0) return;
    lista.splice(i, 1);
    if (paraFrente) lista.push(f); else lista.unshift(f);
    renderBasePreview();
  }

  /* Escreve uma propriedade no elemento selecionado e redesenha. */
  function elSet(campo, valor) {
    const f = elAtual();
    if (!f) return;
    f[campo] = valor;
    renderBasePreview();
  }

  function renderElUI() {
    const f = elAtual();
    els.baseTools.querySelectorAll('button[data-tool]').forEach(b => {
      b.classList.toggle('ativo', b.dataset.tool === elFerramenta);
    });
    els.baseCanvas.classList.toggle('desenhando', !!elFerramenta);
    els.baseElDica.textContent = elFerramenta
      ? 'Arraste na base para desenhar. Esc cancela.'
      : (f ? 'Arraste para mover, puxe os cantos para redimensionar. Setas ajustam, Delete apaga.'
        : 'Escolha uma forma acima e arraste sobre a base para criá-la.');

    els.baseProps.hidden = !f;
    if (!f) return;
    els.baseElCor.value = f.cor || EL_PADRAO.cor;
    els.baseElOp.value = f.opacidade == null ? 100 : f.opacidade;
    const ehTexto = f.tipo === 'texto';
    els.baseElTextoGrupo.hidden = !ehTexto;
    if (ehTexto) {
      if (document.activeElement !== els.baseElTexto) els.baseElTexto.value = f.texto || '';
      els.baseElTam.value = f.tamanho || EL_PADRAO.tamanho;
      els.baseElNegrito.checked = !!f.negrito;
      els.baseElAlign.value = f.align || 'left';
    }
  }

  async function aplicarBase() {
    const b = baseRascunho;
    els.baseAplicar.disabled = true;
    els.baseAplicar.textContent = 'Aplicando…';
    // Tudo vira bitmap — fundo, estilo e elementos — porque o PowerPoint não
    // aceita SVG.
    await rasterizarBase(b);
    salvarBase(b);
    els.baseAplicar.disabled = false;
    els.baseAplicar.textContent = 'Aplicar';
    fecharBase();
    renderStage();
  }

  /* ===================== Fotos dos slides ===================== */

  const fotoTag = (termo, legenda, id, n) => `[imagem: ${termo} | ${legenda}${id ? ` | @${id}#${n}` : ''}]`;

  function avisarTexto() {
    if (onChange) onChange(els.src.value);
  }

  /* Reescreve a linha da foto no texto; '' tira a foto do slide. A busca começa
     no slide atual, porque dois slides podem pedir a mesma imagem. */
  function regravarFoto(f, nova) {
    const linhas = els.src.value.split('\n');
    let slide = 0;
    const alvo = linhas.findIndex(l => {
      if (isSlideSeparator(l)) { slide += 1; return false; }
      const m = slide === current && l.match(FOTO_RE);
      return !!m && m[1] === f.termo;
    });
    if (alvo < 0) return;
    if (nova) linhas[alvo] = nova; else linhas.splice(alvo, 1);
    els.src.value = linhas.join('\n');
    update();
    avisarTexto();
  }

  /* Busca as fotos pedidas que ainda não têm imagem. O texto pode mudar no
     meio (o professor digitando): cada tag é trocada pelo que está lá na hora. */
  async function buscarFotos(sessao) {
    const re = new RegExp(FOTO_RE.source, 'gim');
    const pendentes = [...els.src.value.matchAll(re)].filter(m => !m[3]);
    if (!pendentes.length || !window.Fotos) return;
    let feitas = 0;
    const mostrar = () => { els.status.textContent = `Buscando imagens… ${feitas}/${pendentes.length}`; };
    mostrar();
    const usadas = {};
    for (const m of pendentes) {
      const termo = m[1];
      const n = usadas[termo] = (usadas[termo] ?? -1) + 1;     // termo repetido: outra foto
      const r = await Fotos.baixar(termo, n);
      if (sessao !== sessaoAberta) return;
      feitas += 1;
      mostrar();
      if (!r) continue;
      const linha = m[0].trim();
      if (!els.src.value.includes(linha)) { Imagens.remover(r.rec.id); continue; }
      imageLibrary[r.rec.id] = r.rec;
      const pos = els.src.selectionStart;
      els.src.value = els.src.value.replace(linha, () => fotoTag(termo, m[2] || '', r.rec.id, r.n));
      if (document.activeElement === els.src) els.src.setSelectionRange(pos, pos);
      update();
    }
    els.status.textContent = '';
    avisarTexto();
  }

  async function trocarFoto() {
    const f = slides[current] && slides[current].foto;
    if (!f) return;
    const noSlide = current;
    els.fotoTrocar.disabled = true;
    els.status.textContent = 'Buscando outra imagem…';
    const r = await Fotos.baixar(f.termo, f.id ? f.n + 1 : 0);
    els.fotoTrocar.disabled = false;
    els.status.textContent = r ? '' : 'Nenhuma imagem encontrada.';
    if (!r) return;
    if (current !== noSlide) { Imagens.remover(r.rec.id); return; }
    imageLibrary[r.rec.id] = r.rec;
    regravarFoto(f, fotoTag(f.termo, f.legenda, r.rec.id, r.n));
  }

  let sessaoAberta = 0;

  /* ===================== Abrir / fechar ===================== */

  function bind() {
    const $ = id => document.getElementById(id);
    els = {
      overlay: $('deck-overlay'),
      titulo: $('deck-titulo'),
      src: $('deck-src'),
      stage: $('deck-stage'),
      stageOuter: $('deck-stage-outer'),
      stageFrame: $('deck-stage-frame'),
      thumbs: $('deck-thumbs'),
      page: $('deck-page'),
      fotoTrocar: $('deck-foto-trocar'),
      fotoTirar: $('deck-foto-tirar'),
      status: $('deck-status'),
      prev: $('deck-prev'),
      next: $('deck-next'),
      pptxVivoBtn: $('deck-pptx-vivo'),
      pptxBtn: $('deck-pptx'),
      pdfBtn: $('deck-pdf'),
      sepBtn: $('deck-sep'),
      fechar: $('deck-fechar'),
      // imagens
      imgBtn: $('deck-img-btn'),
      imgInput: $('deck-img-input'),
      galeria: $('deck-galeria'),
      galeriaRow: $('deck-galeria-row'),
      // base do slide
      baseBtn: $('deck-base-btn'),
      baseModal: $('base-modal'),
      baseCanvas: $('base-canvas'),
      baseTemas: $('base-temas'),
      baseVerCapa: $('base-ver-capa'),
      baseFundo: $('base-fundo'),
      baseDestaque: $('base-destaque'),
      baseCorTitulo: $('base-cor-titulo'),
      baseCorTexto: $('base-cor-texto'),
      baseBarra: $('base-barra'),
      baseBarraPreview: $('base-barra-preview'),
      baseImgBtn: $('base-img-btn'),
      baseImgInput: $('base-img-input'),
      baseReset: $('base-reset'),
      baseAplicar: $('base-aplicar'),
      baseCancelar: $('base-cancelar'),
      baseFechar: $('base-fechar'),
      // editor de elementos da base
      baseTools: $('base-el-tools'),
      baseProps: $('base-el-props'),
      baseElCor: $('base-el-cor'),
      baseElOp: $('base-el-op'),
      baseElTextoGrupo: $('base-el-texto-grupo'),
      baseElTexto: $('base-el-texto'),
      baseElTam: $('base-el-tam'),
      baseElNegrito: $('base-el-negrito'),
      baseElAlign: $('base-el-align'),
      baseElFrente: $('base-el-frente'),
      baseElTras: $('base-el-tras'),
      baseElDup: $('base-el-dup'),
      baseElDel: $('base-el-del'),
      baseElLimpar: $('base-el-limpar'),
      baseElDica: $('base-el-dica'),
    };

    document.head.appendChild(Object.assign(document.createElement('style'), { textContent: BLOCOS_CSS }));
    const menu = $('deck-menu');
    els.overlay.addEventListener('click', e => {
      if (!e.target.closest('#deck-menu > summary')) menu.open = false;
    });
    els.fotoTrocar.addEventListener('click', trocarFoto);
    els.fotoTirar.addEventListener('click', () => {
      const f = slides[current] && slides[current].foto;
      if (f) regravarFoto(f, '');
    });

    els.src.addEventListener('input', () => {
      update();
      if (onChange) onChange(els.src.value);
    });
    // Abas Texto | Preview (só aparecem no celular; no desktop os dois ficam lado a lado).
    els.overlay.querySelectorAll('.deck-aba').forEach(b => {
      b.addEventListener('click', () => mostrarAba(b.dataset.aba));
    });
    els.prev.addEventListener('click', () => { current--; renderStage(); });
    els.next.addEventListener('click', () => { current++; renderStage(); });
    els.pdfBtn.addEventListener('click', exportPrint);
    els.pptxBtn.addEventListener('click', exportPptx);
    els.pptxVivoBtn.addEventListener('click', () => exportPptxVivo());
    els.fechar.addEventListener('click', close);

    els.sepBtn.addEventListener('click', () => {
      const raw = els.src.value;
      if (!raw.trim()) return;
      const jaTem = raw.replace(/\r\n?/g, '\n').split('\n').some(isSlideSeparator);
      if (jaTem && !confirm('O texto já tem separadores. Adicionar mais quebras automáticas mesmo assim?')) return;
      const novo = autoSplitToText(raw);
      const qtd = novo.split('\n').filter(isSlideSeparator).length + 1;
      if (qtd < 2) { alert('Não consegui identificar títulos de slide neste texto.'); return; }
      els.src.value = novo;
      current = 0;
      update();
      if (onChange) onChange(novo);
      alert(`Separadores inseridos: ${qtd} slides.\n\nConfira o texto — os --- foram deduzidos pelo formato, então algum pode precisar ser movido ou apagado.`);
    });

    // --- imagens ---
    els.imgBtn.addEventListener('click', () => els.imgInput.click());
    els.imgInput.addEventListener('change', async e => {
      const files = Array.from(e.target.files || []);
      e.target.value = '';
      if (files.length) await adicionarImagens(files);
    });

    // --- base do slide ---
    els.baseBtn.addEventListener('click', abrirBase);
    els.baseCancelar.addEventListener('click', fecharBase);
    els.baseFechar.addEventListener('click', fecharBase);
    els.baseAplicar.addEventListener('click', aplicarBase);
    [els.baseFundo, els.baseDestaque, els.baseCorTitulo,
      els.baseCorTexto, els.baseBarra].forEach(el => {
      // As miniaturas usam as cores atuais: mudou a cor, a galeria acompanha.
      const aplicar = () => { lerControles(); renderTemas(); renderBasePreview(); };
      el.addEventListener('input', aplicar);
      el.addEventListener('change', aplicar);
    });
    els.baseVerCapa.addEventListener('change', renderBasePreview);
    els.baseTemas.addEventListener('click', e => {
      const card = e.target.closest('.tema-card');
      if (!card) return;
      if (card.dataset.tema) escolherTema(card.dataset.tema);
      else if (card.dataset.forma) escolherForma(card.dataset.forma);
    });
    els.baseImgBtn.addEventListener('click', () => els.baseImgInput.click());
    els.baseImgInput.addEventListener('change', async e => {
      const file = (e.target.files || [])[0];
      e.target.value = '';
      if (!file) return;
      const rec = await Imagens.adicionar(file);
      if (!rec) { alert('Não foi possível ler esta imagem.'); return; }
      // A imagem de fundo não entra na galeria: ela é a base, não um elemento do slide.
      Imagens.remover(rec.id);
      baseRascunho.origem = 'imagem';
      // A crua fica separada: `png` passa a ser a composicao com os elementos.
      baseRascunho.imgPng = rec.dataUrl;
      baseRascunho.png = rec.dataUrl;
      els.baseVerCapa.checked = false;
      renderTemas();
      renderBasePreview();
    });
    els.baseReset.addEventListener('click', () => {
      baseRascunho = { ...Storage.BASE_PADRAO, elementos: [] };
      elFerramenta = null;
      elSel = null;
      els.baseFundo.value = baseRascunho.fundo;
      els.baseDestaque.value = baseRascunho.destaque;
      els.baseCorTitulo.value = baseRascunho.corTitulo;
      els.baseCorTexto.value = baseRascunho.corTexto;
      els.baseBarra.checked = baseRascunho.barra;
      els.baseVerCapa.checked = false;
      renderTemas();
      renderBasePreview();
    });


    // --- elementos da base ---
    els.baseTools.addEventListener('click', e => {
      const b = e.target.closest('button[data-tool]');
      if (!b) return;
      elFerramenta = elFerramenta === b.dataset.tool ? null : b.dataset.tool;
      renderElUI();
    });
    els.baseCanvas.addEventListener('pointerdown', elPointerDown);
    els.baseCanvas.addEventListener('pointermove', elPointerMove);
    els.baseCanvas.addEventListener('pointerup', elPointerUp);
    els.baseCanvas.addEventListener('pointercancel', elPointerUp);

    els.baseElCor.addEventListener('input', () => elSet('cor', els.baseElCor.value));
    els.baseElOp.addEventListener('input', () => elSet('opacidade', +els.baseElOp.value));
    els.baseElTexto.addEventListener('input', () => elSet('texto', els.baseElTexto.value));
    els.baseElTam.addEventListener('input', () => elSet('tamanho', +els.baseElTam.value));
    els.baseElNegrito.addEventListener('change', () => elSet('negrito', els.baseElNegrito.checked));
    els.baseElAlign.addEventListener('change', () => elSet('align', els.baseElAlign.value));
    els.baseElFrente.addEventListener('click', () => elOrdem(true));
    els.baseElTras.addEventListener('click', () => elOrdem(false));
    els.baseElDup.addEventListener('click', elDuplicar);
    els.baseElDel.addEventListener('click', elRemover);
    els.baseElLimpar.addEventListener('click', () => {
      if (!elLista().length) return;
      if (!confirm('Apagar todos os elementos desenhados na base?')) return;
      baseRascunho.elementos = [];
      elSel = null;
      renderBasePreview();
    });

    // O tamanho do texto e calculado em px a partir da altura da base: mudou o
    // tamanho da janela, os elementos precisam ser redesenhados.
    if (window.ResizeObserver) {
      new ResizeObserver(() => { if (baseRascunho) renderBasePreview(); }).observe(els.baseCanvas);
    }

    window.addEventListener('resize', requestScaleStage);
    if (window.ResizeObserver) new ResizeObserver(requestScaleStage).observe(els.stageOuter);
    document.addEventListener('keydown', e => {
      if (els.overlay.hidden) return;
      if (!els.baseModal.hidden) {                   // painel da base abre na frente
        if (e.key === 'Escape') {
          // Esc desfaz uma camada por vez: ferramenta, selecao, painel.
          if (elFerramenta) { elFerramenta = null; renderElUI(); }
          else if (elSel) { elSel = null; renderBasePreview(); }
          else fecharBase();
          return;
        }
        if (/^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '')) return;
        const sel = elAtual();
        if (!sel) return;
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); elRemover(); return; }
        const passo = e.shiftKey ? 5 : 0.5;
        const mov = {
          ArrowLeft: [-passo, 0], ArrowRight: [passo, 0],
          ArrowUp: [0, -passo], ArrowDown: [0, passo],
        }[e.key];
        if (mov) {
          e.preventDefault();
          sel.x = clampPct(sel.x + mov[0], 0, 100 - sel.w);
          sel.y = clampPct(sel.y + mov[1], 0, 100 - sel.h);
          renderBasePreview();
        }
        return;
      }
      if (e.target === els.src) return;              // digitando: setas andam no texto
      if (e.key === 'Escape') { close(); return; }
      if (e.key === 'ArrowRight' || e.key === 'PageDown') { current++; renderStage(); }
      if (e.key === 'ArrowLeft' || e.key === 'PageUp') { current--; renderStage(); }
    });
  }

  function mostrarAba(aba) {
    els.overlay.querySelector('.deck-main').dataset.aba = aba;
    els.overlay.querySelectorAll('.deck-aba').forEach(b => {
      b.classList.toggle('ativa', b.dataset.aba === aba);
      b.setAttribute('aria-selected', b.dataset.aba === aba);
    });
    if (aba === 'preview') { lastScale = -1; requestScaleStage(); }
  }

  async function open(texto, opts) {
    if (!els) bind();
    // No celular abre na preview e com a ajuda de formatação recolhida.
    const celular = matchMedia('(max-width: 860px)').matches;
    document.getElementById('deck-hint').open = !celular;
    mostrarAba('preview');
    const o = opts || {};
    const sessao = ++sessaoAberta;
    els.status.textContent = '';
    titulo = o.titulo || 'Slides';
    temaApresentacao = o.tema || '';
    els.pptxVivoBtn.hidden = temaApresentacao === 'vivo';
    onChange = o.onChange || null;
    await garantirBasePng();
    base = Storage.getBase();
    els.titulo.textContent = titulo;
    els.src.value = texto || '';
    current = 0;
    els.overlay.hidden = false;
    lastScale = -1;
    update();
    requestScaleStage();

    /* As imagens vêm do IndexedDB (assíncrono): a preview aparece na hora com
       o texto e se completa quando elas chegam. */
    imageLibrary = await Imagens.carregar(idsNoTexto(texto));
    montarGaleria();
    update();
    buscarFotos(sessao);
  }

  function close() {
    sessaoAberta += 1;
    if (els) {
      els.overlay.hidden = true;
      els.baseModal.hidden = true;
    }
    onChange = null;
  }

  return { open, close, parseSlides, idsNoTexto, exportPrint, exportPptx, pptxBlob, aplicarTema, usarImagemBase, baseInfo };
})();
