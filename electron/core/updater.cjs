// Módulo de atualização via GitHub Releases
// Permite verificar, baixar e instalar novas versões do app diretamente do GitHub

const { app, dialog, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');
const { pipeline } = require('stream');

const REPO_OWNER = 'marcosandredaluz';
const REPO_NAME = 'Bibliography';
const GITHUB_API_URL = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;

// Versão atual do app (deve corresponder ao package.json)
const VERSAO_ATUAL = '1.2.1';

// Cabeçalhos padrão para requisições GitHub
const GITHUB_HEADERS = {
  'User-Agent': 'Bibliografia-Updater',
  Accept: 'application/vnd.github.v3+json',
};

/**
 * Faz uma requisição HTTPS com suporte a redirecionamentos
 */
function httpGet(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: GITHUB_HEADERS, ...options }, (res) => {
      // Seguir redirecionamentos
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        httpGet(res.headers.location, options).then(resolve).catch(reject);
        return;
      }

      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
        return;
      }

      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (e) {
          resolve(data);
        }
      });
    });

    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Timeout na requisição'));
    });
  });
}

/**
 * Baixa um arquivo com progresso. Só resolve depois de gravado em disco.
 */
function downloadFile(url, destPath, onProgress, saltos = 5) {
  return new Promise((resolve, reject) => {
    const falhar = (err) => fs.unlink(destPath, () => reject(err));
    const req = https.get(url, { headers: GITHUB_HEADERS }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && saltos > 0) {
        res.resume();
        downloadFile(res.headers.location, destPath, onProgress, saltos - 1).then(resolve, reject);
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`HTTP ${res.statusCode}: ${res.statusMessage}`));
        return;
      }
      const totalBytes = parseInt(res.headers['content-length'] || '0', 10);
      let receivedBytes = 0;
      res.on('data', (chunk) => {
        receivedBytes += chunk.length;
        if (totalBytes > 0)
          onProgress?.('baixando', Math.round((receivedBytes / totalBytes) * 100));
      });
      pipeline(res, fs.createWriteStream(destPath), (err) =>
        err ? falhar(err) : resolve({ path: destPath, size: receivedBytes })
      );
    });
    req.on('error', falhar);
    req.setTimeout(300000, () => req.destroy(new Error('Timeout no download')));
  });
}

/** Confere o arquivo com o SHA-256 que o GitHub publica para cada anexo da release. */
async function conferirSha256(caminho, digest) {
  const esperado = String(digest || '').match(/^sha256:([a-f0-9]{64})$/i)?.[1];
  if (!esperado) return false;
  const hash = crypto.createHash('sha256');
  for await (const parte of fs.createReadStream(caminho)) hash.update(parte);
  return hash.digest('hex') === esperado.toLowerCase();
}

/**
 * Executa o instalador NSIS silenciosamente
 */
function runInstallerSilent(installerPath) {
  return new Promise((resolve, reject) => {
    const { spawn } = require('child_process');

    // Argumentos NSIS para instalação silenciosa
    // Sem /D=: o NSIS mantém a pasta em que o app já está instalado
    const args = ['/S'];

    const child = spawn(installerPath, args, {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
    });

    child.unref(); // Permite que o processo pai saia enquanto o instalador roda

    child.on('error', (err) => {
      reject(new Error(`Falha ao executar instalador: ${err.message}`));
    });

    // Damos um tempo para o instalador iniciar antes de considerar sucesso
    setTimeout(() => {
      resolve({
        sucesso: true,
        mensagem: 'Instalador iniciado. O app será fechado para concluir a atualização.',
      });
    }, 1000);
  });
}

/**
 * Compara versões semânticas (major.minor.patch)
 * Retorna: -1 se a < b, 0 se iguais, 1 se a > b
 */
function compararVersoes(a, b) {
  const pa = a.split('.').map(Number);
  const pb = b.split('.').map(Number);

  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const na = pa[i] || 0;
    const nb = pb[i] || 0;
    if (na < nb) return -1;
    if (na > nb) return 1;
  }
  return 0;
}

/**
 * Verifica se há atualização disponível no GitHub Releases
 * Retorna objeto com: { temAtualizacao, versaoAtual, versaoNova, urlAsset, notas, dataPublicacao }
 */
async function verificarAtualizacao() {
  try {
    const release = await httpGet(GITHUB_API_URL);

    if (!release || !release.tag_name) {
      throw new Error('Release inválida retornada pela API do GitHub');
    }

    // Extrai versão da tag (ex: "v1.2.1" -> "1.2.1")
    const versaoNova = release.tag_name.replace(/^v/, '');

    // Compara versões
    const cmp = compararVersoes(versaoNova, VERSAO_ATUAL);

    if (cmp <= 0) {
      return {
        temAtualizacao: false,
        versaoAtual: VERSAO_ATUAL,
        versaoNova: null,
        mensagem: 'Você já está na versão mais recente.',
      };
    }

    // Procura asset .exe (instalador NSIS)
    let assetExe = null;
    if (release.assets && Array.isArray(release.assets)) {
      assetExe = release.assets.find(
        (a) => a.name && a.name.endsWith('.exe') && a.name.includes('Setup')
      );
    }

    if (!assetExe) {
      return {
        temAtualizacao: true,
        versaoAtual: VERSAO_ATUAL,
        versaoNova,
        urlAsset: null,
        notas: release.body || 'Notas de versão não disponíveis.',
        dataPublicacao: release.published_at,
        erro: 'Nenhum instalador .exe encontrado nos assets da release.',
      };
    }

    return {
      temAtualizacao: true,
      versaoAtual: VERSAO_ATUAL,
      versaoNova,
      urlAsset: assetExe.browser_download_url,
      digestAsset: assetExe.digest || null,
      nomeAsset: assetExe.name,
      tamanhoAsset: assetExe.size,
      notas: release.body || 'Notas de versão não disponíveis.',
      dataPublicacao: release.published_at,
    };
  } catch (err) {
    // Trata erros de rede, API indisponível, etc.
    if (
      err.code === 'ENOTFOUND' ||
      err.code === 'ECONNREFUSED' ||
      err.message.includes('Timeout')
    ) {
      throw new Error('Sem conexão com a internet ou GitHub indisponível.');
    }
    throw err;
  }
}

/**
 * Baixa e instala a atualização
 * callback: function(status, progresso) - status: 'baixando' | 'instalando', progresso: 0-100
 */
async function baixarInstalarAtualizacao(onProgress) {
  // Primeiro verifica se há atualização
  const info = await verificarAtualizacao();

  if (!info.temAtualizacao) {
    return { sucesso: false, mensagem: info.mensagem || 'Nenhuma atualização disponível.' };
  }

  if (!info.urlAsset) {
    return {
      sucesso: false,
      mensagem: info.erro || 'Instalador não encontrado na release. Baixe manualmente do GitHub.',
    };
  }

  // Pasta temporária para download
  const tempDir = app.getPath('temp');
  const installerName = info.nomeAsset || `Bibliografia-Setup-${info.versaoNova}.exe`;
  const installerPath = path.join(tempDir, installerName);

  try {
    // Baixa o instalador
    onProgress?.('baixando', 0);
    await downloadFile(info.urlAsset, installerPath, onProgress);
    onProgress?.('baixando', 100);

    // Verifica se o arquivo foi baixado corretamente
    const stats = fs.statSync(installerPath);
    if (stats.size === 0) {
      throw new Error('Arquivo baixado está vazio.');
    }
    if (!(await conferirSha256(installerPath, info.digestAsset))) {
      throw new Error(
        'Não foi possível confirmar a integridade do instalador (SHA-256). Baixe manualmente pelo GitHub.'
      );
    }
    const escolha = await dialog.showMessageBox({
      type: 'question',
      buttons: ['Instalar e fechar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      message: `Instalar a versão ${info.versaoNova}?`,
      detail: 'O instalador foi conferido e o Bibliografia será fechado.',
    });
    if (escolha.response !== 0) {
      fs.unlinkSync(installerPath);
      return { sucesso: false, mensagem: 'Instalação cancelada.' };
    }

    // Executa o instalador silenciosamente
    onProgress?.('instalando', 0);
    const resultado = await runInstallerSilent(installerPath);

    // Fecha o app atual para permitir a instalação
    setTimeout(() => {
      app.quit();
    }, 500);

    return resultado;
  } catch (err) {
    // Limpa arquivo temporário em caso de erro
    try {
      fs.unlinkSync(installerPath);
    } catch {
      /* ignora falha ao remover instalador temporário */
    }
    throw err;
  }
}

module.exports = {
  verificarAtualizacao,
  baixarInstalarAtualizacao,
  VERSAO_ATUAL,
  compararVersoes,
  conferirSha256,
  // Aliases compatíveis com main.cjs
  verificarBaixarEInstalar: baixarInstalarAtualizacao,
};
