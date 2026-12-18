// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT GUILD_CREATE — Arrivée du bot sur un nouveau serveur
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events } = require('discord.js');
const logger = require('../utils/logger');
const { syncSubscriptionLevel } = require('../utils/guildSettingsCache');

module.exports = (client) => {
  client.on(Events.GuildCreate, async (guild) => {
    logger.info(`[GuildCreate] Le bot a rejoint un nouveau serveur : ${guild.name} (${guild.id})`);
  });
};
