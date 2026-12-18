// ─────────────────────────────────────────────────────────────────────────────
//  HIERARCHY CHECK — Protection contre le Ciblage Hiérarchique
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('../data/db');
const logger = require('./logger');

/**
 * Calcule la priorité hiérarchique maximale d'un membre sur un serveur Discord.
 * - Propriétaire du serveur (Owner) : Priorité absolue (Infinity)
 * - Niveaux personnalisés (table custom_permissions) : Priorité max parmi ses rôles associés
 * - Membre standard sans niveau configuré : 0
 * 
 * @param {import('discord.js').GuildMember} member - Le membre Discord
 * @returns {Promise<number>} La valeur numérique de priorité
 */
async function getMemberPriority(member) {
  if (!member || !member.guild) return 0;

  // L'Owner du serveur possède toujours une priorité absolue
  if (member.id === member.guild.ownerId) {
    return Infinity;
  }

  // SEC-04 : Les Administrateurs natifs Discord bénéficient toujours de la priorité maximale absolue
  const { PermissionFlagsBits } = require('discord.js');
  if (member.permissions && member.permissions.has(PermissionFlagsBits.Administrator)) {
    return Infinity;
  }

  if (!db) {
    return member.roles?.highest?.position ?? 0;
  }

  try {
    const [rows] = await db.query(
      'SELECT priority, role_ids FROM custom_permissions WHERE guild_id = ? ORDER BY priority DESC',
      [member.guild.id]
    );

    if (!rows || rows.length === 0) {
      // Fallback sur la position brute des rôles Discord si aucune règle n'est enregistrée
      return member.roles?.highest?.position ?? 0;
    }

    let maxPriority = 0;
    let hasMatchedRole = false;

    for (const row of rows) {
      let roleIds = [];
      try {
        roleIds = typeof row.role_ids === 'string' ? JSON.parse(row.role_ids) : (row.role_ids || []);
      } catch (_) {
        roleIds = [];
      }

      if (Array.isArray(roleIds) && roleIds.some(rId => member.roles.cache.has(rId))) {
        hasMatchedRole = true;
        if (row.priority > maxPriority) {
          maxPriority = row.priority;
        }
      }
    }

    return hasMatchedRole ? maxPriority : 0;
  } catch (err) {
    logger.error(`[HierarchyCheck] Erreur calcul priorité pour membre ${member.id} :`, err);
    return member.roles?.highest?.position ?? 0;
  }
}

/**
 * Vérifie si un exécuteur possède le niveau hiérarchique suffisant pour cibler un autre membre.
 * (kick, ban, timeout/mute, nick, drag, etc.)
 * 
 * Règles :
 * 1. L'Owner du serveur ne peut JAMAIS être ciblé.
 * 2. L'Owner du serveur peut cibler n'importe quel membre.
 * 3. Un membre ne peut pas se cibler lui-même.
 * 4. L'exécuteur ne peut cibler un membre QUE SI executorPriority > targetPriority.
 * 
 * @param {import('discord.js').GuildMember} executor - Le membre initiateur de l'action
 * @param {import('discord.js').GuildMember} target - Le membre ciblé
 * @returns {Promise<{ canTarget: boolean, reason?: string, executorPriority: number, targetPriority: number }>}
 */
async function canTargetMember(executor, target) {
  if (!executor || !target) {
    return {
      canTarget: false,
      reason: 'Membre ou exécuteur invalide.',
      executorPriority: 0,
      targetPriority: 0
    };
  }

  const guild = executor.guild;
  if (!guild) {
    return {
      canTarget: false,
      reason: 'Serveur introuvable.',
      executorPriority: 0,
      targetPriority: 0
    };
  }

  // 1. Auto-ciblage interdit
  if (executor.id === target.id) {
    return {
      canTarget: false,
      reason: 'Vous ne pouvez pas effectuer cette action de modération sur vous-même.',
      executorPriority: 0,
      targetPriority: 0
    };
  }

  // 2. Protection absolue du Propriétaire du serveur
  if (target.id === guild.ownerId) {
    return {
      canTarget: false,
      reason: 'Le propriétaire du serveur ne peut jamais être ciblé par une sanction ou action de modération.',
      executorPriority: 0,
      targetPriority: Infinity
    };
  }

  // 3. Le Propriétaire du serveur peut cibler n'importe qui
  if (executor.id === guild.ownerId) {
    const targetPriority = await getMemberPriority(target);
    return {
      canTarget: true,
      executorPriority: Infinity,
      targetPriority
    };
  }

  // 4. Calcul des priorités hiérarchiques respectives
  const executorPriority = await getMemberPriority(executor);
  const targetPriority = await getMemberPriority(target);

  // 5. Règle stricte : executorPriority > targetPriority
  if (executorPriority <= targetPriority) {
    const targetLabel = targetPriority === Infinity ? 'Owner' : targetPriority;
    return {
      canTarget: false,
      reason: `Hiérarchie insuffisante : la priorité de la cible (${targetLabel}) est supérieure ou égale à la vôtre (${executorPriority}).`,
      executorPriority,
      targetPriority
    };
  }

  // 6. Si les deux ont une priorité 0 (aucun rôle staff dans custom_permissions),
  // on vérifie en plus la position native des rôles Discord
  if (executorPriority === 0 && targetPriority === 0) {
    const execPos = executor.roles?.highest?.position ?? 0;
    const targetPos = target.roles?.highest?.position ?? 0;
    if (execPos <= targetPos) {
      return {
        canTarget: false,
        reason: 'Hiérarchie Discord insuffisante : le rôle de la cible est supérieur ou égal au vôtre.',
        executorPriority,
        targetPriority
      };
    }
  }

  return {
    canTarget: true,
    executorPriority,
    targetPriority
  };
}

module.exports = {
  canTargetMember,
  getMemberPriority
};
