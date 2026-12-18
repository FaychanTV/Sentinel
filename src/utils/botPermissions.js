const { PermissionsBitField } = require('discord.js');
const logger = require('./logger');

/**
 * Vérifie si le bot possède une liste de permissions dans un salon spécifique.
 * Si le bot possède la permission ADMINISTRATOR globale, cette fonction renverra true.
 * 
 * @param {GuildChannel} channel - Le salon Discord
 * @param {Array<bigint>} requiredPermissions - Les bits de permissions requis (ex: PermissionsBitField.Flags.SendMessages)
 * @returns {boolean} true si le bot a toutes les permissions requises, false sinon
 */
function hasBotPermissions(channel, requiredPermissions = []) {
  if (!channel || !channel.guild) return true; // Pas un salon de serveur

  const botMember = channel.guild.members.me;
  if (!botMember) return false;

  // L'administrateur bypass toutes les restrictions
  if (botMember.permissions.has(PermissionsBitField.Flags.Administrator)) return true;

  const botPermissions = channel.permissionsFor(botMember);
  if (!botPermissions) {
    logger.warn(`[Permissions Bot] Impossible de lire les permissions du bot dans le salon ${channel.name} (${channel.id}).`);
    return false;
  }

  const missing = [];
  for (const perm of requiredPermissions) {
    if (!botPermissions.has(perm)) {
      const permName = Object.keys(PermissionsBitField.Flags).find(key => PermissionsBitField.Flags[key] === perm) || perm.toString();
      missing.push(permName);
    }
  }

  if (missing.length > 0) {
    logger.warn(`[Permissions Bot] Permissions manquantes pour le bot dans ${channel.name} (${channel.id}) : ${missing.join(', ')}`);
    return false;
  }

  return true;
}

module.exports = { hasBotPermissions };
