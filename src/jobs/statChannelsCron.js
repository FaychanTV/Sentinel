// ─────────────────────────────────────────────────────────────────────────────
//  STAT CHANNELS CRON — Tâche de fond toutes les minutes
//  Met à jour automatiquement les noms des salons vocaux de statistiques.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { updateAllStatChannels } = require('../utils/statChannelsManager');
const logger = require('../utils/logger');

const INTERVAL_MS = 1 * 60 * 1000; // 1 minute
let cronIntervalId = null;

/**
 * Démarre le job de mise à jour des Stat Channels.
 * À appeler une seule fois depuis ready.js.
 * @param {import('discord.js').Client} client
 */
function startStatChannelsCron(client) {
  if (cronIntervalId) {
    logger.warn('[StatChannelsCron] Le job est déjà démarré, skip.');
    return;
  }

  logger.jobs('⏰ [StatChannelsCron] Démarrage du job de mise à jour (intervalle : 1 min).');

  // Première mise à jour après 30 secondes (laisser le bot s'initialiser)
  setTimeout(async () => {
    if (!client.isReady() || client.ws?.status !== 0) return;
    logger.debug('[StatChannelsCron] Première mise à jour des Stat Channels...');
    try {
      await updateAllStatChannels(client);
    } catch (err) {
      if (err.code !== 'ENOTFOUND' && !err.message?.includes('ENOTFOUND')) {
        logger.error('[StatChannelsCron] Erreur lors de la première mise à jour :', err.message);
      }
    }
  }, 30_000);

  // Puis toutes les minutes
  cronIntervalId = setInterval(async () => {
    if (!client.isReady() || client.ws?.status !== 0) return;
    logger.debug('[StatChannelsCron] Mise à jour périodique des Stat Channels...');
    try {
      await updateAllStatChannels(client);
    } catch (err) {
      if (err.code !== 'ENOTFOUND' && !err.message?.includes('ENOTFOUND')) {
        logger.error('[StatChannelsCron] Erreur non-critique dans la boucle :', err.message);
      }
    }
  }, INTERVAL_MS);
}

/**
 * Arrête le job (utile pour les tests ou le rechargement à chaud).
 */
function stopStatChannelsCron() {
  if (cronIntervalId) {
    clearInterval(cronIntervalId);
    cronIntervalId = null;
    logger.info('[StatChannelsCron] Job arrêté.');
  }
}

module.exports = { startStatChannelsCron, stopStatChannelsCron };
