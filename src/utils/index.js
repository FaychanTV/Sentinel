// ─────────────────────────────────────────────────────────────────────────────
//  INDEX UTILS — Centralisation & Export dynamique du sous-dossier src/utils/
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');

const utils = {};

const items = fs.readdirSync(__dirname);

for (const item of items) {
  if (item === 'index.js') continue;

  const fullPath = path.join(__dirname, item);
  const stat = fs.statSync(fullPath);

  if (stat.isFile() && item.endsWith('.js')) {
    const moduleName = path.basename(item, '.js');
    utils[moduleName] = require(fullPath);
  } else if (stat.isDirectory()) {
    const indexPath = path.join(fullPath, 'index.js');
    if (fs.existsSync(indexPath)) {
      utils[item] = require(fullPath);
    }
  }
}

module.exports = utils;
