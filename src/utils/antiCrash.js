// ─────────────────────────────────────────────────────────────────────────────
//  ANTI-CRASH GLOBAL — Capture toutes les erreurs non gérées du processus
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const logger = require('./logger');

let isShuttingDown = false;

async function handleFatalError(type, err) {
  // Ignorer les erreurs de pipe fermé sur stdout/stderr (ex: SSH déconnecté)
  if (err?.code === 'EPIPE' || err?.code === 'ERR_STREAM_DESTROYED' || err?.code === 'EIO') {
    return;
  }

  logger.security(`[AntiCrash] Erreur fatale non gérée (${type}) :`, err);

  // SEC-10 : Détection des erreurs critiques affectant la BDD ou le runtime
  const isCritical =
    err?.code?.startsWith?.('ER_') ||
    err?.code === 'PROTOCOL_CONNECTION_LOST' ||
    err?.code === 'ECONNREFUSED' ||
    err?.message?.toLowerCase?.().includes('database') ||
    err?.message?.toLowerCase?.().includes('pool') ||
    type === 'uncaughtException';

  if (isCritical && !isShuttingDown) {
    isShuttingDown = true;
    logger.security('[AntiCrash] 🛑 Arrêt d\'urgence propre du processus et libération des pools SQL...');

    try {
      if (global.dbPool) {
        await Promise.race([
          global.dbPool.end(),
          new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
        logger.security('[AntiCrash] Pool MariaDB fermé avec succès.');
      }
    } catch (dbErr) {
      logger.error('[AntiCrash] Erreur fermeture pool :', dbErr.message);
    }

    // Permet à PM2 / start_manager de redémarrer sur un processus propre
    setTimeout(() => {
      process.exit(1);
    }, 1000);
  }
}

function initAntiCrash() {
  process.on('uncaughtException', (err) => {
    handleFatalError('uncaughtException', err);
  });

  process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : new Error(String(reason));
    handleFatalError('unhandledRejection', err);
  });

  logger.security('🛡️ Anti-Crash global initialisé.');
}

module.exports = { initAntiCrash };
