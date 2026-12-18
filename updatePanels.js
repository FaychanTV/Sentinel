// ─────────────────────────────────────────────────────────────────────────────
//  SCRIPT STANDALONE — Mise à jour & Déploiement des Panneaux (Embeds v14)
//  Support Multi-Instances & Initialisation MySQL
//  Exécution : node updatePanels.js
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

require('dotenv').config();

const { Events } = require('discord.js');
const { createClient } = require('./src/client');
const config = require('./src/config');
const db = require('./src/data/db');
const logger = require('./src/utils/logger');
const { initCache } = require('./src/utils/guildSettingsCache');
const { findChannelByBehavior } = require('./src/utils/channelResolver');
const { generateSanctionPanelPayload } = require('./src/utils/sanctionManager');
const { getGuildTicketConfig } = require('./src/utils/ticketConfig');
const { generatePublicTicketPanel } = require('./src/features/tickets/ui/publicPanel');
const { preloadChannelsConfig } = require('./src/data/channels.db');
const { preloadTicketsConfig } = require('./src/data/tickets.db');

(async () => {
  console.log('\n\x1b[36m=====================================================\x1b[0m');
  console.log('\x1b[1m🚀 SCRIPT DE MISE À JOUR GLOBAL DES PANNEAUX EMBEDS\x1b[0m');
  console.log('\x1b[36m=====================================================\x1b[0m\n');

  // 1. Initialisation MySQL & Cache
  console.log('🔄 Initialisation de la base de données MySQL...');
  if (db && typeof db.initDatabase === 'function') {
    await db.initDatabase();
  }
  console.log('✅ Base de données initialisée.');

  console.log('🔄 Chargement du cache des paramètres de guilde...');
  await initCache();
  console.log('✅ Cache des paramètres chargé.');

  const tokens = Array.isArray(config.tokens) && config.tokens.length > 0
    ? config.tokens
    : (config.token ? [config.token] : []);

  if (tokens.length === 0) {
    console.error('❌ DISCORD_TOKENS ou DISCORD_TOKEN introuvable dans la configuration (.env)');
    process.exit(1);
  }

  let totalSanctionsUpdated = 0;
  let totalTicketsUpdated = 0;

  // 2. Traitement instance par instance
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    console.log(`\n▶ [Instance ${i + 1}/${tokens.length}] Démarrage du client Discord...`);

    const client = createClient();

    await new Promise((resolve, reject) => {
      client.once(Events.ClientReady, resolve);
      client.login(token).catch(reject);
    });

    console.log(`   🤖 Connecté en tant que : ${client.user.tag} (ID: ${client.user.id})`);

    // Préchargement des caches L1
    await preloadChannelsConfig(client).catch(() => {});
    await preloadTicketsConfig(client).catch(() => {});

    const guilds = [...client.guilds.cache.values()];
    console.log(`   📡 ${guilds.length} serveur(s) détecté(s) pour cette instance.\n`);

    for (const guild of guilds) {
      console.log(`   \x1b[33m▶ Traitement du serveur : "${guild.name}" (${guild.id})\x1b[0m`);

      // ── 1. Panneau de Sanctions ───────────────────────────────────────────
      try {
        const sanctionChannel = await findChannelByBehavior(guild, 'sanction_panel');
        if (sanctionChannel && sanctionChannel.isTextBased()) {
          const messages = await sanctionChannel.messages.fetch({ limit: 20 }).catch(() => null);
          if (messages) {
            const oldBotMsgs = messages.filter(m => m.author.id === client.user.id);
            for (const msg of oldBotMsgs.values()) {
              await msg.delete().catch(() => {});
            }
          }

          const payload = generateSanctionPanelPayload();
          await sanctionChannel.send(payload);
          totalSanctionsUpdated++;
          console.log(`      ✅ Panneau de Sanctions mis à jour dans #${sanctionChannel.name}`);
        } else {
          console.log(`      ⚪ Panneau de Sanctions : Aucun salon configuré.`);
        }
      } catch (err) {
        console.log(`      ❌ Panneau de Sanctions : Erreur (${err.message})`);
      }

      // ── 2. Panneau des Tickets ────────────────────────────────────────────
      try {
        const { ticketSettings } = await getGuildTicketConfig(guild.id, client.user.id);
        let ticketChannel = null;

        if (ticketSettings?.panelChannelId) {
          ticketChannel = guild.channels.cache.get(ticketSettings.panelChannelId) ||
                          await guild.channels.fetch(ticketSettings.panelChannelId).catch(() => null);
        }

        if (!ticketChannel) {
          ticketChannel = await findChannelByBehavior(guild, 'ticket_channel');
        }

        if (!ticketChannel) {
          ticketChannel = guild.channels.cache.find(
            ch => ch.isTextBased() && (ch.name.includes('ticket') || ch.name.includes('support'))
          );
        }

        if (ticketChannel && ticketChannel.isTextBased()) {
          const messages = await ticketChannel.messages.fetch({ limit: 20 }).catch(() => null);
          if (messages) {
            const oldBotMsgs = messages.filter(m => m.author.id === client.user.id);
            for (const msg of oldBotMsgs.values()) {
              await msg.delete().catch(() => {});
            }
          }

          const ticketPayload = await generatePublicTicketPanel(guild);
          await ticketChannel.send(ticketPayload);
          totalTicketsUpdated++;
          console.log(`      ✅ Panneau des Tickets mis à jour dans #${ticketChannel.name}`);
        } else {
          console.log(`      ⚪ Panneau des Tickets : Aucun salon configuré.`);
        }
      } catch (err) {
        console.log(`      ❌ Panneau des Tickets : Erreur (${err.message})`);
      }
    }

    // Déconnexion propre de l'instance
    await client.destroy();
    console.log(`   🔌 Client ${client.user.tag} déconnecté.`);
  }

  console.log('\n\x1b[36m=====================================================\x1b[0m');
  console.log(`\x1b[32m✨ RÉCAPITULATIF DES MISES À JOUR :\x1b[0m`);
  console.log(`   🛡️  Panneaux de Sanctions : ${totalSanctionsUpdated} salon(s) mis à jour`);
  console.log(`   🎫  Panneaux de Tickets   : ${totalTicketsUpdated} salon(s) mis à jour`);
  console.log('\x1b[36m=====================================================\x1b[0m\n');

  if (db && typeof db.end === 'function') {
    await db.end().catch(() => {});
  }

  process.exit(0);
})().catch((err) => {
  console.error('❌ Erreur critique lors de la mise à jour des panneaux :', err);
  process.exit(1);
});
