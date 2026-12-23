'use strict';

/**
 * Dedicated worker thread for ONNX Bi-Encoder and Cross-Encoder NLI inference.
 * Keeps Electron's main-process event loop and UI completely responsive during audits.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { parentPort, workerData } = require('worker_threads');

const CUSTOM_MODEL_ID = 'custom-forensic-minilm';
const BASE_MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
const CUSTOM_NLI_MODEL_ID = 'custom-forensic-nli-int8';

const resourcesPath = workerData?.resourcesPath || process.resourcesPath || null;

let extratorEmbeddingsPromise = null;
let falhaCarregamentoOnnx = false;
let modeloAtivoId = BASE_MODEL_ID;

let classificadorNliPromise = null;
let falhaCarregamentoNli = false;
let modeloNliAtivoId = null;

function resolverPastaCacheModelos() {
  return (
    process.env.BIBLIOGRAPHY_MODELS_DIR || path.join(os.homedir(), '.bibliografia_models_cache')
  );
}

function resolverRaizesBuscaModeloLocal() {
  const raizes = [resolverPastaCacheModelos()];
  if (resourcesPath) {
    raizes.push(path.join(resourcesPath, 'models'));
  }
  raizes.push(path.join(__dirname, '..', '..', 'calibration_gate'));
  return raizes;
}

function detectarModeloLocalCustomizado(cacheRoot = resolverPastaCacheModelos()) {
  if (!cacheRoot) return null;
  const dirCustom = path.join(cacheRoot, CUSTOM_MODEL_ID);
  const quantizado = path.join(dirCustom, 'onnx', 'model_quantized.onnx');
  const fp32 = path.join(dirCustom, 'onnx', 'model.onnx');
  if (fs.existsSync(quantizado))
    return { rootDir: cacheRoot, modelId: CUSTOM_MODEL_ID, dtype: 'q8' };
  if (fs.existsSync(fp32)) return { rootDir: cacheRoot, modelId: CUSTOM_MODEL_ID, dtype: 'fp32' };
  return null;
}

function localizarModeloCustomizadoNosCaminhos() {
  for (const raiz of resolverRaizesBuscaModeloLocal()) {
    const achado = detectarModeloLocalCustomizado(raiz);
    if (achado) return achado;
  }
  return null;
}

async function obterExtratorOnnx() {
  if (falhaCarregamentoOnnx) return null;
  if (extratorEmbeddingsPromise) return extratorEmbeddingsPromise;

  extratorEmbeddingsPromise = (async () => {
    try {
      const transformers = await import('@huggingface/transformers');
      const cacheRoot = resolverPastaCacheModelos();
      const customLocal = localizarModeloCustomizadoNosCaminhos();

      if (transformers.env) {
        transformers.env.cacheDir = cacheRoot;
        transformers.env.localModelPath = customLocal ? customLocal.rootDir : cacheRoot;
        transformers.env.allowLocalModels = true;
      }

      if (customLocal) {
        modeloAtivoId = customLocal.modelId;
        return await transformers.pipeline('feature-extraction', customLocal.modelId, {
          dtype: customLocal.dtype,
          local_files_only: true,
        });
      }

      modeloAtivoId = BASE_MODEL_ID;
      return await transformers.pipeline('feature-extraction', BASE_MODEL_ID, {
        dtype: 'q8',
      });
    } catch {
      falhaCarregamentoOnnx = true;
      return null;
    }
  })();

  return extratorEmbeddingsPromise;
}

function detectarModeloNliLocal(cacheRoot = resolverPastaCacheModelos()) {
  if (!cacheRoot) return null;
  const dirNli = path.join(cacheRoot, CUSTOM_NLI_MODEL_ID);
  const quantizado = path.join(dirNli, 'onnx', 'model_quantized.onnx');
  const fp32 = path.join(dirNli, 'onnx', 'model.onnx');
  if (fs.existsSync(quantizado))
    return { rootDir: cacheRoot, modelId: CUSTOM_NLI_MODEL_ID, dtype: 'q8' };
  if (fs.existsSync(fp32))
    return { rootDir: cacheRoot, modelId: CUSTOM_NLI_MODEL_ID, dtype: 'fp32' };
  return null;
}

function localizarModeloNliNosCaminhos() {
  if (process.env.BIBLIOGRAPHY_DISABLE_NLI === '1') return null;
  const raizes = [
    ...(process.env.BIBLIOGRAPHY_NLI_DIR ? [path.dirname(process.env.BIBLIOGRAPHY_NLI_DIR)] : []),
    ...resolverRaizesBuscaModeloLocal(),
  ];
  for (const raiz of raizes) {
    const achado = detectarModeloNliLocal(raiz);
    if (achado) return achado;
  }
  return null;
}

async function obterClassificadorNli() {
  const nliLocal = localizarModeloNliNosCaminhos();
  if (!nliLocal) return null;
  if (falhaCarregamentoNli) return null;
  if (classificadorNliPromise) return classificadorNliPromise;

  classificadorNliPromise = (async () => {
    try {
      const transformers = await import('@huggingface/transformers');
      const cacheRoot = resolverPastaCacheModelos();
      if (transformers.env) {
        transformers.env.cacheDir = cacheRoot;
        transformers.env.localModelPath = nliLocal.rootDir;
        transformers.env.allowLocalModels = true;
      }
      const pipe = await transformers.pipeline('text-classification', nliLocal.modelId, {
        dtype: nliLocal.dtype,
        quantized: nliLocal.dtype === 'q8',
        local_files_only: true,
      });
      modeloNliAtivoId = nliLocal.modelId;
      return pipe;
    } catch {
      falhaCarregamentoNli = true;
      return null;
    }
  })();

  return classificadorNliPromise;
}

async function tratarMensagem(msg) {
  const { id, tipo, payload } = msg || {};
  try {
    if (tipo === 'prewarmOnnx') {
      const pipe = await obterExtratorOnnx();
      return parentPort.postMessage({
        id,
        ok: true,
        dados: { ativo: Boolean(pipe), modeloAtivoId },
      });
    }
    if (tipo === 'prewarmNli') {
      const pipe = await obterClassificadorNli();
      return parentPort.postMessage({
        id,
        ok: true,
        dados: { ativo: Boolean(pipe), modeloNliAtivoId },
      });
    }
    if (tipo === 'embed') {
      const pipe = await obterExtratorOnnx();
      if (!pipe)
        return parentPort.postMessage({ id, ok: true, dados: { vetor: null, modeloAtivoId } });
      const out = await pipe(String(payload?.texto || ''), { pooling: 'mean', normalize: true });
      const vetor = Array.from(out.data || []);
      return parentPort.postMessage({ id, ok: true, dados: { vetor, modeloAtivoId } });
    }
    if (tipo === 'embedBatch') {
      const pipe = await obterExtratorOnnx();
      const textos = Array.isArray(payload?.textos) ? payload.textos : [];
      if (!pipe || !textos.length) {
        return parentPort.postMessage({
          id,
          ok: true,
          dados: { vetores: textos.map(() => null), modeloAtivoId },
        });
      }
      const vetores = [];
      for (const t of textos) {
        const out = await pipe(String(t || ''), { pooling: 'mean', normalize: true });
        vetores.push(Array.from(out.data || []));
      }
      return parentPort.postMessage({ id, ok: true, dados: { vetores, modeloAtivoId } });
    }
    if (tipo === 'nli') {
      const pipe = await obterClassificadorNli();
      if (!pipe)
        return parentPort.postMessage({ id, ok: true, dados: { out: null, modeloNliAtivoId } });
      const out = await pipe(String(payload?.parEntrada || ''), { top_k: null });
      return parentPort.postMessage({ id, ok: true, dados: { out, modeloNliAtivoId } });
    }
    if (tipo === 'nliBatch') {
      const pipe = await obterClassificadorNli();
      const pares = Array.isArray(payload?.paresEntrada) ? payload.paresEntrada : [];
      if (!pipe || !pares.length) {
        return parentPort.postMessage({
          id,
          ok: true,
          dados: { outs: pares.map(() => null), modeloNliAtivoId },
        });
      }
      const outs = [];
      for (const par of pares) {
        const out = await pipe(String(par || ''), { top_k: null });
        outs.push(out);
      }
      return parentPort.postMessage({ id, ok: true, dados: { outs, modeloNliAtivoId } });
    }
    parentPort.postMessage({ id, ok: false, erro: `Tipo desconhecido: ${tipo}` });
  } catch (err) {
    parentPort.postMessage({ id, ok: false, erro: err?.message || String(err) });
  }
}

// Serialize inference tasks sequentially inside this worker thread so ONNX pipelines remain thread-safe
let fila = Promise.resolve();
parentPort.on('message', (msg) => {
  fila = fila.then(() => tratarMensagem(msg)).catch(() => {});
});
