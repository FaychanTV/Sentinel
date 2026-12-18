// ─────────────────────────────────────────────────────────────────────────────
//  INDEX HANDLERS — Centralisation & Export dynamique du sous-dossier src/handlers/
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');

const handlers = {};

const items = fs.readdirSync(__dirname);

for (const item of items) {
  if (item === 'index.js') continue;

  const fullPath = path.join(__dirname, item);
  const stat = fs.statSync(fullPath);

  if (stat.isFile() && item.endsWith('.js')) {
    const handlerName = path.basename(item, '.js');
    handlers[handlerName] = require(fullPath);
  } else if (stat.isDirectory()) {
    const indexPath = path.join(fullPath, 'index.js');
    if (fs.existsSync(indexPath)) {
      handlers[item] = require(fullPath);
    }
  }
}

module.exports = handlers;
