'use strict';

const { lerCorpoLimitado } = require('../core/acesso_arquivos.cjs');

const fs = require('fs');
const path = require('path');

// Cache negativo: ausência definitiva vale dias; falha temporária, minutos
const TTL_NAO_ENCONTRADO_MS = 7 * 24 * 60 * 60 * 1000;
const TTL_TEMPORARIO_MS = 10 * 60 * 1000;
const TTL_SEM_REDE_MS = 2 * 60 * 1000;

function ehStatusTemporario(status) {
  return status === 0 || status === 408 || status === 429 || (status >= 500 && status <= 599);
}

/**
 * Cliente HTTP com fila por domínio, backoff exponencial para 429/5xx,
 * leitura de Retry-After e cache local persistente por DOI.
 */
class OaHttpClient {
  constructor({
    email = '',
    appName = 'Bibliografia',
    appVersion = '1.2.1',
    cacheDir = null,
    minIntervalMs = 250,
    maxRetries = 3,
    timeoutMs = 20000,
    fetchImpl = null,
  } = {}) {
    this.email = String(email || '').trim();
    this.appName = appName;
    this.appVersion = appVersion;
    this.cacheDir = cacheDir;
    this.minIntervalMs = minIntervalMs;
    this.maxRetries = maxRetries;
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl || globalThis.fetch;

    // Fila e último timestamp por domínio
    this._domainQueues = new Map();
    this._lastRequestAt = new Map();
    this._suspensoAte = new Map();

    // Cache em memória (complementado por disco se cacheDir for informado)
    this._memoryCache = new Map();
    if (this.cacheDir && !fs.existsSync(this.cacheDir)) {
      fs.mkdirSync(this.cacheDir, { recursive: true });
    }
  }

  getUserAgent() {
    const mailPart = this.email ? `; mailto:${this.email}` : '';
    return `${this.appName}/${this.appVersion} (https://github.com/marcosandredaluz/Bibliography${mailPart})`;
  }

  _cacheFilePath(cacheKey) {
    if (!this.cacheDir) return null;
    const safe = String(cacheKey)
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 180);
    return path.join(this.cacheDir, `${safe}.json`);
  }

  getCached(cacheKey) {
    const vigente = (d) => (d && d.expiraEm && d.expiraEm <= Date.now() ? null : d);
    if (this._memoryCache.has(cacheKey)) return vigente(this._memoryCache.get(cacheKey));
    const file = this._cacheFilePath(cacheKey);
    if (file && fs.existsSync(file)) {
      try {
        const data = JSON.parse(fs.readFileSync(file, 'utf8'));
        this._memoryCache.set(cacheKey, data);
        return vigente(data);
      } catch {
        return null;
      }
    }
    return null;
  }

  _falha(cacheKey, status, error) {
    const result = { ok: false, status, data: null, error };
    let ttl = 0;
    if (status === 404 || status === 410) ttl = TTL_NAO_ENCONTRADO_MS;
    else if (status === 0) ttl = TTL_SEM_REDE_MS;
    else if (ehStatusTemporario(status)) ttl = TTL_TEMPORARIO_MS;
    if (cacheKey && ttl) this.setCached(cacheKey, { ...result, expiraEm: Date.now() + ttl });
    return result;
  }

  setCached(cacheKey, value) {
    this._memoryCache.set(cacheKey, value);
    const file = this._cacheFilePath(cacheKey);
    if (file) {
      try {
        fs.writeFileSync(file, JSON.stringify(value, null, 2), 'utf8');
      } catch {
        // Ignora erro de escrita de cache
      }
    }
  }

  _enqueueDomain(domain, fn) {
    const prev = this._domainQueues.get(domain) || Promise.resolve();
    const next = prev.then(async () => {
      const last = this._lastRequestAt.get(domain) || 0;
      const elapsed = Date.now() - last;
      if (elapsed < this.minIntervalMs) {
        await new Promise((r) => setTimeout(r, this.minIntervalMs - elapsed));
      }
      try {
        return await fn();
      } finally {
        this._lastRequestAt.set(domain, Date.now());
      }
    });
    this._domainQueues.set(
      domain,
      next.catch(() => {})
    );
    return next;
  }

  _parseRetryAfterMs(headerVal, attempt) {
    if (headerVal) {
      const secs = Number(headerVal);
      if (Number.isFinite(secs) && secs >= 0) return Math.min(secs * 1000, 30000);
      const dateMs = Date.parse(headerVal);
      if (Number.isFinite(dateMs)) {
        const diff = dateMs - Date.now();
        if (diff > 0) return Math.min(diff, 30000);
      }
    }
    return Math.min(500 * Math.pow(2, attempt), 15000);
  }

  async request(url, { headers = {}, responseType = 'json', cacheKey = null } = {}) {
    if (cacheKey) {
      const hit = this.getCached(cacheKey);
      if (hit && !(responseType === 'buffer' && hit.ok)) return { ...hit, fromCache: true };
    }

    const parsedUrl = new URL(url);
    const domain = parsedUrl.hostname;

    return this._enqueueDomain(domain, async () => {
      if (this._suspensoAte.get(domain) > Date.now()) {
        return { ok: false, status: 429, data: null, error: 'Servidor em pausa (429)' };
      }
      let lastError = null;
      for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
          const res = await this.fetchImpl(url, {
            method: 'GET',
            headers: {
              'User-Agent': this.getUserAgent(),
              ...headers,
            },
            signal: controller.signal,
            redirect: 'follow',
          });
          clearTimeout(timer);

          if (res.status === 429 || (res.status >= 500 && res.status <= 599)) {
            if (attempt < this.maxRetries) {
              const waitMs = this._parseRetryAfterMs(res.headers?.get?.('retry-after'), attempt);
              await new Promise((r) => setTimeout(r, waitMs));
              continue;
            }
            if (res.status === 429) {
              this._suspensoAte.set(domain, Date.now() + TTL_TEMPORARIO_MS);
            }
            return this._falha(cacheKey, res.status, `HTTP ${res.status}`);
          }

          if (!res.ok) {
            return this._falha(cacheKey, res.status, `HTTP ${res.status}`);
          }

          let data = null;
          if (responseType === 'json') {
            data = await res.json();
          } else if (responseType === 'text') {
            data = await res.text();
          } else if (responseType === 'buffer') {
            data = await lerCorpoLimitado(res);
          }

          const result = {
            ok: true,
            status: res.status,
            url: res.url || url,
            contentType: res.headers?.get?.('content-type') || '',
            data,
          };
          if (cacheKey && responseType !== 'buffer') {
            this.setCached(cacheKey, result);
          }
          return result;
        } catch (err) {
          clearTimeout(timer);
          lastError = err;
          if (attempt < this.maxRetries) {
            const waitMs = Math.min(400 * Math.pow(2, attempt), 8000);
            await new Promise((r) => setTimeout(r, waitMs));
            continue;
          }
        }
      }
      return this._falha(cacheKey, 0, lastError ? lastError.message : 'Network error');
    });
  }
}

module.exports = { OaHttpClient, ehStatusTemporario };
