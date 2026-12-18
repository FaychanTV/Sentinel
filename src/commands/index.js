// ─────────────────────────────────────────────────────────────────────────────
//  INDEX COMMANDS — Chargement des commandes Slash & Menus Contextuels
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const logger = require('../utils/logger');
const { help } = require('./help');
const { botconfig } = require('./botconfig');
const { template } = require('./template');
const { grantplan } = require('./grantplan');
const {
  addTicketContextMenu,
  removeTicketContextMenu,
  addCommand,
  removeCommand
} = require('./tickets/addRemove');
const {
  timeoutContextMenu,
  banContextMenu,
  moderationContextMenu
} = require('./moderationContext');

// Enregistre les boutons de tickets dès le démarrage, pas au premier accès à leur configuration.
require('../features/tickets');

/**
 * Enregistre les commandes actives :
 * - /help : Public pour tous les membres
 * - /botconfig : Réservé aux Administrateurs
 * - /template : Réservé aux Administrateurs
 * - /grantplan : Réservé à l'Owner
 * - /add & /remove : Gestion membres ticket
 * - "Ajouter au ticket" & "Retirer du ticket" : Menus contextuels (clic droit utilisateur / bot)
 *
 * @param {Client} client - L'instance du client Discord
 * @returns {Object} Dictionnaire des commandes actives
 */
function loadAllCommands(client) {
  logger.system('🔄 Chargement des commandes...');

  client.commands.clear();

  const commandList = [
    help,
    botconfig,
    template,
    grantplan,
    addCommand,
    removeCommand,
    addTicketContextMenu,
    removeTicketContextMenu,
    timeoutContextMenu,
    banContextMenu,
    moderationContextMenu
  ];

  for (const cmd of commandList) {
    if (cmd && cmd.data && cmd.execute) {
      client.commands.set(cmd.data.name, cmd);
      logger.debug(`[CommandLoad] Commande chargée : ${cmd.data.name}`);
    }
  }

  logger.system(`✅ ${client.commands.size} commande(s) chargée(s) avec succès.`);
  return client.commands;
}

module.exports = loadAllCommands;
module.exports.loadAllCommands = loadAllCommands;
