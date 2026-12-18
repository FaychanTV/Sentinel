// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT READY — Synchronisation au démarrage du client Discord
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { ActivityType, Events } = require('discord.js');
const logger = require('../utils/logger');
const { initCache, syncSubscriptionLevel } = require('../utils/guildSettingsCache');
const { syncAllUserSubscriptionRoles } = require('../utils/subscriptionResolver');
const { loadActiveChannels } = require('../utils/tempVoiceManager');
const { syncGuildVoiceChannels } = require('../utils/roleVoiceSync');
const { findChannelByBehavior } = require('../utils/channelResolver');
const { generateSanctionPanelPayload } = require('../utils/sanctionManager');
const { uploadEmojis } = require('../utils/emojiUploader');

// ── Déployer les panneaux de sanctions manquants ──────────────────────────────
async function deployMissingSanctionPanels(client) {
  for (const guild of client.guilds.cache.values()) {
    try {
      const ch = await findChannelByBehavior(guild, 'sanction_panel');
      if (!ch) continue;

      const msgs = await ch.messages.fetch({ limit: 10 }).catch(() => null);
      const hasPanel = msgs?.some(m => m.author.id === client.user.id);
      if (hasPanel) continue;

      await ch.send(generateSanctionPanelPayload()).catch(e =>
        logger.warn(`[SanctionPanel] Impossible de poster dans ${guild.name} :`, e.message)
      );
      logger.discord(`[SanctionPanel] Panneau déployé dans #${ch.name} — ${guild.name}.`);
    } catch (err) {
      logger.error(`[SanctionPanel] Erreur pour ${guild.name} :`, err.message);
    }
  }
}

// ── Synchronisation complète du client Discord ────────────────────────────────
function onClientReady(client) {
  if (client._readyPromise) return client._readyPromise;

  client._readyPromise = (async () => {
    if (client.bootBar) client.bootBar.stop();

    const tag = client.user.tag;
    const guilds = client.guilds.cache.size;

    logger.discord(`✅ CONNECTÉ EN TANT QUE : ${tag}`);
    logger.discord(`📡 PRÉSENT SUR : ${guilds} SERVEUR(S)`);

    // 1. Fetch des membres
    const guildsList = [...client.guilds.cache.values()];
    const serversData = [];

    for (let i = 0; i < guildsList.length; i++) {
      const g = guildsList[i];
      logger.debug(`[MembersFetch] (${i + 1}/${guildsList.length}) Chargement des membres pour : ${g.name}`);
      await g.members.fetch().catch(() => {});
      serversData.push({ name: g.name, id: g.id, members: g.memberCount || 0 });
    }

    // 2. Cache et synchronisation des paramètres de guilde
    logger.discord('[Init] Mise en cache des paramètres de guilde...');
    await initCache();

    // 3. Salons vocaux temporaires
    logger.discord('[Init] Restauration des salons vocaux temporaires...');
    try {
      await loadActiveChannels(client);
    } catch (e) {
      logger.error('[TempVoice] Erreur restauration :', e.message);
    }

    // 5. Synchronisation des vocaux de rôles
    logger.discord('[Init] Synchronisation des vocaux de rôle...');
    try {
      for (let i = 0; i < guildsList.length; i++) {
        const guild = guildsList[i];
        if (i > 0) await new Promise(r => setTimeout(r, 100));
        await syncGuildVoiceChannels(guild).catch(e =>
          logger.error(`[RoleVoice] Erreur ${guild.name} :`, e.message)
        );
      }
    } catch (e) {
      logger.error('[RoleVoice] Erreur globale :', e.message);
    }

    // 6. Présence Discord
    client.user.setPresence({
      activities: [{ name: 'la sécurité | /help', type: ActivityType.Watching }],
      status: 'online',
    });

    // 7. Panneaux de sanctions & Déban automatique (Tempban Cron)
    await deployMissingSanctionPanels(client);
    try {
      const { startTempbanCron } = require('../jobs/tempbanCron');
      startTempbanCron(client);
    } catch (e) {
      logger.error('[TempbanCron] Erreur démarrage :', e.message);
    }

    // 8. Emojis custom
    const config = require('../config');
    const emojiGuildId = config.serverId || '1526069555720618085';
    if (client.guilds.cache.has(emojiGuildId)) {
      try {
        await uploadEmojis(client, emojiGuildId);
      } catch (e) {
        logger.error('[EmojiUploader] Erreur au démarrage :', e.message);
      }
    }

    // 8.5 Déploiement des commandes Slash
    if (config.deploySlash) {
      const { deployCommands } = require('../utils/deployCommands');
      // Pour retrouver le token du client, on utilise son config (ou la string si passée). 
      // Mais ici, discord.js v14 stocke le token dans client.token
      try {
        const guildIdToPurge = (config.serverId && client.guilds.cache.has(config.serverId)) ? config.serverId : null;
        await deployCommands(client.token, client.user.id, guildIdToPurge);
      } catch (e) {
        logger.error('[DeploySlash] Erreur :', e.message);
      }
    }

    // 9. Auto-Clear des salons Honeypot (Nettoyage au boot et toutes les 10 minutes)
    try {
      const { autoClearAllHoneypots } = require('../features/honeypot/honeypot.service');
      await autoClearAllHoneypots(client);
      setInterval(() => autoClearAllHoneypots(client), 10 * 60 * 1000);
      logger.discord('🍯 Salons Honeypot synchronisés et auto-clear programmé.');
    } catch (e) {
      logger.error('[Honeypot Auto-Clear] Erreur au démarrage :', e.message);
    }

    // 10. Initialisation du Système Anti-Raid & Défense Active V2
    try {
      const { getAntiRaidConfig } = require('../data/antiraid.db');
      const { initSnapshots } = require('../features/antiraid/antiNukeV2.service');

      // Préchargement du cache L1 Anti-Raid pour tous les serveurs connectés
      const antiraidPromises = guildsList.map(g => getAntiRaidConfig(client.user.id, g.id).catch(err => {
        logger.error(`[AntiRaid L1] Erreur préchargement ${g.name} :`, err.message);
      }));
      await Promise.all(antiraidPromises);

      // Initialisation immédiate des snapshots RAM salons & rôles pour l'Auto-Heal
      initSnapshots(client);

      logger.discord('🛡️ Système Anti-Raid & Défense Active V2 initialisé (Cache L1 & Snapshots RAM prêts).');
    } catch (e) {
      logger.error('[AntiRaid V2] Erreur initialisation au démarrage :', e.message);
    }

    // 11. Préchargement du Cache L1 des Salons Spéciaux & Logs V2
    try {
      const { preloadChannelsConfig } = require('../data/channels.db');
      await preloadChannelsConfig(client);
    } catch (e) {
      logger.error('[Channels L1] Erreur préchargement au démarrage :', e.message);
    }

    // 12. Préchargement du Cache L1 des Tickets V2
    try {
      const { preloadTicketsConfig } = require('../data/tickets.db');
      await preloadTicketsConfig(client);
    } catch (e) {
      logger.error('[Tickets L1] Erreur préchargement au démarrage :', e.message);
    }

    // 13. Réconciliation des membres mutés en Mode Conférence
    try {
      const { reconcileMutedUsersOnReady } = require('../data/tempVoiceMute.db');
      await reconcileMutedUsersOnReady(client);
    } catch (e) {
      logger.error('[TempVoiceMute] Erreur réconciliation au démarrage :', e.message);
    }

    logger.discord('🟢 Session Discord prête et synchronisée.');
  })();

  return client._readyPromise;
}

function registerReadyEvent(client) {
  client.once(Events.ClientReady, async () => {
    await onClientReady(client);
  });
}

module.exports = registerReadyEvent;
module.exports.registerReadyEvent = registerReadyEvent;
module.exports.onClientReady = onClientReady;
