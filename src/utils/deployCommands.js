'use strict';

const { REST, Routes } = require('discord.js');
const logger = require('./logger');
const { help } = require('../commands/help');
const { botconfig } = require('../commands/botconfig');
const { template } = require('../commands/template');
const { grantplan } = require('../commands/grantplan');
const {
  addTicketContextMenu,
  removeTicketContextMenu,
  addCommand,
  removeCommand
} = require('../commands/tickets/addRemove');
const {
  timeoutContextMenu,
  banContextMenu,
  moderationContextMenu
} = require('../commands/moderationContext');

/**
 * Déploie les commandes slash et menus contextuels globaux pour un bot spécifique.
 * 
 * @param {string} token - Le token du bot.
 * @param {string} clientId - L'ID de l'application (client.user.id).
 * @param {string} serverId - L'ID du serveur (optionnel, pour purger les commandes locales).
 */
async function deployCommands(token, clientId, serverId) {
  const commands = [
    help.data.toJSON(),
    botconfig.data.toJSON(),
    template.data.toJSON(),
    grantplan.data.toJSON(),
    addCommand.data.toJSON(),
    removeCommand.data.toJSON(),
    addTicketContextMenu.data.toJSON(),
    removeTicketContextMenu.data.toJSON(),
    timeoutContextMenu.data.toJSON(),
    banContextMenu.data.toJSON(),
    moderationContextMenu.data.toJSON()
  ];
  
  const rest = new REST({ version: '10' }).setToken(token);

  logger.debug(`[DeployCommands] 🔄 Préparation de ${commands.length} commande(s) slash pour le bot ID ${clientId}...`);

  // 1. Purge des commandes locales de guilde pour éliminer TOUT doublon
  if (serverId) {
    try {
      logger.debug(`[DeployCommands] 🧹 Purge des commandes de guilde locales sur le serveur (${serverId})...`);
      await rest.put(
        Routes.applicationGuildCommands(clientId, serverId),
        { body: [] }
      );
      logger.debug(`[DeployCommands] ✅ Commandes locales purgées pour ${clientId}.`);
    } catch (err) {
      logger.warn(`[DeployCommands] ⚠️ Impossible de purger les commandes locales sur (${serverId}) pour ${clientId} : ${err.message}`);
    }
  }

  // 2. Déploiement Global unique (valable pour tous les serveurs)
  try {
    logger.debug(`[DeployCommands] 🌐 Déploiement GLOBAL unique...`);
    await rest.put(
      Routes.applicationCommands(clientId),
      { body: commands }
    );
    logger.debug(`[DeployCommands] ✅ Commandes globales enregistrées pour le bot ${clientId} !`);
  } catch (error) {
    logger.error(`[DeployCommands] ❌ Erreur lors du déploiement global pour le bot ${clientId} :`, error);
  }
}

module.exports = { deployCommands };
