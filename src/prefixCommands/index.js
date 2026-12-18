// ─────────────────────────────────────────────────────────────────────────────
//  INDEX PREFIX COMMANDS — Chargement & Routage des commandes prefix (+)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const snipeCmd   = require('./commands/snipe');
const clearCmd   = require('./commands/clear');
const findCmd    = require('./commands/find');
const viewCmd    = require('./commands/view');
const lockCmd    = require('./commands/lock');
const lockallCmd = require('./commands/lockall');
const dragCmd    = require('./commands/drag');
const moveallCmd = require('./commands/moveall');
const muteallCmd = require('./commands/muteall');
const sayCmd     = require('./commands/say');
const nickCmd    = require('./commands/nick');
const statsCmd   = require('./commands/stats');
const topstatsCmd = require('./commands/topstats');
const logsCmd     = require('./commands/logs');
const helpCmd     = require('./commands/help');
const transferCmd = require('./commands/transfer');

const prefixCommands = new Map();

// Enregistrement des commandes et de leurs alias
const commandModules = [
  snipeCmd,
  clearCmd,
  findCmd,
  viewCmd,
  lockCmd,
  lockallCmd,
  dragCmd,
  moveallCmd,
  muteallCmd,
  sayCmd,
  nickCmd,
  statsCmd,
  topstatsCmd,
  logsCmd,
  helpCmd,
  transferCmd
];

for (const mod of commandModules) {
  if (mod && mod.name && mod.execute) {
    prefixCommands.set(mod.name.toLowerCase(), mod);
    if (Array.isArray(mod.aliases)) {
      for (const alias of mod.aliases) {
        prefixCommands.set(alias.toLowerCase(), mod);
      }
    }
  }
}

/**
 * Traite un message et exécute la commande prefix si trouvée.
 * @param {Message} message - Instance du message Discord
 * @param {string} prefix - Préfixe détecté (ex: '+')
 * @returns {Promise<boolean>} true si une commande a été trouvée et exécutée
 */
async function handlePrefixCommand(message, prefix) {
  const content = message.content.slice(prefix.length).trim();
  if (!content) return false;

  const args = content.split(/ +/);
  const commandName = args.shift()?.toLowerCase();
  if (!commandName) return false;

  const command = prefixCommands.get(commandName);
  if (!command) return false;

  // Vérification centralisée des permissions dynamiques Sentinel
  const { hasCommandPermission } = require('../utils/permissions');
  const allowed = await hasCommandPermission(message.member, command.name || commandName);
  if (!allowed) {
    try {
      await message.reply(`❌ Vous n'avez pas la permission d'exécuter la commande **\`${prefix}${commandName}\`**.`);
    } catch (_) {}
    return true;
  }

  try {
    await command.execute(message, args, message.client, commandName);
    return true;
  } catch (err) {
    console.error(`[PrefixCommand] Erreur lors de l'exécution de +${commandName} :`, err);
    try {
      await message.reply(`❌ Une erreur interne est survenue lors de l'exécution de la commande **+${commandName}**.`);
    } catch (_) {}
    return true;
  }
}

module.exports = {
  prefixCommands,
  handlePrefixCommand
};
