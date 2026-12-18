// ─────────────────────────────────────────────────────────────────────────────
//  NETWORK WATCHER — Surveillance de la connexion Internet et Reconnexion Auto
//  Vérifie l'accès réseau toutes les 10 secondes en cas de déconnexion.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const dns = require('dns').promises;
const net = require('net');
const { Events, Status } = require('discord.js');
const logger = require('./logger');

const OFFLINE_POLL_INTERVAL_MS = 10_000; // 10 secondes de recherche
const PROBE_TIMEOUT_MS          = 3_500;  // 3.5s timeout par test de sonde

/**
 * Teste une connexion TCP directe vers une IP et un port donnés (ex: 1.1.1.1:53).
 * Fonctionne même en cas de défaillance temporaire des serveurs DNS locaux.
 */
function pingTCP(host, port = 53, timeout = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let resolved = false;

    const cleanup = (result) => {
      if (!resolved) {
        resolved = true;
        socket.destroy();
        resolve(result);
      }
    };

    socket.setTimeout(timeout);
    socket.once('connect', () => cleanup(true));
    socket.once('timeout', () => cleanup(false));
    socket.once('error', () => cleanup(false));

    try {
      socket.connect(port, host);
    } catch (_) {
      cleanup(false);
    }
  });
}

/**
 * Teste la résolution DNS d'un nom d'hôte (ex: discord.com).
 */
function resolveDNS(hostname, timeout = PROBE_TIMEOUT_MS) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), timeout);
    dns.lookup(hostname)
      .then(() => {
        clearTimeout(timer);
        resolve(true);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(false);
      });
  });
}

/**
 * Vérifie si une connexion Internet active est disponible en sondant plusieurs cibles en parallèle.
 * Retourne true si au moins une sonde répond avec succès.
 * @param {number} timeout
 * @returns {Promise<boolean>}
 */
async function checkInternet(timeout = PROBE_TIMEOUT_MS) {
  const probes = [
    pingTCP('1.1.1.1', 53, timeout),
    pingTCP('8.8.8.8', 53, timeout),
    resolveDNS('discord.com', timeout),
    resolveDNS('google.com', timeout),
  ];

  try {
    return await Promise.any(
      probes.map((p) => p.then((ok) => (ok ? true : Promise.reject(false))))
    );
  } catch {
    return false;
  }
}

class NetworkWatcher {
  constructor() {
    this.client = null;
    this.token = null;
    this.isOffline = false;
    this.isChecking = false;
    this.isLoggingIn = false;
    this.timer = null;
    this.attemptCount = 0;
    this.hasStarted = false;
  }

  /**
   * Initialise le watcher, attache les écouteurs d'événements et lance la boucle de surveillance.
   * @param {import('discord.js').Client} client
   * @param {string} token
   */
  init(client, token) {
    this.client = client;
    this.token = token;

    this._registerClientListeners();
    this._startPollingLoop();
  }

  /**
   * Enregistre les écouteurs pour détecter les déconnexions Gateway et erreurs réseau.
   */
  _registerClientListeners() {
    if (!this.client) return;

    this.client.on(Events.ShardDisconnect, (event, shardId) => {
      if (!this.isOffline) {
        logger.warn(`[NetworkWatcher] ⚠️ Shard ${shardId} déconnecté (Code: ${event?.code || 'inconnu'}, Raison: ${event?.reason || 'aucune'}).`);
      }
      this._handleDisconnect();
    });

    this.client.on(Events.ShardError, (error, shardId) => {
      if (!this.isOffline) {
        logger.error(`[NetworkWatcher] ❌ Erreur Shard ${shardId} :`, error?.message || error);
      } else {
        logger.debug(`[NetworkWatcher] Shard ${shardId} offline error :`, error?.message || error);
      }
      this._handleDisconnect();
    });

    this.client.on(Events.ShardReconnecting, (shardId) => {
      if (!this.isOffline) {
        logger.network(`🔄 Shard ${shardId} en cours de reconnexion...`);
      } else {
        logger.debug(`[NetworkWatcher] Shard ${shardId} retry reconnecting...`);
      }
    });

    this.client.on(Events.ShardResume, (shardId, replayedEvents) => {
      logger.network(`🟢 Shard ${shardId} reconnecté (session reprise, ${replayedEvents} événements rejoués).`);
      this.isOffline = false;
      this.attemptCount = 0;
    });

    this.client.on(Events.ClientReady, () => {
      logger.discord('🟢 Session Discord prête et synchronisée.');
      this.isOffline = false;
      this.attemptCount = 0;
    });
  }

  /**
   * Déclenche une vérification immédiate suite à un événement de déconnexion.
   */
  async _handleDisconnect() {
    if (this.isChecking) return;
    this.isChecking = true;

    try {
      const hasInternet = await checkInternet(2500);
      if (!hasInternet && !this.isOffline) {
        this.isOffline = true;
        this.attemptCount = 0;
        logger.network('⚠️ Perte de connexion Internet détectée ! Mode hors-ligne activé.');
        logger.network(`🔄 Recherche d'un accès réseau toutes les ${OFFLINE_POLL_INTERVAL_MS / 1000} secondes...`);
      }
    } finally {
      this.isChecking = false;
    }
  }

  /**
   * Démarre la boucle de vérification périodique (toutes les 10 secondes).
   */
  _startPollingLoop() {
    if (this.timer) clearInterval(this.timer);

    this.timer = setInterval(async () => {
      if (this.isChecking) return;
      this.isChecking = true;

      try {
        const hasInternet = await checkInternet();

        if (!hasInternet) {
          // Toujours hors-ligne ou nouvelle perte de connexion
          if (!this.isOffline) {
            this.isOffline = true;
            this.attemptCount = 0;
            logger.network('⚠️ Perte de connexion Internet détectée ! Mode hors-ligne activé.');
            logger.network(`🔄 Recherche d'un accès réseau toutes les ${OFFLINE_POLL_INTERVAL_MS / 1000} secondes...`);
          }

          this.attemptCount++;
          logger.network(`⏳ [Tentative ${this.attemptCount} - Toutes les ${OFFLINE_POLL_INTERVAL_MS / 1000}s] Recherche de connexion Internet... (Toujours hors-ligne)`);
        } else {
          // Internet est disponible !
          if (this.isOffline) {
            logger.network('🌐 Connexion Internet détectée et rétablie !');
            this.isOffline = false;
            this.attemptCount = 0;
          }

          // Vérifier si Discord est connecté ou a besoin d'une reconnexion
          await this._ensureDiscordConnected();
        }
      } catch (err) {
        logger.error('[NetworkWatcher] Erreur dans la boucle de vérification :', err.message);
      } finally {
        this.isChecking = false;
      }
    }, OFFLINE_POLL_INTERVAL_MS);
  }

  /**
   * S'assure que le client Discord est bien connecté si l'accès internet est présent.
   */
  async _ensureDiscordConnected() {
    if (!this.hasStarted || !this.client || !this.token) return;

    const wsStatus = this.client.ws?.status;

    // Déjà connecté et prêt
    if (this.client.isReady() && wsStatus === Status.Ready) {
      return;
    }

    // En cours de connexion/reconnexion par Discord.js
    if (
      wsStatus === Status.Connecting ||
      wsStatus === Status.Reconnecting ||
      wsStatus === Status.Identifying ||
      wsStatus === Status.Resuming
    ) {
      logger.debug('[NetworkWatcher] Discord.js est déjà en cours de reconnexion...');
      return;
    }

    // Si déconnecté, idle ou non prêt -> relancer la connexion
    logger.network('🔌 Tentative de reconnexion à Discord...');
    await this.connect();
  }

  /**
   * Tente de connecter le bot à Discord de manière sécurisée (sans crash si hors-ligne).
   */
  async connect() {
    this.hasStarted = true;
    if (this.isLoggingIn) return;
    this.isLoggingIn = true;

    try {
      logger.network('Tentative de connexion à Discord...');
      await this.client.login(this.token);
      this.isOffline = false;
      this.attemptCount = 0;
    } catch (err) {
      this.isOffline = true;
      const isNetError = ['ENOTFOUND', 'EAI_AGAIN', 'ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'UND_ERR_CONNECT_TIMEOUT'].some(
        code => (err.code === code || err.message?.includes(code) || err.cause?.code === code)
      );

      if (isNetError) {
        logger.network(`❌ Impossible de joindre Discord (Pas d'accès Internet). Recherche réseau toutes les ${OFFLINE_POLL_INTERVAL_MS / 1000}s...`);
      } else {
        logger.error('[NetworkWatcher] ❌ Erreur de connexion Discord :', err.message);
      }
    } finally {
      this.isLoggingIn = false;
    }
  }

  /**
   * Arrête le timer de surveillance (utile pour tests / shutdown propre).
   */
  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

const networkWatcher = new NetworkWatcher();

module.exports = {
  NetworkWatcher,
  networkWatcher,
  initNetworkWatcher: (client, token) => networkWatcher.init(client, token),
  checkInternet,
};
