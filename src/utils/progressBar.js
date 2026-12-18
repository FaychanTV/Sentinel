// ─────────────────────────────────────────────────────────────────────────────
//  PROGRESS BAR STUB — Remplacé par des logs standards sans manipulation d'écran
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const logger = require('./logger');

class FixedTopBar {
  constructor(title = 'Chargement', total = 100) {
    this.title = title;
    this.total = total;
    this.current = 0;
  }

  start(total, initial = 0, meta = {}) {
    if (total) this.total = total;
    this.current = initial;
    if (meta?.task) logger.info(`[${this.title}] ${meta.task}`);
  }

  update(value, meta = {}) {
    if (typeof value === 'number') this.current = value;
    if (meta?.task) logger.info(`[${this.title}] (${this.current}/${this.total}) ${meta.task}`);
  }

  increment(amount = 1, meta = {}) {
    this.current += amount;
    if (meta?.task) logger.info(`[${this.title}] (${this.current}/${this.total}) ${meta.task}`);
  }

  stop() {}
}

function createProgressBar(title = 'Chargement', total = 100) {
  return new FixedTopBar(title, total);
}

function renderTopBar() {}

module.exports = { createProgressBar, renderTopBar, FixedTopBar };
