// ─────────────────────────────────────────────────────────────────────────────
//  GRADE SERVICE — Logique Métier d'Attribution & Retrait de Grades (Packages)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { getGradeByKey, getAllGradeRoleIds } = require('../data/grades.db');
const logger = require('../utils/logger');

/**
 * Attribue un package de rôles (Grade) à un membre du serveur.
 * 
 * @param {import('discord.js').Guild} guild - La guilde Discord
 * @param {import('discord.js').GuildMember} member - Le membre cible
 * @param {string} gradeKey - La clé unique identifiant le grade en BDD
 * @param {Object} [options={}] - Options d'attribution
 * @param {boolean} [options.exclusive=false] - Si true, retire au préalable les rôles des autres grades existants
 * @param {boolean} [options.notify=true] - Si true, envoie une notification en message privé au membre
 * @param {string} [options.customMessage=null] - Message personnalisé pour la notification MP
 * @param {string} [options.reason] - Raison d'audit log Discord
 * @returns {Promise<{
 *   success: boolean,
 *   grade?: { id: number, grade_key: string, name: string, role_ids: string[] },
 *   addedRoles?: Array<{ id: string, name: string }>,
 *   removedRoles?: Array<{ id: string, name: string }>,
 *   skippedRoles?: Array<{ id: string, name?: string, reason: string }>,
 *   dmSent?: boolean,
 *   error?: string
 * }>}
 */
async function assignGrade(guild, member, gradeKey, options = {}) {
  const {
    exclusive = false,
    notify = true,
    customMessage = null,
    reason = `Attribution du grade : ${gradeKey}`
  } = options;

  if (!guild || !member || !gradeKey) {
    return {
      success: false,
      error: "Paramètres manquants : 'guild', 'member' et 'gradeKey' sont obligatoires."
    };
  }

  try {
    // 1. Récupération du grade et de ses rôles depuis MariaDB
    const grade = await getGradeByKey(guild.id, gradeKey);
    if (!grade) {
      return {
        success: false,
        error: `Le grade associé à la clé "${gradeKey}" n'existe pas en base de données pour ce serveur.`
      };
    }

    if (!grade.role_ids || grade.role_ids.length === 0) {
      return {
        success: false,
        error: `Le grade "${grade.name}" (${grade.grade_key}) ne contient aucun rôle configuré.`
      };
    }

    // 2. Vérification des permissions et de la hiérarchie du bot
    const botMember = guild.members.me || await guild.channels.guild?.members?.fetchMe().catch(() => null);
    if (!botMember) {
      return {
        success: false,
        error: "Impossible d'accéder aux informations du bot sur le serveur."
      };
    }

    const botHighestPosition = botMember.roles.highest.position;

    // 3. Filtrage des rôles du grade selon la hiérarchie Discord
    const rolesToAdd = [];
    const skippedRoles = [];

    for (const roleId of grade.role_ids) {
      const role = guild.roles.cache.get(roleId);
      if (!role) {
        skippedRoles.push({ id: roleId, reason: 'Rôle introuvable sur le serveur Discord' });
        continue;
      }

      // Si le rôle est plus haut ou égal au bot dans la hiérarchie Discord
      if (role.position >= botHighestPosition) {
        skippedRoles.push({
          id: role.id,
          name: role.name,
          reason: `Hiérarchie insuffisante : le rôle ${role.name} est supérieur ou égal au rôle du bot.`
        });
        continue;
      }

      // Rôle éligible s'il n'est pas déjà possédé par le membre
      if (!member.roles.cache.has(role.id)) {
        rolesToAdd.push(role);
      }
    }

    // 4. Gestion de l'option exclusive (retirer les rôles des autres grades)
    const rolesToRemove = [];
    if (exclusive) {
      const allGradeRoleIds = await getAllGradeRoleIds(guild.id);
      // Rôles appartenant à d'autres grades et actuellement possédés par le membre
      for (const roleId of allGradeRoleIds) {
        if (!grade.role_ids.includes(roleId) && member.roles.cache.has(roleId)) {
          const role = guild.roles.cache.get(roleId);
          if (role && role.position < botHighestPosition) {
            rolesToRemove.push(role);
          }
        }
      }

      if (rolesToRemove.length > 0) {
        await member.roles.remove(rolesToRemove, `${reason} (Retrait exclusif des anciens grades)`);
      }
    }

    // 5. Ajout des rôles au membre en une seule opération groupée
    if (rolesToAdd.length > 0) {
      await member.roles.add(rolesToAdd, reason);
    }

    // 6. Notification par Message Privé (entourée d'un try/catch pour MP fermés)
    let dmSent = false;
    if (notify) {
      try {
        const text = customMessage || 
          `🎉 Félicitations ! Le grade **${grade.name}** vous a été attribué sur le serveur **${guild.name}** !`;
        await member.send(text);
        dmSent = true;
      } catch (dmError) {
        logger.debug(`[GradeService] Impossible d'envoyer le MP à ${member.user?.tag || member.id} (MP fermés) :`, dmError.message);
        dmSent = false;
      }
    }

    logger.info(`[GradeService] Grade "${grade.name}" (${grade.grade_key}) attribué à ${member.user?.tag || member.id} (${rolesToAdd.length} rôles ajoutés, ${rolesToRemove.length} rôles exclusifs retirés).`);

    return {
      success: true,
      grade,
      addedRoles: rolesToAdd.map(r => ({ id: r.id, name: r.name })),
      removedRoles: rolesToRemove.map(r => ({ id: r.id, name: r.name })),
      skippedRoles,
      dmSent
    };

  } catch (error) {
    logger.error(`[GradeService] Erreur lors de l'attribution du grade "${gradeKey}" à ${member.id} :`, error.message);
    return {
      success: false,
      error: error.message
    };
  }
}

/**
 * Retire tous les rôles associés à un grade pour un membre.
 * 
 * @param {import('discord.js').Guild} guild 
 * @param {import('discord.js').GuildMember} member 
 * @param {string} gradeKey 
 * @param {Object} [options={}]
 * @returns {Promise<{ success: boolean, removedRoles?: Array<{id: string, name: string}>, error?: string }>}
 */
async function removeGrade(guild, member, gradeKey, options = {}) {
  const { reason = `Retrait du grade : ${gradeKey}` } = options;

  if (!guild || !member || !gradeKey) {
    return { success: false, error: "Paramètres invalides." };
  }

  try {
    const grade = await getGradeByKey(guild.id, gradeKey);
    if (!grade) {
      return { success: false, error: `Grade "${gradeKey}" introuvable.` };
    }

    const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
    const botHighestPosition = botMember?.roles?.highest?.position ?? 0;

    const rolesToRemove = [];
    for (const roleId of grade.role_ids) {
      if (member.roles.cache.has(roleId)) {
        const role = guild.roles.cache.get(roleId);
        if (role && role.position < botHighestPosition) {
          rolesToRemove.push(role);
        }
      }
    }

    if (rolesToRemove.length > 0) {
      await member.roles.remove(rolesToRemove, reason);
    }

    return {
      success: true,
      removedRoles: rolesToRemove.map(r => ({ id: r.id, name: r.name }))
    };
  } catch (error) {
    logger.error(`[GradeService] Erreur lors du retrait du grade "${gradeKey}" :`, error.message);
    return { success: false, error: error.message };
  }
}

module.exports = {
  assignGrade,
  removeGrade
};
