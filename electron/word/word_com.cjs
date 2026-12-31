/**
 * Conversa com o Microsoft Word aberto neste computador (COM, via PowerShell).
 * Os dados vão por arquivo temporário: uma variável de ambiente não comporta uma lista grande.
 * Toda função devolve `{ documento, … }` ou `{ erro }`; `mensagemWord` traduz o erro.
 */
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const COMUM = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$d = ConvertFrom-Json ([IO.File]::ReadAllText($env:BIB_DADOS))

function Responder($r) {
  [Console]::Out.Write((ConvertTo-Json $r -Compress -Depth 4))
  exit
}

# Com uma janela do Office à espera de resposta, o Word devolve tudo vazio em vez de recusar
function Exigir-Livre {
  if (-not $doc.Name) { Responder @{ erro = 'ocupado' } }
}

function Abrir-Ativo {
  try { $script:word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') }
  catch { Responder @{ erro = 'sem_word' } }
  if ($word.Documents.Count -eq 0) { Responder @{ erro = 'sem_documento' } }
  $script:doc = $word.ActiveDocument
  Exigir-Livre
}

function Ler-Campos {
  $i = 0
  foreach ($f in $doc.Fields) {
    $i++
    # Sem olhar o tipo: logo após criar o campo, o Word ainda informa o anterior
    if ($f.Code.Text -match 'BIBLIOGRAFIA_ITEM') {
      @{ idx = $i; codigo = $f.Code.Text.Trim(); texto = [string]$f.Result.Text }
    }
  }
}

# Fields.Add do tipo ADDIN cria um campo sem lugar para o texto, que fica solto ao lado e se repete
# a cada atualização. O campo QUOTE tem esse lugar; depois basta trocar o código.
function Nova-Citacao($rng, $codigo, $texto) {
  $f = $rng.Fields.Add($rng, 35, '"x"', $false)
  $f.Code.Text = " ADDIN $codigo "
  $f.Result.Text = $texto
  $f
}

# Campo criado por versão antiga: apaga o texto solto ao lado, com as repetições, e refaz o campo
function Refazer-Citacao($f, $texto) {
  $codigo = ($f.Code.Text -replace '^\\s*ADDIN\\s+', '' -replace '\\\\\\*\\s*MERGEFORMAT\\s*$', '').Trim()
  $inicio = $f.Code.Start - 1
  $depois = $f.Code.End + 1
  $seguinte = $doc.Range($depois, [Math]::Min($depois + 4000, $doc.Content.End)).Text
  $solto = [regex]::Match($seguinte, '^(?:\\((?=[^()]*(?:\\d{4}|s\\.\\s?d\\.))[^()]*\\)|\\[[\\d,;\\s\\u2013-]+\\])+').Value
  if ($solto) {
    $r = $doc.Range($depois, $depois + $solto.Length)
    if ($r.Text -ceq $solto) { [void]$r.Delete() }
  }
  $f.Delete()
  [void](Nova-Citacao $doc.Range($inicio, $inicio) $codigo $texto)
}

# Sem título, só atualiza a lista que já existe. Trocar o texto apaga o marcador: recria sempre.
function Gravar-Lista($marcador, $titulo, $texto) {
  if ($doc.Bookmarks.Exists($marcador)) { $r = $doc.Bookmarks.Item($marcador).Range }
  elseif (-not $titulo) { return }
  else {
    $r = $doc.Content
    $r.InsertParagraphAfter()
    $r.InsertAfter($titulo)
    $r.InsertParagraphAfter()
    $r.Collapse(0)
  }
  $r.Text = $texto
  [void]$doc.Bookmarks.Add($marcador, $r)
}
`;

const CITAR = `
Abrir-Ativo
$rng = $word.Selection.Range
if ($d.comoCampo) { $fim = (Nova-Citacao $rng $d.codigo $d.texto).Result.End + 1 }
else {
  $rng.Text = $d.texto
  $fim = $rng.End
}
$word.Selection.SetRange($fim, $fim)
try { $word.Activate() } catch {} # só traz a janela para a frente
$campos = @(if ($d.comoCampo) { Ler-Campos })
Responder @{ documento = $doc.Name; caminho = $doc.FullName; campos = $campos }
`;

const LER_CAMPOS = `
Abrir-Ativo
$campos = @(Ler-Campos)
Responder @{ documento = $doc.Name; caminho = $doc.FullName; campos = $campos }
`;

const ATUALIZAR = `
Abrir-Ativo
if ($doc.FullName -ne $d.caminho) { Responder @{ erro = 'outro_documento' } }
# O autor pode ter mexido no texto desde a leitura: confere todos os campos antes de escrever
foreach ($a in $d.atualizacoes) {
  if ($a.idx -gt $doc.Fields.Count -or $doc.Fields.Item([int]$a.idx).Code.Text.Trim() -cne $a.codigo) {
    Responder @{ erro = 'outro_documento' }
  }
}
$word.UndoRecord.StartCustomRecord('Atualizar citações')
$word.ScreenUpdating = $false
try {
  foreach ($a in $d.atualizacoes) {
    $f = $doc.Fields.Item([int]$a.idx)
    if (-not $f.Result.Text) { Refazer-Citacao $f $a.texto }
    else { $f.Result.Text = $a.texto }
  }
  if ($d.lista) { Gravar-Lista $d.marcador $d.titulo $d.lista }
} finally {
  $word.ScreenUpdating = $true
  $word.UndoRecord.EndCustomRecord()
}
Responder @{ documento = $doc.Name }
`;

const INSERIR_LISTA = `
Abrir-Ativo
Gravar-Lista $d.marcador $d.titulo $d.lista
Responder @{ documento = $doc.Name }
`;

const LOCALIZAR = `
try { $word = [Runtime.InteropServices.Marshal]::GetActiveObject('Word.Application') }
catch { $word = New-Object -ComObject Word.Application }
$word.Visible = $true
$doc = $word.Documents | Where-Object { $_.FullName -ieq $d.arquivo } | Select-Object -First 1
if (-not $doc) { $doc = $word.Documents.Open($d.arquivo) }
Exigir-Livre
$doc.Activate()
$word.Activate()
$achou = $false
if ($d.trecho.Length -gt 5) {
  $r = $doc.Content
  $r.Find.ClearFormatting()
  $achou = $r.Find.Execute($d.trecho, $false, $false, $false, $false, $false, $true, 1)
  if ($achou) {
    $r.Select()
    $word.ActiveWindow.ScrollIntoView($r, $true)
  }
}
Responder @{ documento = $doc.Name; achou = [bool]$achou }
`;

const MENSAGENS = {
  sem_word: 'Abra o Microsoft Word com o seu documento e tente de novo.',
  sem_documento: 'Nenhum documento aberto no Microsoft Word.',
  outro_documento: 'O documento mudou durante a atualização. Nada foi alterado; tente de novo.',
  ocupado: 'O Word está com uma caixa de diálogo aberta. Feche-a e tente de novo.',
  sem_resposta: 'O Word não respondeu. Feche caixas de diálogo abertas nele e tente de novo.',
};

const mensagemWord = (erro) => MENSAGENS[erro] || `O Word recusou a operação: ${erro}`;

/** O Word separa parágrafos com CR. */
const emParagrafos = (texto) => String(texto || '').replace(/\n/g, '\r\r');

// Um comando por vez: os campos são achados pela posição no documento
let fila = Promise.resolve();
function noWord(script, dados) {
  const vez = fila.then(() => executar(script, dados));
  fila = vez.catch(() => {});
  return vez;
}

async function executar(script, dados = {}, timeout = 60000) {
  if (process.platform !== 'win32') return { erro: 'sem_word' };
  const arquivo = path.join(os.tmpdir(), `bibliografia-word-${crypto.randomUUID()}.json`);
  await fs.promises.writeFile(arquivo, JSON.stringify(dados));
  const completo = `${COMUM}
try {
${script}
} catch {
  # O Word recusa comandos (RPC_E_CALL_REJECTED e RETRYLATER) enquanto há uma caixa de diálogo aberta
  if (@(-2147418111, -2147417846) -contains $_.Exception.GetBaseException().HResult) { Responder @{ erro = 'ocupado' } }
  Responder @{ erro = $_.Exception.GetBaseException().Message }
}`;
  try {
    return await new Promise((resolve) => {
      execFile(
        'powershell',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', completo],
        { timeout, maxBuffer: 16 * 1024 * 1024, env: { ...process.env, BIB_DADOS: arquivo } },
        (_e, saida) => {
          try {
            resolve(JSON.parse(saida));
          } catch {
            resolve({ erro: 'sem_resposta' });
          }
        }
      );
    });
  } finally {
    await fs.promises.unlink(arquivo).catch(() => {});
  }
}

module.exports = {
  mensagemWord,
  /** Escreve a citação no cursor, como campo atualizável ou texto comum. Devolve também os campos. */
  inserirCitacao: ({ texto, codigo, comoCampo = true }) =>
    noWord(CITAR, { texto, codigo, comoCampo }),
  /** Campos de citação do documento ativo, na ordem do texto: `campos: [{ idx, codigo, texto }]`. */
  lerCampos: () => noWord(LER_CAMPOS),
  /** Troca o texto dos campos e a lista de referências; `titulo` cria a lista se ela não existir. */
  atualizar: ({ caminho, atualizacoes, marcador, titulo = '', lista = '' }) =>
    noWord(ATUALIZAR, { caminho, atualizacoes, marcador, titulo, lista: emParagrafos(lista) }),
  inserirLista: ({ marcador, titulo, lista }) =>
    noWord(INSERIR_LISTA, { marcador, titulo, lista: emParagrafos(lista) }),
  /** Abre o arquivo no Word e seleciona o trecho: `achou` diz se ele existe no documento. */
  localizar: ({ arquivo, trecho = '' }) =>
    noWord(LOCALIZAR, { arquivo, trecho: trecho.replace(/\^/g, '^^') }),
};
