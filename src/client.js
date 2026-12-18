// ─────────────────────────────────────────────────────────────────────────────
//  CLIENT DISCORD — Configuration de l'instance Discord.js
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Client, GatewayIntentBits, Partials, Collection } = require('discord.js');
const logger = require('./utils/logger');

function createClient() {
  const client = new Client({
    intents: [
      GatewayIntentBits.Guilds,
      GatewayIntentBits.GuildMembers,
      GatewayIntentBits.GuildVoiceStates,
      GatewayIntentBits.GuildMessages,
      GatewayIntentBits.MessageContent,
      GatewayIntentBits.GuildModeration,
      GatewayIntentBits.GuildPresences,
    ],
    partials: [Partials.GuildMember],
  });

  // Collection des commandes slash enregistrées
  client.commands = new Collection();

  // Gestionnaire d'erreurs réseau du client
  client.on('error', (err) => {
    logger.error('[Client] Erreur Discord.js :', err.message);
  });

  // Debug gateway (mode développement uniquement)
  if (logger.isDev) {
    client.on('debug', (info) => {
      if (info.toLowerCase().includes('heartbeat')) return;
      logger.debug('[Gateway]', info);
    });
  }

  return client;
}

module.exports = { createClient };
