/* Fluxos guiados: cada função transforma os campos do formulário em prompt.
   O professor nunca vê nem escreve isso. */

const Prompts = {
  /* Regras de linguagem fixas: material didático, não material técnico.
     Sem elas o modelo copia o registro do texto que recebe — e o que ele
     recebe é jargão de PDT. */
  REGRAS_LINGUAGEM: `Escreva para quem está começando no assunto:
- Apresente a IDEIA antes do NOME: explique o conceito com uma situação concreta do dia a dia e só depois diga como ele se chama.
- Todo termo técnico e toda sigla ganham explicação em linguagem simples na primeira vez que aparecem; sigla sempre expandida por extenso.
- Se um tópico depende de um pré-requisito, ensine o pré-requisito em duas ou três linhas em vez de supor que o aluno já sabe.
- Frases curtas e diretas. Prefira a palavra comum à palavra sofisticada.
- Um conceito novo por vez, cada um seguido de um exemplo concreto.
- Nenhuma definição sozinha: definição sempre acompanhada de exemplo ou analogia.
- Suponha que o aluno NUNCA ouviu falar do assunto. Nada de "como você já sabe", "basicamente", "simplesmente" ou "é óbvio que".`,

  /* System prompt: base didática usada em toda geração. */
  buildSystem() {
    return `Você é um assistente pedagógico que escreve materiais didáticos para professores brasileiros.
Responda sempre em português do Brasil, em Markdown bem formatado, pronto para impressão.

## Para quem você escreve
${this.REGRAS_LINGUAGEM}

## Como você escreve
- O material é para o ALUNO ler e entender sozinho. Nada de meta-instruções do tipo "o professor deve...".
- Priorize COMPREENSÃO sobre completude: é melhor o aluno entender bem cinco pontos do que ler dez sem entender.
- Use exemplos concretos e brasileiros, do cotidiano ou do mundo do trabalho do curso.
- Sem enrolação, sem frases de efeito, sem repetir o que já foi dito.
- Quando o pedido especificar um formato curto (listas, tópicos, tabelas, slides), estas regras valem para a ESCOLHA DAS PALAVRAS, não para alongar o texto: mantenha o formato pedido.
- Se o pedido informar um público ou nível próprio, ele prevalece sobre o perfil padrão acima.
- Entregue o material pronto para uso em sala, sem necessidade de edição.`;
  },

  /* Necessidades oferecidas no formulário da aula. */
  NECESSIDADES: [
    'TDAH',
    'Dislexia',
    'TEA (Transtorno do Espectro Autista)',
    'Deficiência intelectual',
    'Baixa visão',
    'Surdez / deficiência auditiva',
    'Discalculia',
    'Altas habilidades / superdotação',
    'Baixa proficiência em leitura',
  ],

  /* Lista de adaptações pedidas no formulário, normalizada. */
  adaptacoes(d) {
    const a = d && d.adaptacoes;
    if (Array.isArray(a)) return a.filter(Boolean);
    return a ? [String(a)] : [];
  },

  /* Bloco de adaptação inclusiva anexado a QUALQUER material.
     A adaptação é pedida uma vez, na geração da aula, e acompanha os materiais
     derivados dela — atividade, prova e slides saem já adaptados. */
  blocoAdaptacao(d, opts) {
    const lista = this.adaptacoes(d);
    if (!lista.length && !(d.adaptobs || '').trim()) return '';
    // Nos slides a seção final quebraria o formato (viraria um slide torto):
    // o texto vai direto para o gerador, que lê cada bloco como um slide.
    const resumo = (opts && opts.semResumo)
      ? ''
      : `
- Ao final do material, acrescente a seção **O que foi adaptado e por quê** — lista curta ligando cada escolha à necessidade atendida.`;
    return `

ADAPTAÇÃO INCLUSIVA — obrigatória neste material${lista.length ? `
Adapte para estudantes com: ${lista.join(', ')}.` : ''}${(d.adaptobs || '').trim() ? `
Contexto adicional da turma/aluno: ${d.adaptobs.trim()}` : ''}
- Mantenha os objetivos de aprendizagem e o conteúdo essencial — adapte a FORMA, não rebaixe o conteúdo.
- Aplique estratégias específicas para essas necessidades: linguagem e vocabulário, estrutura e layout, segmentação das tarefas em passos curtos, apoios visuais, clareza das instruções, tempo e forma de avaliação.${resumo}`;
  },

  /* ===== Slides: quantidade e densidade escolhidas pelo professor =====
     Professor iniciante precisa de slide que sustente a fala; professor
     experiente prefere tela limpa. A escolha é feita na hora de gerar. */
  SLIDES_DENSIDADES: {
    enxuto: {
      palavras: 35,
      lista: 'No máximo 5 itens por slide, cada um com no máximo 12 palavras.',
      conteudo: `- Cada slide cabe numa tela projetada: pouco texto, frase curta, um conceito por slide. O que não couber vira um segundo slide com o mesmo tema.
- LIMITE DE TELA: no máximo 35 palavras por slide. Nada de parágrafo longo — o professor fala o resto.`,
    },
    equilibrado: {
      palavras: 60,
      lista: 'No máximo 5 itens por slide, cada um com no máximo 14 palavras.',
      conteudo: `- Cada slide de conteúdo traz os tópicos e, abaixo, um parágrafo curto (1 a 2 linhas) que explica ou exemplifica o ponto principal.
- Um conceito por slide. LIMITE DE TELA: no máximo 60 palavras por slide — o que não couber vira um segundo slide com o mesmo tema.`,
    },
    detalhado: {
      palavras: 90,
      lista: 'No máximo 6 itens por slide, cada um com no máximo 16 palavras.',
      conteudo: `- Cada slide de conteúdo precisa dar ao professor O QUE FALAR: depois dos tópicos, escreva um parágrafo de 2 a 4 linhas explicando o conceito em linguagem simples e, em outro parágrafo curto, um exemplo concreto do cotidiano ou do mundo do trabalho.
- Escreva as definições por extenso e explique ali mesmo, no slide, todo termo técnico e toda sigla — quem conduz a aula está dando esse conteúdo pela primeira vez.
- Um conceito por slide, mesmo assim. LIMITE DE TELA: no máximo 90 palavras por slide. Passou disso, divida em dois slides com o MESMO título, sem numerar — nada de \`(1/2)\`, \`(2/2)\`, "parte 1" ou "continuação" no título — e nunca encolha a explicação para caber.`,
    },
  },

  /* Densidade pedida; sem escolha, mantém o comportamento antigo (enxuto). */
  slidesDensidade(d) {
    return this.SLIDES_DENSIDADES[(d && d.densidade) || ''] || this.SLIDES_DENSIDADES.enxuto;
  },

  /* Mínimo de slides pedido. 0 = professor não informou. */
  slidesMinimo(d) {
    const n = parseInt(d && d.minSlides, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 60) : 0;
  },

  /* Bloco CONTEÚDO dos slides: quantidade + densidade. */
  regraSlides(d) {
    const min = this.slidesMinimo(d);
    const qtd = min
      ? `- Gere NO MÍNIMO ${min} slides, contando a capa. Pode passar disso se o conteúdo pedir, nunca ficar abaixo: faltando slide, quebre os temas mais densos em partes em vez de inchar um slide.`
      : '- Gere de 10 a 14 slides.';
    return `${qtd}
${this.slidesDensidade(d).conteudo}`;
  },

  /* Referência da UC no prompt.

     Sem ela o modelo preenche o que não sabe com conteúdo plausível — e quem
     está começando não tem como detectar. As regras abaixo existem porque a
     referência tem duas armadilhas: ela cobre a UC inteira (o modelo tenta dar
     tudo numa aula só) e é escrita em jargão de PDT (o modelo copia o registro). */
  blocoReferencia(d) {
    const t = ((d && d.referencia) || '').trim();
    if (!t) return '';
    return `

=== REFERÊNCIA DA UC (ementa, PDT ou material de origem) ===
${t}
=== FIM DA REFERÊNCIA ===

Como usar a referência:
- Ela é a FONTE desta UC: terminologia, definições e recorte do conteúdo saem daí. Não invente conteúdo fora do que ela delimita.
- Ela cobre a UC INTEIRA, não a aula de hoje. Quem diz qual pedaço dela vira esta aula é o PEDIDO DO PROFESSOR — não tente cobrir a referência toda.
- Se o pedido trouxer algo que a referência não menciona, ensine assim mesmo, sem ampliar o escopo por conta própria.
- Ela é fonte, NÃO é modelo de escrita: não copie competências, indicadores nem o jargão do documento. O aluno lê a sua explicação, não o PDT.`;
  },

  /* ===== Dimensionamento da aula pelo tempo =====
     "Dimensione para ocupar 2h30" é adjetivo, e adjetivo o modelo ignora: saía
     aula de 40 minutos com rótulo de 2h30. Estes números saem da duração que o
     professor já informou — nenhum campo novo no formulário. */
  DIM_MIN_POR_SECAO: 25,      // minutos de aula que uma seção de conteúdo ocupa
  DIM_MIN_POR_EXERCICIO: 15,  // minutos por exercício de verificação
  DIM_FATIA_MOLDURA: 0.15,    // do tempo total: retomada inicial + fechamento

  /* Duração em minutos a partir do campo livre: "2h30", "1h40", "90min",
     "2,5h", "45". O que não der para ler devolve 0 e cai na regra antiga. */
  minutos(carga) {
    const t = String(carga || '').toLowerCase().replace(/,/g, '.').trim();
    if (!t) return 0;
    const comHora = t.match(/(\d+(?:\.\d+)?) *h(?:oras?)? *(\d{1,2})?/);
    if (comHora) {
      return Math.round(parseFloat(comHora[1]) * 60) + (parseInt(comHora[2], 10) || 0);
    }
    const comMinuto = t.match(/(\d+) *(?:min|minutos?|m\b)/);
    if (comMinuto) return parseInt(comMinuto[1], 10);
    // Número solto: só vale como minutos se for grande — "3" tanto pode ser
    // 3 horas quanto 3 aulas, e chutar errado estraga o dimensionamento.
    const solto = t.match(/^(\d+)$/);
    if (solto) { const n = parseInt(solto[1], 10); return n >= 20 ? n : 0; }
    return 0;
  },

  /* Quantidades mínimas para a aula caber no tempo. null = duração ilegível. */
  dimensao(carga) {
    const min = this.minutos(carga);
    if (!min) return null;
    const util = min * (1 - this.DIM_FATIA_MOLDURA);
    return {
      secoes: Math.max(2, Math.min(10, Math.round(util / this.DIM_MIN_POR_SECAO))),
      exercicios: Math.max(3, Math.min(15, Math.round(util / this.DIM_MIN_POR_EXERCICIO))),
    };
  },

  aula(d) {
    // Aulas vizinhas (vêm preenchidas da Agenda): sem elas o modelo INVENTA o
    // que foi visto antes, e cada aula sai desconectada da anterior.
    // Os tópicos vêm da Agenda (Cronograma.topicos): sem eles o modelo só sabe
    // o TÍTULO da aula vizinha e chuta o que ela cobriu.
    const secoesDela = (t, verbo) => (t || '').trim() ? `
  Seções que ela ${verbo}: ${t.trim()}` : '';
    const vizinhas = [
      d.aulaanterior
        ? `- Aula anterior (já dada): ${d.aulaanterior}${secoesDela(d.aulaanteriortopicos, 'cobriu')}` : '',
      d.aulaproxima
        ? `- Próxima aula (ainda não dada): ${d.aulaproxima}${secoesDela(d.aulaproximatopicos, 'vai cobrir')}` : '',
    ].filter(Boolean).join('\n');
    const abertura = d.abertura === 'sim' || d.abertura === true;
    const dim = this.dimensao(d.carga);
    const semExercicios = d.semExercicios || d.formatoAula === 'expositiva';

    return `Gere a AULA COMPLETA, pronta para ser ministrada: o CONTEÚDO em si que será ensinado. NÃO é um plano de aula, NÃO é um roteiro de instruções ao professor. É o material da aula — explicações, definições, exemplos, tabelas e atividades — desenvolvido para preencher todo o tempo da aula.

- Duração total da aula: ${d.carga}
${d.tempos ? `- Distribuição interna: ${d.tempos.abertura} min de abertura, ${d.tempos.conteudo} min de conteúdo e ${d.tempos.fechamento} min de fechamento.` : ''}
${vizinhas}

O professor descreveu assim a aula que quer. Siga este pedido como escopo — o que ele pediu entra, o que ele não pediu fica de fora. Se o pedido trouxer disciplina, público ou tópicos, use-os; se não trouxer, deduza do próprio texto e siga em frente sem pedir esclarecimento:
=== PEDIDO DO PROFESSOR ===
${(d.pedido || '').trim()}
=== FIM DO PEDIDO ===${this.blocoReferencia(d)}

Regras:
- Comece com o **título da aula** e 2–3 linhas de objetivos de aprendizagem.
- Divida a aula em SEÇÕES na ordem em que serão trabalhadas, com título temático, ex.: \`## Levantamento de Requisitos\`.
- NADA DE TEMPO NO MATERIAL: não escreva minutos, horas, duração, "tempo estimado" nem cronograma — em título nenhum, no corpo nenhum, em tabela nenhuma. A duração serve só para você dimensionar o material; o aluno não vê relógio.
- CAMINHO DE CADA CONCEITO NOVO, nesta ordem: ${semExercicios ? '(1) uma situação do dia a dia em que ele aparece' : '(1) uma pergunta que o aluno consegue responder só com a experiência de vida, sem estudar antes'}; (2) uma analogia com algo conhecido; (3) o nome técnico e a definição em uma ou duas frases; (4) um exemplo resolvido passo a passo; (5) o erro que quem está começando costuma cometer e como evitar${semExercicios ? '' : '; (6) uma verificação rápida, com a resposta logo abaixo'}. Escreva isso como texto corrido e natural, sem numerar nem rotular as etapas.
- PRÉ-REQUISITOS: se o tema depende de algo que um iniciante não sabe, ensine esse básico numa seção curta ANTES do primeiro conceito.
- CÓDIGO E COMANDOS: só quando o assunto pedir (programação, terminal, banco de dados, configuração de equipamento). Exemplo curto e completo, que funcione se copiado, em bloco com a linguagem indicada, comentários em português e, logo depois, o resultado que aparece na tela e a explicação linha a linha.
- Feche com a seção \`## Glossário\`: tabela com os termos técnicos da aula e o significado de cada um em linguagem do dia a dia.
- Em cada seção, ENTREGUE O CONTEÚDO de fato: explique o conceito de forma didática, com exemplos concretos do cotidiano e tabelas quando ajudarem. Escreva o material que o aluno vê/estuda — nada de "o professor deve...", nada de meta-instruções.
- ${semExercicios ? 'Faça uma exposição com exemplos comentados. Exclua atividades, exercícios e perguntas para resposta dos alunos.' : 'Inclua uma atividade prática e uma verificação de aprendizagem.'}
- TAMANHO DO MATERIAL${dim ? ` — mínimos calculados para ${d.carga} de aula` : ''}: ${dim ? `${dim.secoes} seções de conteúdo, 2 exemplos concretos para cada conceito novo${semExercicios ? '' : ` e ${dim.exercicios} exercícios somando a atividade prática e a verificação`}. São pisos: passe deles se o tema pedir, nunca fique abaixo.` : `dimensione a profundidade e a quantidade de exemplos${semExercicios ? '' : ' e exercícios'} para preencher toda a aula (${d.carga}).`}
- ${abertura ? 'Esta é a abertura da unidade: comece apresentando o tema novo e situando o aluno no percurso do curso.' : (d.aulaanterior ? 'Comece retomando em poucas linhas o que foi visto na aula anterior, citando-a pelo título.' : 'Comece retomando em poucas linhas a base necessária para o tema.')}
- Termine ${d.aulaproxima ? 'conectando com a próxima aula, citando-a pelo título' : 'com uma síntese e uma ponte para o próximo tema'}.${vizinhas ? `
- CONTINUIDADE: as seções listadas acima são o que a turma JÁ viu (aula anterior) e o que ainda vai ver (próxima aula). Trate o que já foi dado como conhecido — retome em uma frase, não reensine — e não entre no conteúdo reservado à próxima aula. A retomada e a ponte final citam essas aulas pelo título, nunca temas inventados.` : ''}${this.blocoAdaptacao(d)}`;
  },

  /* Rótulo curto do pedido, para o título do histórico e para a Agenda.
     A primeira linha costuma ser a frase que descreve a aula. */
  resumoPedido(texto) {
    const linha = (texto || '').split(/\r?\n/).map(l => l.trim()).find(Boolean) || '';
    const limpa = linha.replace(/^[-*#>\s]+/, '');
    return limpa.length > 70 ? limpa.slice(0, 70).trimEnd() + '…' : limpa;
  },

  /* Retomada de um material incompleto. Dois casos, com instruções diferentes:
     a resposta foi CORTADA no limite de tamanho (pode ter parado no meio de uma
     frase) ou o modelo PAROU sozinho antes de entregar tudo o que foi pedido
     (o texto termina inteiro, só falta o resto). */
  continuar(tipo, textoParcial, info) {
    const faltam = (info && info.faltam) || 0;
    const motivo = faltam
      ? `O material abaixo (${this.labels[tipo] || tipo}) está incompleto: você parou antes do fim e ainda faltam cerca de ${faltam} ${faltam === 1 ? 'slide' : 'slides'}.`
      : `O material abaixo (${this.labels[tipo] || tipo}) foi cortado no meio porque a resposta atingiu o limite de tamanho.`;
    // Nos slides a emenda é literal: sem o `---`, a continuação cola dentro do
    // último slide e o gerador junta tudo numa tela só.
    const formato = tipo === 'slides'
      ? `
- Formato dos slides: cada slide separado por uma linha com APENAS \`---\`; a primeira linha do slide é o título em texto puro; listas com \`- \`; destaques com \`**negrito**\`.
- Continue usando os mesmos recursos do material acima: linha \`[icone: nome]\` abaixo do título, cards, etapas numeradas, \`> pergunta\`, \`[comparar]\`, \`[imagem: …]\`, \`[diagrama]\`, \`[caixas: …]\` e blocos de código com linguagem${/\[mascote:/i.test(textoParcial || '') ? ', e a linha `[mascote: pose]` em cada slide de conteúdo' : ''}.
- ${faltam
    ? 'O último slide acima está completo: comece sua resposta com uma linha contendo apenas `---` e siga com os slides que faltam.'
    : 'Se o último slide acima ficou pela metade, termine-o primeiro (sem repetir o título) e só então abra o próximo com `---`.'}
- Siga a sequência do material: não volte a temas já apresentados e feche a apresentação com o slide de encerramento.`
      : `
- Mantenha o mesmo formato, o mesmo nível de linguagem e a mesma numeração.`;

    return `${motivo}

Continue EXATAMENTE de onde parou:
- Não repita nada do que já está escrito e não reescreva o começo.${faltam ? '' : `
- Se a última linha estiver incompleta, complete-a — o texto será emendado direto no final.`}
- Não escreva nenhuma introdução, aviso ou comentário: só a continuação do material.${formato}

=== MATERIAL ATÉ AQUI ===
${textoParcial}
=== FIM ===`;
  },
};

/* Título curto para o histórico. */
Prompts.titulo = {
  aula: d => `Aula: ${d.tema || Prompts.resumoPedido(d.pedido) || 'sem tema'}`,
  atividade: d => `Atividade: ${d.tema || d.disciplina || ''}`.trim(),
  prova: d => `Prova: ${d.tema || d.disciplina || ''}`.trim(),
  slides: d => `Slides: ${d.tema || d.disciplina || ''}`.trim(),
};

Prompts.labels = {
  aula: '📚 Aula',
  atividade: '📝 Atividade',
  prova: '📄 Prova',
  slides: '📽️ Slides',

  /* Tipos das versões antigas do app: não é possível gerar nem encadear a
     partir deles, mas o histórico salvo no navegador continua abrindo. */
  plano: '📚 Aula',
  curso: '📋 Plano de Curso',
  situacao: '🧩 Situação de Aprendizagem',
  rubrica: '📊 Critérios de Avaliação',
  roteiro: '🎬 Roteiro de Aula',
  adaptar: '♿ Adaptação Inclusiva',
};

/* ===== Encadeamento: gerar um material a partir da aula pronta ===== */

/* Regras de formatação do material-alvo, sem depender de campos de formulário. */
const CHAIN_RULES = {
  /* O formato das questões e o título "## Gabarito" são fixos de propósito:
     é por eles que o app separa a folha do aluno do gabarito e monta as
     versões embaralhadas da prova. */
  atividade: `Crie uma atividade de fixação coerente com o material base.
- Comece com título, objetivo da atividade e tempo estimado.
- 8 a 10 questões, variando entre múltipla escolha (A–D), dissertativa e verdadeiro/falso.
- Cada questão começa numa linha própria, exatamente assim: **Questão N** — e o enunciado vem na linha seguinte.
- Nas de múltipla escolha, escreva CADA alternativa em sua própria linha (A), B), C)...), uma por linha.
- Ao final, crie a seção com o título exato \`## Gabarito\` e, dentro dela, a resposta e uma breve justificativa de cada questão. Nada de respostas antes dessa seção.`,

  prova: `Crie uma prova formal de múltipla escolha coerente com o material base.
- Comece com cabeçalho (linhas para nome, turma e data) e instruções breves.
- 10 questões, 5 alternativas (A–E), apenas uma correta, distratores plausíveis.
- Cada questão começa numa linha própria, exatamente assim: **Questão N** (X pontos) — e o enunciado vem na linha seguinte.
- Escreva CADA alternativa em sua própria linha (A), B), C), D), E)), uma por linha.
- Distribua a pontuação (total 10 pontos).
- Ao final, crie a seção com o título exato \`## Gabarito\` e, dentro dela, uma tabela \`| Questão | Resposta | Justificativa |\` com uma linha por questão (número da questão e a letra correta). Nada de respostas antes dessa seção.`,

  /* O texto vai direto para o editor de slides (js/slides.js), que separa os
     slides pelo `---` e lê a PRIMEIRA LINHA do bloco como título. Qualquer
     desvio do formato vira slide errado — por isso as regras são literais. */
  slides: d => `Crie os SLIDES de uma apresentação de aula, em texto puro.

${Prompts.formatoSlides(d)}

CONTEÚDO:
- Converta a aula do material base em slides, preservando a sequência das seções, para uma turma que NUNCA viu o assunto:
  1. Capa, com \`[subtitulo: …]\`, \`[etiquetas: …]\` e imagem.
  2. "O que você vai aprender hoje?", com etapas numeradas.
  3. Para cada tema principal: um slide de abertura de capítulo; uma pergunta ou situação do dia a dia ANTES da definição; a analogia; a definição curta com o nome técnico; um exemplo concreto.
  4. Um slide de "Erros comuns" ou "Não confunda", com \`[comparar]\`.
  5. Um slide de atividade ou pergunta para a turma.
  6. "O que você aprendeu", com as ideias principais, e um slide final com o glossário em tabela (até 5 termos).
- Com menos de 12 slides, dispense as aberturas de capítulo e fique com o essencial de cada item. Se o material base for só expositivo, sem exercícios, não crie o slide de atividade.
- Varie o formato: nunca dois slides seguidos só com lista de tópicos.
${Prompts.regraSlides(d)}
${Prompts.ICONES_SLIDES}
${Prompts.mascoteSlides(d)}
${Prompts.EXEMPLO_SLIDES}`,
};

/* Ícone ao lado do título, em todos os estilos (js/icones.js). Nome fora da
   lista local é buscado no Lucide (Iconify). */
Prompts.ICONES_SLIDES = `
ÍCONES: em cada slide, inclusive na capa e nas aberturas de capítulo, escreva logo abaixo do título uma linha com o ícone que combina com o assunto, ex.: \`[icone: rede]\`. Prefira um destes nomes; se nenhum servir, use o nome em inglês de um ícone do Lucide (lucide.dev), em minúsculas com hífen, ex.: \`[icone: graduation-cap]\`, \`[icone: flask-conical]\`. Nomes locais: livro, rede, escudo, raio, alvo, ideia, codigo, terminal, banco, nuvem, cadeado, chave, engrenagem, grafico, pessoas, relogio, calendario, pergunta, alerta, check, lupa, computador, celular, mundo, pasta, lista, foguete, trofeu, mensagem, estrela, roteador, servidor, switch, wifi, antena, firewall, impressora, notebook, usuario, email, documento, dinheiro, predio, maleta, telefone, carrinho, fala, altofalante, microfone, bandeira, teclado, mouse, pendrive, hd, caneta. Escolha o que combina com a matéria (ex.: idiomas → fala, altofalante, bandeira; administrativo → documento, dinheiro, predio, maleta; informática básica → teclado, mouse, pendrive, hd).
- LOGOS: para falar de um produto ou tecnologia conhecida, use o logotipo com \`logo-\` e o nome, ex.: \`[icone: logo-python]\`, \`[icone: logo-cisco]\`, \`[icone: logo-mysql]\`.
- CAPA E CAPÍTULOS: a capa pode ter, abaixo do título, \`[subtitulo: frase curta]\` e \`[etiquetas: Disciplina | Iniciantes]\`. A abertura de capítulo é um slide só com o título do tema e a linha \`[capitulo: Capítulo 1]\`, sem nenhum texto no corpo.
- IMAGEM: quando VER a coisa real ajuda a entender (equipamento, peça, lugar, objeto, processo), acrescente \`[imagem: termo em inglês | legenda em português]\` numa linha própria. O termo é uma busca num banco de fotos: 2 a 4 palavras em inglês, concretas e específicas, ex.: \`[imagem: ethernet cable connector | Conector RJ-45]\`. Não peça foto de ideia abstrata (sucesso, aprendizagem), de tela de programa nem de pessoa real pelo nome. Use na capa, nas aberturas de capítulo e em 1 a cada 3 slides de conteúdo, no máximo uma por slide. A foto ocupa um terço da largura: NÃO use em slide com tabela, código, diagrama, \`[comparar]\` ou mais de 4 cards.
- ETAPAS: para passos em ordem ou o roteiro da aula, use de 2 a 6 linhas numeradas, cada uma com título curto em negrito e até 12 palavras, ex.: \`1. **Ligar o cabo** — Encaixe o conector até ouvir o clique\`.
- PERGUNTA: para fazer a turma pensar antes da explicação, comece a linha com \`> \`, ex.: \`> O que acontece quando você digita um site e aperta Enter?\`.
- COMPARAR: para duas ideias que se confundem, use \`[comparar]\` e, coladas nas linhas seguintes, 2 colunas com título em negrito e até 4 itens curtos cada. Exemplo:
[comparar]
**Com cabo**
- Mais estável
- Precisa de fio até a mesa
**Sem fio**
- Mais prático
- O sinal perde força com paredes
- AVISO: um parágrafo que começa com \`Importante:\`, \`Dica:\` ou \`Atenção:\` vira caixa de destaque.
- DIAGRAMA: quando o assunto for uma estrutura ou fluxo que se entende melhor desenhando (topologia de rede, cliente e servidor, etapas ligadas, arquitetura), em vez de descrever em texto monte um diagrama de 2 a 8 elementos. Formato EXATO, todas as linhas coladas (sem linha em branco no meio): primeiro \`[diagrama]\`, depois um elemento por linha \`id: icone "Rótulo"\` (id curto sem espaço; icone da lista acima), depois uma ligação por linha: \`a - b\` (cabo), \`a -> b\` (seta) ou \`a <-> b\` (seta dupla). Exemplo:
[diagrama]
pc1: computador "PC 1"
pc2: notebook "Notebook"
sw: switch "Switch"
rt: roteador "Roteador"
net: nuvem "Internet"
pc1 - sw
pc2 - sw
sw - rt
rt - net
- CAIXAS: para estruturas de dados e valores (vetor/array, lista ligada, pilha), use \`[caixas: vetor]\`, \`[caixas: lista]\` ou \`[caixas: pilha]\` e, nas linhas seguintes (coladas), os valores separados por \`|\`, com rótulo opcional antes de dois-pontos. Vetor mostra os índices; lista mostra ponteiros até \`null\`; pilha vem do topo para a base e aceita uma linha só. Máximo 10 valores no vetor, 6 na lista e na pilha. Exemplo:
[caixas: vetor]
notas: 7 | 9 | 5 | 10
- CÓDIGO: só quando o assunto pedir (programação, terminal, banco de dados, configuração de equipamento). Bloco com a linguagem e, se fizer sentido, o nome do arquivo, ex.: \`\`\`python main.py. Até 10 linhas de até 60 caracteres, com comentários curtos em português; programa maior vira vários slides. Para apontar as linhas que importam, ponha os números entre chaves: \`\`\`python main.py {2,4}. Mostre o que aparece na tela ao rodar num segundo bloco, \`\`\`saida, e explique em um parágrafo o que as linhas destacadas fazem. Use \`\`\`cisco para comandos de switch e roteador, \`\`\`powershell ou \`\`\`bash para terminal. Nunca invente a saída de um comando: na dúvida, não mostre.
No máximo um diagrama ou bloco de caixas por slide; pode vir acompanhado de um parágrafo curto de explicação depois dele (separado por linha em branco).
- CARDS: quando o slide compara ou apresenta de 2 a 6 itens paralelos (vantagens, tipos, etapas), faça uma lista em que CADA item começa com ícone, título curto em negrito e descrição de até 10 palavras, ex.: \`- [icone: escudo] **Segurança** — Isola setores e limita ataques\`. Use no máximo um bloco de cards por slide.
`;

/* Estilo "Dev Sobrevivente" (js/temas.js): o modelo escolhe a pose do mascote
   de cada slide. A linha some do texto nos outros estilos (js/slides.js), então
   trocar de estilo depois não deixa nada escrito no slide. */
Prompts.mascoteSlides = d => (d && d.tema === 'dev') ? `
MASCOTE: os slides têm um mascote ao lado do texto. Em cada slide de conteúdo, escolha a pose que combina com ele e escreva-a numa linha própria, logo abaixo do título:
- \`[mascote: explicando]\` conceito; \`[mascote: pensando]\` pergunta ou reflexão; \`[mascote: ideia]\` dica ou sacada; \`[mascote: lupa]\` análise ou detalhe; \`[mascote: digitando]\` prática no computador; \`[mascote: confiante]\` objetivo ou resumo; \`[mascote: surpreso]\` curiosidade ou erro comum; \`[mascote: comemorando]\` conquista; \`[mascote: cafe]\` pausa; \`[mascote: acenando]\` encerramento.
- Para um aviso curto, use a placa: \`[mascote: placa "Atenção!"]\` (no máximo 3 palavras).
- Slide com tabela ou código: escreva \`[mascote: nenhum]\` — ele precisa da largura toda.
- A capa não leva a linha do mascote.
` : '';

/* Formato que o editor de slides (js/slides.js) lê: separa os slides pelo
   `---` e toma a PRIMEIRA LINHA do bloco como título. Qualquer desvio vira
   slide errado — por isso as regras são literais. */
Prompts.formatoSlides = d => `${d?.notasProfessor ? 'NOTAS: no fim de cada slide, menos a capa, escreva uma linha começando com [NOTAS DO PROFESSOR], tudo na mesma linha, com o que falar em 1 a 3 frases: como explicar em palavras simples, uma pergunta para a turma com a resposta esperada ou a dúvida que costuma aparecer. Ela não aparece no slide e não conta no limite de palavras.\n' : ''}FORMATO DE SAÍDA — siga ao pé da letra, o texto vai direto para um gerador de slides:
- Separe CADA slide com uma linha contendo APENAS três hifens: \`---\`
- A PRIMEIRA LINHA de cada slide é o título dele, em texto puro. Sem \`#\`, sem \`##\`, sem numeração, sem asteriscos, sem dois-pontos no fim.
- O corpo do slide vem nas linhas seguintes.
- O PRIMEIRO slide é a capa: só o título da aula e as linhas entre colchetes permitidas para a capa, nada no corpo.
- Listas: uma linha por item, começando com \`- \` (numeradas só nas ETAPAS). ${Prompts.slidesDensidade(d).lista}
- Destaque um termo com \`**negrito**\` — não use itálico, links, notas de rodapé nem emojis. Endereços, comandos, valores e nomes técnicos no meio do texto também vão em \`**negrito**\`, NUNCA entre crases. Os asteriscos colam na palavra (\`**termo**\`, nunca \`** termo **\`) e sempre fecham na mesma linha.
- Deixe uma LINHA EM BRANCO entre a lista e o parágrafo (ou entre dois parágrafos). É a linha em branco que separa os blocos do slide.
- Tabelas: markdown normal, uma linha por linha da tabela, ex.: \`| Camada | Função |\`, com a linha de traços \`| --- | --- |\` logo abaixo do cabeçalho. No máximo 5 linhas.
- Código: numa linha só com \`\`\` antes e outra igual depois.
${d?.notasProfessor ? '- Fora a linha [NOTAS DO PROFESSOR], NÃO escreva' : '- NÃO escreva notas do apresentador,'} "Slide 1", "Note:" nem comentário nenhum fora dos slides.`;

Prompts.EXEMPLO_SLIDES = `EXEMPLO do formato (siga a forma, não o conteúdo):

Modelo Entidade-Relacionamento
[icone: banco]
[subtitulo: Como organizar informações antes de criar um banco de dados]
[etiquetas: Banco de Dados | Iniciantes]
[imagem: library card catalog | Fichário de biblioteca]
---
O que você vai aprender hoje?
[icone: alvo]
1. **Entidade** — As coisas sobre as quais guardamos dados
2. **Atributo** — As características de cada coisa
3. **Cardinalidade** — Quantos de um lado para quantos do outro
---
Pense antes de responder
[icone: pergunta]
> Se você fosse dono de uma locadora, o que precisaria anotar?

Você anotaria os filmes, os clientes e quem levou o quê. Sem saber, acabou de listar **entidades**.
---
O que é uma entidade
[icone: banco]
Entidade é qualquer coisa do mundo real sobre a qual guardamos dados.

Dica: se dá para fazer uma ficha sobre aquilo, provavelmente é uma entidade.
---
Tipos de cardinalidade
| Tipo | Exemplo |
| --- | --- |
| Um para um | Pessoa e CPF |
| Um para muitos | Cliente e locações |`;

/* Atividade ou prova direto de um conteúdo colado pelo professor, sem aula
   gerada antes — ex.: a prova de uma aula antiga. O conteúdo pode vir completo
   ou só como tópicos, e as instruções do professor vencem o formato padrão. */
Prompts.avulso = function (target, d) {
  if (target === 'slides') return Prompts.slidesAvulso(d);
  const instrucoes = (d.instrucoes || '').trim();
  return `Você vai criar um material de avaliação a partir do conteúdo que o professor já trabalhou com a turma. Esse conteúdo, no fim deste pedido, é o material base.

${CHAIN_RULES[target]}${instrucoes ? `

INSTRUÇÕES DO PROFESSOR — prevalecem sobre as regras acima quando entrarem em conflito (quantidade, tipo de questão, nível, pontuação):
${instrucoes}` : ''}

Sobre o conteúdo:
- Ele pode ser o texto completo de uma aula, um resumo ou só uma lista de tópicos. Se vier só tópicos, cubra esses tópicos no nível de quem acabou de ter a aula.
- Cobre SOMENTE o que está no conteúdo: não pergunte sobre assunto que ele não menciona.
- Distribua as questões pelos tópicos do conteúdo, sem concentrar tudo num só.${Prompts.blocoAdaptacao(d)}

=== CONTEÚDO TRABALHADO COM A TURMA ===
${(d.conteudoBase || '').trim()}
=== FIM DO CONTEÚDO ===`;
};

/* Slides a partir de um texto que o professor já tem (apostila, resumo, aula
   antiga). O pedido aqui é DIAGRAMAR, não escrever: o modelo, solto, "melhora"
   o texto — resume, troca termos, inventa exemplo e slide de objetivos. As
   regras abaixo existem para impedir isso; o limite de palavras continua
   valendo, mas o excesso vira outro slide, nunca corte. */
Prompts.slidesAvulso = function (d) {
  const instrucoes = (d.instrucoes || '').trim();
  const dens = Prompts.slidesDensidade(d);
  const min = Prompts.slidesMinimo(d);
  return `Organize em SLIDES, em texto puro, o conteúdo que o professor já tem pronto (no fim deste pedido). Seu trabalho é DIAGRAMAR esse conteúdo em slides, não escrever uma aula nova.

${Prompts.formatoSlides(d)}

COMO ORGANIZAR:
- Use SOMENTE o que está no conteúdo. Não acrescente conceitos, exemplos, dados, definições nem slides de objetivos, atividade ou encerramento que o conteúdo não tenha.
- Preserve as palavras do professor: termos, definições, números e exemplos ficam como estão. Pode dividir frases longas, transformar parágrafo em tópicos e corrigir a formatação — sem mudar o sentido e sem resumir a ponto de perder informação.
- Mantenha a ORDEM do conteúdo. Títulos e seções que ele já tiver viram os títulos dos slides; onde não houver título, crie um curto a partir do próprio trecho.
- O primeiro slide é a capa, com um título tirado do conteúdo.
- Tabela do conteúdo continua tabela. Com mais de 5 linhas, divida em slides com o MESMO título, repetindo o cabeçalho.
- LIMITE DE TELA: no máximo ${dens.palavras} palavras por slide. ${dens.lista} O que não couber vai para o slide seguinte, com o MESMO título e sem numerar — nunca corte conteúdo para caber.
- ${min ? `Gere cerca de ${min} slides, contando a capa; se o conteúdo precisar de mais para respeitar o limite de tela, gere mais.` : 'A quantidade de slides é a que o conteúdo pedir.'}${instrucoes ? `

INSTRUÇÕES DO PROFESSOR — prevalecem sobre as regras de organização acima (não sobre o formato de saída):
${instrucoes}` : ''}${Prompts.blocoAdaptacao(d, { semResumo: true })}
${Prompts.ICONES_SLIDES}
${Prompts.mascoteSlides(d)}
${Prompts.EXEMPLO_SLIDES}

=== CONTEÚDO DO PROFESSOR ===
${(d.conteudoBase || '').trim()}
=== FIM DO CONTEÚDO ===`;
};

/* Ajuste de um trecho do material pronto (js/ajuste.js aplica a resposta).
   A IA devolve só o que muda, em blocos de substituição: sai mais barato que
   gerar de novo e o resto do material fica intacto. */
Prompts.FORMATO_AJUSTE = {
  prova: '- Mantenha o formato: cada questão começa com **Questão N** (X pontos), alternativas uma por linha (A), B)...) e respostas só na seção `## Gabarito`. Mudou, acrescentou ou removeu uma questão: ajuste também o gabarito, a numeração das questões seguintes e a pontuação total.',
  atividade: '- Mantenha o formato: cada questão começa com **Questão N**, alternativas uma por linha e respostas só na seção `## Gabarito`. Mudou, acrescentou ou removeu uma questão: ajuste também o gabarito e a numeração das questões seguintes.',
  slides: '- Mantenha o formato dos slides: cada slide separado por uma linha só com `---`, a primeira linha do slide é o título em texto puro, listas com `- `, destaques com `**negrito**`. Preserve as linhas entre colchetes, como `[icone: …]`, `[imagem: …]` e `[NOTAS DO PROFESSOR]`, nos slides que o pedido não muda.',
  aula: '- Mantenha o formato da aula: seções com `## Título`, sem minutos ou horários no material.',
};

Prompts.ajuste = function (tipo, material, pedido) {
  return `Você vai AJUSTAR um material didático que já está pronto, conforme o pedido do professor. Mude só o que o pedido exige: todo o resto do material fica exatamente como está.

PEDIDO DO PROFESSOR:
${(pedido || '').trim()}

Responda SOMENTE com blocos de substituição, neste formato exato — um bloco para cada trecho que muda:

<<<<<<< ORIGINAL
(trecho copiado do material atual, idêntico, com linhas inteiras)
=======
(como o trecho deve ficar)
>>>>>>> NOVO

Regras dos blocos:
- O trecho ORIGINAL precisa existir no material exatamente como está escrito e aparecer uma vez só: copie linhas inteiras e inclua contexto suficiente para não haver dúvida (ex.: a linha da questão e o enunciado dela).
- Para ACRESCENTAR conteúdo: use como ORIGINAL a última linha antes do ponto onde o conteúdo entra e, no NOVO, repita essa linha seguida do acréscimo.
- Para REMOVER: deixe o NOVO vazio.
- Blocos pequenos: não copie o material inteiro para mudar uma parte.
${Prompts.FORMATO_AJUSTE[tipo] || ''}
- Nenhum texto fora dos blocos: sem introdução, sem explicação, sem cercas de código.

=== MATERIAL ATUAL ===
${material}
=== FIM DO MATERIAL ===`;
};

/* Quais alvos cada material pode gerar. */
Prompts.chainTargets = {
  aula: ['atividade', 'prova', 'slides'],
  atividade: ['prova', 'slides'],
  prova: ['slides'],
  slides: ['atividade'],
};

/* `params` traz a adaptação inclusiva pedida na aula de origem — o material
   derivado sai adaptado igual, sem o professor pedir de novo. */
Prompts.chain = function (target, srcTipo, srcContent, params) {
  // Slides recebem opções do professor (quantidade/densidade): a regra é função.
  const regra = CHAIN_RULES[target];
  const regras = typeof regra === 'function' ? regra(params || {}) : regra;
  return `Você vai criar um NOVO material didático derivado de um material já existente.
Aproveite o tema, o nível, o público e o conteúdo do material base abaixo, mantendo total coerência com ele.

${regras}${Prompts.blocoAdaptacao(params || {}, { semResumo: target === 'slides' })}

=== MATERIAL BASE (${Prompts.labels[srcTipo]}) ===
${srcContent}
=== FIM DO MATERIAL BASE ===`;
};
