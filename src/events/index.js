// ─────────────────────────────────────────────────────────────────────────────
//  INDEX EVENTS — Centralisation & Chargement dynamique de src/events/
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

/**
 * Charge et enregistre tous les écouteurs d'événements situés dans src/events/
 * @param {Client} client - L'instance du client Discord
 */
function registerAllEvents(client) {
  logger.system('Initialisation des écouteurs d\'événements...');

  // ── MOTEUR ANTI-NUKE V2 & AUTO-HEAL (Flux WebSocket natif) ─────────────────
  try {
    const { registerAntiNukeV2 } = require('../features/antiraid/antiNukeV2.service');
    registerAntiNukeV2(client);
    logger.debug('[Events] Événement AntiNukeV2 enregistré avec succès');
  } catch (err) {
    logger.error('❌ Erreur lors de l\'enregistrement de AntiNukeV2 :', err.message);
  }

  const items = fs.readdirSync(__dirname);
  const excludedItems = new Set(['index.js', 'antiNuke.js', 'antiWebhook.js']);

  for (const item of items) {
    if (excludedItems.has(item) || item.startsWith('.')) continue;

    const fullPath = path.join(__dirname, item);
    const stat = fs.statSync(fullPath);

    let registerFn = null;

    if (stat.isFile() && item.endsWith('.js')) {
      registerFn = require(fullPath);
    } else if (stat.isDirectory()) {
      const indexPath = path.join(fullPath, 'index.js');
      if (fs.existsSync(indexPath)) {
        registerFn = require(fullPath);
      }
    }

    if (typeof registerFn === 'function') {
      try {
        registerFn(client);
        logger.debug(`[Events] Événement enregistré avec succès : ${item}`);
      } catch (err) {
        logger.error(`❌ Erreur lors de l'enregistrement de l'événement (${item}) :`, err.message);
      }
    }
  }
}

module.exports = registerAllEvents;
