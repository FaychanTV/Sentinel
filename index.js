// -----------------------------------------------------------------------------
//  FICHIER PRINCIPAL – Point d'entrée & Séquence de démarrage ordonnée
//  [SYSTEM] > [SECURITY] > [NETWORK] > [DATABASE] > [JOBS] > [SERVER] > [DISCORD] > [MUSIC]
//  Feature flags : voir features.json a la racine
// -----------------------------------------------------------------------------
'use strict';

process.env.DOTENV_CONFIG_QUIET = 'true';
require('dotenv').config({ quiet: true });

const { Events } = require('discord.js');
const logger = require('./src/utils/logger');
const { log, initLogSession, syncLogsSafely, startAutoSync } = logger;
const flags = require('./src/config/features');

// Gestionnaire d'exceptions non interceptées au niveau système
process.on('uncaughtException', (err) => {
  if (err?.code === 'EPIPE' || err?.code === 'ERR_STREAM_DESTROYED' || err?.code === 'EIO') {
    return;
  }
  const errMsg = err?.stack || err?.message || String(err);
  log(`[UncaughtException] Erreur critique système : ${errMsg}`, 'ERROR');
  try {
    console.error('\x1b[31;1m[CRITICAL]\x1b[0m Uncaught Exception :', errMsg);
  } catch (_) { }
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Démarrage instantané (sans temporisation artificielle)
 */
async function stepPause() {
  // Pas de latence inutile au démarrage
}

async function bootstrap() {
  // ── SÉCURITÉ : Initialisation de la session de log sécurisée (HMAC SHA-256) ───
  initLogSession();
  log('================ DÉMARRAGE DU BOT SENTINEL ================', 'SYSTEM');

  console.log('\n\x1b[36;1m==================================================\x1b[0m');
  console.log('\x1b[36;1m         DÉMARRAGE DU BOT SENTINEL                \x1b[0m');
  console.log('\x1b[36;1m==================================================\x1b[0m\n');

  // ── 0. [FEATURE FLAGS] ──────────────────────────────────────────────────────
  flags.printTree();

  // ── 1. [SYSTEM & GLOBAL] ────────────────────────────────────────────────────
  logger.system('⚙️ Initialisation du système et des modules globaux...');
  const config = require('./src/config');
  const { createClient } = require('./src/client');
  const registerEvents = flags.isEnabled('system.events') ? require('./src/events') : null;
  const loadCommands = flags.isEnabled('system.commands') ? require('./src/commands') : null;
  const { initAntiCrash } = require('./src/utils/antiCrash');

  if (!config.tokens || config.tokens.length === 0) {
    logger.error('❌ Erreur critique : Aucun DISCORD_TOKENS défini dans le fichier .env');
    return;
  }

  if (flags.isEnabled('system.antiCrash')) {
    initAntiCrash();
    logger.security('✅ Anti-Crash global et gestionnaires de sécurité actifs.');
  } else {
    logger.warn('⚠️  [OFF] antiCrash désactivé via features.json');
  }
  await stepPause();

  // ── 2. [DATABASE] ───────────────────────────────────────────────────────────
  logger.database('💾 Initialisation des bases de données SQLite & MySQL...');
  if (flags.isEnabled('database.subscriptionsDb')) {
    const { initSubscriptionsDb } = require('./src/data/subscriptionsDb');
    initSubscriptionsDb();
  } else {
    logger.warn('⚠️  [OFF] subscriptionsDb désactivé via features.json');
  }
  if (flags.isEnabled('database.mysql')) {
    const dbPool = require('./src/data/db');
    await dbPool.initDatabase();
    logger.database('✅ Base MySQL connectée et prête.');
  } else {
    logger.warn('⚠️  [OFF] mysql désactivé via features.json');
  }
  await stepPause();

  // ── 3. [NETWORK GLOBAL] ─────────────────────────────────────────────────────
  let checkInternet = async () => true;
  let initNetworkWatcher = () => { };

  if (flags.isEnabled('network.networkWatcher') || flags.isEnabled('network.internetCheck')) {
    const nw = require('./src/utils/networkWatcher');
    checkInternet = nw.checkInternet;
    initNetworkWatcher = nw.initNetworkWatcher;
  }

  if (flags.isEnabled('network.internetCheck')) {
    logger.network('🔍 Test de la connectivité réseau...');
    const hasInternet = await checkInternet();
    if (hasInternet) {
      logger.network('🌐 Connectivité Internet confirmée (DNS & TCP opérationnels).');
    } else {
      logger.network('⚠️ Aucun accès Internet détecté (Mode recherche 10s actif).');
    }
  } else {
    logger.warn('⚠️  [OFF] internetCheck désactivé via features.json');
  }

  // NOTE: networkWatcher est initialisé par client dans la boucle ci-dessous.
  await stepPause();

  // ── 4. [BOUCLE MULTI-INSTANCES] ──────────────────────────────────────────────
  const activeClients = [];
  const { onClientReady } = require('./src/events/ready');

  // Jobs — chargement conditionnel
  const startDesignerJob = flags.isEnabled('jobs.designerApply')
    ? require('./src/jobs/designer-apply.job') : () => { };
  const { startStatChannelsCron = () => { } } = flags.isEnabled('jobs.statChannelsCron')
    ? require('./src/jobs/statChannelsCron') : {};
  const { startSubscriptionCron = () => { } } = flags.isEnabled('jobs.subscriptionCron')
    ? require('./src/jobs/subscriptionCron') : {};

  for (let i = 0; i < config.tokens.length; i++) {
    const token = config.tokens[i];
    logger.system(`\n▶️ Démarrage de l'instance Bot ${i + 1}/${config.tokens.length}`);

    const client = createClient();
    activeClients.push(client);

    // Assigner le token pour qu'il soit accessible par ex. par deployCommands
    client.token = token;

    if (registerEvents) registerEvents(client);
    if (loadCommands) loadCommands(client);

    // Lancement des jobs pour ce client
    startDesignerJob(client);
    startStatChannelsCron(client);
    startSubscriptionCron(client);

    // Initialisation du network watcher pour ce client
    if (flags.isEnabled('network.networkWatcher')) initNetworkWatcher(client, token);

    // Gestionnaire de démarrage client pour logging et synchronisation
    client.on(Events.ClientReady, (readyClient) => {
      log(`Client Discord [${readyClient.user.tag}] connecté et prêt (ID: ${readyClient.user.id}).`, 'INFO');
      syncLogsSafely().catch(() => { });
    });

    try {
      logger.discord(`🔌 Connexion au Gateway Discord pour l'instance ${i + 1}...`);
      await client.login(token);

      if (!client.isReady()) {
        await new Promise((resolve) => client.once(Events.ClientReady, resolve));
      }

      await onClientReady(client);

      logger.discord(`✅ Instance ${i + 1} (${client.user.tag}) totalement prête.`);
    } catch (err) {
      log(`Échec de la connexion pour le token ${i + 1} : ${err.message}`, 'ERROR');
      logger.error(`❌ Échec de la connexion pour le token ${i + 1} :`, err.message);
      // On ne bloque pas les autres instances
    }
  }

  // ── 5. [SERVER WEBHOOK & DASHBOARD API] ─────────────────────────────────────
  if (flags.isEnabled('server.webhookServer')) {
    logger.server('\n🚀 Démarrage du serveur Webhook Express (Sellauth)...');
    const { startWebhookServer } = require('./src/server/webhook');
    startWebhookServer(activeClients);
    logger.server('✅ Serveur Webhook opérationnel.');
  } else {
    logger.warn('⚠️  [OFF] webhookServer désactivé via features.json');
  }

  if (flags.isEnabled('server.dashboardApi')) {
    const { startDashboardApi } = require('./src/server/dashboardApi');
    startDashboardApi(activeClients);
  } else {
    logger.warn('⚠️  [OFF] dashboardApi désactivé via features.json');
  }

  // ── 6. [GRACEFUL SHUTDOWN] ──────────────────────────────────────────────────
  const shutdown = async () => {
    log('Arrêt du bot demandé (Graceful Shutdown)...', 'SYSTEM');
    console.log('\n\x1b[33m🛑 Arrêt du bot demandé (Graceful Shutdown)...\x1b[0m');
    for (const client of activeClients) {
      if (client && client.isReady()) {
        log(`Déconnexion du bot ${client.user?.tag || 'Inconnu'}...`, 'INFO');
        console.log(`Déconnexion du bot ${client.user?.tag || 'Inconnu'}...`);
        client.destroy();
      }
    }
    if (flags.isEnabled('features.xp')) {
      const { stopVoiceXpTick } = require('./src/features/xp/xp.voice');
      const { stopCompetitiveSyncCron } = require('./src/features/xp/xp.sync');
      stopVoiceXpTick();
      stopCompetitiveSyncCron();
    }
    if (global.dbPool) {
      console.log('Fermeture du pool MySQL...');
      await global.dbPool.end();
    }
    await syncLogsSafely().catch(() => { });
    log('Arrêt propre du bot Sentinel terminé.', 'SYSTEM');
    console.log('\x1b[32m✅ Arrêt terminé proprement.\x1b[0m');
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);

  // ── 7. [SYNCHRONISATION SFTP AUTOMATIQUE] ──────────────────────────────────
  startAutoSync(60000);
  log('Toutes les instances sont prêtes et la synchronisation SFTP périodique est active.', 'SYSTEM');

  console.log('\n\x1b[32;1m✨  TOUTES LES INSTANCES SONT PRÊTES !\x1b[0m\n');
}

bootstrap().catch((err) => {
  log(`Erreur critique lors du démarrage du bot : ${err?.stack || err?.message || err}`, 'ERROR');
  logger.error('❌ Erreur critique lors du démarrage du bot :', err);
});