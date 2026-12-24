'use strict';

const path = require('path');

/**
 * Raiz do app. No instalado, recursos usados por outros programas (Word, Python,
 * Explorer) ficam em app.asar.unpacked, pois eles não leem dentro do app.asar.
 */
const RAIZ = path
  .join(__dirname, '..', '..')
  .replace(/app\.asar(?!\.unpacked)/, 'app.asar.unpacked');

const recurso = (...partes) => path.join(RAIZ, 'resources', ...partes);
const DIR_BACKEND = path.join(RAIZ, 'backend');

module.exports = { RAIZ, recurso, DIR_BACKEND };
