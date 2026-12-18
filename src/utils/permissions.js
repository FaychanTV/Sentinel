// ─────────────────────────────────────────────────────────────────────────────
//  PERMISSIONS UTILS — Permissions Dynamiques & Héritage Cumulatif
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const db = require('../data/db');
const logger = require('./logger');

/**
 * Helper de parsing JSON sécurisé pour les colonnes de permissions
 * @param {string|Array} data 
 * @returns {Array<string>}
 */
function parseJsonArray(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  try {
    const parsed = JSON.parse(data);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

/**
 * Vérifie si un membre a la permission d'exécuter une commande.
 * 
 * Règles :
 * 1. L'Owner du serveur (guild.ownerId) est immunisé et a un accès total ('*').
 * 2. Dérogation "Administrateur" Discord :
 *    - Tout membre ayant la permission Discord ADMINISTRATOR (déro "admin" cochée sur oui sur l'un de ses rôles)
 *      a systématiquement accès à la configuration du bot (/botconfig), peu importe l'intitulé du rôle.
 * 3. Niveaux Dynamiques (custom_permissions) :
 *    - Calcule la priorité maximale (maxPriority) parmi les rôles du membre.
 *    - Vérifie si la commande n'est pas explicitement refusée dans denied_commands.
 *    - Héritage cumulatif : Accorde l'accès si la commande est autorisée dans son niveau
 *      OU dans n'importe quel niveau de priorité inférieure (priority <= maxPriority).
 * 4. Fallback rétro-compatible sur l'ancien système si custom_permissions n'est pas encore configuré.
 * 
 * @param {import('discord.js').GuildMember} member - Le membre Discord
 * @param {string} commandName - Le nom de la commande (ex: 'clear', 'nick', 'botconfig')
 * @returns {Promise<boolean>} true si autorisé, false sinon
 */
async function hasCommandPermission(member, commandName) {
  if (!member || !member.guild) return false;

  const guild = member.guild;
  const cmd = (commandName || '').toLowerCase().trim();

  // 1. L'Owner du serveur a une immunité absolue et accès à toutes les commandes
  if (member.id === guild.ownerId) {
    return true;
  }

  // 2. Dérogation "Administrateur" Discord :
  // Tout membre possédant la déro "admin" cochée sur oui (Permission ADMINISTRATOR)
  // a obligatoirement accès aux commandes administratives (botconfig, template), peu importe son rôle.
  const hasAdminPerm = Boolean(member.permissions?.has?.(PermissionFlagsBits.Administrator));
  if ((cmd === 'botconfig' || cmd === 'template' || cmd === 'transfer') && hasAdminPerm) {
    return true;
  }

  // 3. Commandes publiques de base (accessibles à tous les membres par défaut)
  const PUBLIC_COMMANDS = ['help', 'ticket', 'plan', 'buy'];
  const isPublic = PUBLIC_COMMANDS.includes(cmd);

  if (!db) {
    return isPublic;
  }

  try {
    // 3. Système de Niveaux Dynamiques & Adaptatifs (custom_permissions)
    const [customRows] = await db.query(
      'SELECT level_id, level_name, priority, role_ids, allowed_commands, denied_commands FROM custom_permissions WHERE guild_id = ? ORDER BY priority ASC',
      [guild.id]
    );

    if (customRows && customRows.length > 0) {
      // Identifier tous les niveaux configurés qui correspondent aux rôles du membre
      const matchedLevels = [];
      for (const row of customRows) {
        const roleIds = parseJsonArray(row.role_ids);
        if (roleIds.some(rId => member.roles.cache.has(rId))) {
          matchedLevels.push(row);
        }
      }

      // Si le membre ne possède aucun rôle staff/permission configuré
      if (matchedLevels.length === 0) {
        return isPublic;
      }

      // Calcul de la priorité maximale du membre
      const memberMaxPriority = Math.max(...matchedLevels.map(lvl => Number(lvl.priority) || 0));

      // Vérification des refus explicites (denied_commands) sur les niveaux actifs du membre
      for (const lvl of matchedLevels) {
        const denied = parseJsonArray(lvl.denied_commands).map(c => c.toLowerCase());
        if (denied.includes('*') || denied.includes(cmd)) {
          return false; // Refus explicite prioritaire
        }
      }

      // Héritage cumulatif : vérifier si la commande est autorisée dans son niveau
      // OU dans tout niveau de priorité inférieure ou égale
      for (const lvl of customRows) {
        const lvlPriority = Number(lvl.priority) || 0;
        if (lvlPriority <= memberMaxPriority) {
          const allowed = parseJsonArray(lvl.allowed_commands).map(c => c.toLowerCase());
          if (allowed.includes('*') || allowed.includes(cmd)) {
            return true;
          }
        }
      }

      // La commande n'a pas été trouvée dans les niveaux hérités
      return isPublic;
    }

    // 4. Rétro-compatibilité : Vérification de la table legacy `permissions` (Umbra style 1 à 9)
    const [permRows] = await db.query(
      'SELECT roleid, commands FROM permissions WHERE guild_id = ?',
      [guild.id]
    );

    if (permRows && permRows.length > 0) {
      let hasLevelsConfigured = false;
      for (const p of permRows) {
        if (p.roleid) {
          hasLevelsConfigured = true;
          if (member.roles.cache.has(p.roleid)) {
            const cmds = parseJsonArray(p.commands).map(c => c.toLowerCase());
            if (cmds.includes('*') || cmds.includes(cmd)) {
              return true;
            }
          }
        }
      }
      if (hasLevelsConfigured) {
        return isPublic;
      }
    }

    // 5. Rétro-compatibilité : Ancienne table `command_permissions`
    const [rows] = await db.query(
      'SELECT role_id FROM command_permissions WHERE guild_id = ? AND command_name = ?',
      [guild.id, cmd]
    );

    if (rows && rows.length > 0) {
      const allowedRoleIds = rows.map(r => r.role_id);
      return member.roles.cache.some(role => allowedRoleIds.includes(role.id));
    }

  } catch (err) {
    logger.error(`[Permissions Utils] Erreur lecture BDD pour commande ${cmd} :`, err);
  }

  // Fallback par défaut
  return isPublic;
}

module.exports = {
  hasCommandPermission,
  parseJsonArray
};
