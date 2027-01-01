// Auditoria Reversa e Forense de Manuscritos (.docx, .pdf, .txt):
// 1. Extrai o texto de arquivos .docx (descompactando word/document.xml nativamente) ou .txt
// 2. Delimita com precisão o Corpo do Texto, a Seção de Referências e eventuais Seções Pós-Referências (Anexos / Notas à Orientação)
// 3. Extrai todas as citações no texto (com suporte a sufixos 2023a/b/c, sobrenomes compostos como DOS SANTOS e siglas institucionais como ISO, INCA, HL7)
// 4. Cruza Citações no Texto x Lista de Referências sem truncar sobrenomes e extraindo o ano real de publicação (ignorando anos dentro do título como "2012-2021")
// 5. Separa Artigos Científicos de Periódicos vs. Leis, Normas Técnicas (ISO/HL7/IHE/RNDS), Protocolos e Livros (que não possuem abstract)
// 6. Valida DOIs (detectando DOI inexistente e DOI trocado), recupera resumos bilíngues (PubMed XML + OpenAlex) e faz verificação semântica bilíngue PT↔EN + numérica.
const fs = require('fs');
const {
  porDoi,
  corrigirNomesInvertidos,
  porPmid,
  porPmc,
  porScieloPid,
  porUrlRegional,
  buscarTitulo,
  verificarRetratacaoArtigo,
  normalizarDoi,
} = require('../../core/metadata.cjs');
const {
  extrairIdentificadoresRegionais,
  inferirColecaoScieloPorUrl,
} = require('../../importers/scielo_bvs_parser.cjs');
const { localizarOriginal } = require('../../search/localizar_original.cjs');
const { copiarSemDuplicar } = require('../../core/pdfs_soltos.cjs');
const { classificarReferenciaHarmonizada } = require('../detectors/lener_br_classifier.cjs');
const {
  calcularSimilaridadeSemanticaOnnx,
  localizarMelhorBlocoComPosicao,
  selecionarTop3BlocosParaNli,
  avaliarSustentacaoNliTop3,
} = require('../../search/semantic_onnx.cjs');
const path = require('path');
const os = require('os');
const { auditarEstatisticaDoManuscrito } = require('../../analysis/academic/statcheck_forense.cjs');
const {
  auditarRedeCitacoesDoManuscrito,
} = require('../../analysis/citations/rede_citacoes_forense.cjs');
const { auditarMetodologiaClinicaDoManuscrito } = require('./auditor_metodologico_clinico.cjs');
const {
  auditarFrasesTorturadasDoManuscrito,
} = require('../detectors/tortured_phrases_detector.cjs');
const {
  auditarEstilometriaDoManuscrito,
} = require('../../analysis/academic/estilometria_academica.cjs');
const {
  auditarReferenciasPredatorias,
} = require('../detectors/periodicos_predatorios_detector.cjs');
const { auditarCompletudeAbnt6023 } = require('./abnt_nbr6023_auditor.cjs');
const {
  auditarCorrupcaoBiomedicaDoManuscrito,
} = require('../detectors/corrupcao_biomedica_detector.cjs');
const {
  auditarFomentoEAfiliacoes,
} = require('../../analysis/academic/fomento_afiliacoes_auditor.cjs');
const { auditarClaimSupportDoManuscrito } = require('../../search/tfidf_claim_support.cjs');
const {
  auditarFigurasETabelasDoManuscrito,
} = require('../../analysis/academic/figuras_tabelas_auditor.cjs');

const {
  sanitizarCamposGerenciadorBibliografia,
  extrairTextoDocx,
  obterUltimoMapaCslDocx,
} = require('../engines/docx_extractor.cjs');
const {
  STOPWORDS_CIENTIFICAS_GERAIS,
  verificarCompatibilidadeBilingue,
  selecionarMelhorTrechoArtigo,
  calcularSimilaridadeCossenoRadicais,
  analisarPlagioComDiffMatchPatch,
} = require('../engines/semantic_hybrid.cjs');
const {
  analisarEstiloRedacaoIaOpenDetector,
} = require('../detectors/stylometry_open_detector.cjs');
const {
  localizarPdfNoAcervoLocal,
  extrairTextoPdfNoNode,
  criarBibliotecaSnapshotSomenteLeitura,
  verificarMatchComGrifoUsuario,
  validarConteudoPdfPertenceAReferencia,
} = require('../engines/pdf_snapshot.cjs');
const { auditarPareamentoSimbolico } = require('../../core/guard/forensic_symbolic_guard.cjs');
const { reconciliarIntraDocumento } = require('../../analysis/document/intra_doc_reconciler.cjs');
const { gerarRaioXBibliometrico } = require('../../analysis/bibliometrics/bibliometric_xray.cjs');
const {
  carregarDecisoesEditoriais,
  filtrarAlertasComMemoria,
} = require('../engines/decision_memory.cjs');
const { classificarFonte } = require('../detectors/gray_source_classifier.cjs');
const { isolarTrechoDaCitacao } = require('../engines/isolamento_citacao.cjs');
const {
  encontrarMesmaObra,
  institucionalCompativel,
  arquivoConfirmaObra,
} = require('../engines/mesma_obra.cjs');
const { comDadosOficiais, comTituloDaReferencia } = require('../engines/metadados_oficiais.cjs');
const { limparTextoFonteParaBusca } = require('../engines/texto_fonte.cjs');

const { carregarRegras, limiarML } = require('../../rules/regras_loader.cjs');

// ---------- 2. Normalização e Chaves Canônicas de Autores e Anos ----------
function normalizarChave(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const PARTICULAS_NOME = new Set([
  'de',
  'da',
  'do',
  'dos',
  'das',
  'del',
  'della',
  'di',
  'du',
  'van',
  'von',
  'der',
  'den',
  'el',
  'la',
  'le',
  'mc',
  'mac',
]);

// Mapa de equivalências entre siglas e nomes institucionais por extenso
const EQUIVALENCIAS_INSTITUCIONAIS = [
  ['iso', 'internationalorganizationforstandardization'],
  ['inca', 'institutonacionaldecancer', 'institutonacionaldecancerbrasil'],
  ['acr', 'americancollegeofradiology'],
  ['hl7', 'hl7international'],
  ['ihe', 'iheinternational'],
  ['oms', 'who', 'organizacaomundialdasaude', 'worldhealthorganization'],
  ['opas', 'paho', 'organizacaopanamericanadasaude', 'panamericanhealthorganization'],
  ['cdc', 'centersfordiseasecontrolandprevention', 'centersfordiseasecontrol'],
  ['ms', 'ministeriodasaude', 'brasilministeriodasaude'],
  [
    'ibge',
    'institutobrasileirodegeografiaeesatistica',
    'institutobrasileirodegeografiaeeestatistica',
  ],
  ['anvisa', 'agencianacionaldevigilanciasanitaria'],
  ['fiocruz', 'fundacaooswaldocruz'],
  ['conitec', 'comissaonacionaldeincorporacaodetecnologiasnosus'],
  ['ipea', 'institutodepesquisaeconomicaaplicada'],
  ['unicef', 'fundodasnacoesunidasparaainfancia', 'unitednationschildrenfund'],
  ['unesco', 'unitednationseducationalscientificandculturalorganization'],
  ['onu', 'un', 'organizacaodasnacoesunidas', 'unitednations'],
  ['ema', 'europeanmedicinesagency'],
  ['fda', 'foodanddrugadministration'],
];

function expandirAliasesAutor(chavesBase) {
  const conjunto = new Set(chavesBase.filter(Boolean));
  for (const grupo of EQUIVALENCIAS_INSTITUCIONAIS) {
    if (grupo.some((k) => conjunto.has(k))) {
      for (const k of grupo) conjunto.add(k);
    }
  }
  return [...conjunto];
}

/**
 * A partir do trecho de autor de uma citação no texto — ex.:
 * "DOS SANTOS et al.", "OLIVEIRA; SILVA; SOUZA", "HL7 INTERNATIONAL",
 * "INSTITUTO NACIONAL DE CÂNCER", "AMERICAN COLLEGE OF RADIOLOGY", "ISO", "BRASIL"
 * retorna { autorExibicao, chavePrincipal, chavesAlias }.
 */
const SIGLAS_CONTEXTO_NAO_AUTOR = new Set([
  'aps',
  'sus',
  'esf',
  'ubs',
  'psf',
  'pns',
  'tcc',
  'pec',
  'ab',
  'rnds',
]);

// Enriquece o set com as siglas protegidas do arquivo de regras externas (regras.json).
// Assim, adicionar siglas ao JSON não exige tocar no código-fonte do auditor.
try {
  const regrasAtuais = carregarRegras();
  for (const s of Array.isArray(regrasAtuais.siglasProtegidas)
    ? regrasAtuais.siglasProtegidas
    : []) {
    if (s && typeof s === 'string') SIGLAS_CONTEXTO_NAO_AUTOR.add(s.toLowerCase());
  }
} catch (_) {
  // Em caso de falha, mantém apenas as siglas embutidas acima.
}

function extrairChavesAutorDeCitacao(trechoAutorBruto) {
  const limpo = String(trechoAutorBruto || '')
    .replace(/\bet\s+al\.?/gi, '')
    .replace(/\([^)]*\)/g, '')
    .trim();

  // Ignora termos de autoautoria em figuras/quadros (ex.: "Elaborado pela autora", "Autoria própria")
  if (
    /\b(?:elaborad[oa]|produzid[oa]|organizad[oa]|autoria\s+pr[oó]pria|adaptad[oa]|modificad[oa])\b/i.test(
      limpo
    )
  ) {
    return { chavePrincipal: '', chavesAlias: [], autorExibicao: '' };
  }

  // ABNT NBR 10520: Citação por entrada de título (ex.: "Curitiba lança...", "O impacto das...")
  const ehCitacaoTitulo =
    /(?:\.\.\.|…)\s*$/.test(String(trechoAutorBruto || '')) ||
    /^(?:[A-ZÀ-Ú][A-Za-zÀ-ÿ'-]+)\s+(?!(?:de|da|do|dos|das|del|van|von|et|al|and|of|for|in|on|to|e)\b)[a-zà-ÿ]{3,}/.test(
      limpo
    );

  // Verifica se é entidade corporativa/institucional (nunca confundir título com reticências com órgão corporativo)
  const ehCorporativo =
    !ehCitacaoTitulo &&
    /\b(instituto|international|college|organization|organizacao|ministerio|secretaria|departamento|associacao|association|society|sociedade|brasil|curitiba|world|mundial|hl7|ihe|iso|inca|oms|who|conass|conasems|anvisa|ibge|fiocruz|opas|paho|cdc|centers\s+for\s+disease|conitec|ipea|unicef|unesco|united\s+nations|european\s+medicines|food\s+and\s+drug|fundacao|funda[cç][aã]o|agencia|ag[eê]ncia|tribunal|conselho\s+nacional)\b/i.test(
      limpo
    );

  let primeiroBloco = '';
  let coautores = [];
  if (ehCorporativo || ehCitacaoTitulo) {
    primeiroBloco = limpo.replace(/[,.:…]+$/, '').trim();
    coautores = [primeiroBloco];
  } else {
    // Separa coautores por ";", " e ", " & ", " and " ou vírgula entre autores
    coautores = limpo.split(/\s*;\s*|\s+(?:e|&|and|und|et|y)\s+|\s*,\s*/i).filter(Boolean);
    // Se o primeiro elemento for uma sigla contextual de sistema/saúde (ex.: 'APS', 'SUS'), remove-o para pegar o autor real
    while (coautores.length > 1 && SIGLAS_CONTEXTO_NAO_AUTOR.has(normalizarChave(coautores[0]))) {
      coautores.shift();
    }
    primeiroBloco = (coautores[0] || limpo).replace(/[,.:]+$/, '').trim();
  }

  const palavras = primeiroBloco.split(/\s+/).filter(Boolean);
  const semParticulas = palavras.filter((p) => !PARTICULAS_NOME.has(normalizarChave(p)));

  const chaveBlocoInteiro = normalizarChave(primeiroBloco);
  const chaveSemParticulas = normalizarChave(semParticulas.join(''));
  const ultimaPalavra = normalizarChave(
    semParticulas[semParticulas.length - 1] || palavras[palavras.length - 1] || ''
  );
  const primeiraPalavra = normalizarChave(semParticulas[0] || palavras[0] || '');

  const chavePrincipal = ehCitacaoTitulo
    ? chaveBlocoInteiro || chaveSemParticulas || primeiraPalavra
    : ehCorporativo
      ? chaveBlocoInteiro || primeiraPalavra
      : (palavras.length > 1 ? chaveSemParticulas : ultimaPalavra) ||
        chaveSemParticulas ||
        chaveBlocoInteiro;

  const aliasesSet = ehCitacaoTitulo
    ? new Set(
        [chavePrincipal, chaveBlocoInteiro, chaveSemParticulas].filter((k) => k && k.length >= 4)
      )
    : new Set([
        chavePrincipal,
        chaveBlocoInteiro,
        chaveSemParticulas,
        ultimaPalavra,
        primeiraPalavra,
      ]);

  const coautoresExplicitos = [];
  if (!ehCorporativo && !ehCitacaoTitulo) {
    coautores.forEach((ca, idxCa) => {
      const k = normalizarChave(ca);
      if (k.length >= 3 && !SIGLAS_CONTEXTO_NAO_AUTOR.has(k)) {
        aliasesSet.add(k);
        if (idxCa > 0) coautoresExplicitos.push(k);
      }
      const caPals = ca.split(/\s+/).filter((p) => !PARTICULAS_NOME.has(normalizarChave(p)));
      const semP = normalizarChave(caPals.join(''));
      if (semP.length >= 3 && !SIGLAS_CONTEXTO_NAO_AUTOR.has(semP)) {
        aliasesSet.add(semP);
        if (idxCa > 0) coautoresExplicitos.push(semP);
      }
      if (caPals.length > 1) {
        const ult = normalizarChave(caPals[caPals.length - 1]);
        if (ult.length >= 3 && !SIGLAS_CONTEXTO_NAO_AUTOR.has(ult)) {
          aliasesSet.add(ult);
          if (idxCa > 0) coautoresExplicitos.push(ult);
        }
      }
    });
  }

  const aliases = expandirAliasesAutor(Array.from(aliasesSet));

  return {
    citacaoPeloTitulo: ehCitacaoTitulo,
    autorExibicao: primeiroBloco,
    chavePrincipal,
    chavesAlias: aliases,
    coautoresExplicitos: [...new Set(coautoresExplicitos)],
    temEtAl: /\bet\s+al\.?/i.test(String(trechoAutorBruto || '')),
    ehCitacaoTitulo,
  };
}

/**
 * A partir de uma linha da lista final de Referências — ex.:
 * "DOS SANTOS, S. G. P.; CRUZ, C. F. R....",
 * "HL7 INTERNATIONAL. Bidirectional Services...",
 * "INSTITUTO NACIONAL DE CÂNCER (Brasil). Estimativa 2026...",
 * "INTERNATIONAL ORGANIZATION FOR STANDARDIZATION. ISO 13940:2015...",
 * "CURITIBA (Município). Secretaria Municipal da Saúde...",
 * "MENDES, E. V. As redes de atenção à saúde..."
 */
const RE_ORGAO_SUBORDINADO =
  /^(?:Minist[eé]rio|Secretaria|Subsecretaria|Departamento|Coordena[cç][aã]o|Diretoria|Superintend[eê]ncia|Ger[eê]ncia|Divis[aã]o|Ag[eê]ncia|Funda[cç][aã]o|Instituto|Conselho|Comiss[aã]o|C[aâ]mara|Senado|Presid[eê]ncia|Casa Civil|Gabinete|Procuradoria|Tribunal|Universidade|Faculdade)\b[^:.\d]{0,90}\.\s+(.+)$/;
const RE_LOCAL_OU_ANO =
  /^(?:(?:19|20)\d\d\b|\[|Dispon[ií]vel|Acesso|[^,:.]+,\s*(?:AC|AL|AM|AP|BA|CE|DF|ES|GO|MA|MG|MS|MT|PA|PB|PE|PI|PR|RJ|RN|RO|RR|RS|SC|SE|SP|TO)\b|(?:S[aã]o Paulo|Rio de Janeiro|Bras[ií]lia|Curitiba|Belo Horizonte|Porto Alegre|Salvador|Recife|Genebra|Geneva|Londres|London|New York|Washington)\s*[:,])/;

/**
 * "Ministério da Saúde. Secretaria X. Portaria nº 1." → "Portaria nº 1."
 * Remove os órgãos que vêm entre a entrada institucional e o título.
 */
function semOrgaosSubordinados(resto) {
  let atual = resto;
  let m = atual.match(RE_ORGAO_SUBORDINADO);
  while (m && !RE_LOCAL_OU_ANO.test(m[1])) {
    atual = m[1];
    m = atual.match(RE_ORGAO_SUBORDINADO);
  }
  return atual;
}

/** "Sem data" em português, inglês e espanhol, reduzido à forma única "s.d."; maiúsculas são iniciais de autor ("Jensen, S. D.") */
const RE_SEM_DATA =
  /(?<![A-Za-zÀ-ÿ])(?:n\.\s?d\.|s\.\s?[df]\.|(?<=[[(,]\s?)S\.\s?d\.|[Ss]em\s+data|[Ss]in\s+fecha|[Nn]o\s+date|[Ss]ans\s+date|[Ss]ine\s+data|[Ss]enza\s+data|[Oo]hne\s+Datum|o\.\s?J\.)(?![A-Za-zÀ-ÿ])/g;

/**
 * Entrada que abre com os autores e, logo depois, a data: APA e Harvard "Silva, A. (2019).",
 * Chicago "Silva, Ana, and Ivo Reis. 2019.", ISO 690 "SILVA, Ana, 2019a.". Devolve autores e data, ou null.
 */
function lerAutoresEDataIniciais(linha) {
  const s = String(linha || '')
    .trim()
    .replace(/^(?:\[\d+\]|\d+\.|\(\d+\))\s+/, '')
    .replace(RE_SEM_DATA, 's.d.');
  const m = s.match(
    /^([^“"”:]{2,400}?)(?:\s*\(|[.,]\s+)((?:19|20)\d\d[a-z]?|s\.d\.)(?:,[^()]{0,30})?(?:\)|[.,]|(?=\s))\s*[.,:]?\s+\S/
  );
  if (!m) return null;
  const autores = m[1].trim();
  if (!/[A-Za-zÀ-ÿ]{2}/.test(autores) || /\d/.test(autores)) return null;
  // Só nomes: palavra minúscula comum indica que o título já começou
  const minusculas = autores.match(/(?<![A-Za-zÀ-ÿ'’.-])[a-zà-ÿ][a-zà-ÿ'’-]*/g) || [];
  const ligacao =
    /^(?:de|da|do|dos|das|del|della|di|du|des|la|le|los|las|van|von|der|den|el|al|et|e|y|and|und|of|for|the|on|in|para|em|org|orgs|ed|eds|coord|coords|s)$/;
  if (minusculas.some((p) => !ligacao.test(p))) return null;
  // Autor pessoal ou entidade; "SILVA, A. Título Curto, 2019" tem ponto entre autor e título
  const miolo = autores.replace(/(?<![A-Za-zÀ-ÿ])[A-ZÀ-Ú]\./g, '').replace(/\bet\s+al\./gi, '');
  if (/\.\s*[A-Za-zÀ-ÿ]{2,}/.test(miolo) && !/\((?:orgs?|eds?|coords?)\.\)/i.test(miolo))
    return null;
  return { autores, ano: m[2].toLowerCase() };
}

const RE_ENTIDADE =
  /(?<!\p{L})(?:AG|GmbH|Inc|Ltda?|LLC|S\.A|Corp(?:oration)?|Company|Foundation|Consortium|Initiative|Society|Association|Organi[sz]ation|Agency|Ministry|Department|Cent(?:er|re)|Institut[eo]?|University|College|Council|Bundesministerium|Ministerium|Landesamt|Bundesamt|Zentrum|Staatskanzlei|Universit[äa]t\p{Ll}*|Gesellschaft|Minist[ée]rio|Secretaria|Funda[çc][ãa]o|Universidade|Centro|Ag[êe]ncia|Conselho|Associa[çc][ãa]o|Sociedade|Prefeitura|Governo)(?!\p{L})/iu;

/**
 * "A. B. URL: ..." serve para "Órgão. Página" e para "Página. Órgão": decide qual das duas é a
 * entidade. Devolve o título, ou null quando não dá para saber.
 */
function tituloDePaginaWeb(semNum) {
  const fim = semNum.search(/(?:^|\s)(?:URL\s*:|https?:\/\/|Available (?:from|at))/i);
  if (fim <= 0) return null;
  const partes = semNum
    .slice(0, fim)
    .trim()
    .replace(/\.$/, '')
    .split(/\.\s+/)
    .filter((p) => !/^\(?(?:19|20)\d\d\)?$/.test(p.trim()));
  if (partes.length !== 2) return null;
  const [a, b] = partes.map((p) => p.trim());
  if (RE_ENTIDADE.test(a)) return b;
  if (RE_ENTIDADE.test(b)) return a;
  const primeira = a.split(/\s+/)[0].toLowerCase();
  const repeteNome = primeira.length >= 4 && b.toLowerCase().split(/\s+/).includes(primeira);
  const ehSigla = /^[A-ZÀ-Ú0-9-]{2,12}$/.test(b) && /\s/.test(a);
  return repeteNome || ehSigla ? a : null;
}

function extrairAutorETituloDeReferencia(linha) {
  const textoBruto = sanitizarCamposGerenciadorBibliografia(String(linha || '')).trim();
  const ehAnoInicial = /^(?:19|20)\d\d[a-z]?(?:\.|,|\s|$)/.test(textoBruto);
  const mNumRef = ehAnoInicial
    ? null
    : textoBruto.match(/^\s*(?:\[(\d{1,3})\]|(\d{1,3})\.|\((\d{1,3})\))\s+/);
  const numeroRef = mNumRef ? Number(mNumRef[1] || mNumRef[2] || mNumRef[3]) : null;

  const semNum = mNumRef ? textoBruto.slice(mNumRef[0].length).trim() : textoBruto;

  let primeiroSegmento = '';
  let defeitoPreposicaoEntrada = null;
  let ehCorporativo = false;

  // Caso especial Mendeley Vancouver para Ministério da Saúde: "Brasil M da S." ou "Brasil.Ministério da Saúde."
  if (
    /^Brasil\s+M\s+da\s+S\./i.test(semNum) ||
    /^Brasil\.\s*Minist[eé]rio\s+da\s+Sa[uú]de/i.test(semNum)
  ) {
    ehCorporativo = true;
    primeiroSegmento = 'Brasil';
  }

  // ABNT NBR 6023: Detecção precoce de entrada pelo título ("PRIMEIRA palavra em CAIXA ALTA seguida de minúsculas")
  // Evita que manchetes iniciadas por cidade/instituição (ex.: "CURITIBA lança...", "O IMPACTO das...") sejam confundidas com autor corporativo!
  const ehInicioCorporateWord =
    /^(?:INSTITUTO|MINIST[EÉ]RIO|SECRETARIA|FUNDA[CÇ][AÃ]O|AG[EÊ]NCIA|CONSELHO|TRIBUNAL|PREFEITURA|UNIVERSIDADE|ASSOCIA[CÇ][AÃ]O|SOCIEDADE|ORGANIZA[CÇ][AÃ]O|WORLD|AMERICAN|INTERNATIONAL|EUROPEAN)\b/.test(
      semNum
    );
  const ehEntradaPeloTitulo =
    !ehCorporativo &&
    !ehInicioCorporateWord &&
    /^(?:(?:O|A|OS|AS|UM|UMA|THE|AN)\s+)?[A-ZÀ-Ú]{2,}(?:\s+[A-ZÀ-Ú]{2,})?\s+[a-zà-ÿ]{2,}/.test(
      semNum
    );

  // Regra R2: Chave de autor corporativo é o elemento de entrada inteiro (termina no ponto final ou parêntese jurisdicional)
  // Ex.: "INSTITUTO NACIONAL DE CÂNCER (Brasil).", "HL7 INTERNATIONAL.", "AMERICAN COLLEGE OF RADIOLOGY.", "Goiás.", "Instituto Federal de Goiás."
  const mCorporativo =
    !ehCorporativo &&
    !ehEntradaPeloTitulo &&
    semNum.match(
      /^([A-Za-zÀ-ÿ0-9\s'-]+?(?:INSTITUTO|INTERNATIONAL|COLLEGE|ORGANIZATION|ORGANIZACAO|ORGANIZA[CÇ][AÃ]O|MINISTERIO|MINIST[EÉ]RIO|SECRETARIA|ASSOCIACAO|ASSOCIATION|SOCIETY|SOCIEDADE|BRASIL|GOI[AÁ]S|CURITIBA|WORLD|OMS|WHO|OPAS|PAHO|CDC|CENTERS\s+FOR\s+DISEASE|UNITED\s+NATIONS|UNICEF|UNESCO|EUROPEAN\s+MEDICINES|FOOD\s+AND\s+DRUG|FUNDA[CÇ][AÃ]O|FIOCRUZ|CONITEC|IPEA|CONASS|CONASEMS|TRIBUNAL|CONSELHO\s+NACIONAL|HL7|IHE|ISO|INCA|ANVISA|IBGE)[A-Za-zÀ-ÿ0-9\s'-]*?)(?:\s*\([^)]+\))?\.\s+/i
    );

  if (mCorporativo) {
    ehCorporativo = true;
    primeiroSegmento = mCorporativo[1].trim();
  } else if (!ehCorporativo) {
    // Para autores pessoais, o elemento de entrada termina na primeira vírgula que separa sobrenome de prenome/iniciais
    const antesVirgula = semNum.split(/[,;(]/)[0].trim();

    // Regra R3 (ABNT NBR 6023): Preposição/partícula em CAIXA ALTA no início de entrada ABNT (ex.: "DOS SANTOS, S. G. P.", "DE SILVA, M. A.", "VAN DER BERG, J.", "DE LA CRUZ, M.")
    const mPrepCaixaAlta = antesVirgula.match(
      /^((?:DE\s+LA|VAN\s+DER|VAN\s+DEN|DEL\s+LA|DE|DA|DO|DOS|DAS|DEL|DELLA|DI|DU|VAN|VON|LE|LA|MC|MAC))\s+([A-ZÀ-Ú]{2,}[A-Za-zÀ-ÿ'’-]*)$/
    );

    // Detecta formato Vancouver pessoal em caixa mista (ex.: "Domingues CMAS", "Van der Berg J", "De la Cruz M")
    // Guarda: exigir pelo menos uma minúscula antes das iniciais para não mutilar sobrenomes compostos em CAIXA ALTA (ex.: "COELHO NETO, G. C.")
    const mVancouverPessoal =
      !mPrepCaixaAlta &&
      !ehEntradaPeloTitulo &&
      /[a-zà-ÿ]/.test(antesVirgula) &&
      antesVirgula.match(
        /^((?:(?:de\s+la|van\s+der|van\s+den|de|da|do|dos|das|van|von|del|della|di|du|le|la|mc|mac)\s+)?[A-ZÀ-Ú][A-Za-zà-ú'’-]+(?:-[A-ZÀ-Ú][A-Za-zà-ú'’-]+)?(?:\s+[A-ZÀ-Ú][a-zà-ú'’-]+)?)\s+(?:(?:Jr\.?|Junior|J[uú]nior|Filho|Neto|Sobrinho|II|III)\s+)?[A-Z]{1,5}(?:\s+(?:de|da|do|dos|das|Jr\.?|Filho|Neto)\s*[A-Z]{0,4})?$/
      );

    // Detecta formato Vancouver pessoal em CAIXA ALTA (ex.: "RAWLA P.", "EVANGELISTA FM, et al.", "PEREIRA SHIMADA GD, et al.", "MENDONÇA E SILVA DR, et al.")
    const mVancouverCaixaAltaRaw =
      !mPrepCaixaAlta &&
      !ehEntradaPeloTitulo &&
      !mVancouverPessoal &&
      semNum.match(
        /^((?:(?:DE\s+LA|VAN\s+DER|VAN\s+DEN|DE|DA|DO|DOS|DAS|VAN|VON|DEL|DELLA|DI|DU|LE|LA|MC|MAC)\s+)?[A-ZÀ-Ú]{2,}[A-ZÀ-Ú'’-]+(?:\s+(?:E|DE|DA|DO|DOS|DAS|[A-ZÀ-Ú]{2,}[A-ZÀ-Ú'’-]+)){0,3})\s+(?:(?:JR\.?|JUNIOR|J[UÚ]NIOR|FILHO|NETO|SOBRINHO|II|III)\s+)?([A-Z]{1,4})(?=\.\s+[A-ZÀ-Ú0-9“"']|,\s*et\s+al\.|\s+et\s+al\.|,\s*[A-ZÀ-Ú][A-Za-zÀ-ÿ'’-]+\s+[A-Z]{1,4}\b)/
      );
    const mVancouverCaixaAlta =
      mVancouverCaixaAltaRaw &&
      (mVancouverCaixaAltaRaw[2].length <= 3 ||
        !/[AEIOU].*[AEIOU]/.test(mVancouverCaixaAltaRaw[2])) &&
      !/^(?:II|III|IV|JR|NETO|FILHO|CRUZ|LIMA|DIAS|REIS|PAES|LEAL|MAIA|MELO|SENA|ROSA|LINS|NERI|VAZ|LUZ|PAZ|SUL|SUS|OMS|WHO|CDC|ISO|ACR|HL7|IHE|INCA|IBGE|MS)$/i.test(
        mVancouverCaixaAltaRaw[2]
      ) &&
      !/\b(?:BRASIL|MINIST[EÉ]RIO|INSTITUTO|FUNDA[CÇ][AÃ]O|UNIVERSIDADE|FACULDADE|CENTRO|HOSPITAL|PREFEITURA|GOVERNO|AG[EÊ]NCIA|COMISS[AÃ]O|DEPARTAMENTO|COORDENA[CÇ][AÃ]O|PROGRAMA|SISTEMA|REDE|OBSERVAT[OÓ]RIO|LABORAT[OÓ]RIO|N[UÚ]CLEO|FEDERA[CÇ][AÃ]O|CONFEDERA[CÇ][AÃ]O|ACADEMIA|COL[EÉ]GIO|ESCOLA|C[AÂ]MARA|SENADO|CONGRESSO|PRESID[EÊ]NCIA|TRIBUNAL|SECRETARIA|ORGANIZA[CÇ][AÃ]O|CONSELHO|SOCIEDADE|ASSOCIA[CÇ][AÃ]O|WORLD|NATIONAL|INTERNATIONAL|AMERICAN|EUROPEAN|BRAZILIAN|GLOBAL|UNITED|ROYAL|BRITISH|CANADIAN|AUSTRALIAN)\b/i.test(
        mVancouverCaixaAltaRaw[1]
      )
        ? mVancouverCaixaAltaRaw
        : null;

    var ehPessoalVancouver = Boolean(mVancouverPessoal || mVancouverCaixaAlta);
    var sobrenomeVancouverBruto = null;

    if (mVancouverPessoal) {
      sobrenomeVancouverBruto = mVancouverPessoal[1].trim();
      // No padrão Vancouver numerado, remove apenas as partículas iniciais se forem preposições lusófonas/hispânicas, ou preserva o núcleo
      primeiroSegmento = sobrenomeVancouverBruto
        .replace(
          /^(?:de\s+la|van\s+der|van\s+den|de|da|do|dos|das|van|von|del|della|di|du|le|la)\s+/i,
          ''
        )
        .trim();
    } else if (mVancouverCaixaAlta) {
      sobrenomeVancouverBruto = mVancouverCaixaAlta[1].trim();
      primeiroSegmento = sobrenomeVancouverBruto
        .replace(
          /^(?:de\s+la|van\s+der|van\s+den|de|da|do|dos|das|van|von|del|della|di|du|le|la)\s+/i,
          ''
        )
        .trim();
    } else {
      const mPrep =
        mPrepCaixaAlta ||
        (!ehEntradaPeloTitulo &&
          antesVirgula.match(
            /^((?:de\s+la|van\s+der|van\s+den|de|da|do|dos|das|del|della|di|du|van|von|le|la))\s+([A-ZÀ-Úa-zà-ú'’-]+)$/i
          ));
      if (mPrep && !numeroRef) {
        defeitoPreposicaoEntrada = {
          preposicao: mPrep[1].toUpperCase(),
          sobrenome: mPrep[2].toUpperCase(),
          entradaDeclarada: antesVirgula,
          sugestao: `${mPrep[2].toUpperCase()}, ... ${mPrep[1].toLowerCase()}`,
        };
        primeiroSegmento = mPrep[2].toUpperCase(); // Chave correta é SANTOS/SILVA, não DOS/DE
      } else if (mPrep) {
        primeiroSegmento = mPrep[2];
      } else {
        // IEEE: iniciais antes do sobrenome ("K. Owens")
        primeiroSegmento = antesVirgula
          .replace(/^(?:[A-ZÀ-Ú]\.[\s-]*)+(?=[A-Za-zÀ-ÿ'’-]{2,})/, '')
          .replace(/\.\s+.*$/, '')
          .trim();
      }
    }
  }

  const palavrasSeg = primeiroSegmento.split(/\s+/).filter(Boolean);
  const semParticulas = palavrasSeg.filter((p) => !PARTICULAS_NOME.has(normalizarChave(p)));

  const chaveInteira = normalizarChave(primeiroSegmento);
  const chaveSemPart = normalizarChave(semParticulas.join(''));
  const ultimaPalavra = normalizarChave(
    semParticulas[semParticulas.length - 1] || palavrasSeg[palavrasSeg.length - 1] || ''
  );
  const primeiraPalavra = normalizarChave(semParticulas[0] || palavrasSeg[0] || '');

  if (!ehCorporativo && !ehEntradaPeloTitulo && !ehPessoalVancouver) {
    ehCorporativo =
      /\b(instituto|international|college|organization|organizacao|ministerio|secretaria|associacao|association|society|sociedade|brasil|goias|curitiba|world|mundial|hl7|ihe|iso|inca|oms|who)\b/i.test(
        primeiroSegmento
      ) || palavrasSeg.length >= 3;
  }

  // ABNT NBR 10520: Para entrada pelo título (PRIMEIRA palavra resto...), usa as 2 primeiras palavras significativas para evitar colisão com órgão homônimo
  let chavePrincipal = ehCorporativo
    ? chaveInteira || primeiraPalavra
    : chaveSemPart || ultimaPalavra || chaveInteira;

  let aliasesBase;
  if (ehEntradaPeloTitulo) {
    const palavrasTit = primeiroSegmento.split(/\s+/).filter(Boolean);
    const k1 = palavrasTit.length >= 1 ? normalizarChave(palavrasTit[0]) : '';
    const k2 =
      palavrasTit.length >= 2
        ? normalizarChave(`${palavrasTit[0]} ${palavrasTit[1]}`)
        : chaveInteira;
    const k3 =
      palavrasTit.length >= 3
        ? normalizarChave(`${palavrasTit[0]} ${palavrasTit[1]} ${palavrasTit[2]}`)
        : '';
    chavePrincipal = k2.length >= 4 ? k2 : chaveInteira;
    // Allow ABNT ellipsis citations using the first substantive title word (e.g. "Descritores..., 2026")
    const ehPalavraGenericaEntrada =
      /^(?:brasil|curitiba|parana|saopaulo|ministerio|secretaria|instituto|fundacao|conselho|prefeitura|universidade|organizacao|world|national|international)$/.test(
        k1
      );
    aliasesBase = [
      chavePrincipal,
      k2,
      k3,
      chaveInteira,
      k1.length >= 5 && !ehPalavraGenericaEntrada ? k1 : '',
    ].filter((k) => k && k.length >= 4);
    if (palavrasTit.length >= 2) {
      primeiroSegmento = `${palavrasTit[0]} ${palavrasTit[1]}...`;
    }
  } else {
    aliasesBase = [chavePrincipal, chaveInteira, chaveSemPart, ultimaPalavra, primeiraPalavra];
    if (typeof sobrenomeVancouverBruto === 'string' && sobrenomeVancouverBruto) {
      const kBruto = normalizarChave(sobrenomeVancouverBruto);
      if (kBruto.length >= 3) aliasesBase.push(kBruto);
    }
    if (!ehCorporativo && /^[A-ZÀ-Ú]{2,}\s+[a-zà-ÿ]{2,}/.test(primeiroSegmento)) {
      const palavrasTit = primeiroSegmento.split(/\s+/).filter(Boolean);
      if (palavrasTit.length >= 2) {
        const k2 = normalizarChave(`${palavrasTit[0]} ${palavrasTit[1]}`);
        if (k2.length >= 4) aliasesBase.push(k2);
      }
      if (palavrasTit.length >= 3) {
        const k3 = normalizarChave(`${palavrasTit[0]} ${palavrasTit[1]} ${palavrasTit[2]}`);
        if (k3.length >= 6) aliasesBase.push(k3);
      }
    }
  }
  // Se a linha menciona explicitamente siglas conhecidas, adiciona aos aliases
  if (/\bISO\s+\d+/i.test(semNum)) aliasesBase.push('iso');
  if (/\bINCA\b/i.test(semNum)) aliasesBase.push('inca');
  if (/\bBI-RADS\b/i.test(semNum)) aliasesBase.push('acr');
  if (
    !ehEntradaPeloTitulo &&
    (/^Brasil\s+M\s+da\s+S\./i.test(semNum) || /\bMinist[eé]rio\s+da\s+Sa[uú]de\b/i.test(semNum))
  ) {
    aliasesBase.push('brasil', 'ms', 'ministeriodasaude');
  }

  // Extrai coautores adicionais da entrada bibliográfica e adiciona seus sobrenomes aos aliases
  let numAutoresReferencia = 1;
  if (!ehEntradaPeloTitulo) {
    const blocoAutoresBruto =
      semNum.split(
        /\.\s+(?=(?:“|"|[A-ZÀ-Ú][a-zà-ÿ]{1,}|[A-ZÀ-Ú]{2,}\s+[a-zà-ÿ]|[A-ZÀ-Ú]{2,}[:,]))|\bet\s+al\.\s+/i
      )[0] || '';
    const coautoresLinha = blocoAutoresBruto
      .split(/\s*;\s*|(?<=\s[A-Z]{1,4})\s*,\s*|\s+(?:e|&|and)\s+/i)
      .filter(Boolean);
    numAutoresReferencia = Math.max(1, coautoresLinha.length);
    for (const ca of coautoresLinha) {
      let caBase = ca.split(/[,;(]/)[0].trim();
      if (/[a-zà-ÿ]/.test(caBase) || ehPessoalVancouver) {
        caBase = caBase.replace(/\s+[A-Z]{1,4}$/, '').trim();
      }
      const caPartes = caBase.split(/\s+/).filter(Boolean);
      const caSemPart = caPartes.filter((p) => !PARTICULAS_NOME.has(normalizarChave(p)));
      if (caSemPart.length > 0) {
        const k = normalizarChave(caSemPart[caSemPart.length - 1]);
        if (k.length >= 3 && !SIGLAS_CONTEXTO_NAO_AUTOR.has(k)) aliasesBase.push(k);
        const kInt = normalizarChave(caSemPart.join(''));
        if (kInt.length >= 3 && !SIGLAS_CONTEXTO_NAO_AUTOR.has(kInt)) aliasesBase.push(kInt);
      }
    }
  }

  const chavesAlias = expandirAliasesAutor(aliasesBase);

  // Extrai o título real da obra removendo o bloco de autores (suporta ABNT e Vancouver com ou sem "et al." e apóstrofos curvos/retos)
  let restoAposAutores = semNum;
  const mEtAl = semNum.match(/^([A-Za-zÀ-ÿ0-9\s,.'’-]{6,220}?)\bet\s+al\.\s+([A-ZÀ-Ú0-9“"'].+)$/i);
  // Só encerra o bloco de autores se antes houver apenas nomes; um "Organização de Fulano et al."
  // depois do título não conta.
  const mEtAlVancouver =
    mEtAl &&
    !/(?:^|\s)(?!(?:d[aeo]s?|del|della|di|du|e|la|le|van|von|der|den|and)\b)[a-zà-ÿ]{2,}/.test(
      mEtAl[1]
    )
      ? mEtAl
      : null;
  const mFimAutoresPessoais =
    !mEtAlVancouver &&
    semNum.match(
      /^(?:[A-ZÀ-Ú][A-Za-zÀ-ÿ\s'’-]+,\s*(?:[A-ZÀ-Ú]\.\s*|d[aeo]s?\.?\s+|Jr\.?\s*)+(?:;\s*)?)+(.+)$/
    );
  const mFimAutoresVancouver =
    !mEtAlVancouver &&
    !mFimAutoresPessoais &&
    semNum.match(
      /^(?:(?:de\s+la\s+|van\s+der\s+|van\s+den\s+|de\s+|da\s+|do\s+|dos\s+|das\s+|del\s+|della\s+|von\s+|van\s+)?[A-ZÀ-Ú][A-Za-zÀ-ÿ'’-]+(?:\s+(?:de|da|do|dos|das|Jr\.?|Filho|Neto|[A-ZÀ-Ú][a-zà-ú'’-]+))*\s+[A-Z]{1,5}(?:\s+(?:de|da|do|dos|das)\s*[A-Z]{0,4})?(?:,\s*|\s+et\s+al\.?\s*\.?\s*|\.\s+))+(.+)$/
    );
  if (mEtAlVancouver && mEtAlVancouver[2]) {
    restoAposAutores = mEtAlVancouver[2].trim();
  } else if (mFimAutoresPessoais && mFimAutoresPessoais[1]) {
    restoAposAutores = mFimAutoresPessoais[1].trim();
  } else if (mFimAutoresVancouver && mFimAutoresVancouver[1]) {
    restoAposAutores = mFimAutoresVancouver[1].trim();
  } else if (!ehEntradaPeloTitulo) {
    const mFimInstitucional = semNum.match(
      /^[A-Za-zÀ-ÿ0-9][A-Za-zÀ-ÿ0-9\s(),.'’-]{2,95}?\.\s+([A-ZÀ-Ú0-9“"'].+)$/
    );
    if (mFimInstitucional && mFimInstitucional[1]) {
      restoAposAutores = semOrgaosSubordinados(mFimInstitucional[1].trim());
    }
  }

  // APA: o título começa depois de "(2010)." quando o trecho anterior tem forma de lista de autores
  const mApa = semNum.match(/^(.{3,300}?)\s\((?:19|20)\d\d[a-z]?(?:,[^)]{0,30})?\)\.\s+(.+)$/);
  if (mApa && /(?:,\s*[A-ZÀ-Ú]\.|\s[A-Z]{1,4}(?:,|$)|\bet\s+al\.?$)/.test(mApa[1])) {
    restoAposAutores = mApa[2].trim();
  }
  // Autor e data (eLife, Harvard): "Augusto LA, Chaby R. 2003. Título." deixa o ano no início do resto
  restoAposAutores = restoAposAutores.replace(/^\(?(?:19|20)\d\d[a-z]?\)?\s*[.,:]\s+(?=\S)/, '');

  // O título vai até o primeiro ponto final seguido de espaço e Maiúscula
  const partesTitulo = restoAposAutores.split(/\.\s+(?=[A-ZÀ-Ú0-9])/);
  const tituloExtraido = (partesTitulo[0] || restoAposAutores)
    .replace(/\.\s*$/, '')
    // Título terminado em "?" ou "!": o que vem depois, até ", v", é o periódico
    .replace(/([?!])\s+[^?!]+,\s*v$/, '$1')
    .trim();

  // Regra R36: Detecta códigos formais de documentos institucionais controlados (ex.: PRT.DAPS.MAE.001, POPs)
  const mCodigoControlado = semNum.match(
    /\b(PRT\.[A-Z0-9._-]+|POP\.[A-Z0-9._-]+|PROT\.[A-Z0-9._-]+)\b/i
  );
  const codigoControlado = mCodigoControlado ? mCodigoControlado[1].toUpperCase() : null;

  // Se for documento institucional com hierarquia de órgãos e código controlado,
  // localiza o bloco específico do título com o código
  let tituloFinal = tituloExtraido;
  // Programa ou página: "Órgão. nome-em-minúsculas. URL: ..." — o endereço não é o título
  const reEndereco = /(?:^|\s)(?:URL\s*:|https?:\/\/|Available (?:from|at)|Dispon[ií]vel em)/i;
  if (tituloFinal.search(reEndereco) === 0) {
    const antes = semNum.slice(0, semNum.search(reEndereco)).trim().replace(/\.$/, '');
    tituloFinal = antes.split(/\.\s+/).pop().trim() || tituloFinal;
  }
  if (!ehPessoalVancouver && !mEtAlVancouver && !mFimAutoresPessoais && !mFimAutoresVancouver)
    tituloFinal = tituloDePaginaWeb(semNum) || tituloFinal;
  if (codigoControlado && semNum.includes(codigoControlado)) {
    const partesPonto = semNum.split(/\.\s+/);
    const parteComCodigo = partesPonto.find((p) => p.includes(codigoControlado));
    if (parteComCodigo) {
      tituloFinal = parteComCodigo.trim();
    }
  }

  return {
    numeroRef,
    primeiroSobrenome: primeiroSegmento,
    chaveAutor: chavePrincipal,
    chavesAutorAlias: chavesAlias,
    numAutoresLinha: numAutoresReferencia,
    tituloExtraido: tituloFinal,
    defeitoPreposicaoEntrada,
    codigoControlado,
  };
}

/**
 * Reconhece o endereço de um repositório institucional (handle). Só identifica o endereço que a
 * referência declara: não prova que a obra foi aberta nem que o conteúdo confere.
 */
function verificarHandleRepositorio(linhaOuUri) {
  const s = String(linhaOuUri || '');
  const mHandle = s.match(/handle\/(\d+(?:\.\d+)*\/[\w.-]*\w)/i);
  const ehInca = /ninho\.inca\.gov\.br/i.test(s);
  if (!mHandle && !ehInca) return null;
  const handle = mHandle ? mHandle[1] : null;
  const repositorio = ehInca
    ? 'Repositório Institucional do INCA (Ninho)'
    : 'Repositório institucional';
  return {
    handle,
    tipo: ehInca ? 'dspace_inca' : 'repositorio_generico',
    repositorio,
    url: (s.match(/https?:\/\/\S+/)?.[0] || '').replace(/[.,;)]+$/, ''),
    statusAutenticidade: 'repositorio_handle_identificado',
    alertaAutenticidade: `🏛 ${repositorio}${handle ? ` (Handle ${handle})` : ''} — endereço identificado; conteúdo não conferido`,
  };
}

/**
 * Regra R9: "Autenticada via DOI" exige comparação campo a campo entre a referência declarada e o registro oficial.
 * Compara autores, volume, fascículo (issue), ano e páginas. Divergência em qualquer campo gera alerta próprio.
 */
function compararCamposDoiOficial(refDoc, csl) {
  if (!csl) return null;
  const textoRef = refDoc.textoOriginal || '';
  const divergencias = [];

  // 1. Fascículo / Issue
  // Detecta se a referência do manuscrito declarou fascículo: "n. 1", "nº 1", "no. 1", "(1)"
  const mFasciculoDeclarado =
    textoRef.match(/\bv\.\s*\d+,\s*n\.\s*(\d+)/i) ||
    textoRef.match(/,\s*n[º°.]\s*(\d+)/i) ||
    textoRef.match(/\((\d+)\):/);
  const fasciculoDeclarado = mFasciculoDeclarado ? mFasciculoDeclarado[1] : null;
  const fasciculoOficial = csl.issue ? String(csl.issue) : null;
  const normFasc = (val) =>
    String(val || '')
      .replace(/^0+/, '')
      .trim();
  const ehPublicacaoContinua = Boolean(
    csl['article-number'] ||
    csl['elocation-id'] ||
    /e\d{4,}/i.test(csl.page || '') ||
    /e\d{4,}/i.test(textoRef)
  );

  if (fasciculoDeclarado && !fasciculoOficial && ehPublicacaoContinua) {
    divergencias.push({
      campo: 'fasciculo',
      declarado: `n. ${fasciculoDeclarado}`,
      oficial: 'sem fascículo (publicação contínua)',
      mensagem: `A referência declarou "n. ${fasciculoDeclarado}", mas o registro oficial da revista (Crossref/SciELO) não possui número de fascículo (publicação contínua em volume). Recomenda-se suprimir "n. ${fasciculoDeclarado}".`,
    });
  } else if (
    fasciculoDeclarado &&
    fasciculoOficial &&
    normFasc(fasciculoDeclarado) !== normFasc(fasciculoOficial)
  ) {
    divergencias.push({
      campo: 'fasciculo',
      declarado: `n. ${fasciculoDeclarado}`,
      oficial: `n. ${fasciculoOficial}`,
      mensagem: `Divergência de fascículo: declarado "n. ${fasciculoDeclarado}", oficial "n. ${fasciculoOficial}".`,
    });
  }

  // 2. Volume
  const mVolDeclarado = textoRef.match(/\bv\.\s*(\d+)\b/i) || textoRef.match(/\bvol\.?\s*(\d+)\b/i);
  const volDeclarado = mVolDeclarado ? mVolDeclarado[1] : null;
  const volOficial = csl.volume ? String(csl.volume) : null;
  if (volDeclarado && volOficial && volDeclarado !== volOficial) {
    divergencias.push({
      campo: 'volume',
      declarado: `v. ${volDeclarado}`,
      oficial: `v. ${volOficial}`,
      mensagem: `Divergência de volume: declarado "v. ${volDeclarado}", oficial "v. ${volOficial}".`,
    });
  }

  // 3. Ano de Publicação (com tolerância de ±1 ano para Epub ahead of print vs. Volume impresso)
  const anoDeclarado = refDoc.anoBase;
  const anosOficiaisValidos = new Set();
  const registrarAno = (objData) => {
    const y = objData?.['date-parts']?.[0]?.[0];
    if (y && /^\d{4}$/.test(String(y))) anosOficiaisValidos.add(String(y));
  };
  for (const ano of csl._anos || []) anosOficiaisValidos.add(ano);
  registrarAno(csl.issued);
  registrarAno(csl['published-print']);
  registrarAno(csl['published-online']);
  registrarAno(csl.published);
  registrarAno(csl.created);
  registrarAno(csl.deposited);

  const anoOficialPrincipal = String(
    csl.issued?.['date-parts']?.[0]?.[0] || Array.from(anosOficiaisValidos)[0] || ''
  );
  const doiContemAnoDeclarado =
    anoDeclarado && String(refDoc.doi || csl.DOI || '').includes(anoDeclarado);
  const textoContemAmbosAnos =
    anoDeclarado &&
    anoOficialPrincipal &&
    textoRef.includes(anoDeclarado) &&
    textoRef.includes(anoOficialPrincipal);

  const ehAnoExatamenteOficial = anoDeclarado && anosOficiaisValidos.has(anoDeclarado);
  const ehEpubAheadOfPrintValido =
    ehAnoExatamenteOficial ||
    doiContemAnoDeclarado ||
    textoContemAmbosAnos ||
    (anoDeclarado &&
      Array.from(anosOficiaisValidos).some(
        (anoOf) => Math.abs(Number(anoDeclarado) - Number(anoOf)) <= 1
      ));

  if (anoDeclarado && anosOficiaisValidos.size > 0 && !ehEpubAheadOfPrintValido) {
    divergencias.push({
      campo: 'ano',
      declarado: anoDeclarado,
      oficial: anoOficialPrincipal,
      mensagem: `Divergência de ano: declarado "${anoDeclarado}", oficial "${anoOficialPrincipal}".`,
    });
  }

  return {
    conferido: true,
    temDivergencia: divergencias.length > 0,
    divergencias,
  };
}

/**
 * Extrai o ano real de publicação de uma entrada de referência bibliográfica
 * (ex.: "2025", "2023a", "2023b", "2023c", "2002"), ignorando intervalos no título
 * como "2012-2021", "2018-2019", "2019-2020" e datas de acesso ("Acesso em: 12 out. 2026" ou "Acessado novembro 14, 2026").
 */
function extrairAnoPublicacaoReferencia(linha) {
  let s = String(linha || '');
  // 1. Remove colchetes de citação/acesso NLM/Vancouver como "[cited 2026 Nov 14]", "[citado 2026 nov. 14]", "[acesso em 14 nov. 2026]"
  s = s.replace(/\[\s*(?:cited|citado|acesso|acessado|accessed)\b[^\]]*\]/gi, ' ');
  // 2. Remove todo o bloco final de "Disponível em: ... Acesso em: 12 out. 2026.", "Available from:", "Acessado novembro 14, 2026."
  s = s.replace(
    /\b(?:Dispon[ií]vel\s+em|Available\s+from|Acesso\s+em|Acessado(?:\s+em)?|Accessed(?:\s+on)?)\s*:?[\s\S]*$/gi,
    ' '
  );
  // 3. Remove URLs (com http/https ou www.), PMIDs, PMCIDs e DOIs (pois contêm números de anos e códigos como 8746 em PMC3248746)
  s = s.replace(/https?:\/\/\S+/gi, ' ');
  s = s.replace(/\bwww\.\S+/gi, ' ');
  s = s.replace(/\bPMCID\s*:?\s*(?:PMC)?\d+\b/gi, ' ');
  s = s.replace(/\bPMID\s*:?\s*\d+\b/gi, ' ');
  s = s.replace(/\bPMC\d+\b/gi, ' ');
  s = s.replace(/\bDOI\s*:?\s*10\.\d{4,9}\/\S+/gi, ' ');
  s = s.replace(/10\.\d{4,9}\/\S+/g, ' ');
  // 4. Remove códigos de elocation como "e20240171", "e2022563", "e2022567", "ISO 13940:2015" (mantendo o ano final)
  s = s.replace(/\be(19|20)\d{4,}\b/gi, ' ');
  // 5. Remove intervalos de anos dentro de títulos de estudos (ex.: "2012-2021", "entre 1995 e 2018", "de 2000 a 2015", "between 2005 and 2019")
  s = s.replace(
    /\b(?:entre|de|from|between)\s+(19\d\d|20\d\d)\s*(?:[-–—/]|a|e|to|and)\s*(19\d\d|20\d\d)\b/gi,
    ' '
  );
  s = s.replace(/\b(19\d\d|20\d\d)\s*(?:[-–—/]|a|e|to|and)\s*(19\d\d|20\d\d)\b/gi, ' ');

  // Notas posteriores à publicação ("Atualizado em: 10 dez. 2025", "Revogada pela Lei... de 2017") não são o ano da obra
  const semNotas = s.replace(
    /(?<=[.;,\])]\s*)[[(]?(?:(?:[ÚUúu]ltima\s+)?atualiza[cç][aã]o|atualizad[oa]|modificad[oa]|revisad[oa]\s+em|revogad[oa]|alterad[oa]|retificad[oa]|republicad[oa]|consolidad[oa]|(?:obra\s+)?originalmente\s+publicad[oa]|publicad[oa]\s+originalmente|(?:trabalho\s+)?original\s+publicad[oa]|updated|last\s+updated|revised|originally\s+published|original\s+work\s+published)\b[\s\S]*$/i,
    ' '
  );
  if (/\b(?:19|20)\d\d[a-z]?\b/.test(semNotas)) s = semNotas;

  const inicial = lerAutoresEDataIniciais(linha);
  if (inicial) {
    const [, base, sufixo] = inicial.ano.match(/^(s\.d\.|\d{4})([a-z]?)$/);
    return { anoCompleto: inicial.ano, anoBase: base, sufixoAno: sufixo };
  }
  s = s.replace(RE_SEM_DATA, 's.d.');

  // 6. Procura todos os anos candidatos (inclui colchetes, sufixos a-f, e formatos especiais como [20--a], [s.d.])
  const todosAnos = [
    ...s.matchAll(
      /(?:\[(19\d\d|20\d\d|20--)([a-z])?\]|\b(19\d\d|20\d\d)([a-z])?\b|\[?(s\.d\.)\]?)(?=[\s.,;):\]!]|$)/gi
    ),
  ];
  if (!todosAnos.length) {
    // Fallback na linha bruta se necessário (suporta [20--b] e [s.d.])
    const mFallback = String(linha || '').match(
      /(?:\[(19\d\d|20\d\d|20--)([a-z])?\]|\b(19\d\d|20\d\d)([a-z])?\b|\[?(s\.d\.)\]?)/i
    );
    const bAno = mFallback ? mFallback[1] || mFallback[3] || mFallback[5] || '' : '';
    const bSuf = mFallback ? mFallback[2] || mFallback[4] || '' : '';
    return {
      anoCompleto: bAno ? `${bAno.toLowerCase()}${bSuf.toLowerCase()}` : '',
      anoBase: bAno ? bAno.toLowerCase() : '',
      sufixoAno: bSuf ? bSuf.toLowerCase() : '',
    };
  }

  // O ano de publicação na ABNT e em Vancouver fica no final da referência (após periódico/editora/local)
  const ultimo = todosAnos[todosAnos.length - 1];
  const anoBase = (ultimo[1] || ultimo[3] || ultimo[5] || '').toLowerCase();
  const sufixoAno = (ultimo[2] || ultimo[4] || '').toLowerCase();
  return {
    anoCompleto: `${anoBase}${sufixoAno}`,
    anoBase,
    sufixoAno,
  };
}

/**
 * Classifica se a referência é um Artigo Científico de Periódico ('artigo_periodico'),
 * um Documento Normativo / Lei / Ato Normativo / Publicação Institucional Oficial / Livro ('norma_livro_institucional'),
 * ou um Periódico Regional / Literatura Cinzenta sem DOI ('periodico_regional_sem_doi'),
 * usando o classificador harmonizado LeNER-Br + LexML + BVS/SUS + CSL-JSON nativo do Mendeley/Zotero.
 */
function classificarNaturezaReferencia(linha, doi, metadadoCslEmbutido = null) {
  const s = sanitizarCamposGerenciadorBibliografia(String(linha || '')).trim();
  const res = classificarReferenciaHarmonizada(s, doi, metadadoCslEmbutido);
  return res.natureza;
}

// ---------- 3. Delimitação de Corpo do Texto, Seção de Referências e Pós-Referências ----------
/** Partes finais do artigo: o nome fica no texto, porque outras conferências procuram por ele. */
const RE_SECAO_FINAL =
  /^(?:acknowledge?ments?|funding|data availability(?: statement)?|(?:authors?['’]?s?['’]? )?contributions?|conflicts? of interests?|competing interests|ethical considerations)\s*:?$/i;

function ehTituloSecao(texto) {
  const s = String(texto || '').trim();
  // Título numerado em subnível pode ser longo: "3.2 O câncer de mama, a perda de seguimento e..."
  if (/^\d{1,2}(?:\.\d{1,2})+\.?\s+[A-ZÀ-Ú]/.test(s) && !/[.!?;,:]$/.test(s) && s.length <= 170)
    return s.split(/\s+/).length <= 24;
  if (!s || s.length > 90) return false;
  if (/[.!?;,]$/.test(s)) return false;
  // Nunca trata legendas de figuras/quadros/tabelas, fontes ou células/fórmulas tabulares como títulos de seção
  if (
    /^(?:\d{1,3}\s+)?(?:figura|tabela|quadro|gr[aá]fico|mapa|diagrama|fluxograma|fotografia|organograma|esquema|ficha)\s+\d+\s*[:.–—-]/i.test(
      s
    )
  )
    return false;
  if (/^fonte\s*[:–—-]/i.test(s)) return false;
  if (/[÷×=]/.test(s) || /\s{3,}/.test(s)) return false;
  if (/^\d{1,4}$/.test(s)) return false;
  if (
    /^(?:\d+(?:\.\d+)*\.?\s+)?(?:introdu[cç][aã]o|objetivos?(?:\s+geral|\s+espec[ií]ficos)?|metodologia|percurso\s+metodol[oó]gico|materiais?\s+e\s+m[eé]todos?|m[eé]todos?|resultados?(?:\s+esperados|\s+e\s+discuss[aã]o)?|discuss[aã]o|conclus[aã]o|conclus[oõ]es|considera[cç][oõ]es\s+finais|revis[aã]o\s+de\s+literatura|referencial\s+te[oó]rico|fundamenta[cç][aã]o\s+te[oó]rica|cronograma|or[cç]amento|viabilidade(?:\s+e\s+riscos)?|background|introduction|(?:(?:materials?|patients|subjects|participants) and )?methods?|methodology|results(?: and discussion)?|discussion(?: and conclusions?)?|conclusions?|limitations)(?:\s*:)?$/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^\d+(?:\.\d+)+\s+[A-ZÀ-Ú]/.test(s) && s.split(/\s+/).length <= 12) return true;
  if (/^\d{1,2}\s+[A-ZÀ-Ú]{2,}/.test(s) && s.split(/\s+/).length <= 10 && !/:/.test(s)) return true;
  if (
    s === s.toUpperCase() &&
    /[A-ZÀ-Ú]{5,}/.test(s) &&
    s.split(/\s+/).length <= 10 &&
    (s.split(/\s+/).length >= 2 || s.length >= 6)
  )
    return true;
  return false;
}

function ehInicioSecaoPosReferencias(texto) {
  const s = String(texto || '').trim();
  if (!s) return false;
  return ehFimDeArtigoDeRevista(s) || ehInicioAnexoOuNota(s);
}

/** Abreviaturas, dados editoriais e "como citar", que a revista imprime depois das referências. */
function ehFimDeArtigoDeRevista(s) {
  // Fim de artigo de revista: abreviaturas, dados editoriais e "como citar" não são referências
  if (
    /^(?:(?:list of )?abbreviations|(?:lista de )?(?:abreviaturas|siglas)(?: e siglas)?|acknowledge?ments?|author(?:s['’]|['’]s)? contributions?|(?:conflicts?|declarations?) of (?:competing )?interests?|competing interests|supplementary (?:material|information|data)|publisher['’]s note|additional information|multimedia appendix(?: \d+)?)\s*:?$/i.test(
      s
    ) ||
    // Lista na mesma linha do título: "Abbreviations FHIR: Fast Healthcare..."
    /^(?:list of )?abbreviations:?\s+\p{L}[\p{L}\d-]{1,14}\s*[:,–—-]\s/iu.test(s) ||
    // "Abstract" e "Resumen" repetidos no fim, como nas revistas da SciELO
    /^(?:abstract|resumen|resumo|appendix|appendices|publisher['’]s note)(?:\s+\p{L}|$)/iu.test(
      s
    ) ||
    /^(?:edited by [A-Z]|(?:please )?cite (?:this article )?as\s*:|como citar\s*:?|©\s*\p{Lu})/iu.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

function ehInicioAnexoOuNota(s) {
  // Títulos explícitos de seções pós-referências (ex.: "NOTA PARA A ORIENTAÇÃO", "ANEXO A", "APÊNDICE", etc.)
  if (
    /^(?:\d+(?:\.\d+)*\.?\s*)?(?:notas?\s+para\s+a?\s*orienta[cç][aã]o|notas?\s+ao\s+orientador|anexos?|ap[eê]ndices?|gloss[aá]rio|agradecimentos?|ficha\s+catalogr[aá]fica|termo\s+de\s+consentimento|carta\s+de\s+anu[eê]ncia|declara[cç][aã]o)\b/i.test(
      s
    )
  ) {
    return true;
  }
  if (/^(?:anexo|ap[eê]ndice)\s+[a-z0-9]/i.test(s)) {
    return true;
  }
  return false;
}

// Autor e data sem numeracao em caixa mista (Vancouver/eLife): "Bielecki J,", "De Lucca AJ,", "van der Waals JD,", "Smith J. 2010."
const RE_INICIO_AUTOR_INICIAIS =
  /^(?:(?:de|da|do|dos|das|del|della|di|du|van|von|der|den|le|la)\s+){0,3}[A-ZÀ-Ú][A-Za-zÀ-ÿ'’-]+(?:[\s-](?:(?:de|da|do|dos|das|del|van|von|der|den|le|la)\s+)?[A-ZÀ-Ú][a-zà-ÿ'’-]+){0,3}\s+[A-Z]{1,4}(?:,\s|\s+et\s+al\b|\.\s+(?:\(?(?:19|20)\d\d))/;
// APA em caixa mista: "Smith, J. A., & Doe, B. (2010).", "Silva, M. R. (2019)."
const RE_INICIO_AUTOR_APA =
  /^(?:(?:de|da|do|dos|das|del|van|von|der|den|le|la)\s+){0,3}[A-ZÀ-Ú][A-Za-zÀ-ÿ'’-]+(?:\s[A-ZÀ-Ú][a-zà-ÿ'’-]+){0,2},\s+(?:[A-ZÀ-Ú]\.\s*(?:-\s*)?){1,3}(?:,|\(|&|$|\s)/;

function ehInicioNovaReferencia(linha, bufferAnterior) {
  const s = sanitizarCamposGerenciadorBibliografia(String(linha || '')).trim();
  const buf = String(bufferAnterior || '').trim();
  if (!s) return false;

  // Fragmentos de continuação (página isolada, anos isolados, cauda de DOI/URL, linha iniciada em minúscula) nunca iniciam referência
  if (/^\d{1,4}$/.test(s)) return false;
  if (/^[a-zà-ÿ]/.test(s) && !lerAutoresEDataIniciais(s)) return false;
  if (/^(?:19|20)\d\d[a-z]?(?:\.|,|;|:|\s|$)/.test(s)) return false;
  if (
    /^\d+(?:\.\d+)?-[a-z0-9-]+/i.test(s) ||
    /^[0-9]{4,}[a-z0-9.-]*\.?$/i.test(s) ||
    /^[0-9]{2,6}x[0-9]{4,}/i.test(s)
  )
    return false;
  if (buf && /(?:https?:\/\/|www\.|DOI\s*:?\s*|10\.\d{4,9}\/)\S*[-/]$/i.test(buf)) return false;

  // Numeração explícita de referência (1 a 3 dígitos — exclui anos de 4 dígitos)
  if (
    !/^(?:19|20)\d\d/.test(s) &&
    /^(?:\[\d{1,3}\]|\d{1,3}\.|\(\d{1,3}\))\s+[A-Za-zÀ-ÿ0-9]/.test(s)
  ) {
    return true;
  }
  // Se o buffer anterior ainda não tem ano (inclusive sufixos 2026a/2018b) nem DOI nem URL, a referência anterior ainda não acabou!
  if (
    buf &&
    !/\b(?:19\d\d|20\d\d|20--|19--)[a-z]?\b/i.test(buf) &&
    !/\[s\.d\.?\]/i.test(buf) &&
    buf.search(RE_SEM_DATA) < 0 &&
    !/\b10\.\d{4,9}\/\S+/.test(buf) &&
    !/https?:\/\//.test(buf) &&
    !/www\.\S+/i.test(buf)
  ) {
    return false;
  }
  // Linhas que começam com dados de publicação, ano, cidade ou periódicos são continuações da mesma referência
  if (/^(?:19|20)\d\d/.test(s)) return false;
  if (
    /^(?:Bras[ií]lia|Rio de Janeiro|S[aã]o Paulo|Genebra|Curitiba|Goi[aâ]nia|New York|London|Boston)\s*[:;,]/i.test(
      s
    )
  )
    return false;
  if (
    /^(?:Dispon[ií]vel|Available|Acesso|Acessado|Accessed|DOI|https?|www\.|v\.|vol\.|n\.|nº|no\.|p\.|pp\.|ed\.|edn\.|supl\.|Preprint)/i.test(
      s
    )
  )
    return false;
  if (
    /^(?:Journal|Revista|Cadernos|Ci[eê]ncia|Epidemiologia|Arquivos|American Journal|American College|Nature|Lancet|PLOS|BMC|Arq\.|Di[aá]rio Oficial)\b/i.test(
      s
    )
  )
    return false;

  if (lerAutoresEDataIniciais(s)) return true;

  // Início de nova referência ABNT / Vancouver
  if (
    /^[A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+(?:(?:\s+(?:de|da|do|dos|das)\s+|\s+)[A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+)*,\s+[A-ZÀ-Ú](?:\.|[a-zA-ZÀ-ÿ])/.test(
      s
    )
  )
    return true;
  if (
    RE_INICIO_AUTOR_INICIAIS.test(s) ||
    RE_INICIO_AUTOR_APA.test(s) ||
    (RE_AUTOR_UNICO_VANCOUVER.test(s) && (!buf || /[.)\]\d/]\s*$/.test(buf)))
  )
    return true;
  if (
    /^(?:BRASIL|MINIST[EÉ]RIO DA SA[UÚ]DE|SECRETARIA MUNICIPAL|SECRETARIA DE ESTADO|INSTITUTO NACIONAL|INSTITUTO FEDERAL|ORGANIZA[CÇ][AÃ]O MUNDIAL|CONASS|CONASEMS|WORLD HEALTH|HL7 INTERNATIONAL|IHE INTERNATIONAL|CURITIBA|GOI[AÁ]S|WHO|S[AÃ]O PAULO|PARAN[AÁ]|SANTA CATARINA|CONSELHO NACIONAL|NATIONAL LIBRARY|VIRGINIA-MARYLAND|SNOMED INTERNATIONAL|INTERNATIONAL ORGANIZATION)\b/i.test(
      s
    )
  )
    return true;
  // ABNT NBR 6023: entrada pelo título quando a linha anterior terminou uma referência com ano (PRIMEIRA palavra em CAIXA ALTA + resto do título)
  if (
    buf &&
    /[.)\]]\s*$/.test(buf) &&
    /^(?:[A-ZÀ-Ú]{2,}|(?:O|A|OS|AS|UM|UMA|THE|AN)\s+[A-ZÀ-Ú]{2,})(?:\s+[A-ZÀ-Ú]{2,})?\s+[a-zà-ÿ]{2,}/.test(
      s
    ) &&
    !/^(?:Journal|Revista|Cadernos|Ci[eê]ncia|Epidemiologia|Arquivos|Dispon[ií]vel|Acesso|Available|Accessed|Preprint)\b/i.test(
      s
    )
  ) {
    return true;
  }
  if (
    /^(?:[A-ZÀ-Ú]{2,}[A-ZÀ-Ú0-9\s/._'-]{1,78}(?:\s*\([^)]+\))?)\s*[.:]\s+[A-Za-zÀ-ÿ0-9“"']/.test(
      s
    ) &&
    !/^(?:Dispon[ií]vel|Acesso|Acessado|Volume|Fasc[ií]culo|Nota|Fonte|DOI|URL|ISSN|ISBN)\b/i.test(
      s
    )
  ) {
    return true;
  }
  return false;
}

/** Vancouver com um autor só: "Damacena GVC. Título". Sigla de estado não é inicial de autor. */
const RE_AUTOR_UNICO_VANCOUVER =
  /^\p{Lu}[\p{L}'’-]+(?: \p{Lu}[\p{L}'’-]+)? (?!(?:AC|AL|AP|AM|BA|CE|DF|ES|GO|MA|MT|MS|MG|PA|PB|PR|PE|PI|RJ|RN|RS|RO|RR|SC|SP|SE|TO)\.)\p{Lu}{1,3}\. ["“']?\p{Lu}\p{L}*[ :]/u;

function ehLinhaReferenciaValida(linha) {
  const s = sanitizarCamposGerenciadorBibliografia(String(linha || '')).trim();
  if (s.length < 22) return false;
  if (/^(?:refer[eê]ncias|bibliografia)/i.test(s) && s.length < 45) return false;

  // Uma referência válida precisa ter um ano (19xx/20xx) OU um DOI/URL e começar com padrão de autoria
  if (lerAutoresEDataIniciais(s)) return true;
  const temAnoOuDoi =
    s.search(RE_SEM_DATA) >= 0 ||
    /\b(19\d\d|20\d\d)[a-f]?\b/.test(s) ||
    /\b10\.\d{4,9}\/\S+/.test(s) ||
    /https?:\/\/\S+/i.test(s) ||
    /\bwww\.\S+/i.test(s);
  if (!temAnoOuDoi) return false;

  // Rejeita itens de lista numerada de texto corrido APENAS se não tiverem estrutura bibliográfica (ano/DOI/URL/ponto após autor)
  if (
    /^\d+\.\s+[A-ZÀ-Ú][a-zà-ú]+\s+[a-zà-ú]+[^.]{5,80}:\s+[a-zà-ú]/.test(s) &&
    !/\bDOI\b/i.test(s) &&
    !/\b(19\d\d|20\d\d)\b/.test(s)
  ) {
    return false;
  }

  // Rejeita parágrafos puramente narrativos
  if (
    /^(?:esta\s+se[cç][aã]o|registram-se|conforme\s+sua|atendendo\s+[àa]|foi\s+incorporado|o\s+texto\s+foi)\b/i.test(
      s
    )
  ) {
    return false;
  }

  // Deve começar com numeração Vancouver ([1], 1.) seguida de autor (inclusive partículas como "da Silva") ou SOBRENOME/INSTITUIÇÃO em maiúsculas
  const comecaComAutor =
    /^(?:\[\d+\]\s*|\d+\.\s*)(?:[A-Za-zÀ-ÿ0-9“"']{2,}|[A-ZÀ-Ú]\.)|^[A-ZÀ-Ú0-9]{2,}/.test(s) ||
    RE_INICIO_AUTOR_INICIAIS.test(s) ||
    RE_INICIO_AUTOR_APA.test(s) ||
    RE_AUTOR_UNICO_VANCOUVER.test(s);
  return comecaComAutor;
}

/**
 * Lista numerada em sequência (1, 2, 3...): só o próximo número abre entrada. Sem isso, a linha de
 * continuação que começa por um coautor ("Freedman ND, et al.") vira uma referência que não existe.
 */
function iniciosDaListaNumerada(linhas) {
  const inicios = new Set();
  let ultimo = 0;
  linhas.forEach((l, i) => {
    const m = l.match(/^(?:\[(\d{1,3})\]|(\d{1,3})\.|(\d{1,3})(?=\s+\p{Lu}))\s*(?=\S)/u);
    const n = m ? Number(m[1] || m[2] || m[3]) : 0;
    if (n > ultimo && n <= ultimo + (ultimo ? 3 : 1)) {
      inicios.add(i);
      ultimo = n;
    }
  });
  return inicios.size >= 5 && inicios.has(0) ? inicios : null;
}

function dividirCorpoEReferencias(textoCompleto) {
  const textoSanitizado = sanitizarCamposGerenciadorBibliografia(String(textoCompleto || ''));
  const linhasBrutas = textoSanitizado.split(/\r?\n/);
  const itensComLinha = [];
  for (let idx = 0; idx < linhasBrutas.length; idx++) {
    const texto = linhasBrutas[idx].trim();
    if (texto) {
      itensComLinha.push({ texto, numLinha: idx + 1 });
    }
  }

  const reCabecalhoRef =
    /^(?:\d+(?:\.\d+)*\s*)?(?:refer[eê]ncias(?:\s+bibliogr[aá]ficas)?|bibliografia(?:\s+consultada)?|references|bibliography|works\s+cited|literature\s+cited|reference\s+list|obras\s+citadas|trabalhos\s+citados|bibliograf[ií]a|r[eé]f[eé]rences(?:\s+bibliographiques)?|bibliographie|ouvrages\s+cit[eé]s|riferimenti(?:\s+bibliografici)?|opere\s+citate|literaturverzeichnis|literatur|zitierte\s+werke|quellenverzeichnis)\s*:?\s*$/i;
  let indiceRef = -1;
  for (let i = Math.floor(itensComLinha.length * 0.25); i < itensComLinha.length; i++) {
    if (reCabecalhoRef.test(itensComLinha[i].texto)) {
      indiceRef = i;
      break;
    }
  }
  if (indiceRef === -1) {
    for (let i = 0; i < itensComLinha.length; i++) {
      if (reCabecalhoRef.test(itensComLinha[i].texto)) {
        indiceRef = i;
        break;
      }
    }
  }

  const fatiaCorpo = indiceRef === -1 ? itensComLinha : itensComLinha.slice(0, indiceRef);
  const fatiaAposCabecalhoRef = indiceRef === -1 ? [] : itensComLinha.slice(indiceRef + 1);

  // 1. Agrupa linhas do corpo em parágrafos reais (evitando quebras de citações por quebras de linha em PDF e isolando células de tabelas)
  let secaoAtual = 'Corpo do Texto';
  let contadorParagrafo = 0;
  let contadorParagrafoCap1 = 0;
  const paragrafosCorpo = [];
  let bufferPar = '';
  let linhaInicioPar = 1;
  let celulaAnteriorTerminou = false;

  let bufferEhCelulaTabela = false;
  for (const item of fatiaCorpo) {
    const ehInicioOuMeioCelula = item.texto.includes('\uE003');
    const ehFimDeCelula = item.texto.includes('\uE002');
    let textoLimpo = item.texto.replace(/[\uE002\uE003]/g, '').trim();
    if (!textoLimpo) {
      if (ehFimDeCelula) {
        if (bufferPar.trim()) {
          contadorParagrafo++;
          contadorParagrafoCap1++;
          paragrafosCorpo.push({
            texto: bufferPar.trim(),
            numParagrafo: contadorParagrafo,
            numParagrafoNaSecao: contadorParagrafoCap1,
            numLinha: linhaInicioPar,
            secao: secaoAtual,
            ehCelulaTabela: bufferEhCelulaTabela,
          });
          bufferPar = '';
        }
        celulaAnteriorTerminou = true;
        bufferEhCelulaTabela = false;
      }
      continue;
    }
    // Ignora números isolados de página residual de PDF no fluxo do corpo e limpa prefixo numérico colado em legendas
    if (/^\d{1,4}$/.test(textoLimpo)) continue;
    textoLimpo = textoLimpo.replace(
      /^\d{1,3}\s+(?=(?:Figura|Tabela|Quadro|Gr[aá]fico|Mapa|Diagrama|Fluxograma|Fotografia|Organograma|Esquema|Fonte)\b)/i,
      ''
    );

    if (
      !ehInicioOuMeioCelula &&
      !ehFimDeCelula &&
      !bufferEhCelulaTabela &&
      (ehTituloSecao(textoLimpo) || RE_SECAO_FINAL.test(textoLimpo))
    ) {
      if (bufferPar.trim()) {
        contadorParagrafo++;
        contadorParagrafoCap1++;
        paragrafosCorpo.push({
          texto: bufferPar.trim(),
          numParagrafo: contadorParagrafo,
          numParagrafoNaSecao: contadorParagrafoCap1,
          numLinha: linhaInicioPar,
          secao: secaoAtual,
        });
        bufferPar = '';
      }
      secaoAtual = textoLimpo;
      contadorParagrafoCap1 = 0;
      celulaAnteriorTerminou = false;
      if (RE_SECAO_FINAL.test(textoLimpo)) {
        bufferPar = textoLimpo;
        linhaInicioPar = item.numLinha;
      }
      continue;
    }

    const ehLegendaOuFonte =
      /^(?:(?:figura|tabela|quadro|gr[aá]fico|mapa|diagrama|fluxograma|fotografia|organograma|esquema)\s+\d+\s*[:.–—-]|fonte\s*[:–—-])/i.test(
        textoLimpo
      );
    if (ehLegendaOuFonte && bufferPar.trim()) {
      contadorParagrafo++;
      contadorParagrafoCap1++;
      paragrafosCorpo.push({
        texto: bufferPar.trim(),
        numParagrafo: contadorParagrafo,
        numParagrafoNaSecao: contadorParagrafoCap1,
        numLinha: linhaInicioPar,
        secao: secaoAtual,
      });
      bufferPar = '';
    }

    if (bufferPar && !celulaAnteriorTerminou && !/[.!?:]$/.test(bufferPar) && !ehLegendaOuFonte) {
      bufferPar += ' ' + textoLimpo;
    } else if (
      bufferPar &&
      !celulaAnteriorTerminou &&
      textoLimpo.length > 0 &&
      /^[a-zà-ÿ]/.test(textoLimpo) &&
      !ehLegendaOuFonte
    ) {
      bufferPar += ' ' + textoLimpo;
    } else {
      if (bufferPar.trim()) {
        contadorParagrafo++;
        contadorParagrafoCap1++;
        paragrafosCorpo.push({
          texto: bufferPar.trim(),
          numParagrafo: contadorParagrafo,
          numParagrafoNaSecao: contadorParagrafoCap1,
          numLinha: linhaInicioPar,
          secao: secaoAtual,
        });
      }
      bufferPar = textoLimpo;
      linhaInicioPar = item.numLinha;
      bufferEhCelulaTabela = ehInicioOuMeioCelula || ehFimDeCelula;
    }
    if (ehInicioOuMeioCelula || ehFimDeCelula) {
      bufferEhCelulaTabela = true;
    }

    if (ehFimDeCelula) {
      if (bufferPar.trim()) {
        contadorParagrafo++;
        contadorParagrafoCap1++;
        paragrafosCorpo.push({
          texto: bufferPar.trim(),
          numParagrafo: contadorParagrafo,
          numParagrafoNaSecao: contadorParagrafoCap1,
          numLinha: linhaInicioPar,
          secao: secaoAtual,
          ehCelulaTabela: bufferEhCelulaTabela,
        });
        bufferPar = '';
      }
      celulaAnteriorTerminou = true;
      bufferEhCelulaTabela = false;
    } else {
      celulaAnteriorTerminou = false;
    }
  }
  if (bufferPar.trim()) {
    contadorParagrafo++;
    contadorParagrafoCap1++;
    paragrafosCorpo.push({
      texto: bufferPar.trim(),
      numParagrafo: contadorParagrafo,
      numParagrafoNaSecao: contadorParagrafoCap1,
      numLinha: linhaInicioPar,
      secao: secaoAtual,
    });
  }

  // 2. Delimita referências e eventuais seções pós-referências (Anexos / Apêndices)
  const fatiaRef = [];
  const linhasPosReferencias = [];
  let entrouPosReferencias = false;
  let ultimoNumero = 0;

  for (const item of fatiaAposCabecalhoRef) {
    const textoLimpo = item.texto.replace(/[\uE002\uE003]/g, '').trim();
    if (!textoLimpo) continue;
    if (!entrouPosReferencias && ehInicioSecaoPosReferencias(textoLimpo)) {
      entrouPosReferencias = true;
    }
    // Agradecimentos no pé da primeira coluna e a lista que segue na outra: a numeração continua
    const numero = Number(textoLimpo.match(/^(\d{1,3})\.\s+\p{Lu}.{30,}/u)?.[1] || 0);
    if (entrouPosReferencias && ultimoNumero >= 3 && numero === ultimoNumero + 1)
      entrouPosReferencias = false;
    if (!entrouPosReferencias && numero) ultimoNumero = numero;
    if (entrouPosReferencias) {
      linhasPosReferencias.push({ texto: textoLimpo, numLinha: item.numLinha });
    } else {
      // Remove números isolados de página residual de PDF dentro da seção de referências
      if (/^\d{1,4}$/.test(textoLimpo)) continue;
      fatiaRef.push(textoLimpo);
    }
  }

  // 3. Agrupa linhas da seção de referências em entradas bibliográficas completas e coesas, reparando DOIs/URLs quebrados em PDF
  const linhasReferenciasBrutas = [];
  let bufferRef = '';
  // Quando quase toda linha já é uma entrada completa (Word), as demais também são: evita colar a
  // entrada pelo título ou por partícula minúscula na anterior. Em PDF quebrado a proporção é baixa.
  const cadaLinhaEhEntrada =
    fatiaRef.length >= 5 &&
    fatiaRef.filter((l) => l.length >= 40 && ehLinhaReferenciaValida(l)).length >=
      fatiaRef.length * 0.7;
  const ehEntradaMinoritaria = (l) =>
    cadaLinhaEhEntrada &&
    l.length >= 40 &&
    /[.)\]/\w]$/.test(bufferRef.trim()) &&
    (/\b(?:19|20)\d\d[a-z]?\b/.test(l) || l.search(RE_SEM_DATA) >= 0 || /https?:\/\//.test(l)) &&
    !/^(?:dispon[ií]vel|available|acess|accessed|doi\b|https?:|v\.|n\.|p\.)/i.test(l);
  const inicioNumerado = iniciosDaListaNumerada(fatiaRef);
  const ultimoInicio = inicioNumerado ? Math.max(...inicioNumerado) : -1;
  for (const [i, linha] of fatiaRef.entries()) {
    // Tabelas e figuras impressas depois da última entrada não fazem parte dela
    if (
      inicioNumerado &&
      i > ultimoInicio &&
      /^(?:table|tabela|figure|figura|quadro)\s+\d+\b/i.test(linha)
    )
      break;
    // "12 Silva AB" passa a "12. Silva AB", a forma que o restante da auditoria lê
    const l = inicioNumerado?.has(i) ? linha.replace(/^(\d{1,3})(?=\s)/, '$1.') : linha;
    const abreEntrada = inicioNumerado
      ? inicioNumerado.has(i)
      : ehInicioNovaReferencia(l, bufferRef) || ehEntradaMinoritaria(l);
    if (abreEntrada) {
      if (bufferRef.trim()) {
        linhasReferenciasBrutas.push(bufferRef.trim());
      }
      bufferRef = l;
    } else if (
      bufferRef &&
      /(?:https?:\/\/|www\.|DOI\s*:?\s*|10\.\d{4,9}\/)\S*[-/]$/i.test(bufferRef.trimEnd())
    ) {
      bufferRef = bufferRef.trimEnd() + l.trimStart();
    } else {
      bufferRef = bufferRef ? bufferRef + ' ' + l : l;
    }
  }
  if (bufferRef.trim()) {
    linhasReferenciasBrutas.push(bufferRef.trim());
  }

  // 4. Normaliza DOIs/URLs quebrados por espaços residuais e separa eventuais entradas ABNT coladas na mesma linha
  const linhasReferencias = [];
  for (const entryBruta of linhasReferenciasBrutas) {
    let s = entryBruta;
    for (let passo = 0; passo < 3; passo++) {
      const prox = s
        .replace(
          /((?:https?:\/\/|www\.|DOI\s*:?\s*|10\.\d{4,9}\/)[^\s,;()<>"]*?[-/])\s+([a-zA-Z0-9._-]{2,})/gi,
          '$1$2'
        )
        .replace(/,\s+\d{1,3}\s+(?=v\.\s*\d)/gi, ', ');
      if (prox === s) break;
      s = prox;
    }
    // Separa entradas distintas que tenham ficado concatenadas na mesma linha após DOI, data de acesso ou ponto final de entrada com ano
    const partesSeparadas = s
      .split(
        /(?<=\b10\.\d{4,9}\/\S+)\s+(?=[A-ZÀ-Ú]{2,}[A-ZÀ-Ú\s'’-]*,\s+[A-ZÀ-Ú]\.|(?:BRASIL|MINIST[EÉ]RIO|INSTITUTO|ORGANIZA[CÇ][AÃ]O|WORLD|AMERICAN|INTERNATIONAL|CONSELHO|SECRETARIA|CURITIBA)\b)/
      )
      .flatMap((p) =>
        p.split(
          /(?<=\b(?:19|20)\d\d[a-z]?\.[^.]{0,180}?\.\s*)(?=[A-ZÀ-Ú]{2,}(?:-[A-ZÀ-Ú]{2,})*(?:\s+(?:DE|DA|DO|DOS|DAS|E))?,\s+[A-ZÀ-Ú]\.)/
        )
      )
      .map((p) => p.replace(/\s+\d{1,3}$/, (m) => (/^\s+(?:19|20)\d{2}$/.test(m) ? m : '')).trim())
      .filter(Boolean);
    linhasReferencias.push(...partesSeparadas);
  }

  return {
    paragrafosCorpo,
    linhasReferencias,
    linhasPosReferencias,
  };
}

/**
 * Expande uma expressão numérica de citações Vancouver (ex.: "3, 12–14, 23, 25-28" ou "34, 35, 36 e 37")
 * em um array de inteiros únicos válidos [3, 12, 13, 14, 23, 25, 26, 27, 28].
 */
function expandirIntervalosNumericosVancouver(expr, maxRef = 500) {
  const numeros = new Set();
  const limpo = String(expr || '')
    .replace(/\s+e\s+/gi, ',')
    .replace(/[;]/g, ',');
  for (const parte of limpo.split(',')) {
    const p = parte.trim();
    if (!p) continue;
    const mRange = p.match(/^(\d{1,3})\s*[-–—]\s*(\d{1,3})$/);
    if (mRange) {
      const ini = Number(mRange[1]);
      const fim = Number(mRange[2]);
      if (ini >= 1 && fim >= ini && fim <= maxRef && fim - ini <= 50) {
        for (let k = ini; k <= fim; k++) numeros.add(k);
      }
    } else if (/^\d{1,3}$/.test(p)) {
      const n = Number(p);
      if (n >= 1 && n <= maxRef) numeros.add(n);
    }
  }
  return [...numeros];
}

// Mapa de sobrescritos Unicode (¹²³...) para dígitos normais
const MAPA_UNICODE_SUPERSCRIPT = {
  '⁰': '0',
  '¹': '1',
  '²': '2',
  '³': '3',
  '⁴': '4',
  '⁵': '5',
  '⁶': '6',
  '⁷': '7',
  '⁸': '8',
  '⁹': '9',
  '⁻': '-',
  '‒': '-',
  '–': '-',
  '—': '-',
};

function normalizarSuperscriptUnicodeParaColchetes(frase, opcoes = {}) {
  if (opcoes && opcoes.ehCelulaTabela) {
    return String(frase || '');
  }
  const str = String(frase || '');
  if (
    /^\s*[¹²³⁴⁵⁶⁷⁸⁹]\s+[A-ZÀ-Ú“"']/.test(str) ||
    /\bIC\s*95%.*\s[¹²³⁴⁵⁶⁷⁸⁹]\s+[A-ZÀ-Ú]/.test(str)
  ) {
    return str;
  }
  return str.replace(/[¹²³⁴⁵⁶⁷⁸⁹][⁰¹²³⁴⁵⁶⁷⁸⁹,⁻–—]*/g, (m, offset, fullStr) => {
    const antes = fullStr.slice(Math.max(0, offset - 12), offset);
    const depois = fullStr.slice(offset + m.length, offset + m.length + 12);
    if (/(?:\b(?:m|km|cm|mm|dm|χ|r|R|I|10))$/i.test(antes)) return m;
    if ((offset === 0 || /[.!;]\s+$/.test(antes)) && /^\s+[A-ZÀ-Ú“"']/.test(depois)) return m;
    const conv = m
      .split('')
      .map((c) => MAPA_UNICODE_SUPERSCRIPT[c] ?? c)
      .join('');
    return ` [${conv}] `;
  });
}

/**
 * Classifica a Intenção Discursiva da Citação (Citation Intent Analysis - Inspirado no onecite / SciCite):
 * Identifica se a citação tem papel metodológico, comprobatório/apoio, contrapositivo/crítica ou conceitual.
 */
function classificarIntencaoCitacao(frase, autor) {
  const f = String(frase || '').toLowerCase();

  if (
    /\b(?:m[eé]todo|metodologia|procedimento|protocolo|t[eé]cnica|escala|question[aá]rio|instrumento|algoritmo|software|utiliz(?:ou|ado|aram|am-se)|aplic(?:ou|ado|aram|a-se)|propost[oa]|adaptad[oa]|adotad[oa]|com\s+base\s+n[oa]|segundo\s+o\s+modelo)\b/i.test(
      f
    )
  ) {
    return { categoria: 'metodologica', rotulo: '🔬 Uso Metodológico / Instrumental' };
  }
  if (
    /\b(?:em\s+contrapartida|ao\s+contr[aá]rio|diverg(?:e|em|indo)|em\s+contraste|diferente\s+d[eo]|discord(?:a|am)|contesta|apesar\s+de|embora\s+o\s+estudo|lacuna|diverg[eê]ncia)\b/i.test(
      f
    )
  ) {
    return { categoria: 'contrapositiva', rotulo: '⚡ Contraposição / Achados Divergentes' };
  }
  if (
    /\b(?:confirm(?:a|am|ando|ado)|corrobor(?:a|am|ando|ado)|em\s+conson[aâ]ncia|em\s+acordo|conforme\s+demonstrad[oa]|sustentad[oa]|achados\s+semelhantes|resultados\s+convergentes|evidenci(?:a|am|ado)|comprov(?:a|am|ado)|refor[cç](?:a|am|ado))\b/i.test(
      f
    )
  ) {
    return {
      categoria: 'comprobatoria',
      rotulo: '✅ Apoio Comprobatório / Resultados Convergentes',
    };
  }
  if (
    /\b(?:conceitu(?:a|am|ado)|defin(?:e|em|ido)|teoria|conceito|marco\s+te[oó]rico|entende-se|compreende-se|na\s+vis[aã]o\s+de|concep[cç][aã]o|fundament(?:a|am|ado))\b/i.test(
      f
    )
  ) {
    return { categoria: 'conceitual', rotulo: '📖 Definição Conceitual / Teórica' };
  }
  return { categoria: 'mencao_geral', rotulo: '📌 Menção Contextual / Informativa' };
}

function resolverRefPareadaPorCoautores(infoAutor, anoCompleto, anoBase, refsFinais = []) {
  if (!Array.isArray(refsFinais) || refsFinais.length === 0 || !infoAutor?.chavePrincipal)
    return null;

  const temSufixoCit = /[a-f]$/i.test(anoCompleto);
  const filtrarPorAno = (r, estrito) => {
    if (estrito) return r.ano === anoCompleto;
    if (temSufixoCit) return false;
    return r.anoBase === anoBase && !/[a-f]$/i.test(r.ano);
  };

  const buscarCandidatos = (estrito) => {
    const cands = [];
    for (const r of refsFinais) {
      if (!filtrarPorAno(r, estrito)) continue;
      const aliasesRef = new Set(r.chavesAutorAlias || [r.chaveAutor]);
      const aliasesCit = infoAutor.chavesAlias || [infoAutor.chavePrincipal];
      const chaveRef = r.chaveAutor || '';
      // "Curitiba [...]" remete à entrada pelo título ("CURITIBA lança..."), não ao órgão "CURITIBA."
      const tituloBate =
        infoAutor.citacaoPeloTitulo &&
        chaveRef !== infoAutor.chavePrincipal &&
        normalizarChave(r.textoOriginal || '').startsWith(infoAutor.chavePrincipal) &&
        !/^[^.]{2,95}\.\s+(?:Secretaria|Minist|Departamento|Lei|Decreto|Portaria)/.test(
          r.textoOriginal || ''
        );
      const principalBate =
        tituloBate || aliasesRef.has(infoAutor.chavePrincipal) || aliasesCit.includes(r.chaveAutor);
      const algumAliasBate = aliasesCit.some((al) => al && aliasesRef.has(al));
      if (!principalBate && !algumAliasBate) continue;

      let score = principalBate ? 20 : 8;
      if (tituloBate) score += 40;
      for (const al of aliasesCit) {
        if (al && aliasesRef.has(al)) score += 6;
      }
      const coautoresExp = infoAutor.coautoresExplicitos || [];
      for (const co of coautoresExp) {
        if (aliasesRef.has(co)) score += 18;
        else score -= 18;
      }
      if (!infoAutor.temEtAl && r.numAutoresLinha) {
        const qtdCitada = 1 + coautoresExp.length;
        if (r.numAutoresLinha === qtdCitada) score += 12;
        else if (r.numAutoresLinha > qtdCitada) score -= (r.numAutoresLinha - qtdCitada) * 4;
      }
      if (infoAutor.temEtAl && r.numAutoresLinha >= 3) score += 6;
      cands.push({ ref: r, score });
    }
    return cands;
  };

  let candidatos = buscarCandidatos(true);
  if (candidatos.length === 0) candidatos = buscarCandidatos(false);
  if (candidatos.length === 0) return null;
  candidatos.sort((a, b) => b.score - a.score);
  return candidatos[0].ref;
}

function separarCitacoesSobrescritasColadasPdf(
  texto,
  totalRefsNumeradas = 0,
  maxNumRef = 0,
  jaNoColchete = null
) {
  if (!texto || totalRefsNumeradas < 3 || maxNumRef <= 0) return texto;
  const validarListaNums = (bruto) => {
    const nums = String(bruto || '')
      .split(/[,–—-]/)
      .map((n) => parseInt(n.trim(), 10))
      .filter((n) => Number.isFinite(n));
    return (
      nums.length > 0 &&
      nums.every((n) => n >= 1 && n <= maxNumRef && n < 1900 && !jaNoColchete?.has(n))
    );
  };

  let out = String(texto);
  // 1. Palavra em minusculas (>=3 letras) com indice sobrescrito colado antes de pontuacao ou espaco: ex.: "rates26." -> "rates [26]."
  out = out.replace(
    /\b([a-zà-ÿ]{3,})(\d{1,4}(?:[,–—-]\d{1,4})*)([.,;:])(?=\s|$)/g,
    (match, palavra, nums, pont) => {
      if (
        /^(?:covid|sars|mers|type|fase|phase|step|item|fig|tab|eq|vol|art|lei|res|port|cod|icd|cid)$/i.test(
          palavra
        )
      ) {
        return match;
      }
      if (!validarListaNums(nums)) return match;
      return `${palavra} [${nums}]${pont}`;
    }
  );
  // 2. Pontuacao seguida de numero sobrescrito colado antes de espaco/fim: ex.: "rates.26 " -> "rates [26]. "
  out = out.replace(
    /([a-zà-ÿ]{3,})([.,;])(\d{1,4}(?:[,–—-]\d{1,4})*)(?=\s|$)/g,
    (match, palavra, pont, nums) => {
      if (!validarListaNums(nums)) return match;
      return `${palavra} [${nums}]${pont}`;
    }
  );
  return out;
}

function separarReferenciasNumeradasConcatenadas(linhas = []) {
  const resultado = [];
  let ultimoNum = 0;
  for (const linhaOriginal of linhas || []) {
    const linha = String(linhaOriginal || '');
    const mInicio = linha.trim().match(/^(\d{1,4})\.\s+/);
    if (mInicio) {
      const nIni = parseInt(mInicio[1], 10);
      if (nIni >= 1 && nIni <= 2500) ultimoNum = nIni;
    }

    // Divide referencias concatenadas na mesma linha (ex.: ".../441. Merriam-Webster" ou "2020.442. Smith")
    let restante = linha;
    let guard = 0;
    while (ultimoNum > 0 && guard < 10) {
      guard++;
      const proxEsperado = ultimoNum + 1;
      const reProx = new RegExp(
        `([/.\\)\\s])(${proxEsperado})\\.\\s+(?=[A-ZÀ-Ú][A-Za-zÀ-ÿ'’-]{2,})`
      );
      const mProx = reProx.exec(restante);
      if (!mProx || mProx.index < 20) break;
      const antes = restante.slice(0, mProx.index + mProx[1].length).trim();
      const depois = restante.slice(mProx.index + mProx[1].length).trim();
      if (antes) resultado.push(antes);
      restante = depois;
      ultimoNum = proxEsperado;
    }
    if (restante.trim()) resultado.push(restante);
  }
  return resultado;
}

function detectarEstiloBibliograficoLista(refsMapeadas = []) {
  if (!Array.isArray(refsMapeadas) || refsMapeadas.length === 0) return 'abnt';
  let totalNumeradasOuInternacionais = 0;
  for (const r of refsMapeadas) {
    const txt = String(r?.textoOriginal || '').trim();
    const temNum = Boolean(r?.numeroRef) || /^\s*(?:\d{1,4}\.|\[\d{1,4}\])\s+/.test(txt);
    const padraoNatureVancouver =
      /\b\d+,\s*\d+[–-]\d+\s*\((?:19|20)\d{2}\)\.?\s*$/.test(txt) ||
      /;\s*\d+(?:\(\d+\))?:\s*\d+/.test(txt);
    if (temNum || padraoNatureVancouver) totalNumeradasOuInternacionais++;
  }
  return totalNumeradasOuInternacionais / refsMapeadas.length >= 0.5 ? 'vancouver_nature' : 'abnt';
}

// ---------- 4. Extração de Citações no Corpo do Texto (ABNT + Vancouver Numérico) e Alertas de Forma ----------
/** O que pode vir depois do ano: página, artigo de lei, capítulo, anexo, tabela, "grifo nosso"... */
const RE_COMPLEMENTO_CITACAO =
  /^(?:(?:p|pp|p[aá]gs?|p[aá]ginas?|pages?|fls?|f|arts?|artigos?|articles?|par|par[aá]grafos?|paras?|paragraphs?|incs?|incisos?|al|al[ií]neas?|caps?|cap[ií]tulos?|chap|ch|chapters?|vols?|v|t|tomo|n|se[cç][aã]o|se[cç][oõ]es|sec|sections?|anexos?|annex|ap[eê]ndices?|appendix|tabs?|tabelas?|tables?|figs?|figuras?|figures?|quadros?|gr[aá]ficos?|item|itens|cl[aá]usulas?|s[uú]mula|considerandos?|on-?line|no\s+prelo|in\s+press|grifos?|tradu[cç][aã]o|[eê]nfase|destaques?|passim|slides?|notas?|loc|local|posi[cç][aã]o|s\.\s*p)(?=[\s.,:;º°ª\d]|$)|§|\d+(?:\s*[-–]\s*\d+)?$)/i;

function paginaDoComplemento(complemento) {
  const m = String(complemento || '').match(
    /(?:^|[\s,;])(?:pp?|p[aá]gs?|p[aá]ginas?|pages?)\.?\s*(\d+(?:-\d+)?)|^(\d+(?:-\d+)?)$/i
  );
  return m ? m[1] || m[2] : null;
}

function extrairCitacoesDoCorpo(paragrafos, refsFinais = []) {
  const citacoes = [];
  const alertasFormaAbnt = [];
  const ignorarSobrenomes = new Set([
    'figura',
    'tabela',
    'quadro',
    'grafico',
    'secao',
    'capitulo',
    'item',
    'artigo',
    'lei',
    'decreto',
    'portaria',
    'anexo',
    'apendice',
    'fonte',
    'nota',
    'p',
    'pp',
    'v',
    'n',
    'resolucao',
    'inciso',
    'paragrafo',
    'autora',
    'autor',
    'autores',
    'autoria',
    'pesquisador',
    'pesquisadora',
    'elaborado',
    'elaborada',
    'elaborados',
    'elaboradas',
    'produzido',
    'produzida',
    'organizado',
    'organizada',
    'adaptado',
    'adaptada',
    'modificado',
    'modificada',
    'elaboradoautora',
    'elaboradoautor',
    'elaboradaautora',
    'elaboradopelaautora',
    'elaboradopeloautor',
    'autoriapropria',
    'esperado',
    'esperada',
    'esperados',
    'esperadas',
    'observado',
    'observada',
    'observados',
    'observadas',
    'grupo',
    'grupos',
    'ano',
    'anos',
    'periodo',
    'periodos',
    'total',
    'subtotal',
    'referencia',
    'modalidade',
    'indicador',
    'caracteristica',
    'diagnosticado',
    'diagnosticados',
    'tratado',
    'tratados',
    'estadiado',
    'estadiados',
    'grupoanoesperado',
    'anoesperado',
  ]);

  // Mapa rápido de referências numeradas (Vancouver: 1 -> refDoc)
  const refsPorNumero = new Map();
  for (let i = 0; i < refsFinais.length; i++) {
    const r = refsFinais[i];
    const num = r.numeroRef || i + 1;
    if (r.numeroRef) {
      refsPorNumero.set(num, r);
    }
  }
  const maxRefNumerada =
    refsPorNumero.size > 0 ? Math.max(...refsPorNumero.keys()) : Math.max(refsFinais.length, 150);

  // Lista numerada cujas chamadas aparecem entre parênteses: "(1)", "(1,3)", "(4-6)" (Vancouver, ISO 690)
  const reParentesesNum = /\(\s*(\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*)\s*\)/g;
  const numerosValidos = (expr) => {
    const nums = expr.split(/[^\d]+/).map(Number);
    return nums.every((n) => n >= 1 && n <= maxRefNumerada + 3);
  };
  // Enumeração "(1) coletar; (2) limpar" abre item: vem no início ou após dois-pontos, ponto e vírgula ou "e"
  // "43 (19,5)" é contagem com percentual, não chamada; "em 2019 (12)" continua valendo
  const ehEnumeracao = (texto, pos, fim) => {
    const antes = texto.slice(0, pos);
    if (/[\d%]\s*$/.test(antes) && !/(?<!\d)(?:19|20)\d\d\s*$/.test(antes)) return true;
    return (
      /(?:^|[:;]|[;,]\s+(?:e|and|y|ou|or))\s*$/.test(antes) &&
      /^\s+[A-Za-zÀ-ÿ]/.test(texto.slice(fim))
    );
  };
  // Um artigo usa um só jeito de chamar as referências. Se são colchetes digitados, o número colado
  // numa palavra é outra coisa: "HL7", "Q1", "C50", ou a filiação dos autores.
  const textos = paragrafos.map((p) => (typeof p === 'string' ? p : p.texto || ''));
  const noColchete = new Set();
  for (const x of textos.join('\n').matchAll(/[^\s\d]\s\[(\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*)\]/g))
    expandirIntervalosNumericosVancouver(x[1], maxRefNumerada).forEach((n) => noColchete.add(n));
  const usaColchetes =
    refsPorNumero.size > 0 && noColchete.size >= Math.max(3, refsPorNumero.size * 0.5);
  // Antes do resumo vêm título, autores e filiações: os números ali não são citações
  const reAbertura =
    /^(?:abstract|resumo|resumen|summary|introduction|introdu[cç][aã]o|background)\b/i;
  const fimDaCapa = paragrafos
    .slice(0, Math.max(12, Math.ceil(paragrafos.length * 0.2)))
    .findIndex((p, i) => reAbertura.test(textos[i]) || reAbertura.test(p?.secao || ''));

  let semVirgulaPareadas = 0;
  let numericaEntreParenteses = false;
  if (refsPorNumero.size >= 3 && refsPorNumero.size >= refsFinais.length * 0.6) {
    const citadas = new Set();
    let colchetes = 0;
    let autorData = 0;
    for (const p of paragrafos) {
      const texto = typeof p === 'string' ? p : p.texto || '';
      colchetes += (texto.match(/\[\s*\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*\s*\]/g) || []).length;
      autorData += (texto.match(/\([^()]*[A-Za-zÀ-ÿ.],?\s(?:19|20)\d\d[a-z]?\)/g) || []).length;
      for (const x of texto.matchAll(reParentesesNum)) {
        if (numerosValidos(x[1]) && !ehEnumeracao(texto, x.index, x.index + x[0].length))
          x[1].split(/[^\d]+/).forEach((n) => citadas.add(n));
      }
    }
    numericaEntreParenteses =
      citadas.size > colchetes &&
      citadas.size > autorData &&
      citadas.size >= Math.max(3, refsPorNumero.size * 0.3);
  }

  // Função auxiliar para dividir parágrafo em frases sem quebrar após "et al.", "v.", "n.", "p.", "fig.", etc.
  const dividirEmFrasesSemQuebrarAbreviaturas = (textoPar) => {
    const protegido = String(textoPar || '').replace(
      /\b(et\s+al|op\s+cit|loc\s+cit|v|vol|n|no|nº|p|pp|p[aá]g|fig|tab|eq|par|al|dr|dra|prof|profa|art|inc|ed|org|orgs|coord|supl|cap|sec|sr|sra|jr|st|sto|sta|ca|vs|cf|ib|ibid)\.\s+/gi,
      '$1\u0000 '
    );
    const brutas = protegido
      .split(/(?<=[.!?])\s+(?=[A-ZÀ-Ú“"«—–-])/) // eslint-disable-line no-control-regex
      .map((f) => f.replace(/\u0000/g, '.').trim()) // eslint-disable-line no-control-regex
      .filter(Boolean);

    // Propaga o contexto quando uma sentença é meramente residual/atributiva (ex.: "(1997) [9].")
    const fundidas = [];
    for (const f of brutas) {
      const letrasSemCit = f
        .replace(/\[\s*\d+(?:\s*[,;–—-]\s*\d+)*\s*\]/g, '')
        .replace(/\(\s*(?:19|20)\d\d[a-f]?\s*\)/g, '')
        .replace(/[^A-Za-zÀ-ÿ]/g, '');
      if (letrasSemCit.length < 18 && fundidas.length > 0) {
        fundidas[fundidas.length - 1] = `${fundidas[fundidas.length - 1]} ${f}`;
      } else {
        fundidas.push(f);
      }
    }
    return fundidas;
  };

  for (let idxPar = 0; idxPar < paragrafos.length; idxPar++) {
    const objPar =
      typeof paragrafos[idxPar] === 'string'
        ? {
            texto: paragrafos[idxPar],
            numParagrafo: idxPar + 1,
            numLinha: idxPar + 1,
            secao: 'Corpo do Texto',
          }
        : paragrafos[idxPar];
    const parBase = normalizarSuperscriptUnicodeParaColchetes(objPar.texto, {
      ehCelulaTabela: Boolean(objPar.ehCelulaTabela),
    });
    const par = separarCitacoesSobrescritasColadasPdf(
      parBase,
      refsPorNumero.size,
      maxRefNumerada,
      usaColchetes ? noColchete : null
    );

    const frases = dividirEmFrasesSemQuebrarAbreviaturas(par);
    for (let idxFrase = 0; idxFrase < frases.length; idxFrase++) {
      const frase = frases[idxFrase]
        .replace(/\([^()]*(?:\([^()]*\)[^()]*)*\)/g, (trecho) =>
          trecho.replace(RE_SEM_DATA, 's.d.')
        )
        .replace(/(?<=[A-Za-zÀ-ÿ])’(?=[A-Za-zÀ-ÿ])/g, "'");
      if (
        /^\s*(?:fonte|nota)\s*:\s*(?:elaborad[oa]|produzid[oa]|organizad[oa]|autoria\s+pr[oó]pria)/i.test(
          frase
        )
      ) {
        continue;
      }
      const chavesJaRegistradasNaFrase = new Set();
      const ehFraseCurtaOuAnaforica =
        idxFrase > 0 &&
        (frase.trim().length < 130 ||
          /^\s*(?:esses?|essas?|estes?|estas?|isso|isto|tal|tais|nesse|nessa|neste|nesta|dessa|desta|desse|deste|ele|ela|eles|elas|em\s+rela[cç][aã]o\s+a\s+isso|nesse\s+(?:cen[aá]rio|contexto|sentido)|these|this\s+(?:study|finding|result)|such|they|in\s+this\s+context)\b/i.test(
            frase
          ));
      const fraseContextoSemantico = ehFraseCurtaOuAnaforica
        ? `${frases[idxFrase - 1].trim()} ${frase.trim()}`.trim()
        : frase.trim();
      const registrarCitacaoUnicaNaFrase = (itemCit) => {
        const chaveDedup = `${itemCit.chave}::${objPar.numParagrafo}::${idxFrase}`;
        if (chavesJaRegistradasNaFrase.has(chaveDedup)) return;
        chavesJaRegistradasNaFrase.add(chaveDedup);
        if (!itemCit.fraseContextoSemantico) {
          itemCit.fraseContextoSemantico = fraseContextoSemantico;
        }
        if (!itemCit.intencao) {
          itemCit.intencao = classificarIntencaoCitacao(frase, itemCit.autor);
        }
        citacoes.push(itemCit);
      };
      const mAspas = frase.match(/[“"]([^”"]{12,400})[”"]/);
      const trechoDireto = mAspas ? mAspas[1].trim() : null;

      // Verifica erro formal ABNT NBR 10520: citação entre parênteses atuando como sujeito direto de verbo (ex.: ", (TOMAZELLI et al., 2023) identificaram")
      const mErroSujeitoParenteses = frase.match(
        /\(\s*([A-ZÀ-Ú][A-Za-zÀ-ÿ\s.,;&'-]+?)\s*,\s*((?:19|20)\d\d[a-f]?)\s*\)\s+(identificaram|apontam|demonstram|demonstraram|analisaram|observaram|concluíram|afirmam|relatam|destacam|propõem|avaliam|avaliaram|verificaram)\b/
      );
      if (mErroSujeitoParenteses) {
        const autBruto = mErroSujeitoParenteses[1].trim();
        const anoErr = mErroSujeitoParenteses[2];
        const verbo = mErroSujeitoParenteses[3];
        const nomeFormatado = autBruto
          .replace(/\bet\s+al\.?/i, 'et al.')
          .replace(/^([A-ZÀ-Ú])([A-ZÀ-Ú]+)/, (_, p1, p2) => p1 + p2.toLowerCase());
        alertasFormaAbnt.push({
          numParagrafo: objPar.numParagrafo,
          numParagrafoNaSecao: objPar.numParagrafoNaSecao || objPar.numParagrafo,
          numLinha: objPar.numLinha,
          secao: objPar.secao,
          fraseWord: frase.trim(),
          mensagem: `📐 Norma ABNT NBR 10520 (Citação Narrativa): No Parágrafo §${objPar.numParagrafo} (${objPar.secao}), a citação "(${autBruto}, ${anoErr}) ${verbo}" integra a sintaxe da frase como sujeito do verbo "${verbo}". Pela NBR 10520, o autor deve ficar fora dos parênteses em caixa mista: "${nomeFormatado} (${anoErr}) ${verbo}...".`,
        });
      }

      // 1) Parentéticas ABNT: (AUTOR..., 2020a, p. 12) ou (ENTIDADE, [20--?])
      const rePar =
        /\(([^()]{2,220}?(?:\[?(?:19\d\d|20\d\d|20--)[a-z]?\]?|\[?s\.d\.\]?)[^()]{0,160})\)/gi;
      let m;
      // Sigla entre parênteses dentro da própria citação: "(Organização Mundial da Saúde (OMS), 2020)"
      const fraseSemSiglas = frase.replace(
        /(\([^()]*)\((?![^()]*(?:19|20)\d\d)[^()]*\)([^()]*\))/g,
        '$1$2'
      );
      while ((m = rePar.exec(fraseSemSiglas)) !== null) {
        // Supressão de título na NBR 10520: "Curitiba [...]" equivale a "Curitiba..."
        const interior = m[1].replace(/\s*\[\s*(?:\.\.\.|…)\s*\]/g, '...');
        const partes = [];
        let buffer = '';
        for (const fatia of interior.split(';')) {
          buffer = buffer ? `${buffer}; ${fatia}` : fatia;
          if (/(?:\[?(?:19\d\d|20\d\d|20--)[a-z]?\]?|\[?s\.d\.\]?)/i.test(buffer)) {
            partes.push(buffer.trim());
            buffer = '';
          }
        }
        if (buffer.trim()) partes.push(buffer.trim());

        for (const parteBruta of partes) {
          // Chicago e ISO 690 não usam vírgula antes da data: "(Silva et al. 2019, 45)"
          const semVirgula = !/,\s*\[?(?:(?:19|20)\d\d|20--|s\.d\.)/i.test(parteBruta);
          const parte = semVirgula
            ? parteBruta.replace(
                /^(.*?[A-Za-zÀ-ÿ.])\s+((?:19|20)\d\d[a-z]?|s\.d\.)(?=\s*(?:[,:]|$))/i,
                '$1, $2'
              )
            : parteBruta;
          // Suporta também múltiplos anos separados por vírgula para o mesmo autor: (Autor, 2024, 2026b)
          const mMultiAno = parte.match(
            /^([A-ZÀ-Ú0-9][A-Za-zÀ-ÿ0-9\s.,;&'-]{1,95}?)\s*,\s*((?:19\d\d|20\d\d|20--)[a-z]?(?:\s*,\s*(?:19\d\d|20\d\d|20--)[a-z]?)+)$/i
          );
          const subPartes = mMultiAno
            ? mMultiAno[2]
                .split(/\s*,\s*/)
                .map((anoItem) => `${mMultiAno[1].trim()}, ${anoItem.trim()}`)
            : [parte];

          for (const subParte of subPartes) {
            const mItem = subParte.match(
              /^([A-ZÀ-Ú0-9][A-Za-zÀ-ÿ0-9\s.,;&'-]{1,95}?)\s*,\s*(\[?(?:19\d\d|20\d\d|20--)[a-z]?\]?|\[?s\.d\.\]?)(?:\s*[,:]\s*(.+))?$/i
            );
            if (mItem?.[3] && !RE_COMPLEMENTO_CITACAO.test(mItem[3].trim())) continue;
            // (2017, 2023) sozinho é só a data de uma citação narrativa, não um autor
            if (!mItem || !/[A-Za-zÀ-ÿ]/.test(mItem[1])) continue;
            const infoAutor = extrairChavesAutorDeCitacao(mItem[1]);
            if (
              !infoAutor.chavePrincipal ||
              infoAutor.chavePrincipal.length < 2 ||
              ignorarSobrenomes.has(infoAutor.chavePrincipal)
            ) {
              continue;
            }
            const anoCompleto = mItem[2].replace(/[\[\]]/g, '').toLowerCase(); // eslint-disable-line no-useless-escape
            const anoBase = anoCompleto.slice(0, 4);
            const paginaDeclarada = paginaDoComplemento(mItem[3]);
            const refCorrespondente = resolverRefPareadaPorCoautores(
              infoAutor,
              anoCompleto,
              anoBase,
              refsFinais
            );
            // Sem a vírgula, "(Curitiba 2020)" pode ser só lugar e data: exige par
            // na lista, "et al." ou que o documento já tenha mostrado usar essa forma
            if (semVirgula && refCorrespondente) semVirgulaPareadas++;
            if (semVirgula && !refCorrespondente && !infoAutor.temEtAl && semVirgulaPareadas < 3)
              continue;
            const chaveUnificada = refCorrespondente
              ? refCorrespondente.chave
              : `${infoAutor.chavePrincipal}:${anoCompleto}`;
            const numeroRefAssociado = refCorrespondente?.numeroRef || null;
            registrarCitacaoUnicaNaFrase({
              bruto: `(${subParte.trim()})`,
              autor: infoAutor.autorExibicao,
              chaveAutor: infoAutor.chavePrincipal,
              chavesAutorAlias: infoAutor.chavesAlias,
              ano: anoCompleto,
              anoBase,
              chave: chaveUnificada,
              numeroRef: numeroRefAssociado,
              paginaDeclarada,
              trechoDireto,
              fraseContexto: frase.trim(),
              paragrafoCompleto: par.trim(),
              numParagrafo: objPar.numParagrafo,
              numParagrafoNaSecao: objPar.numParagrafoNaSecao || objPar.numParagrafo,
              numLinha: objPar.numLinha,
              numFraseNoParagrafo: idxFrase + 1,
              secao: objPar.secao || 'Corpo do Texto',
            });
          }
        }
      }

      // 2) Narrativas ABNT/Vancouver (usa (?<![A-Za-zÀ-ÿ0-9_]) para aceitar sobrenomes acentuados como Órgão/Ávila sem /i global)
      const reNar =
        /(?<![A-Za-zÀ-ÿ0-9_])([A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+(?:(?:\s+(?:de|da|do|dos|das|van|von|del|e|&|and|und|et|y)\s+|\s*,\s*|\s+)[A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+)*(?:\s+[Ee][Tt]\s+[Aa][Ll]\.?)?)\s*\(\s*(\[?(?:19\d\d|20\d\d|20--)[a-zA-Z]?\]?(?:\s*[,;]\s*(?:19\d\d|20\d\d)[a-zA-Z]?)*|\[?[Ss]\.[Dd]\.\]?)(?:\s*[,:]\s*([^()]{1,160}?))?\s*\)/g;
      // "Instituto Nacional de Câncer (Brasil) (2018)": a jurisdição não separa o autor da data
      const fraseNar = frase.replace(
        /\s*\([A-ZÀ-Ú][^()\d]{1,30}\)(?=\s*\(\s*\[?(?:(?:19|20)\d\d|20--|s\.d\.))/g,
        ''
      );
      while ((m = reNar.exec(fraseNar)) !== null) {
        if (m[3] && !RE_COMPLEMENTO_CITACAO.test(m[3].trim())) continue;
        let autLimpo = m[1]
          .replace(
            /^(?:(?:por\s+outro\s+lado|al[eé]m\s+disso|adicionalmente|outrossim)\s*,\s*)?(?:(?:segundo|conforme|consoante|como|para|de\s+acordo\s+com|em|no\s+estudo\s+de|nos\s+estudos\s+de)\s+)?(?:(?:o|a|os|as)\s+)?(?:(?:dados|diretrizes|relat[oó]rio|estudos?|pesquisas?|orienta[cç][oõ]es)\s+d[ea]\s+)?(?:(?:apontad[oa]|verificad[oa]|demonstrad[oa]|relatad[oa]|descrit[oa])\s+por\s+)?(?:(?:o|a|os|as)\s+)?/i,
            ''
          )
          .trim();
        if (
          /\b(?:elaborad[oa]|produzid[oa]|organizad[oa]|autoria|adaptad[oa]|modificad[oa])\s+(?:pel[oa]|pelos|pelas)?\s*(?:autor[ae]s?|pesquisador(?:a|es)?|pr[oó]pri[oa])\b/i.test(
            autLimpo
          )
        ) {
          continue;
        }
        for (const anoItem of m[2].split(/\s*[,;]\s*/)) {
          const anoCompleto = anoItem.replace(/[\[\]]/g, '').toLowerCase(); // eslint-disable-line no-useless-escape
          const anoBase = anoCompleto.slice(0, 4);
          const paginaDeclarada = paginaDoComplemento(m[3]);
          let autAno = autLimpo;
          let infoAutor = extrairChavesAutorDeCitacao(autAno);
          while (autAno.includes(',') && refsFinais.length > 0) {
            const idxVirg = autAno.indexOf(',');
            const segAntes = autAno.slice(0, idxVirg).trim();
            const restApos = autAno.slice(idxVirg + 1).trim();
            if (!restApos) break;
            const infoAntes = extrairChavesAutorDeCitacao(segAntes);
            const infoRest = extrairChavesAutorDeCitacao(restApos);
            const antesBate =
              infoAntes.chavePrincipal &&
              refsFinais.some(
                (r) =>
                  (!anoBase || r.anoBase === anoBase) &&
                  r.chavesAutorAlias?.includes(infoAntes.chavePrincipal)
              );
            const restBate =
              infoRest.chavePrincipal &&
              refsFinais.some(
                (r) =>
                  (!anoBase || r.anoBase === anoBase) &&
                  infoRest.chavesAlias.some((al) => r.chavesAutorAlias?.includes(al))
              );
            if (!antesBate && restBate) {
              autAno = restApos;
              infoAutor = infoRest;
            } else {
              break;
            }
          }
          if (
            !infoAutor.chavePrincipal ||
            infoAutor.chavePrincipal.length < 2 ||
            ignorarSobrenomes.has(infoAutor.chavePrincipal)
          ) {
            continue;
          }

          // Ignora créditos de banco de dados de gráficos/tabelas ("Fonte: Ministério da Saúde... SINAN... Elaboração própria") quando não houver referência homônima
          if (
            /^Fonte\s*:/i.test(par.trim()) &&
            /\b(?:Elabora[cç][aã]o\s+pr[oó]pria|Banco\s+de\s+dados\s+disponibilizado|SINAN|SI-?PNI|DATASUS)\b/i.test(
              par
            )
          ) {
            continue;
          }

          // Se a citação narrativa corresponde a uma referência na lista final, unifica a chave considerando coautores
          const refCorrespondente = resolverRefPareadaPorCoautores(
            infoAutor,
            anoCompleto,
            anoBase,
            refsFinais
          );
          const chaveUnificada = refCorrespondente
            ? refCorrespondente.chave
            : `${infoAutor.chavePrincipal}:${anoCompleto}`;
          const numeroRefAssociado = refCorrespondente?.numeroRef || null;

          registrarCitacaoUnicaNaFrase({
            bruto: m[0],
            autor: infoAutor.autorExibicao,
            chaveAutor: infoAutor.chavePrincipal,
            chavesAutorAlias: infoAutor.chavesAlias,
            ano: anoCompleto,
            anoBase,
            chave: chaveUnificada,
            numeroRef: numeroRefAssociado,
            paginaDeclarada,
            trechoDireto,
            fraseContexto: frase.trim(),
            paragrafoCompleto: par.trim(),
            numParagrafo: objPar.numParagrafo,
            numParagrafoNaSecao: objPar.numParagrafoNaSecao || objPar.numParagrafo,
            numLinha: objPar.numLinha,
            numFraseNoParagrafo: idxFrase + 1,
            secao: objPar.secao || 'Corpo do Texto',
          });
        }
      }

      // 2b) Narrativas com colchetes diretos: Autor [20--a], Órgão, [20--b], Organizacao [2021] (aceita iniciais acentuadas, sem /i global)
      const reNarColchetes =
        /(?<!\()(?<![A-Za-zÀ-ÿ0-9_])([A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+(?:(?:\s+(?:de|da|do|dos|das|van|von|del|e|&|and|und|et|y)\s+|\s*,\s*|\s+)[A-ZÀ-Ú][A-Za-zÀ-ÿ0-9'.-]+)*(?:\s+[Ee][Tt]\s+[Aa][Ll]\.?)?)(?:,\s*|\s+)\[\s*((?:19\d\d|20\d\d|20--)[a-zA-Z]?|[Ss]\.[Dd]\.)(?:\s*,\s*(?:[Pp](?:[ÁáAa][Gg])?\.?|[Pp]{2}\.?)\s*(\d+(?:-\d+)?))?\s*\](?!\))/g;
      while ((m = reNarColchetes.exec(frase)) !== null) {
        const autLimpo = m[1]
          .replace(
            /^(?:(?:por\s+outro\s+lado|al[eé]m\s+disso|adicionalmente|outrossim)\s*,\s*)?(?:(?:segundo|conforme|consoante|como|para|de\s+acordo\s+com|em|no\s+estudo\s+de|nos\s+estudos\s+de)\s+)?(?:(?:o|a|os|as)\s+)?(?:(?:dados|diretrizes|relat[oó]rio|estudos?|pesquisas?|orienta[cç][oõ]es)\s+d[ea]\s+)?(?:(?:apontad[oa]|verificad[oa]|demonstrad[oa]|relatad[oa]|descrit[oa])\s+por\s+)?(?:(?:o|a|os|as)\s+)?/i,
            ''
          )
          .trim();
        if (
          /\b(?:elaborad[oa]|produzid[oa]|organizad[oa]|autoria|adaptad[oa]|modificad[oa])\s+(?:pel[oa]|pelos|pelas)?\s*(?:autor[ae]s?|pesquisador(?:a|es)?|pr[oó]pri[oa])\b/i.test(
            autLimpo
          )
        ) {
          continue;
        }
        const infoAutor = extrairChavesAutorDeCitacao(autLimpo);
        if (
          !infoAutor.chavePrincipal ||
          infoAutor.chavePrincipal.length < 2 ||
          ignorarSobrenomes.has(infoAutor.chavePrincipal)
        ) {
          continue;
        }
        const anoCompleto = m[2].replace(/[\[\]]/g, '').toLowerCase(); // eslint-disable-line no-useless-escape
        const anoBase = anoCompleto.slice(0, 4);
        const paginaDeclarada = m[3] || null;

        const refCorrespondente = resolverRefPareadaPorCoautores(
          infoAutor,
          anoCompleto,
          anoBase,
          refsFinais
        );
        const chaveUnificada = refCorrespondente
          ? refCorrespondente.chave
          : `${infoAutor.chavePrincipal}:${anoCompleto}`;
        const numeroRefAssociado = refCorrespondente?.numeroRef || null;

        registrarCitacaoUnicaNaFrase({
          bruto: m[0],
          autor: infoAutor.autorExibicao,
          chaveAutor: infoAutor.chavePrincipal,
          chavesAutorAlias: infoAutor.chavesAlias,
          ano: anoCompleto,
          anoBase,
          chave: chaveUnificada,
          numeroRef: numeroRefAssociado,
          paginaDeclarada,
          trechoDireto,
          fraseContexto: frase.trim(),
          paragrafoCompleto: par.trim(),
          numParagrafo: objPar.numParagrafo,
          numParagrafoNaSecao: objPar.numParagrafoNaSecao || objPar.numParagrafo,
          numLinha: objPar.numLinha,
          numFraseNoParagrafo: idxFrase + 1,
          secao: objPar.secao || 'Corpo do Texto',
        });
      }

      // 3) Citações Numéricas Vancouver: colchetes/sobrescritos [1], [ 3 , 4 ], [11–14], [3,12–14,23,25–28] e listas parentéticas (34, 35, 36 e 37)
      const expressoesNumericas = [];
      const reColchetesNum = /\[\s*(\d{1,3}(?:\s*[,;–—-]\s*\d{1,3})*)\s*\]/g;
      while ((m = reColchetesNum.exec(frase)) !== null) {
        expressoesNumericas.push({ bruto: m[0], expr: m[1] });
      }
      if (numericaEntreParenteses) {
        for (const x of frase.matchAll(reParentesesNum)) {
          if (numerosValidos(x[1]) && !ehEnumeracao(frase, x.index, x.index + x[0].length))
            expressoesNumericas.push({ bruto: x[0], expr: x[1] });
        }
      } else if (!objPar.ehCelulaTabela) {
        const reParentesesMultiNum =
          /(?<!\d\s*)\(\s*(\d{1,3}(?:\s*,\s+\d{1,3})*(?:\s*,\s+\d{1,3}|\s+e\s+\d{1,3}))\s*\)/gi;
        while ((m = reParentesesMultiNum.exec(frase)) !== null) {
          const candidatosNum = m[1]
            .replace(/\s+e\s+/gi, ',')
            .split(',')
            .map((x) => parseInt(x.trim(), 10))
            .filter((n) => Number.isFinite(n));
          const estritamenteCrescenteValido =
            candidatosNum.length >= 2 &&
            candidatosNum.every(
              (n, idx) => n >= 1 && n <= maxRefNumerada && (idx === 0 || n > candidatosNum[idx - 1])
            );
          if (estritamenteCrescenteValido) {
            expressoesNumericas.push({ bruto: m[0], expr: m[1] });
          }
        }
      }

      // Caso texto plano tenha números Vancouver colados ao fim de palavras ou pontuação (ex.: "MS1,", "imunopreveníveis.1-3", "(SI-PNI),4", "estudo.7,8")
      if (refsPorNumero.size > 0 && !objPar.ehCelulaTabela) {
        const reColado = /(?<=[A-Za-zÀ-ÿ)][.,;:]?)(\d{1,2}(?:[,–-]\d{1,2})*)(?=[.,;:)\s]|$)/g;
        while ((m = reColado.exec(frase)) !== null) {
          const antesToken = frase.slice(Math.max(0, m.index - 16), m.index).toLowerCase();
          if (
            /(?:^|\b(?:v|n|p|pp|fig|tab|cap|sec|art|dr|dra|inc|no|nº|et\s+al|covid|sars|hiv|htlv|h1n1|hpv|dtp|bcg|rdc|iso|nr|type|phase|fase|stage|grade|step|item|vol|lei|res|port|cod|icd|cid|tnm|dsm))[.,;:\s-]*$/i.test(
              antesToken
            )
          ) {
            continue;
          }
          // Quem usa [n] pode ter um trecho com número colado ("meta-análise41"): só vale depois
          // de palavra em minúsculas e para referência que não aparece entre colchetes
          if (
            usaColchetes &&
            (!/[a-zà-ÿ]{3}[)]?[.,;:]?$/.test(frase.slice(0, m.index)) ||
              expandirIntervalosNumericosVancouver(m[1], maxRefNumerada).some(
                (n) => noColchete.has(n) || !refsPorNumero.has(n)
              ))
          ) {
            continue;
          }
          // Evita capturar dígitos dentro de URLs/DOIs ou já dentro de colchetes
          const contextoAntes = frase.slice(Math.max(0, m.index - 40), m.index);
          if (/https?:\/\/\S*$|10\.\d{4,9}\/\S*$|\[[^\]]*$/.test(contextoAntes)) {
            continue;
          }
          expressoesNumericas.push({ bruto: `[${m[1]}]`, expr: m[1] });
        }
      }

      if (idxPar < fimDaCapa) expressoesNumericas.length = 0;
      for (const itemNum of expressoesNumericas) {
        const nums = expandirIntervalosNumericosVancouver(
          itemNum.expr,
          maxRefNumerada + (numericaEntreParenteses ? 3 : 0)
        );
        for (const n of nums) {
          const refAlvo = refsPorNumero.get(n);
          const autorExib = refAlvo ? `[${n}] ${refAlvo.primeiroSobrenome}` : `Referência [${n}]`;
          const chaveAut = refAlvo ? refAlvo.chaveAutor : `refnum${n}`;
          const aliasesAut = refAlvo
            ? [...new Set([...(refAlvo.chavesAutorAlias || []), `refnum${n}`])]
            : [`refnum${n}`];
          const anoRef = refAlvo ? refAlvo.ano || refAlvo.anoBase || 's.d.' : 's.d.';
          const anoBaseRef = refAlvo ? refAlvo.anoBase || anoRef : 's.d.';
          const chaveCit = refAlvo ? refAlvo.chave : `refnum${n}:s.d.`;

          registrarCitacaoUnicaNaFrase({
            bruto: `[${n}]`,
            autor: autorExib,
            chaveAutor: chaveAut,
            chavesAutorAlias: aliasesAut,
            ano: anoRef,
            anoBase: anoBaseRef,
            chave: chaveCit,
            numeroRef: n,
            paginaDeclarada: null,
            trechoDireto,
            fraseContexto: frase.trim(),
            paragrafoCompleto: par.trim(),
            numParagrafo: objPar.numParagrafo,
            numParagrafoNaSecao: objPar.numParagrafoNaSecao || objPar.numParagrafo,
            numLinha: objPar.numLinha,
            numFraseNoParagrafo: idxFrase + 1,
            secao: objPar.secao || 'Corpo do Texto',
          });
        }
      }
    }
  }
  return { citacoes, alertasFormaAbnt };
}

/** Analisa cada entrada da seção final de Referências com extração precisa de ano de publicação, autor, número Vancouver, título e metadados CSL-JSON embutidos. */
/** Texto para busca tolerante: sem acento, minúsculo, mantendo a pontuação. */
const paraBusca = (s) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
const escaparRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Segunda conferência antes de afirmar "não citada": procura autor e ano próximos no corpo,
 * fora das citações já reconhecidas. Devolve o lugar para o usuário verificar, ou null.
 */
function localizarMencaoProvavel(ref, paragrafosCorpo, citacoes = [], exigirAno = true) {
  const nome = paraBusca(ref.primeiroSobrenome)
    .replace(/[.…]+$/, '')
    .trim();
  const ano = String(ref.ano || '').toLowerCase();
  if (nome.length < 3) return null;
  if (!exigirAno) {
    // Citações pouco lidas neste documento (norma sem ano, como a MLA): basta o nome aparecer
    const reNome = new RegExp(`(?<![a-z0-9])${escaparRe(nome)}(?![a-z0-9]).{0,40}`);
    for (const p of paragrafosCorpo) {
      const m = paraBusca(p.texto).match(reNome);
      if (m)
        return { numParagrafo: p.numParagrafo, numLinha: p.numLinha, secao: p.secao, trecho: m[0] };
    }
    return null;
  }
  if (!/^(?:19|20)\d\d[a-z]?$/.test(ano)) return null;
  const re = new RegExp(
    `(?<![a-z0-9])${escaparRe(nome)}(?![a-z0-9])[^.!?]{0,20}(?:et al\\.)?[^!?]{0,60}?(?<!\\d)${ano}(?![a-z0-9])`
  );
  for (const p of paragrafosCorpo) {
    let texto = paraBusca(p.texto);
    if (!texto.includes(ano)) continue;
    for (const c of citacoes) {
      if (c.numParagrafo !== p.numParagrafo) continue;
      texto = texto.replace(paraBusca(c.bruto).replace(/^\(|\)$/g, ''), ' # ');
    }
    const m = texto.match(re);
    if (m)
      return { numParagrafo: p.numParagrafo, numLinha: p.numLinha, secao: p.secao, trecho: m[0] };
  }
  return null;
}

/** Antes de afirmar "sem referência": há entrada do mesmo autor que contenha o ano citado? */
function localizarReferenciaProvavel(citacao, refsFinais) {
  const nome = paraBusca(citacao.autor)
    .replace(/\s*et al\.?.*$/, '')
    .split(/[;,]/)[0]
    .trim();
  if (nome.length < 3) return null;
  const ano = String(citacao.anoBase || '');
  const achada = refsFinais.find((r) => {
    const texto = paraBusca(r.textoOriginal).replace(/\bacesso em[\s\S]*$|\baccessed[\s\S]*$/, '');
    return (
      texto.replace(/^[\d.\s[\]]+/, '').startsWith(nome) &&
      new RegExp(`(?<!\\d)${escaparRe(ano)}(?!\\d)`).test(texto.replace(/https?:\S+/g, ' '))
    );
  });
  return achada ? achada.textoOriginal : null;
}

function analisarLinhasReferencias(linhas, mapaCslEmbutido = obterUltimoMapaCslDocx()) {
  const linhasExpandidas = separarReferenciasNumeradasConcatenadas(linhas);
  const entradas = [];
  // Numa lista bem formada, a entrada sem autor (começa pelo título) também é referência
  const listaBemFormada =
    linhasExpandidas.length >= 5 &&
    linhasExpandidas.filter(ehLinhaReferenciaValida).length >= linhasExpandidas.length * 0.7;
  const ehEntradaPorTitulo = (l) =>
    listaBemFormada &&
    l.length >= 40 &&
    /^[“"«„A-ZÀ-Ú]/.test(l) &&
    (/\((?:19|20)\d\d[a-z]?\)|,\s*(?:19|20)\d\d[a-z]?\.|https?:\/\//.test(l) ||
      l.search(RE_SEM_DATA) >= 0) &&
    !/^(?:esta|este|o\s+texto|nota|obs)\b/i.test(l);
  for (const lBruta of linhasExpandidas) {
    const l = sanitizarCamposGerenciadorBibliografia(lBruta).trim();
    if (!ehLinhaReferenciaValida(l) && !ehEntradaPorTitulo(l)) continue;

    let doi = normalizarDoi(l);
    const mPmc = l.match(
      /(?:(?:pmc|www)\.ncbi\.nlm\.nih\.gov\/pmc\/articles\/PMC?|PMCID\s*:?\s*PMC?|\bPMC)\s*(\d{5,9})/i
    );
    const pmcid = mPmc ? mPmc[1] : null;
    const mPmid = l.match(
      /(?:(?:pubmed|www)\.ncbi\.nlm\.nih\.gov\/(?:pubmed\/)?|PMID\s*:?\s*)(\d{5,9})/i
    );
    const pmid = mPmid ? mPmid[1] : null;
    const { anoCompleto, anoBase, sufixoAno } = extrairAnoPublicacaoReferencia(l);
    const {
      numeroRef,
      primeiroSobrenome,
      chaveAutor,
      chavesAutorAlias,
      numAutoresLinha,
      tituloExtraido,
      defeitoPreposicaoEntrada,
      codigoControlado,
    } = extrairAutorETituloDeReferencia(l);

    // Cruza com o mapa CSL-JSON extraído do Mendeley/Zotero no .docx (se disponível)
    const metaCsl = mapaCslEmbutido
      ? mapaCslEmbutido.buscarParaReferencia({
          numeroRef,
          doi,
          pmcid,
          pmid,
          tituloBuscado: tituloExtraido,
          textoOriginal: l,
        })
      : null;

    if (!doi && metaCsl?.doi) {
      doi = metaCsl.doi;
    }

    const infoClas = classificarReferenciaHarmonizada(l, doi, metaCsl);
    const natureza = infoClas.natureza;
    const chaveBase =
      chaveAutor && anoCompleto ? `${chaveAutor}:${anoCompleto}` : normalizarChave(l.slice(0, 40));
    const chave = numeroRef ? `ref${numeroRef}_${chaveBase}` : chaveBase;
    const aliasesComNum = numeroRef
      ? [...new Set([...(chavesAutorAlias || []), `refnum${numeroRef}`])]
      : chavesAutorAlias;

    entradas.push({
      numeroRef,
      textoOriginal: l,
      doi,
      pmcid,
      pmid,
      ano: anoCompleto,
      anoBase,
      sufixoAno,
      primeiroSobrenome,
      chaveAutor,
      chavesAutorAlias: aliasesComNum,
      numAutoresLinha: numAutoresLinha || 1,
      tituloBuscado: metaCsl?.title || tituloExtraido,
      natureza,
      subtipoLener: infoClas.subtipoLener,
      tipoFonteCinza: infoClas.tipoFonteCinza || null,
      categoriaErro: infoClas.categoriaErro || null,
      rotuloLener: infoClas.rotuloAutenticidade,
      metadadoCslEmbutido: metaCsl || null,
      defeitoPreposicaoEntrada,
      codigoControlado,
      chave,
    });
  }

  // Disambigua entradas com mesma chave (ex.: mesmo primeiro autor e ano com coautores distintos sem sufixo a/b)
  const contagemPorChave = new Map();
  for (const e of entradas) {
    contagemPorChave.set(e.chave, (contagemPorChave.get(e.chave) || 0) + 1);
  }
  const seqPorChave = new Map();
  for (const e of entradas) {
    if ((contagemPorChave.get(e.chave) || 0) > 1) {
      const seq = (seqPorChave.get(e.chave) || 0) + 1;
      seqPorChave.set(e.chave, seq);
      e.chave = `${e.chave}#${seq}`;
    }
  }

  return entradas;
}

/**
 * Verifica se há extrapolações finas ou imprecisões metodológicas conhecidas entre a frase do Word e o texto do artigo.
 */
/**
 * Localiza no acervo local (pasta da biblioteca, pasta MIGRACAO/fontes_pdf ou Downloads)
 * o arquivo PDF já existente correspondente à obra auditada.
 */

async function executarPoolLimitado(total, limite, workerFn, signal = null) {
  if (!total || total <= 0) return;
  let proximo = 0;
  const qtdWorkers = Math.min(Math.max(1, Number(limite) || 1), total);
  async function worker() {
    while (proximo < total) {
      if (signal?.aborted) {
        const err = new Error('Auditoria cancelada pelo usuário.');
        err.aborted = true;
        throw err;
      }
      const idx = proximo++;
      await workerFn(idx);
    }
  }
  await Promise.all(Array.from({ length: qtdWorkers }, () => worker()));
}

// Limiar ML padrão obtido do arquivo de regras externas (pode ser ajustado sem tocar no código)
const LIMIAR_ML_PADRAO = limiarML('integridade');

/**
 * Camada determinística (Regras Hard): verificações estruturais que sempre acionam.
 */
function regrasHard(alertas = []) {
  return (Array.isArray(alertas) ? alertas : []).map((a) => ({
    ...a,
    origem: a.origem || 'regra',
    suprime: Boolean(a.suprime),
  }));
}

/**
 * Camada probabilística (ML/ONNX/Similaridade): aciona apenas quando confiança > limiar calibrado.
 */
function mlProbabilistico(alertas = [], limiar = LIMIAR_ML_PADRAO) {
  const corte = Number.isFinite(Number(limiar)) ? Number(limiar) : LIMIAR_ML_PADRAO;
  return (Array.isArray(alertas) ? alertas : []).map((a) => {
    const conf = a.confianca ?? a.probabilidadesNli?.contradiction ?? a.scoreProbabilistico ?? 1;
    const abaixoLimiar = Number.isFinite(Number(conf)) && Number(conf) <= corte;
    return {
      ...a,
      origem: a.origem || 'ml',
      confianca: Number(conf),
      suprime: Boolean(a.suprime || abaixoLimiar),
    };
  });
}

/**
 * Resolve divergências entre camada determinística e sinais ML/parsing sem supressão silenciosa.
 */
function resolucaoConflito(alertaRegra = null, alertaMl = null) {
  if (alertaRegra && alertaMl && Boolean(alertaRegra.suprime) !== Boolean(alertaMl.suprime)) {
    return {
      ...(alertaRegra || alertaMl),
      origem: 'hibrido',
      suprime: false,
      statusRevisao: 'revisao_humana',
    };
  }
  const base = alertaRegra || alertaMl;
  if (!base) return null;
  return {
    ...base,
    origem: alertaRegra && alertaMl ? 'hibrido' : base.origem || 'regra',
    suprime: Boolean(base.suprime),
  };
}

function inferirOrigemPadraoAlerta(alerta = {}) {
  if (alerta.origem) return alerta.origem;
  const desc = `${alerta.tipo || ''} ${alerta.codigo || ''}`.toLowerCase();
  if (/nli|contradicao|similaridade|estilo_ia|atribuicao_falsa|plagio/.test(desc)) return 'ml';
  if (/simbol|negex|conflito_pareamento/.test(desc)) return 'hibrido';
  return 'regra';
}

function rotularDecisoesAlertas(lista = [], origemPadrao = null) {
  return (Array.isArray(lista) ? lista : []).map((a) => ({
    ...a,
    origem: a.origem || origemPadrao || inferirOrigemPadraoAlerta(a),
    suprime: Boolean(a.suprime),
  }));
}

/**
 * Executa a auditoria reversa e forense completa no texto do manuscrito.
 */
const pdfsDeOutras = (biblioteca, id) =>
  new Set(
    [...biblioteca.refs.values()]
      .filter((r) => r.pdf && r.id !== id)
      .map((r) => r.pdf.toLowerCase())
  );

/** O próprio trabalho pode estar na biblioteca (artigo já publicado): não é fonte copiada. */
function semOProprioManuscrito(corpus, texto) {
  const abertura = normalizarChave(String(texto || '').slice(0, 1500));
  // DOI impresso na folha de rosto, antes da introdução e das referências
  const rosto = String(texto || '')
    .slice(0, 8000)
    .split(/^\s*(?:\d+\.?\s*)?(?:introdu[cç][aã]o|introduction|refer[eê]ncias|references)\s*$/im)[0]
    .toLowerCase();
  return corpus.filter((a) => {
    const doi = String(a.doi || '').toLowerCase();
    const pos = doi ? rosto.indexOf(doi) : -1;
    if (pos >= 0 && !/[\w/-]/.test(rosto[pos + doi.length] || '')) return false;
    const titulo = normalizarChave(a.titulo || '');
    return titulo.length < 30 || !abertura.includes(titulo);
  });
}

async function auditarManuscrito({
  texto,
  biblioteca: bibliotecaOriginal,
  buscarEBaixar = true,
  pastaDestino = null,
  onProgresso = null,
  modulo = 'todos',
  somenteLeitura = false,
  signal = null,
  caminhoDocx = null,
  xmlDocument = null,
  autoresManuscrito = [],
  anoReferencia = 2026,
  pastaProjeto = null,
  decisoesEditoriais = null,
  salvarPagina = null,
}) {
  const biblioteca = somenteLeitura
    ? criarBibliotecaSnapshotSomenteLeitura(bibliotecaOriginal)
    : bibliotecaOriginal;
  if (typeof onProgresso === 'function') {
    onProgresso({
      fase: 'etapa1',
      atual: 0,
      total: 0,
      porcentagem: 5,
      mensagem:
        modulo === 'chamadas'
          ? 'Etapa 1/1: Analisando citações no texto e referências finais…'
          : modulo === 'plagio'
            ? 'Etapa 1/2: Preparando análise literal com Diff Match Patch…'
            : modulo === 'autenticidade'
              ? 'Etapa 1/2: Validando fontes nas bases científicas…'
              : 'Etapa 1/6: Segmentando parágrafos, citações e referências do manuscrito…',
      detalhe: 'Identificando chamadas autor-data, numéricas/Vancouver e campos CSL embutidos…',
    });
  }

  const { paragrafosCorpo, linhasReferencias, linhasPosReferencias } =
    dividirCorpoEReferencias(texto);
  const refsFinais = analisarLinhasReferencias(linhasReferencias);
  const { citacoes, alertasFormaAbnt } = extrairCitacoesDoCorpo(paragrafosCorpo, refsFinais);

  const alertasPrecisao = [...alertasFormaAbnt];
  const alertasAtribuicaoFalsa = [];

  // Agrupa citações únicas por chave (autor:anoCompleto)
  const gruposCitacao = new Map();
  for (const c of citacoes) {
    const g = gruposCitacao.get(c.chave) || {
      chave: c.chave,
      autor: c.autor,
      chaveAutor: c.chaveAutor,
      chavesAutorAlias: c.chavesAutorAlias || [c.chaveAutor],
      ano: c.ano,
      anoBase: c.anoBase || c.ano.slice(0, 4),
      ocorrencias: [],
    };
    g.ocorrencias.push(c);
    gruposCitacao.set(c.chave, g);
  }

  // ATALHO ULTRA-RÁPIDO: MÓDULO 6 (Detecção de Estilo e Marcadores de Redação por IA - Open-Detector)
  if (modulo === 'estilo_ia') {
    const alertasEstiloIa = analisarEstiloRedacaoIaOpenDetector(paragrafosCorpo);
    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'concluido',
        atual: paragrafosCorpo.length,
        total: paragrafosCorpo.length,
        porcentagem: 100,
        mensagem: '✓ Módulo 6 Concluído — Análise de Redação por IA (Open-Detector)',
        detalhe: `${alertasEstiloIa.length} parágrafo(s) com alta densidade de cadência sintética detectado(s).`,
      });
    }
    return {
      totalCitacoesOcorrencias: citacoes.length,
      totalAutoresCitadosUnicos: gruposCitacao.size,
      totalReferenciasListaFinal: refsFinais.length,
      citacoesSemReferencia: [],
      refsMapeadas: [],
      alertasAtribuicaoFalsa: [],
      alertasPlagio: [],
      alertasPrecisao: alertasEstiloIa,
      alertasEstiloIa,
      alertasEstatisticos: [],
      alertasRede: [],
      alertasMetodologiaClinica: [],
      alertasFrasesTorturadas: [],
      alertasEstilometricos: [],
      alertasPredatorios: [],
      alertasAbnt6023: [],
      alertasCorrupcaoGene: [],
      alertasFomento: [],
      alertasDesvioTematico: [],
      errosParsingConflito: [],
      resumoVerificacaoConteudo: {
        totalObrasCitadas: 0,
        totalObrasVerificadas: 0,
        totalObrasNaoVerificadas: 0,
        obras: [],
      },
      resumoObrasConformes: { totalConformes: 0, totalComPdf: 0, totalSemPdf: 0, obras: [] },
      linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
      moduloExecutado: 'estilo_ia',
    };
  }

  // ATALHO ULTRA-RÁPIDO: MÓDULO 7 (Auditoria Estatística Forense - Statcheck)
  if (modulo === 'estatistica') {
    const auditoriaEstatistica = auditarEstatisticaDoManuscrito(paragrafosCorpo);
    const alertasEstatisticos = auditoriaEstatistica.alertasEstatisticos || [];
    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'concluido',
        atual: paragrafosCorpo.length,
        total: paragrafosCorpo.length,
        porcentagem: 100,
        mensagem: '✓ Auditoria Estatística Concluída (Statcheck)',
        detalhe: `${auditoriaEstatistica.totalTestes} teste(s) analisado(s), ${auditoriaEstatistica.inconsistenciasGraves} inconsistência(s) crítica(s).`,
      });
    }
    return {
      totalCitacoesOcorrencias: citacoes.length,
      totalAutoresCitadosUnicos: gruposCitacao.size,
      totalReferenciasListaFinal: refsFinais.length,
      citacoesSemReferencia: [],
      refsMapeadas: [],
      alertasAtribuicaoFalsa: [],
      alertasPlagio: [],
      alertasPrecisao: alertasEstatisticos.map((ae) => ({
        tipo: ae.tipo,
        numParagrafo: ae.numParagrafo,
        numLinha: ae.numLinha,
        secao: ae.secao,
        autorCitado: 'Análise Estatística',
        fraseWord: ae.textoBruto,
        mensagem: ae.mensagem,
      })),
      alertasEstatisticos,
      alertasRede: [],
      resumoEstatistico: auditoriaEstatistica,
      errosParsingConflito: [],
      resumoVerificacaoConteudo: {
        totalObrasCitadas: 0,
        totalObrasVerificadas: 0,
        totalObrasNaoVerificadas: 0,
        obras: [],
      },
      resumoObrasConformes: { totalConformes: 0, totalComPdf: 0, totalSemPdf: 0, obras: [] },
      linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
      moduloExecutado: 'estatistica',
    };
  }

  // ATALHO ULTRA-RÁPIDO: MÓDULO 1 (Chamadas no Texto x Referências Finais)
  if (modulo === 'chamadas') {
    const refsMapeadasFast = [];
    const chavesRefEncontradasFast = new Set();

    for (const refDoc of refsFinais) {
      let grupo = gruposCitacao.get(refDoc.chave);
      if (!grupo) {
        for (const g of gruposCitacao.values()) {
          const anoCompativel = refDoc.anoBase === g.anoBase || refDoc.ano === g.ano;
          if (!anoCompativel) continue;
          const aliasesRef = new Set(refDoc.chavesAutorAlias || [refDoc.chaveAutor]);
          const aliasesCit = g.chavesAutorAlias || [g.chaveAutor];
          if (aliasesCit.some((a) => aliasesRef.has(a))) {
            grupo = g;
            break;
          }
        }
      }
      if (grupo) {
        chavesRefEncontradasFast.add(grupo.chave);
        refsMapeadasFast.push({
          ...refDoc,
          citadaNoTexto: true,
          ocorrenciasNoTexto: grupo.ocorrencias,
          statusAutenticidade: 'autenticada_local',
          alertaAutenticidade: '✓ Citação pareada com o corpo do texto.',
        });
      } else {
        refsMapeadasFast.push({
          ...refDoc,
          citadaNoTexto: false,
          ocorrenciasNoTexto: [],
          statusAutenticidade: 'nao_verificado',
          alertaAutenticidade: '⚠️ Obra sobrando na lista de referências (não citada no texto).',
        });
      }
    }

    const citacoesSemRefFast = [];
    for (const g of gruposCitacao.values()) {
      if (!chavesRefEncontradasFast.has(g.chave)) {
        citacoesSemRefFast.push({
          autor: g.autor,
          ano: g.ano,
          chave: g.chave,
          ocorrencias: g.ocorrencias,
          mensagem: `Citação "${g.autor} (${g.ano})" encontrada no corpo do texto, mas NÃO consta na seção de Referências!`,
        });
      }
    }

    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'concluido',
        atual: refsFinais.length,
        total: refsFinais.length,
        porcentagem: 100,
        mensagem: '✓ Módulo 1 Concluído — Conferência de Chamadas x Referências Finais',
        detalhe: `${citacoes.length} chamadas no texto e ${refsFinais.length} referências analisadas estruturalmente.`,
      });
    }

    return {
      totalCitacoesOcorrencias: citacoes.length,
      totalAutoresCitadosUnicos: gruposCitacao.size,
      totalReferenciasListaFinal: refsFinais.length,
      citacoesSemReferencia: citacoesSemRefFast,
      refsMapeadas: refsMapeadasFast,
      alertasAtribuicaoFalsa: [],
      alertasPlagio: [],
      alertasPrecisao,
      alertasEstatisticos: [],
      alertasRede: [],
      alertasMetodologiaClinica: [],
      alertasFrasesTorturadas: [],
      alertasEstilometricos: [],
      alertasPredatorios: [],
      alertasAbnt6023: [],
      alertasCorrupcaoGene: [],
      alertasFomento: [],
      alertasDesvioTematico: [],
      errosParsingConflito: [],
      resumoVerificacaoConteudo: {
        totalObrasCitadas: gruposCitacao.size,
        totalObrasVerificadas: refsMapeadasFast.length,
        totalObrasNaoVerificadas: 0,
        obras: [],
      },
      resumoObrasConformes: {
        totalConformes: refsMapeadasFast.filter((r) => r.citadaNoTexto).length,
        totalComPdf: 0,
        totalSemPdf: refsMapeadasFast.length,
        obras: [],
      },
      linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
      moduloExecutado: 'chamadas',
    };
  }

  // ATALHO ULTRA-RÁPIDO: MÓDULO 4 (Detecção de Plágio com Google Diff Match Patch)
  if (modulo === 'plagio') {
    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'fase1',
        atual: 1,
        total: 1,
        porcentagem: 30,
        mensagem: 'Módulo 4/5 — Montando corpus de artigos e PDFs para análise Diff Match Patch…',
        detalhe: 'Comparando sentenças do Word com todos os artigos anexados…',
      });
    }

    const corpusArtigosFast = [...biblioteca.refs.values()].map((r) => {
      const aut = r.csl?.author?.[0]?.family || r.csl?.author?.[0]?.literal || 'Autor';
      const anoRef = String(r.csl?.issued?.['date-parts']?.[0]?.[0] || '');
      const chaveAut = normalizarChave(aut);
      const resumoLimpo = String(r.csl?.abstract || '')
        .replace(/^📊\s*\[INSIGHTS[\s\S]*?─+\s*\n*/m, '')
        .replace(/^Síntese PICO:[\s\S]*$/m, '')
        .replace(/^\[Documento normativo[\s\S]*$/m, '')
        .trim();
      const sentencasOriginais = `${resumoLimpo}. ${(r.textoExtraido || '').slice(0, 30000)}`
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 25 && !s.startsWith('Síntese PICO:'));
      return {
        id: r.id,
        autor: aut,
        chaveAutor: chaveAut,
        ano: anoRef,
        titulo: r.csl?.title || '',
        doi: r.csl?.DOI || '',
        sentencasOriginais,
      };
    });

    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'fase1',
        atual: 1,
        total: 1,
        porcentagem: 70,
        mensagem: 'Módulo 4/5 — Executando algoritmo Diff Match Patch e filtro de jargões…',
        detalhe: 'Buscando blocos idênticos de 7+ palavras consecutivas…',
      });
    }

    const alertasPlagioDiff = await analisarPlagioComDiffMatchPatch(
      paragrafosCorpo,
      semOProprioManuscrito(corpusArtigosFast, texto)
    );

    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'concluido',
        atual: 1,
        total: 1,
        porcentagem: 100,
        mensagem: '✓ Módulo 4 Concluído — Análise de Plágio e Cópia Literal Finalizada',
        detalhe: `${alertasPlagioDiff.length} ocorrência(s) detectada(s) via Google Diff Match Patch.`,
      });
    }

    return {
      totalCitacoesOcorrencias: citacoes.length,
      totalAutoresCitadosUnicos: gruposCitacao.size,
      totalReferenciasListaFinal: refsFinais.length,
      citacoesSemReferencia: [],
      refsMapeadas: [],
      alertasAtribuicaoFalsa: [],
      alertasPlagio: alertasPlagioDiff,
      alertasPrecisao: [],
      alertasEstatisticos: [],
      alertasRede: [],
      alertasMetodologiaClinica: [],
      alertasFrasesTorturadas: [],
      alertasEstilometricos: [],
      alertasPredatorios: [],
      alertasAbnt6023: [],
      alertasCorrupcaoGene: [],
      alertasFomento: [],
      alertasDesvioTematico: [],
      errosParsingConflito: [],
      resumoVerificacaoConteudo: {
        totalObrasCitadas: 0,
        totalObrasVerificadas: 0,
        totalObrasNaoVerificadas: 0,
        obras: [],
      },
      resumoObrasConformes: { totalConformes: 0, totalComPdf: 0, totalSemPdf: 0, obras: [] },
      linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
      moduloExecutado: 'plagio',
    };
  }

  const refsMapeadas = [];
  const chavesRefEncontradas = new Set();
  const totalRefsFinais = refsFinais.length;
  const CONCORRENCIA_REFS = 6;
  const preResolucao = new Array(totalRefsFinais);

  // Pareia grupo no texto e referência inicial da biblioteca de forma pura (para permitir pré-busca paralela)
  const contextosIniciais = refsFinais.map((refDoc) => {
    let grupo = gruposCitacao.get(refDoc.chave);
    if (!grupo) {
      for (const g of gruposCitacao.values()) {
        const temSufixoRef = /[a-f]$/.test(refDoc.ano);
        const temSufixoCit = /[a-f]$/.test(g.ano);
        const anoCompativel =
          temSufixoRef || temSufixoCit ? refDoc.ano === g.ano : refDoc.anoBase === g.anoBase;
        if (!anoCompativel) continue;
        const aliasesRef = new Set(refDoc.chavesAutorAlias || [refDoc.chaveAutor]);
        const aliasesCit = g.chavesAutorAlias || [g.chaveAutor];
        if (aliasesCit.some((ac) => ac && aliasesRef.has(ac))) {
          grupo = g;
          break;
        }
      }
    }

    let refBibInMem = refDoc.doi ? biblioteca.porDoi(refDoc.doi) : null;
    if (refBibInMem && refDoc.doi) {
      const autBibNorm = normalizarChave(
        (refBibInMem.csl?.author || []).map((a) => a.family || a.literal || '').join(' ')
      );
      if (
        autBibNorm &&
        !refDoc.chavesAutorAlias.some((al) => al.length >= 3 && autBibNorm.includes(al))
      ) {
        refBibInMem = null;
      }
    }
    if (!refBibInMem) {
      for (const r of biblioteca.refs.values()) {
        const aBib = normalizarChave(
          r.csl?.author?.[0]?.family || r.csl?.author?.[0]?.literal || ''
        );
        const anoBib = String(r.csl?.issued?.['date-parts']?.[0]?.[0] || '');
        if (aBib && anoBib && refDoc.chavesAutorAlias.includes(aBib) && anoBib === refDoc.anoBase) {
          const titBibNorm = normalizarChave(r.csl?.title || '');
          const titDocNorm = normalizarChave(refDoc.tituloBuscado || '');
          let tituloCompativel = true;
          if (refDoc.sufixoAno) {
            tituloCompativel = titBibNorm.includes(titDocNorm.slice(0, 18));
          } else if (titBibNorm.length >= 15 && titDocNorm.length >= 15) {
            const pDoc =
              (refDoc.tituloBuscado || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .match(/[a-z0-9]{5,}/g) || [];
            const pBib = new Set(
              (r.csl?.title || '')
                .normalize('NFD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
                .match(/[a-z0-9]{5,}/g) || []
            );
            if (pDoc.length >= 2 && pBib.size >= 2) {
              const comuns = pDoc.filter((w) => pBib.has(w)).length;
              tituloCompativel =
                comuns >= 1 ||
                titBibNorm.includes(titDocNorm.slice(0, 14)) ||
                titDocNorm.includes(titBibNorm.slice(0, 14));
            }
          }
          // Título curto ("Helm", "obds-to-fhir") não tem palavras para comparar: precisa ser o mesmo
          if (titBibNorm && titDocNorm && Math.min(titBibNorm.length, titDocNorm.length) < 15) {
            tituloCompativel = titBibNorm.includes(titDocNorm) || titDocNorm.includes(titBibNorm);
          }
          if (tituloCompativel && institucionalCompativel(r, refDoc)) {
            refBibInMem = r;
            break;
          }
        }
      }
    }
    // Sem DOI e sem casar pelo autor: PMCID ou título integral evitam criar cópia
    if (!refBibInMem) {
      refBibInMem = encontrarMesmaObra(biblioteca.refs.values(), refDoc);
    }
    return { grupo, refBibInMem };
  });

  // Etapa 2A: Pré-resolução concorrente limitada (APIs, retratações e PDFs abertos em paralelo — 6x+ mais rápido)
  let concluidasPrefetch = 0;
  await executarPoolLimitado(
    totalRefsFinais,
    buscarEBaixar ? CONCORRENCIA_REFS : 1,
    async (i) => {
      const refDoc = refsFinais[i];
      const { refBibInMem } = contextosIniciais[i];
      let refBibRes = refBibInMem;
      let divergenciaMetadados = null;
      let statusAutenticidade = 'nao_verificado';
      let alertaAutenticidade = '';
      let retratadoInfo = null;
      let csl = null;
      let alertaRetratacaoMsg = null;
      let alertaDivDoi = null;
      let pdfTempPath = null;

      const ehNormaLivroOuInstitucional = refDoc.natureza === 'norma_livro_institucional';
      const ehPeriodicoRegionalSemDoi = refDoc.natureza === 'periodico_regional_sem_doi';
      const infoHandle = verificarHandleRepositorio(refDoc.textoOriginal);

      if (infoHandle) {
        statusAutenticidade = infoHandle.statusAutenticidade;
        alertaAutenticidade = infoHandle.alertaAutenticidade;
        refDoc.infoRepositorio = infoHandle;
      } else if (refDoc.codigoControlado) {
        statusAutenticidade = 'protocolo_controlado_aprovado';
        alertaAutenticidade = `🏛 Protocolo Institucional Controlado (${refDoc.codigoControlado}) — código identificado; conteúdo não conferido`;
      } else if (ehNormaLivroOuInstitucional && refDoc.categoriaErro === 'fonte_cinza') {
        statusAutenticidade = 'fonte_cinza';
        alertaAutenticidade = refDoc.rotuloLener || 'Fonte cinza — verificação manual recomendada';
      } else if (ehNormaLivroOuInstitucional) {
        statusAutenticidade = 'institucional_tese';
        alertaAutenticidade =
          refDoc.rotuloLener ||
          '🏛 Norma Jurídica / Ato Normativo / Documento Técnico-Institucional Oficial / Livro';
      } else if (ehPeriodicoRegionalSemDoi) {
        statusAutenticidade = 'periodico_regional_sem_doi';
        alertaAutenticidade =
          refDoc.rotuloLener ||
          '📚 Periódico Acadêmico Regional / Literatura Cinzenta (Sem indexação DOI Crossref)';
      }

      if (
        buscarEBaixar &&
        !ehNormaLivroOuInstitucional &&
        !ehPeriodicoRegionalSemDoi &&
        !infoHandle
      ) {
        try {
          if (refDoc.doi) {
            try {
              csl = await porDoi(refDoc.doi);
              const autOficial = normalizarChave(
                (csl.author || []).map((a) => a.family || a.literal || '').join(' ')
              );
              const titOficial = normalizarChave(csl.title || '');
              const textoRefNorm = normalizarChave(refDoc.textoOriginal);
              const autorBate = refDoc.chavesAutorAlias.some(
                (al) => al.length >= 3 && autOficial.includes(al)
              );
              const tituloBate =
                titOficial.length >= 12 && textoRefNorm.includes(titOficial.slice(0, 16));

              if (!autorBate && !tituloBate) {
                const autoresReaisStr = (csl.author || [])
                  .map((a) => `${a.given || ''} ${a.family || a.literal || ''}`.trim())
                  .filter(Boolean)
                  .join(', ');
                statusAutenticidade = 'ia_doi_trocado';
                alertaAutenticidade = `🚨 REFERÊNCIA NÃO LOCALIZÁVEL / DOI DE OUTRO ARTIGO: O DOI ${refDoc.doi} pertence na verdade ao artigo "${csl.title}" (${autoresReaisStr}), e a obra declarada (${refDoc.primeiroSobrenome}, ${refDoc.ano}) não foi localizada no fascículo/base!`;
                divergenciaMetadados = alertaAutenticidade;
                csl = null;
                refBibRes = null;
              } else {
                const compCampos = compararCamposDoiOficial(refDoc, csl);
                if (compCampos?.temDivergencia) {
                  const detalheDiv = compCampos.divergencias.map((d) => d.mensagem).join(' ');
                  statusAutenticidade = 'autenticada_com_divergencia_campos';
                  alertaAutenticidade = `✅ DOI resolve (${refDoc.doi}), mas com divergência no campo ${compCampos.divergencias
                    .map((d) => d.campo)
                    .join(', ')}`;
                  divergenciaMetadados = detalheDiv;
                  alertaDivDoi = detalheDiv;
                } else {
                  statusAutenticidade = 'autenticada';
                  alertaAutenticidade = `✅ Fonte Real Autenticada via DOI (${refDoc.doi})`;
                }
              }
            } catch (errDoi) {
              const eh404 =
                errDoi?.status === 404 || /não encontrado|404/i.test(errDoi?.message || '');
              if (eh404) {
                statusAutenticidade = 'ia_doi_inexistente';
                alertaAutenticidade = `🚨 REFERÊNCIA NÃO LOCALIZÁVEL / DOI INEXISTENTE: O DOI "${refDoc.doi}" retorna "DOI Not Found" na International DOI Foundation e a obra (${refDoc.primeiroSobrenome}, ${refDoc.ano}) não consta no PubMed/Crossref/SciELO!`;
              } else {
                statusAutenticidade = 'autenticacao_indisponivel';
                alertaAutenticidade = `⏳ Consulta online temporariamente instável para o DOI "${refDoc.doi}" (${errDoi?.message || 'timeout'}).`;
              }
              divergenciaMetadados = alertaAutenticidade;
              refBibRes = null;
            }
          } else if (
            !refBibRes ||
            (!refBibRes.csl?.DOI && !refBibRes.csl?.PMID && !refBibRes.csl?.PMCID)
          ) {
            if (refDoc.pmcid || refDoc.pmid) {
              try {
                if (refDoc.pmid) csl = await porPmid(refDoc.pmid);
                else if (refDoc.pmcid) csl = await porPmc(refDoc.pmcid);
                if (csl?.title) {
                  statusAutenticidade = 'autenticada';
                  alertaAutenticidade = `Fonte autenticada no PubMed/PMC (${refDoc.pmcid ? 'PMC' + refDoc.pmcid : 'PMID ' + refDoc.pmid})`;
                }
              } catch {
                /* ignora falha na validação PubMed/PMC */
              }
            }

            // Fallback regional direto por PID SciELO ou URL SciELO/OJS antes da busca por título
            if (!csl) {
              const idReg = extrairIdentificadoresRegionais(refDoc.textoOriginal || '');
              const urlNaRef =
                refDoc.textoOriginal?.match(/https?:\/\/[^\s)>]+/i)?.[0]?.replace(/[.,;]+$/, '') ||
                null;
              try {
                let cslReg = null;
                if (idReg.pidScielo) {
                  cslReg = await porScieloPid(
                    idReg.pidScielo,
                    inferirColecaoScieloPorUrl(idReg.urlSciElo || urlNaRef || '')
                  );
                } else if (
                  idReg.urlSciElo ||
                  (urlNaRef && /scielo\.|ojs|revistas\.|periodicos\.|bvsalud\.org/i.test(urlNaRef))
                ) {
                  cslReg = await porUrlRegional(idReg.urlSciElo || urlNaRef);
                }
                if (cslReg?.title) {
                  const autReg = normalizarChave(
                    (cslReg.author || []).map((a) => a.family || a.literal || '').join(' ')
                  );
                  const autorRegOk =
                    !autReg ||
                    refDoc.chavesAutorAlias.some((al) => al.length >= 3 && autReg.includes(al));
                  const anoReg = cslReg.issued?.['date-parts']?.[0]?.[0];
                  const anoRegOk =
                    !anoReg ||
                    !refDoc.anoBase ||
                    Math.abs(Number(anoReg) - Number(refDoc.anoBase)) <= 1;
                  if (autorRegOk && anoRegOk) {
                    if (cslReg.DOI) {
                      try {
                        const cslDoi = await porDoi(cslReg.DOI);
                        csl = {
                          ...cslReg,
                          ...cslDoi,
                          abstract: cslDoi.abstract || cslReg.abstract,
                        };
                      } catch {
                        csl = cslReg;
                      }
                    } else {
                      csl = cslReg;
                    }
                    statusAutenticidade = 'autenticada';
                    alertaAutenticidade = `Fonte autenticada via ${csl.source || 'SciELO/Regional'}${csl.DOI ? ` (DOI: ${csl.DOI})` : csl.scieloPid ? ` (PID: ${csl.scieloPid})` : ''}`;
                  }
                }
              } catch {
                /* ignora falha na validação SciELO regional */
              }
            }

            if (!csl) {
              const urlNaRef =
                refDoc.textoOriginal?.match(/https?:\/\/[^\s)>]+/i)?.[0]?.replace(/[.,;]+$/, '') ||
                null;
              const candidatos = await buscarTitulo(
                refDoc.tituloBuscado || refDoc.textoOriginal.slice(0, 140),
                {
                  autor: refDoc.primeiroSobrenome,
                  ano: refDoc.anoBase,
                  textoOriginal: refDoc.textoOriginal,
                  url: urlNaRef,
                }
              );
              const melhor = (candidatos || []).find((cand) => {
                if (!cand.ano || !refDoc.anoBase) return false;
                if (
                  !cand.doi &&
                  !cand.pmid &&
                  !cand.scieloPid &&
                  !(cand.origemRegional === 'DOAJ' && cand.url)
                )
                  return false;
                if (Math.abs(Number(cand.ano) - Number(refDoc.anoBase)) > 1) return false;
                const autCand = normalizarChave(cand.autores || '');
                const autorOk = refDoc.chavesAutorAlias.some(
                  (al) => al.length >= 3 && autCand.includes(al)
                );
                if (!autorOk) return false;
                const titCand = normalizarChave(cand.titulo || '');
                const titRef = normalizarChave(refDoc.tituloBuscado || '');
                const titRefSemSub = normalizarChave(
                  (refDoc.tituloBuscado || '').split(/[:–—]/)[0].trim()
                );
                if (titCand.length < 12) return false;
                if (
                  titCand.includes(titRef.slice(0, 16)) ||
                  titRef.includes(titCand.slice(0, 16)) ||
                  (titRefSemSub.length >= 12 &&
                    (titCand.includes(titRefSemSub.slice(0, 16)) ||
                      titRefSemSub.includes(titCand.slice(0, 16))))
                ) {
                  return true;
                }
                // Suporte a títulos traduzidos (ex.: PT no manuscrito vs EN no OpenAlex) quando autor + ano já bateram
                const pRef =
                  (refDoc.tituloBuscado || '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .match(/[a-z0-9]{5,}/g) || [];
                const pCand =
                  (cand.titulo || '')
                    .normalize('NFD')
                    .replace(/[\u0300-\u036f]/g, '')
                    .toLowerCase()
                    .match(/[a-z0-9]{5,}/g) || [];
                if (pRef.length >= 3 && pCand.length >= 3) {
                  const comuns = pRef.filter((w) =>
                    pCand.some(
                      (c) =>
                        c === w ||
                        (w.length >= 6 && c.length >= 6 && c.slice(0, 5) === w.slice(0, 5))
                    )
                  ).length;
                  if (comuns >= 3 || comuns / Math.min(pRef.length, pCand.length) >= 0.45)
                    return true;
                }
                return false;
              });

              if (melhor?.doi) {
                csl = await porDoi(melhor.doi);
                statusAutenticidade = 'autenticada';
                alertaAutenticidade = `Fonte autenticada nas bases (DOI: ${melhor.doi})`;
              } else if (melhor?.pmid) {
                csl = await porPmid(melhor.pmid);
                statusAutenticidade = 'autenticada';
                alertaAutenticidade = `Fonte autenticada no PubMed (PMID: ${melhor.pmid})`;
              } else if (melhor?.scieloPid) {
                csl = await porScieloPid(melhor.scieloPid);
                statusAutenticidade = 'autenticada';
                alertaAutenticidade = `Fonte autenticada no SciELO (PID: ${melhor.scieloPid})`;
              } else if (melhor?.origemRegional === 'DOAJ' && melhor?.url) {
                csl = {
                  type: 'article-journal',
                  title: melhor.titulo,
                  'container-title': melhor.fonte,
                  issued: melhor.ano ? { 'date-parts': [[Number(melhor.ano)]] } : undefined,
                  ISSN: melhor.issn || undefined,
                  URL: melhor.url,
                  abstract: melhor.abstract || undefined,
                  source: 'DOAJ',
                };
                statusAutenticidade = 'autenticada';
                alertaAutenticidade = `Fonte autenticada no DOAJ (${melhor.fonte || 'Acesso Aberto'})`;
              } else if (candidatos?.erroRede) {
                statusAutenticidade = 'autenticacao_indisponivel';
                alertaAutenticidade =
                  'Consulta online temporariamente instável ou limitada (429/timeout). Execute novamente para revalidar esta fonte.';
                divergenciaMetadados = alertaAutenticidade;
              } else {
                const infoCinza = classificarFonte(refDoc);
                if (infoCinza.tipo !== 'artigo_periodico' && !infoCinza.temDOIEsperado) {
                  statusAutenticidade = 'fonte_cinza';
                  alertaAutenticidade = `📚 Fonte cinza (${infoCinza.tipo}) — verificação manual recomendada`;
                } else {
                  statusAutenticidade = 'suspeita_ia_fantasma';
                  alertaAutenticidade =
                    'Referência não localizada nas bases: nenhum artigo correspondente foi encontrado no PubMed/Crossref/OpenAlex/SciELO/DOAJ.';
                  divergenciaMetadados = alertaAutenticidade;
                }
              }
            }
          } else if (refBibRes?.csl?.DOI) {
            try {
              csl = await porDoi(refBibRes.csl.DOI);
              statusAutenticidade = 'autenticada';
              alertaAutenticidade = `Fonte autenticada na biblioteca e bases (DOI: ${refBibRes.csl.DOI})`;
            } catch {
              statusAutenticidade = 'autenticada';
              alertaAutenticidade = `Fonte autenticada (${refBibRes.csl.DOI})`;
            }
          }

          if (
            !ehNormaLivroOuInstitucional &&
            (refDoc.doi || csl?.DOI || refDoc.pmid || csl?.PMID || refBibRes?.csl?.DOI)
          ) {
            try {
              const infoRetratacao = await verificarRetratacaoArtigo({
                doi: refDoc.doi || csl?.DOI || refBibRes?.csl?.DOI,
                pmid: refDoc.pmid || csl?.PMID || refBibRes?.csl?.PMID,
                titulo: csl?.title || refBibRes?.csl?.title || refDoc.tituloBuscado,
              });
              if (infoRetratacao.retratado) {
                retratadoInfo = infoRetratacao;
                statusAutenticidade = 'artigo_retratado';
                alertaAutenticidade = `🚨 ARTIGO CIENTÍFICO RETRATADO / DESPUBLICADO: A obra "${refDoc.primeiroSobrenome} (${refDoc.ano})" foi formalmente retratada na literatura (${infoRetratacao.fonte})! Motivo: ${infoRetratacao.motivo}`;
                divergenciaMetadados = alertaAutenticidade;
                alertaRetratacaoMsg = alertaAutenticidade;
              }
            } catch {
              /* ignora falha na verificação de retratação por título */
            }
          }
        } catch {
          /* ignora falha na verificação de retratação por DOI */
        }
      }

      if (statusAutenticidade === 'nao_verificado') {
        if (ehNormaLivroOuInstitucional && refDoc.categoriaErro === 'fonte_cinza') {
          statusAutenticidade = 'fonte_cinza';
          alertaAutenticidade =
            refDoc.rotuloLener || '📚 Fonte cinza — verificação manual recomendada';
        } else if (ehNormaLivroOuInstitucional) {
          statusAutenticidade = 'institucional_tese';
          alertaAutenticidade =
            '🏛 Norma Jurídica / Padrão Técnico / Documento Institucional / Livro';
        } else if (refBibRes?.csl?.DOI) {
          statusAutenticidade = 'autenticada';
          alertaAutenticidade = `✅ Fonte Real Autenticada (${refBibRes.csl.DOI})`;
        }
      }

      const ehFonteInexistenteOuFalsa = [
        'ia_doi_inexistente',
        'ia_doi_trocado',
        'suspeita_ia_fantasma',
      ].includes(statusAutenticidade);

      // Parallel local PDF lookup and fast text extraction in Stage 2A to avoid sequential bottlenecks in Stage 2B
      let arqLocalPre = null;
      let textoPdfPre = null;
      let buscaOriginal = null;
      if (!signal?.aborted && !ehFonteInexistenteOuFalsa) {
        if (refBibRes?.pdf && !refBibRes?.textoExtraido) {
          try {
            const camPdf =
              typeof biblioteca.caminhoPdf === 'function'
                ? biblioteca.caminhoPdf(refBibRes.id)
                : biblioteca.p('pdfs', refBibRes.pdf);
            if (camPdf && fs.existsSync(camPdf)) {
              textoPdfPre = await extrairTextoPdfNoNode(camPdf, {
                maxChars: 150000,
                modoRapido: true,
              });
            }
          } catch {
            /* ignora falha na extração de PDF local */
          }
        } else if (!refBibRes?.pdf) {
          const arqLocal = refBibRes
            ? localizarPdfNoAcervoLocal({
                refBib: refBibRes,
                refDoc,
                bibliotecaRaiz: biblioteca.raiz,
                emUso: pdfsDeOutras(biblioteca, refBibRes.id),
              })
            : null;
          if (arqLocal) {
            arqLocalPre = arqLocal;
            try {
              textoPdfPre = await extrairTextoPdfNoNode(arqLocal, {
                maxChars: 150000,
                modoRapido: true,
              });
            } catch {
              /* ignora falha na extração de PDF do acervo local */
            }
          } else if (buscarEBaixar) {
            try {
              const temp = path.join(
                os.tmpdir(),
                `audit-${i}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}.pdf`
              );
              const achado = await localizarOriginal(
                {
                  doi: csl?.DOI || refBibRes?.csl?.DOI || refDoc.doi,
                  pmcid: refDoc.pmcid || csl?.PMCID,
                  titulo: refDoc.tituloBuscado,
                  tituloOficial: csl?.title || refBibRes?.csl?.title,
                  autor: refDoc.primeiroSobrenome,
                  ano: refDoc.anoBase,
                  textoOriginal: refDoc.textoOriginal,
                  url: refDoc.infoRepositorio?.url,
                },
                {
                  destino: temp,
                  signal,
                  salvarPagina,
                  extrairTexto: (c) =>
                    extrairTextoPdfNoNode(c, { maxChars: 150000, modoRapido: true }),
                }
              );
              if (achado.ok) {
                pdfTempPath = temp;
                textoPdfPre = achado.texto;
              }
              buscaOriginal = {
                motivo: achado.ok ? null : achado.motivo,
                origem: achado.origem || null,
                abrirEm: achado.ok ? achado.url : achado.abrirEm,
              };
            } catch {
              /* ignora falha na extração de PDF baixado */
            }
          }
        }
      }

      preResolucao[i] = {
        csl,
        refBibRes,
        divergenciaMetadados,
        statusAutenticidade,
        alertaAutenticidade,
        ehNormaLivroOuInstitucional,
        ehFonteInexistenteOuFalsa,
        retratadoInfo,
        alertaRetratacaoMsg,
        alertaDivDoi,
        pdfTempPath,
        arqLocalPre,
        textoPdfPre,
        buscaOriginal,
      };

      concluidasPrefetch++;
      if (typeof onProgresso === 'function') {
        const pct = Math.min(
          42,
          8 + Math.round((concluidasPrefetch / Math.max(totalRefsFinais, 1)) * 34)
        );
        onProgresso({
          fase: 'etapa2',
          atual: concluidasPrefetch,
          total: totalRefsFinais,
          porcentagem: pct,
          mensagem: `Etapa 2/6: Validando autenticidade de ${totalRefsFinais} referências (${concluidasPrefetch}/${totalRefsFinais})`,
          detalhe: `${refDoc.primeiroSobrenome} (${refDoc.anoBase || ''}) — ${refDoc.tituloBuscado || ''}`,
        });
      }
    },
    signal
  );

  // Etapa 2B: Consolidação sequencial rigorosamente determinística (0 .. N-1)
  const idsPdfContaminado = new Set();
  for (let i = 0; i < totalRefsFinais; i++) {
    if (signal?.aborted) {
      const err = new Error('Auditoria cancelada pelo usuário.');
      err.aborted = true;
      throw err;
    }
    if (typeof onProgresso === 'function') {
      const pct2b = Math.min(50, 42 + Math.round(((i + 1) / Math.max(totalRefsFinais, 1)) * 8));
      onProgresso({
        fase: 'etapa3',
        atual: i + 1,
        total: totalRefsFinais,
        porcentagem: pct2b,
        mensagem: `Etapa 3/6: Consolidando acervos, PDFs e trechos (${i + 1}/${totalRefsFinais})`,
        detalhe: `${refsFinais[i]?.primeiroSobrenome || 'Referência'} (${refsFinais[i]?.ano || ''})`,
      });
    }
    await new Promise((resolve) => setImmediate(resolve));
    const refDoc = refsFinais[i];
    const { grupo } = contextosIniciais[i];
    if (grupo) chavesRefEncontradas.add(grupo.chave);

    const pre = preResolucao[i] || {};
    let {
      csl,
      refBibRes: refBib,
      divergenciaMetadados,
      statusAutenticidade,
      alertaAutenticidade,
      ehNormaLivroOuInstitucional,
      ehFonteInexistenteOuFalsa,
      retratadoInfo,
      alertaRetratacaoMsg,
      alertaDivDoi,
      pdfTempPath,
      arqLocalPre,
      textoPdfPre,
      buscaOriginal = null,
    } = pre;

    if (refDoc.defeitoPreposicaoEntrada) {
      const def = refDoc.defeitoPreposicaoEntrada;
      alertasPrecisao.push({
        tipo: 'nbr6023_preposicao_entrada',
        numParagrafo: grupo?.ocorrencias?.[0]?.numParagrafo || 0,
        numLinha: grupo?.ocorrencias?.[0]?.numLinha || 0,
        secao: 'Lista de Referências',
        autorCitado: refDoc.primeiroSobrenome,
        fraseWord: refDoc.textoOriginal,
        mensagem: `📐 Norma ABNT NBR 6023 (Elemento de Entrada): A referência inicia com a preposição "${def.entradaDeclarada}". Pela NBR 6023, preposições não integram o elemento de entrada e deslocam-se para após as iniciais: "${def.sugestao}".`,
      });
    }

    if (alertaDivDoi) {
      alertasPrecisao.push({
        tipo: 'divergencia_metadados_doi',
        numParagrafo: grupo?.ocorrencias?.[0]?.numParagrafo || 0,
        numLinha: grupo?.ocorrencias?.[0]?.numLinha || 0,
        secao: 'Lista de Referências',
        autorCitado: `${refDoc.primeiroSobrenome} (${refDoc.ano})`,
        fraseWord: refDoc.textoOriginal,
        mensagem: `🔍 Divergência de Metadados via DOI (${refDoc.primeiroSobrenome}, ${refDoc.ano}): ${alertaDivDoi}`,
      });
    }

    if (retratadoInfo) {
      refDoc.retratado = true;
      if (refBib) refBib.retratado = true;
      alertasPrecisao.push({
        tipo: 'artigo_cientifico_retratado',
        numParagrafo: grupo?.ocorrencias?.[0]?.numParagrafo || 0,
        numLinha: grupo?.ocorrencias?.[0]?.numLinha || 0,
        secao: 'Lista de Referências',
        autorCitado: `${refDoc.primeiroSobrenome} (${refDoc.ano})`,
        fraseWord: refDoc.textoOriginal,
        mensagem: alertaRetratacaoMsg,
      });
    }

    if (csl && !refBib && /^autenticada/.test(statusAutenticidade)) {
      // Vale o ano do volume que a referência cita, quando é um dos oficiais
      if ((csl._anos || []).includes(refDoc.anoBase))
        csl = { ...csl, issued: { 'date-parts': [[Number(refDoc.anoBase)]] } };
      refBib =
        (csl.DOI && biblioteca.porDoi(csl.DOI)) ||
        (await biblioteca.criar({
          csl,
          status: grupo ? 'citada' : 'consultada',
        }));
    }

    if (!refBib && !ehFonteInexistenteOuFalsa) {
      const cslManual = {
        type: ehNormaLivroOuInstitucional ? 'report' : 'article-journal',
        title: (refDoc.tituloBuscado || refDoc.textoOriginal).slice(0, 240),
        author: refDoc.primeiroSobrenome ? [{ family: refDoc.primeiroSobrenome }] : undefined,
        issued: refDoc.anoBase ? { 'date-parts': [[Number(refDoc.anoBase)]] } : undefined,
        DOI: refDoc.doi || undefined,
        note: refDoc.textoOriginal,
      };
      refBib = await biblioteca.criar({
        csl: cslManual,
        status: grupo ? 'citada' : 'consultada',
        notas: `Referência extraída do Word:\n${refDoc.textoOriginal}`,
      });
    } else if (refBib && !ehFonteInexistenteOuFalsa) {
      const mesmoDoi =
        csl?.DOI && String(refBib.csl?.DOI || '').toLowerCase() === String(csl.DOI).toLowerCase();
      const corrigido = mesmoDoi
        ? comDadosOficiais(refBib.csl, csl, refDoc)
        : comTituloDaReferencia(refBib.csl, refDoc);
      if (corrigido !== refBib.csl) {
        refBib = await biblioteca.atualizar(refBib.id, { csl: corrigido });
      }
      const autores = corrigirNomesInvertidos(refBib.csl?.author);
      if (autores.some((a, n) => a !== refBib.csl.author[n])) {
        refBib = await biblioteca.atualizar(refBib.id, {
          csl: { ...refBib.csl, author: autores },
        });
      }
      if ((refBib.csl?.title || '').trim().length <= 3 && refDoc.tituloBuscado.length > 5) {
        refBib = await biblioteca.atualizar(refBib.id, {
          csl: { ...refBib.csl, title: refDoc.tituloBuscado },
        });
      }
    }

    let grifosGroundTruth = [];
    let ocorrenciasEnriquecidas = null;

    if (refBib && !ehFonteInexistenteOuFalsa) {
      // O original já baixado e conferido vem antes da procura por nome de arquivo
      if (!refBib.pdf && !pdfTempPath) {
        try {
          const emUso = pdfsDeOutras(biblioteca, refBib.id);
          const arqLocal =
            (arqLocalPre && !emUso.has(path.basename(arqLocalPre).toLowerCase()) && arqLocalPre) ||
            localizarPdfNoAcervoLocal({
              refBib,
              refDoc,
              bibliotecaRaiz: biblioteca.raiz,
              emUso,
            });
          if (arqLocal) {
            const txtCandLocal =
              arqLocal === arqLocalPre && typeof textoPdfPre === 'string'
                ? textoPdfPre
                : await extrairTextoPdfNoNode(arqLocal, { maxChars: 150000, modoRapido: true });
            const valCandLocal = validarConteudoPdfPertenceAReferencia(txtCandLocal, {
              refDoc,
              refBib,
              csl,
            });
            if (valCandLocal.valido && arquivoConfirmaObra(txtCandLocal, refDoc)) {
              refBib = await biblioteca.anexarPdf(refBib.id, arqLocal, txtCandLocal);
              if (txtCandLocal && !refBib.textoExtraido) {
                refBib = await biblioteca.atualizar(refBib.id, { textoExtraido: txtCandLocal });
              }
            }
          }
        } catch {
          /* ignora falha na anexação de PDF local */
        }
      }

      if (!refBib.pdf && pdfTempPath && fs.existsSync(pdfTempPath)) {
        try {
          const txtCandTemp =
            typeof textoPdfPre === 'string' && textoPdfPre.length > 0
              ? textoPdfPre
              : await extrairTextoPdfNoNode(pdfTempPath, { maxChars: 150000, modoRapido: true });
          const valCandTemp = validarConteudoPdfPertenceAReferencia(txtCandTemp, {
            refDoc,
            refBib,
            csl,
          });
          if (valCandTemp.valido) {
            refBib = await biblioteca.anexarPdf(refBib.id, pdfTempPath, txtCandTemp);
            if (txtCandTemp && !refBib.textoExtraido) {
              refBib = await biblioteca.atualizar(refBib.id, { textoExtraido: txtCandTemp });
            }
            if (!somenteLeitura && pastaDestino && fs.existsSync(pastaDestino) && refBib.pdf) {
              try {
                await copiarSemDuplicar(pdfTempPath, pastaDestino, refBib.pdf);
              } catch {
                /* ignora falha ao copiar PDF para destino */
              }
            }
          }
        } catch {
          /* ignora falha na cópia de PDF temp para destino */
        }
      }
      if (pdfTempPath && fs.existsSync(pdfTempPath)) {
        await fs.promises.rm(pdfTempPath, { force: true }).catch(() => {});
      }

      // Reuse pre-extracted PDF text from Stage 2A when available, avoiding redundant extraction
      if (refBib.pdf && !refBib.textoExtraido) {
        try {
          let textoExtraidoCiclo =
            typeof textoPdfPre === 'string' && textoPdfPre.length > 0 ? textoPdfPre : '';
          if (!textoExtraidoCiclo) {
            const camPdf =
              typeof biblioteca.caminhoPdf === 'function'
                ? biblioteca.caminhoPdf(refBib.id)
                : biblioteca.p('pdfs', refBib.pdf);
            if (camPdf && fs.existsSync(camPdf)) {
              textoExtraidoCiclo = await extrairTextoPdfNoNode(camPdf, {
                maxChars: 150000,
                modoRapido: true,
              });
            }
          }
          if (textoExtraidoCiclo) {
            refBib = await biblioteca.atualizar(refBib.id, { textoExtraido: textoExtraidoCiclo });
          }
        } catch {
          /* ignora falha na atualização de texto extraído */
        }
      }

      // Validação forense de integridade do PDF anexado (impede contaminação por arquivos trocados no acervo local)
      if (refBib.pdf && refBib.textoExtraido) {
        const valPdf = validarConteudoPdfPertenceAReferencia(refBib.textoExtraido, {
          refDoc,
          refBib,
          csl,
        });
        if (!valPdf.valido) {
          alertasPrecisao.push({
            tipo: 'pdf_contaminado_ignorado',
            numParagrafo: grupo?.ocorrencias?.[0]?.numParagrafo || 0,
            numLinha: grupo?.ocorrencias?.[0]?.numLinha || 0,
            secao: 'Acervo Local de PDFs',
            autorCitado: `${refDoc.primeiroSobrenome} (${refDoc.ano})`,
            fraseWord: refDoc.textoOriginal,
            mensagem: `⚠️ PDF local incompatível ignorado (${refDoc.primeiroSobrenome}, ${refDoc.ano}): o arquivo "${refBib.pdf}" não corresponde à obra citada (${valPdf.motivo}). O texto desse PDF foi desconsiderado para evitar falsos alertas de conteúdo.`,
          });
          idsPdfContaminado.add(refBib.id);
        }
      }

      const pdfContaminado = idsPdfContaminado.has(refBib.id);

      if (
        !somenteLeitura &&
        refBib.pdf &&
        !pdfContaminado &&
        pastaDestino &&
        fs.existsSync(pastaDestino)
      ) {
        try {
          const origemPdf = biblioteca.p('pdfs', refBib.pdf);
          if (fs.existsSync(origemPdf)) {
            await copiarSemDuplicar(origemPdf, pastaDestino, refBib.pdf);
          }
        } catch {
          /* ignora falha ao copiar PDF do acervo local */
        }
      }

      const tagsConjunto = new Set(refBib.tags || []);
      tagsConjunto.add('Auditado');
      // "Conforme" só para a obra confirmada nas bases, sem divergência; as demais pedem conferência
      const conforme =
        statusAutenticidade === 'autenticada' &&
        !divergenciaMetadados &&
        !refBib.retratado &&
        !refDoc.retratado &&
        !pdfContaminado;
      tagsConjunto.delete(conforme ? 'Conferir' : 'Conforme');
      tagsConjunto.add(conforme ? 'Conforme' : 'Conferir');
      if (grupo) tagsConjunto.add('CitadoNoWord');

      refBib = await biblioteca.atualizar(refBib.id, {
        status: grupo ? 'citada' : refBib.status || 'consultada',
        tags: Array.from(tagsConjunto),
        auditoria: { conforme, status: statusAutenticidade, em: new Date().toISOString() },
      });

      const grifosAtuais = await biblioteca.lerGrifos(refBib.id);
      grifosGroundTruth = grifosAtuais.filter(
        (g) =>
          g && g.trecho && !g.origemAutoAuditor && (g.citadoNoTexto === true || g.cor === 'azul')
      );
      refBib._grifosGroundTruth = grifosGroundTruth;

      const resumoRealLimpo = String(refBib.csl?.abstract || '')
        .replace(/^📊\s*\[INSIGHTS[\s\S]*?─+\s*\n*/m, '')
        .replace(/^Síntese PICO:[\s\S]*$/m, '')
        .replace(/^\[Documento normativo[\s\S]*$/m, '')
        .trim();

      const textoPdfSeguro = pdfContaminado
        ? ''
        : limparTextoFonteParaBusca(refBib.textoExtraido).slice(0, 120000);
      const textoBaseArtigo = `${resumoRealLimpo} ${textoPdfSeguro}`.trim();
      const sentencasArtigo = textoBaseArtigo
        .split(/(?<=[.!?])\s+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 25 && !s.startsWith('Síntese PICO:'));

      ocorrenciasEnriquecidas = (grupo ? grupo.ocorrencias : []).map((oc) => {
        const melhorSentenca = sentencasArtigo.length
          ? selecionarMelhorTrechoArtigo(oc.trechoDireto || oc.fraseContexto, sentencasArtigo)
          : '';
        return {
          ...oc,
          trechoArtigoResumo: melhorSentenca,
        };
      });

      if (grupo) {
        refBib = await biblioteca.atualizar(refBib.id, {
          status: 'citada',
          ocorrenciasWord: ocorrenciasEnriquecidas,
        });

        if (!somenteLeitura) {
          const novosGrifos = [...grifosAtuais];
          for (const oc of ocorrenciasEnriquecidas) {
            const locWord = `Parágrafo §${oc.numParagrafo} · Linha ${oc.numLinha}${oc.secao ? ` (${oc.secao})` : ''}`;
            const jaExiste = novosGrifos.some(
              (g) =>
                g.fraseWord === oc.fraseContexto ||
                g.trecho === (oc.trechoDireto || oc.fraseContexto)
            );
            if (!jaExiste) {
              novosGrifos.unshift({
                id: `${oc.numParagrafo}_${oc.numLinha}_${normalizarChave(oc.fraseContexto).slice(0, 12)}`,
                pagina: oc.paginaDeclarada || 1,
                cor: 'azul',
                trecho: oc.trechoDireto || oc.trechoArtigoResumo || oc.fraseContexto,
                fraseWord: oc.fraseContexto,
                paragrafoWord: oc.paragrafoCompleto,
                numParagrafo: oc.numParagrafo,
                numLinha: oc.numLinha,
                secaoWord: oc.secao,
                ondeCitei: locWord,
                nota: oc.trechoArtigoResumo ? `Trecho no artigo: "${oc.trechoArtigoResumo}"` : '',
                citadoNoTexto: true,
                origemAutoAuditor: true,
                criadoEm: new Date().toISOString(),
              });
            }
          }
          await biblioteca.salvarGrifos(refBib.id, novosGrifos);
        }
      }
      if (somenteLeitura && refBib._caminhoPdfTemp && fs.existsSync(refBib._caminhoPdfTemp)) {
        try {
          await fs.promises.rm(refBib._caminhoPdfTemp, { force: true });
        } catch {
          /* ignora falha ao remover PDF temporário */
        }
      }
    } else if (pdfTempPath && fs.existsSync(pdfTempPath)) {
      await fs.promises.rm(pdfTempPath, { force: true }).catch(() => {});
    }

    refsMapeadas.push({
      ...refDoc,
      citadaNoTexto: !!grupo,
      ocorrenciasNoTexto:
        !ehFonteInexistenteOuFalsa && typeof ocorrenciasEnriquecidas !== 'undefined' && grupo
          ? ocorrenciasEnriquecidas
          : grupo
            ? grupo.ocorrencias
            : [],
      grifosGroundTruth,
      refBibId: !ehFonteInexistenteOuFalsa ? refBib?.id || null : null,
      tituloOficial: !ehFonteInexistenteOuFalsa ? refBib?.csl?.title || refDoc.tituloBuscado : null,
      doiOficial: !ehFonteInexistenteOuFalsa
        ? refBib?.csl?.DOI || refDoc.doi || null
        : refDoc.doi || null,
      temPdf: !ehFonteInexistenteOuFalsa && !!refBib?.pdf && !idsPdfContaminado.has(refBib?.id),
      nomeArquivoPdf:
        !ehFonteInexistenteOuFalsa && !idsPdfContaminado.has(refBib?.id)
          ? refBib?.pdf || null
          : null,
      // Baixou, mas a conferência posterior recusou o arquivo
      buscaOriginal:
        buscaOriginal && !buscaOriginal.motivo && !refBib?.pdf
          ? { ...buscaOriginal, motivo: 'outra_obra' }
          : buscaOriginal,
      retratado: !ehFonteInexistenteOuFalsa && (!!refBib?.retratado || !!refDoc.retratado),
      divergenciaMetadados,
      statusAutenticidade,
      alertaAutenticidade,
      tipoFonteCinza: refDoc.tipoFonteCinza || null,
      categoriaErro: refDoc.categoriaErro || null,
    });
  }

  // ATALHO ULTRA-RÁPIDO: MÓDULO 2 (Autenticidade das Fontes & Anti-IA)
  if (modulo === 'autenticidade') {
    const citacoesSemRefFast = [];
    for (const g of gruposCitacao.values()) {
      if (!chavesRefEncontradas.has(g.chave)) {
        citacoesSemRefFast.push({
          autor: g.autor,
          ano: g.ano,
          chave: g.chave,
          ocorrencias: g.ocorrencias,
          mensagem: `Citação "${g.autor} (${g.ano})" encontrada no corpo do texto, mas NÃO consta na seção de Referências!`,
        });
      }
    }
    if (typeof onProgresso === 'function') {
      onProgresso({
        fase: 'concluido',
        atual: totalRefsFinais,
        total: totalRefsFinais,
        porcentagem: 100,
        mensagem: '✓ Módulo 2 Concluído — Autenticação de Fontes e Anti-IA',
        detalhe: `${refsMapeadas.length} referências verificadas contra bases científicas.`,
      });
    }
    return {
      totalCitacoesOcorrencias: citacoes.length,
      totalAutoresCitadosUnicos: gruposCitacao.size,
      totalReferenciasListaFinal: refsFinais.length,
      citacoesSemReferencia: citacoesSemRefFast,
      refsMapeadas,
      alertasAtribuicaoFalsa: [],
      alertasPlagio: [],
      alertasPrecisao,
      alertasEstatisticos: [],
      alertasRede: [],
      alertasMetodologiaClinica: [],
      alertasFrasesTorturadas: [],
      alertasEstilometricos: [],
      alertasPredatorios: [],
      alertasAbnt6023: [],
      alertasCorrupcaoGene: [],
      alertasFomento: [],
      alertasDesvioTematico: [],
      errosParsingConflito: [],
      resumoVerificacaoConteudo: {
        totalObrasCitadas: gruposCitacao.size,
        totalObrasVerificadas: refsMapeadas.length,
        totalObrasNaoVerificadas: 0,
        obras: [],
      },
      resumoObrasConformes: {
        totalConformes: refsMapeadas.filter(
          (r) =>
            !['ia_doi_trocado', 'ia_doi_inexistente', 'suspeita_ia_fantasma'].includes(
              r.statusAutenticidade
            )
        ).length,
        totalComPdf: refsMapeadas.filter((r) => r.temPdf).length,
        totalSemPdf: refsMapeadas.filter((r) => !r.temPdf).length,
        obras: [],
      },
      linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
      moduloExecutado: 'autenticidade',
    };
  }

  if (typeof onProgresso === 'function') {
    onProgresso({
      fase: 'etapa4',
      atual: 0,
      total: refsMapeadas.length,
      porcentagem: 52,
      mensagem:
        'Etapa 4/6: Indexando texto integral e grifos Ground Truth para aderência semântica…',
      detalhe: `Consolidando corpus de ${refsMapeadas.length} referências mapeadas…`,
    });
  }

  // ---------- 6. Verificação de Fidelidade de Conteúdo (Artigos Autenticados ou com Grifos Ground Truth) ----------
  const corpusArtigos = [...biblioteca.refs.values()].map((r) => {
    const aut = r.csl?.author?.[0]?.family || r.csl?.author?.[0]?.literal || 'Autor';
    const anoRef = String(r.csl?.issued?.['date-parts']?.[0]?.[0] || '');
    const chaveAut = normalizarChave(aut);
    const resumoLimpo = String(r.csl?.abstract || '')
      .replace(/^📊\s*\[INSIGHTS[\s\S]*?─+\s*\n*/m, '')
      .replace(/^Síntese PICO:[\s\S]*$/m, '')
      .replace(/^\[Documento normativo[\s\S]*$/m, '')
      .trim();
    const grifosUser = Array.isArray(r._grifosGroundTruth) ? r._grifosGroundTruth : [];
    const textoGrifos = grifosUser
      .map((g) => g.trecho)
      .join(' ')
      .trim();
    const textoPdfCorpus = idsPdfContaminado.has(r.id)
      ? ''
      : limparTextoFonteParaBusca(r.textoExtraido);
    const textoTotal =
      `${r.csl?.title || ''} ${resumoLimpo} ${textoGrifos} ${textoPdfCorpus.slice(0, 120000)}`.trim();
    const sentencasOriginais = `${resumoLimpo}. ${textoGrifos}. ${textoPdfCorpus.slice(0, 50000)}`
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 25 && !s.startsWith('Síntese PICO:'));
    return {
      id: r.id,
      autor: aut,
      chaveAutor: chaveAut,
      ano: anoRef,
      titulo: r.csl?.title || '',
      doi: r.csl?.DOI || '',
      resumoLimpo,
      grifosGroundTruth: grifosUser,
      textoTotal,
      sentencasOriginais,
    };
  });

  /**
   * Decompõe uma sentença complexa em Proposições Atômicas Verificáveis (Inspirado no RefChecker - Amazon Science).
   * Permite isolar exatamente qual alegação é sustentada pela literatura e qual premissa carece de evidência.
   */
  function decomporEmProposicoesAtomicas(frase) {
    const f = String(frase || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (f.length < 35) return [f];

    // Divide apenas por delimitadores estruturais e conjunções adversativas/independentes (evita fragmentar enumerações por "e" ou premissas ligadas por ", onde")
    const rawParts = f
      .split(
        /(?:;\s*|,\s*(?:enquanto|mas|por[eé]m|contudo|todavia|embora|com\s+a\s+finalidade\s+de)\s+)/i
      )
      .map((p) => p.trim())
      .filter((p) => p.length >= 28);

    return rawParts.length > 0 ? rawParts : [f];
  }

  let idxSemAtual = 0;
  const totalSemRefs = refsMapeadas.length;
  const alertasGuardiaoSimbolico = [];
  const alertasNliContradicao = [];
  const ocorrenciasPorSentenca = new Map();
  const registrarOcorrenciaGrupo = (rmRef, ocRef, { sustentada, motivo = null, scorePct = 0 }) => {
    const fraseNorm = String(ocRef?.fraseContexto || '')
      .replace(/\s+/g, ' ')
      .trim();
    if (!fraseNorm) return;
    const chaveSent = `${ocRef.numParagrafo}::${fraseNorm}`;
    if (!ocorrenciasPorSentenca.has(chaveSent)) {
      ocorrenciasPorSentenca.set(chaveSent, {
        ocRef,
        membrosPorChave: new Map(),
      });
    }
    const slot = ocorrenciasPorSentenca.get(chaveSent);
    slot.membrosPorChave.set(rmRef.chave || `${rmRef.primeiroSobrenome}:${rmRef.ano}`, {
      chave: rmRef.chave || `${rmRef.primeiroSobrenome}:${rmRef.ano}`,
      autorCitado: `${rmRef.primeiroSobrenome} (${rmRef.ano})`,
      sustentada: Boolean(sustentada),
      motivo,
      scorePct: Number(scorePct) || 0,
    });
  };
  for (const rm of refsMapeadas) {
    if (signal?.aborted) {
      const err = new Error('Auditoria cancelada pelo usuário.');
      err.aborted = true;
      throw err;
    }
    idxSemAtual++;
    if (typeof onProgresso === 'function' && totalSemRefs > 0) {
      const pctSem = Math.min(78, 54 + Math.round((idxSemAtual / totalSemRefs) * 24));
      onProgresso({
        fase: 'etapa5',
        atual: idxSemAtual,
        total: totalSemRefs,
        porcentagem: pctSem,
        mensagem: `Etapa 5/6: Triagem léxica BM25 + Inferência Neural ONNX INT8 [${idxSemAtual}/${totalSemRefs}]`,
        detalhe: `${rm.primeiroSobrenome || 'Fonte'} (${rm.ano || 's.d.'})`,
      });
    }
    await new Promise((resolve) => setImmediate(resolve));
    // REGRA DE OURO 1: Não faz teste de aderência de resumo em fonte já marcada como inexistente/alucinada (evita duplicação A -> B)
    if (
      ['ia_doi_inexistente', 'ia_doi_trocado', 'suspeita_ia_fantasma'].includes(
        rm.statusAutenticidade
      )
    ) {
      continue;
    }
    // REGRA DE OURO 2: Não aplica teste de similaridade de abstract a Leis, Portarias, Normas ISO/HL7/IHE, Protocolos e Livros sem abstract
    if (
      rm.natureza === 'norma_livro_institucional' ||
      rm.statusAutenticidade === 'institucional_tese' ||
      rm.statusAutenticidade === 'protocolo_controlado_aprovado'
    ) {
      continue;
    }

    const artCitado = corpusArtigos.find((a) => a.id === rm.refBibId);
    if (
      !artCitado ||
      (!artCitado.resumoLimpo &&
        artCitado.textoTotal.length < 150 &&
        !artCitado.grifosGroundTruth?.length)
    ) {
      continue;
    }

    const ocorrenciasRm = rm.ocorrenciasNoTexto || [];
    for (let idxOc = 0; idxOc < ocorrenciasRm.length; idxOc++) {
      if (signal?.aborted) {
        const err = new Error('Auditoria cancelada pelo usuário.');
        err.aborted = true;
        throw err;
      }
      const oc = ocorrenciasRm[idxOc];
      if (idxOc > 0 && typeof onProgresso === 'function' && totalSemRefs > 0) {
        const pctSem = Math.min(78, 54 + Math.round((idxSemAtual / totalSemRefs) * 24));
        onProgresso({
          fase: 'etapa5',
          atual: idxSemAtual,
          total: totalSemRefs,
          porcentagem: pctSem,
          mensagem: `Etapa 5/6: Triagem léxica BM25 + Inferência Neural ONNX INT8 [${idxSemAtual}/${totalSemRefs}]`,
          detalhe: `${rm.primeiroSobrenome || 'Fonte'} (${rm.ano || 's.d.'}) — ocorrência ${idxOc + 1}/${ocorrenciasRm.length}`,
        });
      }
      await new Promise((resolve) => setImmediate(resolve));

      const textoAlvoArtigo =
        `${rm.tituloOficial || rm.tituloBuscado || ''} ${artCitado.textoTotal}`.trim();
      const textoContextoWord =
        `${oc.trechoDireto || oc.fraseContextoSemantico || oc.fraseContexto} ${oc.paragrafoCompleto || ''}`.trim();

      // Prioridade máxima: Trecho Citado salvo manualmente pelo pesquisador no Leitor PDF ("grifos/" Ground Truth)
      const grifoMatch = verificarMatchComGrifoUsuario(
        oc,
        artCitado.grifosGroundTruth || rm.grifosGroundTruth || []
      );
      if (grifoMatch) {
        oc.confirmadoPorGrifoUsuario = true;
        oc.paginaConfirmadaPorGrifo = grifoMatch.pagina || oc.paginaDeclarada || null;
        oc.trechoArtigoResumo = oc.trechoArtigoResumo || grifoMatch.trecho;
        oc.compatibilidadeTexto = Math.max(oc.compatibilidadeTexto || 0, 95);
        oc.scoreCosseno = Math.max(oc.scoreCosseno || 0, 0.95);
        registrarOcorrenciaGrupo(rm, oc, { sustentada: true, scorePct: oc.compatibilidadeTexto });
        continue;
      }

      // Verificação semântica bilíngue PT↔EN + âncoras quantitativas
      const verBilingue = verificarCompatibilidadeBilingue(textoContextoWord, textoAlvoArtigo);
      // Verificação por Similaridade de Cosseno com Radicais e Conceitos Bilíngues
      const scoreCosseno = calcularSimilaridadeCossenoRadicais(textoContextoWord, textoAlvoArtigo);
      // Camada 4: Motor neural ONNX multilíngue (`custom-forensic-minilm`) acionado quando a triagem bilíngue/léxica não confirma alta aderência
      let scoreOnnx = null;
      const altaAderenciaBilingue = verBilingue.compativel && verBilingue.score >= 50;
      if (!altaAderenciaBilingue && (!verBilingue.compativel || scoreCosseno < 0.25)) {
        scoreOnnx = await calcularSimilaridadeSemanticaOnnx(
          textoContextoWord,
          textoAlvoArtigo,
          8000
        );
      }
      const scoreCossenoEfetivo =
        scoreOnnx !== null ? Math.max(scoreCosseno, scoreOnnx) : scoreCosseno;
      const scoreFinal = Math.max(verBilingue.score, Math.round(scoreCossenoEfetivo * 100));
      oc.compatibilidadeTexto = scoreFinal;
      oc.scoreCosseno = scoreCossenoEfetivo;

      // Em frase com várias citações, cada fonte responde só pelo próprio trecho
      const trechoDaCitacao = isolarTrechoDaCitacao(oc.fraseContexto, {
        aliases: rm.chavesAutorAlias || [rm.chaveAutor],
        anoBase: rm.anoBase,
        numeroRef: oc.numeroRef,
      });
      const citacaoIsolada = trechoDaCitacao !== String(oc.fraseContexto || '');
      const consultaFonte =
        oc.trechoDireto ||
        (citacaoIsolada ? trechoDaCitacao : oc.fraseContextoSemantico || oc.fraseContexto);

      // Decomposição Atômica de Proposições (RefChecker) apoiada também pelo modelo ONNX PT<->EN
      const props = decomporEmProposicoesAtomicas(trechoDaCitacao || oc.trechoDireto || '');
      const proposicoesAuditadas = [];
      if (props.length >= 2) {
        for (const prop of props) {
          const tokensConteudoProp = prop
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .toLowerCase()
            .replace(/[^a-z0-9\s]/g, ' ')
            .split(/\s+/)
            .filter(
              (w) => w.length >= 4 && !STOPWORDS_CIENTIFICAS_GERAIS.has(w) && !/^\d+$/.test(w)
            );
          if (tokensConteudoProp.length < 4) continue;
          const scoreProp = calcularSimilaridadeCossenoRadicais(prop, textoAlvoArtigo);
          const verProp = verificarCompatibilidadeBilingue(prop, textoAlvoArtigo);
          let scorePropOnnx = null;
          if (!verProp.compativel && scoreProp < 0.12) {
            scorePropOnnx = await calcularSimilaridadeSemanticaOnnx(prop, textoAlvoArtigo, 4000, {
              topN: 5,
              maxBlocosRefino: 1,
              pularRefinoSeBlocoAlto: true,
            });
          }
          const scorePropEfetivo =
            scorePropOnnx !== null ? Math.max(scoreProp, scorePropOnnx) : scoreProp;
          const sustentada =
            verProp.compativel ||
            scoreProp >= 0.12 ||
            (scorePropOnnx !== null && scorePropOnnx >= 0.42);
          proposicoesAuditadas.push({
            proposicao: prop,
            sustentada,
            score: Math.max(verProp.score, Math.round(scorePropEfetivo * 100)),
          });
        }
      } else if (props.length === 1) {
        proposicoesAuditadas.push({
          proposicao: props[0],
          sustentada:
            verBilingue.compativel ||
            scoreCossenoEfetivo >= 0.12 ||
            (scoreOnnx !== null && scoreOnnx >= 0.42),
          score: scoreFinal,
        });
      }
      oc.proposicoesAtomicas = proposicoesAuditadas;

      const propsNaoSustentadas = proposicoesAuditadas.filter((p) => !p.sustentada);
      if (
        proposicoesAuditadas.length >= 2 &&
        propsNaoSustentadas.length > 0 &&
        propsNaoSustentadas.length < proposicoesAuditadas.length &&
        scoreCossenoEfetivo >= 0.1
      ) {
        const detalheProps = propsNaoSustentadas
          .map((p) => `"${p.proposicao.slice(0, 70)}…"`)
          .join('; ');
        alertasPrecisao.push({
          tipo: 'afirmacao_parcialmente_sustentada',
          numParagrafo: oc.numParagrafo,
          numLinha: oc.numLinha,
          secao: oc.secao,
          autorCitado: `${rm.primeiroSobrenome} (${rm.ano})`,
          fraseWord: oc.fraseContexto,
          mensagem: `Afirmação parcialmente sustentada (${rm.primeiroSobrenome}, ${rm.ano}): no §${oc.numParagrafo}, parte da afirmação possui respaldo na fonte, mas esta proposição não foi confirmada no texto consultado: ${detalheProps}`,
        });
      }

      const aderenciaInsuficiente =
        !verBilingue.compativel && scoreCosseno < 0.1 && (scoreOnnx === null || scoreOnnx < 0.35);

      if (
        !verBilingue.compativel &&
        scoreCossenoEfetivo < 0.1 &&
        (scoreOnnx === null || scoreOnnx < 0.35)
      ) {
        const msg = `Possível desconexão temática (${Math.round(scoreCossenoEfetivo * 100)}% de aderência): no §${oc.numParagrafo} (Linha ${oc.numLinha}), a afirmação atribuída a ${rm.primeiroSobrenome} (${rm.ano}) apresenta baixa correspondência com o conteúdo recuperado desta fonte.`;
        oc.alertaFidelidade = msg;
        alertasAtribuicaoFalsa.push({
          numParagrafo: oc.numParagrafo,
          numLinha: oc.numLinha,
          secao: oc.secao,
          autorCitado: `${rm.primeiroSobrenome} (${rm.ano})`,
          fraseWord: oc.fraseContexto,
          mensagem: msg,
          scoreCosseno: Math.round(scoreCosseno * 100),
          outroArtigoSugerido: null,
        });
        registrarOcorrenciaGrupo(rm, oc, {
          sustentada: false,
          scorePct: scoreFinal,
          motivo: `baixa aderência temática (${Math.round(scoreCossenoEfetivo * 100)}%)`,
        });
      } else {
        let falhaSimbolicaAlta = null;
        const pareamentoAprovadoSimbNli =
          (scoreOnnx !== null && scoreOnnx >= 0.42) ||
          scoreCossenoEfetivo >= 0.25 ||
          (verBilingue.compativel && verBilingue.score >= 50);
        if (
          artCitado.textoTotal &&
          artCitado.textoTotal.length >= 120 &&
          pareamentoAprovadoSimbNli
        ) {
          // Guardiao Simbolico Forense (aditivo: avalia apenas pareamentos ja aprovados sem alterar escores base)
          const melhorBloco = localizarMelhorBlocoComPosicao(consultaFonte, textoAlvoArtigo);
          if (melhorBloco?.texto) {
            const fraseBrutaSimb = oc.fraseContexto || oc.trechoDireto || '';
            // Isola a cláusula da citação quando a frase contém múltiplas citações em cláusulas distintas
            let fraseClausulaSimb = fraseBrutaSimb;
            const clausulas = fraseBrutaSimb.split(
              /\s+(?:e\s+no\s+fato\s+de\s+que|e\s+da\s+redu[cç][aã]o|ao\s+passo\s+que|enquanto\s+que)\s+|(?<=\))\s+e\s+/i
            );
            if (citacaoIsolada) {
              fraseClausulaSimb = trechoDaCitacao;
            } else if (clausulas.length > 1) {
              const aliasesRm = rm.chavesAutorAlias || [rm.chaveAutor];
              const clausulaAlvo = clausulas.find((cl) => {
                const clNorm = normalizarChave(cl);
                return (
                  aliasesRm.some((al) => al && al.length >= 3 && clNorm.includes(al)) &&
                  (!rm.anoBase || cl.includes(rm.anoBase))
                );
              });
              if (clausulaAlvo) fraseClausulaSimb = clausulaAlvo;
            }
            const multiplasCitacoesNaFrase =
              (fraseBrutaSimb.match(/\b(?:19|20)\d\d[a-f]?\b/g) || []).length >= 2 ||
              /\[\s*\d+(?:\s*[,;–—-]\s*\d+)+\s*\]/.test(fraseBrutaSimb);

            const alertasSimb = auditarPareamentoSimbolico({
              fraseManuscrito: fraseClausulaSimb,
              blocoPdf: melhorBloco.texto,
              posicaoRelativaNoTexto:
                artCitado.textoTotal.length >= 1500 ? melhorBloco.posicaoRelativaNoTexto : 0.5,
              textoCompletoFonte: artCitado.textoTotal,
              ehTextoIntegral: artCitado.textoTotal.length >= 6000,
              multiplasCitacoesNaFrase,
            });
            if (alertasSimb.length > 0) {
              oc.alertasSimbolicos = alertasSimb;
              for (const asb of alertasSimb) {
                if (asb.severidade === 'alta' && !falhaSimbolicaAlta) {
                  falhaSimbolicaAlta = asb.mensagem;
                }
                const itemSimb = {
                  tipo: `guardiao_${asb.codigo.toLowerCase()}`,
                  codigo: asb.codigo,
                  severidade: asb.severidade,
                  numParagrafo: oc.numParagrafo,
                  numLinha: oc.numLinha,
                  secao: oc.secao,
                  autorCitado: `${rm.primeiroSobrenome} (${rm.ano})`,
                  fraseWord: oc.fraseContexto,
                  trechoArtigoResumo: melhorBloco.texto.slice(0, 260),
                  mensagem: `🛡️ Guardião Simbólico (${rm.primeiroSobrenome}, ${rm.ano} · §${oc.numParagrafo}): ${asb.mensagem}`,
                };
                alertasGuardiaoSimbolico.push(itemSimb);
                alertasPrecisao.push(itemSimb);
              }
            }
          }
          // Fase 3: Cross-Encoder NLI em cascata (2o estagio aditivo quando Bi-Encoder >= 0.42, lexico >= 0.25 ou alta aderencia bilingue)
          if (pareamentoAprovadoSimbNli) {
            const top3Nli = await selecionarTop3BlocosParaNli(consultaFonte, textoAlvoArtigo);
            const resNli = await avaliarSustentacaoNliTop3(
              trechoDaCitacao || oc.trechoDireto || '',
              top3Nli
            );
            if (resNli?.disponivel && resNli.melhorBloco) {
              oc.avaliacaoNli = resNli;
              if (resNli.melhorBloco.probabilidades.contradiction >= 0.72) {
                const pctContra = Math.round(resNli.melhorBloco.probabilidades.contradiction * 100);
                const itemNli = {
                  tipo: 'contradicao_logica_nli',
                  codigo: 'CONTRADICAO_LOGICA_NLI',
                  severidade: 'alta',
                  numParagrafo: oc.numParagrafo,
                  numLinha: oc.numLinha,
                  secao: oc.secao,
                  autorCitado: `${rm.primeiroSobrenome} (${rm.ano})`,
                  fraseWord: oc.fraseContexto,
                  trechoArtigoResumo: (
                    resNli.melhorBloco.trechoNli || resNli.melhorBloco.texto
                  ).slice(0, 260),
                  probabilidadesNli: resNli.melhorBloco.probabilidades,
                  mensagem: `🧠 Contradição Lógica NLI (${rm.primeiroSobrenome}, ${rm.ano} · §${oc.numParagrafo}): o Cross-Encoder NLI detectou contradição lógica (${pctContra}%) entre a afirmação do manuscrito e o trecho mais aderente da fonte.`,
                };
                if (!falhaSimbolicaAlta) falhaSimbolicaAlta = itemNli.mensagem;
                alertasNliContradicao.push(itemNli);
                alertasPrecisao.push(itemNli);
              }
            }
          }
        }
        const sustentadaNoGrupo = !falhaSimbolicaAlta && !aderenciaInsuficiente;
        const motivoGrupo =
          falhaSimbolicaAlta ||
          (aderenciaInsuficiente ? `baixa aderência temática (${scoreFinal}%)` : null);
        registrarOcorrenciaGrupo(rm, oc, {
          sustentada: sustentadaNoGrupo,
          scorePct: scoreFinal,
          motivo: motivoGrupo,
        });
      }
    }
  }

  // ---------- 6b. Auditoria Individualizada de Citações Múltiplas (Fase 2 - Aditivo) ----------
  const alertasCitacoesMultiplas = [];
  for (const grupo of ocorrenciasPorSentenca.values()) {
    const membros = [...grupo.membrosPorChave.values()];
    if (membros.length < 2) continue;
    const sustentados = membros.filter((m) => m.sustentada);
    const intrusos = membros.filter((m) => !m.sustentada);
    if (sustentados.length >= 1 && intrusos.length >= 1) {
      const refOc = grupo.ocRef;
      const listaSustentam = sustentados.map((s) => `${s.autorCitado} (${s.scorePct}%)`).join(', ');
      const listaIntrusos = intrusos.map((i) => i.autorCitado).join(', ');
      const motivos = intrusos.map((i) => i.motivo || 'sem respaldo confirmado').join('; ');
      const alertaGrupo = {
        tipo: 'citacao_multipla_intruso',
        numParagrafo: refOc.numParagrafo,
        numLinha: refOc.numLinha,
        secao: refOc.secao,
        autorCitado: listaIntrusos,
        fraseWord: refOc.fraseContexto,
        obrasSustentam: sustentados.map((s) => `${s.autorCitado} (${s.scorePct}%)`),
        obrasIntrusas: intrusos.map((i) => i.autorCitado),
        mensagem: `Citação múltipla com obra intrusa (§${refOc.numParagrafo}): enquanto ${listaSustentam} sustenta(m) a afirmação, ${listaIntrusos} diverge ou carece de lastro (${motivos}).`,
      };
      alertasCitacoesMultiplas.push(alertaGrupo);
      alertasPrecisao.push(alertaGrupo);
    }
  }

  // ---------- 7. Detector de Plágio / Cópia Literal com Google Diff Match Patch ----------
  if (typeof onProgresso === 'function') {
    onProgresso({
      fase: 'etapa6',
      atual: 1,
      total: 3,
      porcentagem: 82,
      mensagem: 'Etapa 6/6: Verificando cópia literal, estatística e consistência normativa…',
      detalhe: 'Analisando sobreposição textual com Winnowing + Diff Match Patch…',
    });
  }
  await new Promise((resolve) => setImmediate(resolve));
  const alertasPlagio = await analisarPlagioComDiffMatchPatch(
    paragrafosCorpo,
    semOProprioManuscrito(corpusArtigos, texto)
  );

  // ---------- 7b. Auditoria Matemática Forense de Resultados Estatísticos (Statcheck) ----------
  const auditoriaEstatistica = auditarEstatisticaDoManuscrito(paragrafosCorpo);
  const alertasEstatisticos = auditoriaEstatistica.alertasEstatisticos || [];
  if (alertasEstatisticos.length > 0) {
    for (const ae of alertasEstatisticos) {
      alertasPrecisao.push({
        tipo: ae.tipo,
        numParagrafo: ae.numParagrafo,
        numLinha: ae.numLinha,
        secao: ae.secao,
        autorCitado: 'Análise Estatística',
        fraseWord: ae.textoBruto,
        mensagem: ae.mensagem,
      });
    }
  }

  // ---------- 8. Citações no texto que NÃO apareceram na lista final de Referências ----------
  const citacoesSemReferenciaBrutas = [];
  for (const g of gruposCitacao.values()) {
    if (!chavesRefEncontradas.has(g.chave)) {
      let naBib = null;
      for (const r of biblioteca.refs.values()) {
        const aBib = normalizarChave(
          r.csl?.author?.[0]?.family || r.csl?.author?.[0]?.literal || ''
        );
        const anoBib = String(r.csl?.issued?.['date-parts']?.[0]?.[0] || '');
        if (aBib && anoBib && g.chavesAutorAlias.includes(aBib) && anoBib === g.anoBase) {
          naBib = r;
          break;
        }
      }
      citacoesSemReferenciaBrutas.push({
        ...g,
        refBibId: naBib?.id || null,
        tituloNaBib: naBib?.csl?.title || null,
      });
    }
  }

  // Regra R5: Ponto D e Ponto E devem ser mutuamente exclusivos por construção.
  // Se uma obra for classificada simultaneamente em D (citada no texto sem referência)
  // e em E (listada nas referências e nunca citada no texto), suprime ambos os alertas
  // e emite, em seu lugar, um único erro de parsing identificando a entrada.
  const errosParsingConflito = [];
  const citacoesSemReferencia = [];

  for (const cSemRef of citacoesSemReferenciaBrutas) {
    const refConflitante = refsMapeadas.find(
      (r) =>
        !r.citadaNoTexto &&
        // Sobrenome comum em outro ano é outra obra: sem o ano, a citação sem referência sumiria
        r.anoBase === cSemRef.anoBase &&
        (r.chavesAutorAlias.some((al) => cSemRef.chavesAutorAlias.includes(al)) ||
          r.chaveAutor.includes(cSemRef.chaveAutor) ||
          cSemRef.chaveAutor.includes(r.chaveAutor))
    );

    if (refConflitante) {
      // Conflito detectado: suprime de D e marca em E como neutralizada
      refConflitante.citadaNoTexto = true;
      refConflitante.conflitoParsingNeutralizado = true;
      errosParsingConflito.push({
        tipo: 'conflito_pareamento_de',
        chave: cSemRef.chave,
        autorCitado: `${cSemRef.autor} (${cSemRef.ano})`,
        referenciaLista: refConflitante.textoOriginal,
        mensagem: `⚠️ Erro de Parsing / Conflito D-E neutralizado (Regra R5): A obra "${cSemRef.autor} (${cSemRef.ano})" constava no texto e na lista de referências, mas divergiu no formato da chave. Os alertas contraditórios de Ponto D e Ponto E foram suprimidos por construção.`,
      });
    } else {
      citacoesSemReferencia.push(cSemRef);
    }
  }

  // Segunda conferência: o que tem indício em contrário vira "verificar", não erro
  for (const c of citacoesSemReferencia) {
    c.referenciaProvavel = localizarReferenciaProvavel(c, refsMapeadas);
  }
  const citacoesReconhecidas = [...gruposCitacao.values()].flatMap((g) => g.ocorrencias || []);
  const totalCitadas = refsMapeadas.filter((r) => r.citadaNoTexto).length;
  const leituraInsuficiente = refsMapeadas.length >= 5 && totalCitadas < refsMapeadas.length * 0.4;
  for (const r of refsMapeadas) {
    if (r.citadaNoTexto) continue;
    r.mencaoProvavel =
      localizarMencaoProvavel(r, paragrafosCorpo, citacoesReconhecidas) ||
      (leituraInsuficiente ? localizarMencaoProvavel(r, paragrafosCorpo, [], false) : null);
  }

  // Regra R6: Falha de pareamento nunca pode isentar a obra da verificação de conteúdo.
  // Toda obra deve passar pelo teste de conteúdo, e o relatório deve trazer o status de cada uma em seção própria.
  const statusVerificacaoObras = [];
  let totalVerificadas = 0;
  let totalNaoVerificadas = 0;

  for (const g of gruposCitacao.values()) {
    const refMapeada = refsMapeadas.find(
      (r) => r.chave === g.chave || r.chavesAutorAlias?.includes(g.chaveAutor)
    );
    let statusObra = 'nao_verificada';
    let motivo = 'Sem fonte aberta ou DOI disponível';

    if (refMapeada?.retratado || refMapeada?.statusAutenticidade === 'artigo_retratado') {
      statusObra = 'artigo_retratado';
      motivo =
        '🚨 Artigo formalmente retratado na literatura científica (Retraction Watch / PubMed / Crossref)';
      totalNaoVerificadas++;
    } else if (refMapeada?.infoRepositorio) {
      const artRepo = corpusArtigos.find((a) => a.id === refMapeada.refBibId);
      if (artRepo?.textoTotal?.length >= 200) {
        statusObra = 'conteudo_confirmado';
        motivo = `${refMapeada.infoRepositorio.repositorio} — texto da obra disponível e comparado`;
        totalVerificadas++;
      } else {
        statusObra = 'nao_verificavel';
        motivo = `${refMapeada.infoRepositorio.repositorio} — endereço identificado, sem o texto da obra para conferir`;
        totalNaoVerificadas++;
      }
    } else if (
      refMapeada?.statusAutenticidade === 'fonte_cinza' ||
      refMapeada?.categoriaErro === 'fonte_cinza'
    ) {
      statusObra = 'fonte_cinza_verificacao_manual';
      motivo = 'Fonte cinza — verificação manual recomendada';
      totalNaoVerificadas++;
    } else if (refMapeada?.natureza === 'norma_livro_institucional') {
      const artNorma = corpusArtigos.find((a) => a.id === refMapeada.refBibId);
      if (artNorma?.textoTotal?.length >= 100) {
        statusObra = 'conteudo_confirmado';
        motivo = 'Texto integral do documento normativo/institucional auditado';
        totalVerificadas++;
      } else {
        statusObra = 'nao_verificavel';
        motivo =
          'Ato/norma autêntica, mas texto integral pendente de anexo para conferência de conteúdo';
        totalNaoVerificadas++;
      }
    } else if (refMapeada?.statusAutenticidade?.startsWith('autenticada')) {
      const art = corpusArtigos.find((a) => a.id === refMapeada.refBibId);
      const temPdfIntegral = (art?.textoTotal?.length || 0) >= 200 && refMapeada.temPdf;
      const temResumo = Boolean(art?.resumoLimpo);

      if (temPdfIntegral) {
        statusObra = 'conteudo_confirmado';
        motivo = 'Texto integral do PDF e resumo oficial auditados';
        totalVerificadas++;
      } else if (temResumo) {
        statusObra = 'conteudo_confirmado';
        motivo = 'Resumo oficial autenticado auditado (PDF sob paywall/restrito)';
        totalVerificadas++;
      } else {
        statusObra = 'nao_verificavel';
        motivo =
          'Fonte existe nas bases oficiais, mas sem resumo ou PDF disponível para verificação';
        totalNaoVerificadas++;
      }
    } else {
      statusObra = 'inexistente_alucinada';
      motivo = 'Obra não localizada nas bases (suspeita de alucinação)';
      totalNaoVerificadas++;
    }

    statusVerificacaoObras.push({
      chave: g.chave,
      autor: g.autor,
      ano: g.ano,
      status: statusObra,
      motivo,
      ocorrencias: g.ocorrencias.length,
    });
  }

  // Se detectou texto pós-referências (ex.: "NOTA PARA A ORIENTAÇÃO"), verifica se é elemento pós-textual legítimo da NBR 14724 (Apêndices/Anexos)
  if (linhasPosReferencias.length > 0) {
    const primeiroTexto = String(linhasPosReferencias[0].texto || '').trim();
    const ehElementoPosTextualLegitimoNbr14724 =
      /^(?:\d+(?:\.\d+)*\.?\s*)?(?:ap[eê]ndices?|anexos?|gloss[aá]rio)\b/i.test(primeiroTexto) ||
      /^(?:anexo|ap[eê]ndice)\s+[a-z0-9]/i.test(primeiroTexto);

    if (!ehElementoPosTextualLegitimoNbr14724 && !ehFimDeArtigoDeRevista(primeiroTexto)) {
      alertasPrecisao.push({
        tipo: 'secao_pos_referencias',
        numParagrafo: linhasPosReferencias[0].numLinha,
        numLinha: linhasPosReferencias[0].numLinha,
        secao: primeiroTexto.slice(0, 60),
        autorCitado: 'Estrutura do Manuscrito',
        fraseWord: primeiroTexto,
        mensagem: `📌 Aviso de Submissão Formal: Foram detectados ${linhasPosReferencias.length} parágrafo(s) após o término da seção de REFERÊNCIAS (iniciando em "${primeiroTexto.slice(0, 55)}"). O auditor isolou essa seção automaticamente para não confundi-la com entradas bibliográficas — lembre-se de desanexá-la antes da submissão final caso se trate de notas internas de orientação.`,
      });
    }
  }

  // Compila resumo explícito de Obras em Conformidade Adicionadas ao Rol de Trabalho
  const obrasConformes = refsMapeadas.filter(
    (r) =>
      !['ia_doi_trocado', 'ia_doi_inexistente', 'suspeita_ia_fantasma'].includes(
        r.statusAutenticidade
      )
  );
  const resumoObrasConformes = {
    totalConformes: obrasConformes.length,
    totalComPdf: obrasConformes.filter((o) => o.temPdf).length,
    totalSemPdf: obrasConformes.filter((o) => !o.temPdf).length,
    obras: obrasConformes.map((o) => ({
      refBibId: o.refBibId,
      autor: o.primeiroSobrenome,
      ano: o.ano,
      titulo: o.tituloOficial || o.tituloBuscado,
      citadaNoTexto: o.citadaNoTexto,
      ocorrencias: o.ocorrenciasNoTexto?.length || 0,
      temPdf: o.temPdf,
      nomeArquivoPdf: o.nomeArquivoPdf,
      doi: o.doiOficial,
      statusAutenticidade: o.statusAutenticidade,
      alertaAutenticidade: o.alertaAutenticidade,
    })),
  };

  // Executa Open-Detector para verificar marcadores estilísticos de redação artificial por LLM
  const alertasEstiloIa = analisarEstiloRedacaoIaOpenDetector(paragrafosCorpo);
  alertasPrecisao.push(...alertasEstiloIa);

  // ---------- 8b. Análise Forense de Redes de Citação e Concentração de Autoria (COPE / PyAlex) ----------
  const auditoriaRede = auditarRedeCitacoesDoManuscrito({
    refsMapeadas,
    gruposCitacao,
    paragrafosCorpo,
  });
  const alertasRede = auditoriaRede.alertasRede || [];
  if (alertasRede.length > 0) {
    for (const ar of alertasRede) {
      alertasPrecisao.push({
        tipo: ar.tipo,
        numParagrafo: 0,
        numLinha: 0,
        secao: 'Rede de Citações',
        autorCitado: ar.autor || ar.periodico || 'Rede de Citações',
        fraseWord: 'Análise de Concentração e Diversidade de Fontes (COPE)',
        mensagem: ar.mensagem,
      });
    }
  }

  // ---------- 8c. Auditoria Forense Metodológica e Clínica (PICO / STROBE / CONSORT / RobotReviewer) ----------
  const auditoriaMetodologica = auditarMetodologiaClinicaDoManuscrito(paragrafosCorpo, texto);
  const alertasMetodologiaClinica = auditoriaMetodologica.alertasMetodologicos || [];
  if (alertasMetodologiaClinica.length > 0) {
    for (const am of alertasMetodologiaClinica) {
      alertasPrecisao.push({
        tipo: am.tipo,
        numParagrafo: 0,
        numLinha: 0,
        secao: 'Metodologia e Diretrizes',
        autorCitado: 'Auditoria Metodológica',
        fraseWord: `Desenho: ${auditoriaMetodologica.desenhoEstudo.descricao} (${auditoriaMetodologica.desenhoEstudo.checklist})`,
        mensagem: am.mensagem,
      });
    }
  }

  // ---------- 8d. Detecção Forense de Frases Torturadas (Problematic Paper Screener / Cabanac) ----------
  const auditoriaTorturadas = auditarFrasesTorturadasDoManuscrito(paragrafosCorpo);
  const alertasFrasesTorturadas = auditoriaTorturadas.alertasFrasesTorturadas || [];
  if (alertasFrasesTorturadas.length > 0) {
    for (const at of alertasFrasesTorturadas) {
      alertasPrecisao.push({
        tipo: at.tipo,
        numParagrafo: at.numParagrafo,
        numLinha: at.numLinha,
        secao: at.secao,
        autorCitado: 'Auditoria de Parafraseamento',
        fraseWord: at.fraseWord,
        mensagem: at.mensagem,
      });
    }
  }

  // ---------- 8e. Análise Estilométrica Determinística (TTR / Burstiness / Guiraud) ----------
  const auditoriaEstilometria = auditarEstilometriaDoManuscrito(paragrafosCorpo);
  const alertasEstilometricos = auditoriaEstilometria.alertasEstilometricos || [];
  if (alertasEstilometricos.length > 0) {
    for (const ae of alertasEstilometricos) {
      alertasPrecisao.push({
        tipo: ae.tipo,
        numParagrafo: ae.numParagrafo,
        numLinha: ae.numLinha,
        secao: ae.secao,
        autorCitado: 'Auditoria Estilométrica',
        fraseWord: ae.fraseWord,
        mensagem: ae.mensagem,
      });
    }
  }

  // ---------- 8f. Detecção de Periódicos Predatórios e Clonados (Beall / Retraction Watch / DOAJ) ----------
  const auditoriaPredatoria = auditarReferenciasPredatorias(refsMapeadas);
  const alertasPredatorios = auditoriaPredatoria.alertasPredatorios || [];
  if (alertasPredatorios.length > 0) {
    for (const ap of alertasPredatorios) {
      alertasPrecisao.push({
        tipo: ap.tipoAlerta || 'periodico_predatorio_suspeito',
        numParagrafo: 0,
        numLinha: 0,
        secao: 'Lista de Referências',
        autorCitado: ap.chaveAutorAno,
        fraseWord: ap.textoReferencia,
        mensagem: ap.mensagem,
      });

      // Atualiza o status da referência na lista para não ser rotulada como conforme
      const refAlvo = refsMapeadas.find(
        (r) =>
          (r.refBibId && r.refBibId === ap.refBibId) ||
          (r.textoOriginal && r.textoOriginal === ap.textoReferencia)
      );
      if (refAlvo) {
        if (
          !refAlvo.statusAutenticidade ||
          refAlvo.statusAutenticidade === 'ok' ||
          refAlvo.statusAutenticidade === 'autenticado'
        ) {
          refAlvo.statusAutenticidade = 'periodico_predatorio_suspeito';
          refAlvo.alertaAutenticidade = ap.mensagem;
        }
      }
    }
  }

  // ---------- 8g. Auditoria de Completude Normativa ABNT NBR 6023:2018 (Livros, Artigos, Web) ----------
  const estiloBibliograficoDetectado = detectarEstiloBibliograficoLista(refsMapeadas);
  const auditoriaAbnt6023 =
    estiloBibliograficoDetectado === 'vancouver_nature'
      ? {
          totalReferenciasAvaliadas: refsMapeadas.length,
          totalAlertasAbnt6023: 0,
          alertasAbnt6023: [],
          isentoPorEstilo: 'vancouver_nature',
        }
      : auditarCompletudeAbnt6023(refsMapeadas);
  const alertasAbnt6023 = auditoriaAbnt6023.alertasAbnt6023 || [];
  if (alertasAbnt6023.length > 0) {
    for (const aa of alertasAbnt6023) {
      alertasPrecisao.push({
        tipo: aa.tipo,
        numParagrafo: 0,
        numLinha: 0,
        secao: 'Lista de Referências',
        autorCitado: aa.chaveRef,
        fraseWord: aa.textoReferencia,
        mensagem: aa.mensagem,
      });
    }
  }

  // ---------- 8h. Detecção de Corrupção Genômica / Símbolos por Planilhas (Ziemann et al. / HGNC) ----------
  const auditoriaCorrupcaoGene = auditarCorrupcaoBiomedicaDoManuscrito(paragrafosCorpo);
  const alertasCorrupcaoGene = auditoriaCorrupcaoGene.alertasCorrupcao || [];
  if (alertasCorrupcaoGene.length > 0) {
    for (const ac of alertasCorrupcaoGene) {
      alertasPrecisao.push({
        tipo: ac.tipo,
        numParagrafo: ac.numParagrafo,
        numLinha: ac.numLinha,
        secao: ac.secao,
        autorCitado: 'Nomenclatura Biomédica',
        fraseWord: ac.fraseWord,
        mensagem: ac.mensagem,
      });
    }
  }

  // ---------- 8i. Auditoria de Fomento, Bolsas e Processos ROR/CAPES (Portaria 206/2018 / CNPq) ----------
  const auditoriaFomento = auditarFomentoEAfiliacoes(paragrafosCorpo);
  const alertasFomento = auditoriaFomento.alertasFomento || [];
  if (alertasFomento.length > 0) {
    for (const af of alertasFomento) {
      alertasPrecisao.push({
        tipo: af.tipo,
        numParagrafo: 0,
        numLinha: 0,
        secao: 'Agradecimentos e Fomento',
        autorCitado: af.agencia || 'Órgãos de Fomento',
        fraseWord: 'Declaração de Apoio Financeiro / Processo',
        mensagem: af.mensagem,
      });
    }
  }

  // ---------- 8j. Suporte de Evidência e Desvio Temático TF-IDF (Claim-Support) ----------
  const auditoriaClaimSupport = auditarClaimSupportDoManuscrito(refsMapeadas);
  const alertasDesvioTematico = auditoriaClaimSupport.alertasDesvioTematico || [];
  if (alertasDesvioTematico.length > 0) {
    for (const ad of alertasDesvioTematico) {
      alertasPrecisao.push({
        tipo: ad.tipo,
        numParagrafo: ad.numParagrafo,
        numLinha: ad.numLinha,
        secao: ad.secao,
        autorCitado: ad.autorCitado,
        fraseWord: ad.fraseWord,
        mensagem: ad.mensagem,
      });
    }
  }

  if (typeof onProgresso === 'function') {
    onProgresso({
      fase: 'etapa6',
      atual: 2,
      total: 3,
      porcentagem: 92,
      mensagem: 'Etapa 6/6: Consolidando ilustrações, consistência intra-documento e laudo…',
      detalhe: 'Auditando quadros, tabelas, siglas e raio-X bibliométrico…',
    });
  }
  await new Promise((resolve) => setImmediate(resolve));

  // ---------- 8k. Auditoria de Figuras, Quadros e Tabelas (ABNT NBR 14724 & IBGE) ----------
  const auditoriaFigurasTabelas = auditarFigurasETabelasDoManuscrito(paragrafosCorpo);
  const alertasFigurasTabelas = auditoriaFigurasTabelas.alertasFigurasTabelas || [];
  if (alertasFigurasTabelas.length > 0) {
    for (const aft of alertasFigurasTabelas) {
      alertasPrecisao.push({
        tipo: aft.tipo,
        numParagrafo: aft.numParagrafo,
        numLinha: aft.numLinha,
        secao: aft.secao,
        autorCitado: `${aft.elementoTipo.toUpperCase()} ${aft.numero}`,
        fraseWord: aft.fraseWord,
        mensagem: aft.mensagem,
      });
    }
  }

  // ---------- 8l. Reconciliador Intra-Documento & Raio-X Bibliométrico (Fase 2 - Aditivo) ----------
  const reconciliacaoIntra = reconciliarIntraDocumento({
    bufferDocx: caminhoDocx,
    xmlDocument,
    textoCompleto: texto,
    paragrafosCorpo,
    textoPosReferencias: linhasPosReferencias.map((l) => l.texto).join('\n'),
  });
  const alertasIntraDocumento = reconciliacaoIntra.alertas || [];
  for (const aid of alertasIntraDocumento) {
    alertasPrecisao.push({
      tipo: aid.tipo,
      codigo: aid.codigo,
      severidade: aid.severidade,
      numParagrafo: aid.numParagrafo,
      numLinha: aid.numLinha,
      secao: aid.secao,
      autorCitado: aid.tabelaNumero ? `Tabela ${aid.tabelaNumero}` : aid.sigla || 'Intra-Texto',
      fraseWord: aid.fraseWord,
      mensagem: aid.mensagem,
    });
  }
  const resumoIntraDocumento = {
    tabelasDetectadas: reconciliacaoIntra.tabelasDetectadas,
    totalAlertasTabelas: reconciliacaoIntra.alertasTabelas.length,
    totalAlertasResumo: reconciliacaoIntra.alertasResumo.length,
    totalAlertasSiglas: reconciliacaoIntra.alertasSiglas.length,
  };
  const raioXBibliometrico = gerarRaioXBibliometrico({
    refsMapeadas,
    biblioteca,
    autoresManuscrito,
    anoReferencia,
  });

  // ---------- 8m. Memória de Decisão Editorial (Fase 4 - Supressão por SHA-256) ----------
  const memoriaDecisoes =
    decisoesEditoriais || (pastaProjeto ? carregarDecisoesEditoriais(pastaProjeto) : null);
  const alertasSuprimidosDecisaoEditorial = [];
  const filtrarListaEditorial = (lista) => {
    if (!memoriaDecisoes || !Array.isArray(lista) || lista.length === 0) return lista;
    const { ativos, suprimidos } = filtrarAlertasComMemoria(lista, memoriaDecisoes);
    for (const s of suprimidos) {
      alertasSuprimidosDecisaoEditorial.push({
        hash: s.decisao.hash,
        codigoAlerta: s.decisao.codigoAlerta,
        referenciaId: s.decisao.referenciaId,
        justificativa: s.decisao.justificativa,
        atualizadoEm: s.decisao.atualizadoEm,
      });
    }
    return ativos;
  };

  const alertasAtribuicaoFalsaFinal = rotularDecisoesAlertas(
    filtrarListaEditorial(alertasAtribuicaoFalsa),
    'ml'
  );
  const alertasPlagioFinal = rotularDecisoesAlertas(filtrarListaEditorial(alertasPlagio), 'ml');
  const alertasPrecisaoFinal = rotularDecisoesAlertas(filtrarListaEditorial(alertasPrecisao));
  const alertasIntraDocumentoFinal = rotularDecisoesAlertas(
    filtrarListaEditorial(alertasIntraDocumento),
    'regra'
  );
  const alertasCitacoesMultiplasFinal = rotularDecisoesAlertas(
    filtrarListaEditorial(alertasCitacoesMultiplas),
    'hibrido'
  );
  const alertasGuardiaoSimbolicoFinal = rotularDecisoesAlertas(
    filtrarListaEditorial(alertasGuardiaoSimbolico),
    'hibrido'
  );
  const alertasNliContradicaoFinal = rotularDecisoesAlertas(
    mlProbabilistico(filtrarListaEditorial(alertasNliContradicao), limiarML('logica')).filter(
      (a) => !a.suprime
    ),
    'ml'
  );
  const errosParsingConflitoFinal = rotularDecisoesAlertas(errosParsingConflito, 'hibrido').map(
    (e) => ({
      ...e,
      statusRevisao: 'revisao_humana',
    })
  );

  // Deduplica contagem de alertas suprimidos por hash único (evita contar 2x quando alerta aparece em lista específica + alertasPrecisao)
  const suprimidosUnicosMap = new Map();
  for (const s of alertasSuprimidosDecisaoEditorial) {
    if (!suprimidosUnicosMap.has(s.hash)) suprimidosUnicosMap.set(s.hash, s);
  }
  const suprimidosUnicos = [...suprimidosUnicosMap.values()];

  return {
    totalCitacoesOcorrencias: citacoes.length,
    totalAutoresCitadosUnicos: gruposCitacao.size,
    totalReferenciasListaFinal: refsFinais.length,
    estiloBibliograficoDetectado,
    citacoesSemReferencia,
    refsMapeadas,
    alertasAtribuicaoFalsa: alertasAtribuicaoFalsaFinal,
    alertasPlagio: alertasPlagioFinal,
    alertasPrecisao: alertasPrecisaoFinal,
    alertasEstiloIa,
    alertasEstatisticos,
    alertasRede,
    alertasMetodologiaClinica,
    alertasFrasesTorturadas,
    alertasEstilometricos,
    alertasPredatorios,
    alertasAbnt6023,
    alertasCorrupcaoGene,
    alertasFomento,
    alertasDesvioTematico,
    alertasFigurasTabelas,
    alertasGuardiaoSimbolico: alertasGuardiaoSimbolicoFinal,
    alertasNliContradicao: alertasNliContradicaoFinal,
    alertasCitacoesMultiplas: alertasCitacoesMultiplasFinal,
    alertasIntraDocumento: alertasIntraDocumentoFinal,
    alertasSuprimidosDecisaoEditorial: suprimidosUnicos,
    totalAlertasSuprimidosEditorial: suprimidosUnicos.length,
    resumoIntraDocumento,
    raioXBibliometrico,
    resumoEstatistico: auditoriaEstatistica,
    resumoRede: auditoriaRede,
    resumoMetodologiaClinica: auditoriaMetodologica,
    resumoFrasesTorturadas: auditoriaTorturadas,
    resumoEstilometria: auditoriaEstilometria,
    resumoPredatorios: auditoriaPredatoria,
    resumoAbnt6023: auditoriaAbnt6023,
    resumoCorrupcaoGene: auditoriaCorrupcaoGene,
    resumoFomento: auditoriaFomento,
    resumoClaimSupport: auditoriaClaimSupport,
    resumoFigurasTabelas: auditoriaFigurasTabelas,
    errosParsingConflito: errosParsingConflitoFinal,
    resumoVerificacaoConteudo: {
      totalObrasCitadas: gruposCitacao.size,
      totalObrasVerificadas: totalVerificadas,
      totalObrasNaoVerificadas: totalNaoVerificadas,
      obras: statusVerificacaoObras,
    },
    resumoObrasConformes,
    linhasPosReferenciasIgnoradas: linhasPosReferencias.length,
  };
}

module.exports = {
  extrairTextoDocx,
  semOProprioManuscrito,
  dividirCorpoEReferencias,
  extrairCitacoesDoCorpo,
  analisarLinhasReferencias,
  extrairAutorETituloDeReferencia,
  ehLinhaReferenciaValida,
  ehInicioNovaReferencia,
  extrairAnoPublicacaoReferencia,
  classificarNaturezaReferencia,
  verificarHandleRepositorio,
  lerAutoresEDataIniciais,
  localizarMencaoProvavel,
  localizarReferenciaProvavel,
  compararCamposDoiOficial,
  analisarPlagioComDiffMatchPatch,
  calcularSimilaridadeCossenoRadicais,
  verificarCompatibilidadeBilingue,
  sanitizarCamposGerenciadorBibliografia,
  analisarEstiloRedacaoIaOpenDetector,
  auditarEstatisticaDoManuscrito,
  auditarRedeCitacoesDoManuscrito,
  auditarMetodologiaClinicaDoManuscrito,
  auditarFrasesTorturadasDoManuscrito,
  auditarEstilometriaDoManuscrito,
  auditarReferenciasPredatorias,
  auditarCompletudeAbnt6023,
  auditarCorrupcaoBiomedicaDoManuscrito,
  auditarFomentoEAfiliacoes,
  auditarClaimSupportDoManuscrito,
  auditarPareamentoSimbolico,
  reconciliarIntraDocumento,
  gerarRaioXBibliometrico,
  regrasHard,
  mlProbabilistico,
  resolucaoConflito,
  auditarManuscrito,
};
