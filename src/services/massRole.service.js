// ─────────────────────────────────────────────────────────────────────────────
//  SERVICE MASS ROLE — Attribution ou Retrait massif de rôles (Humains / Bots / Tous)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const logger = require('../utils/logger');
const { sendSystemLog } = require('../utils/systemLogger');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Exécute une opération massive d'attribution ou de retrait de rôle.
 *
 * @param {Object} options
 * @param {Guild} options.guild - Le serveur Discord
 * @param {Role} options.role - Le rôle Discord à attribuer ou retirer
 * @param {('add'|'remove')} options.action - L'action à réaliser
 * @param {('humans'|'bots'|'all')} options.target - La cible de l'opération
 * @param {GuildMember} options.executorMember - Le membre exécutant l'action
 * @returns {Promise<{success: boolean, error?: string, total?: number, modified?: number, failed?: number, durationSeconds?: string}>}
 */
async function executeMassRole(optionsOrGuild, roleArg, actionArg, targetArg, executorMemberArg) {
  let guild, role, action, target, executorMember;
  if (optionsOrGuild && optionsOrGuild.guild) {
    guild = optionsOrGuild.guild;
    role = optionsOrGuild.role;
    action = optionsOrGuild.action;
    target = optionsOrGuild.target || 'humans';
    executorMember = optionsOrGuild.executorMember;
  } else {
    guild = optionsOrGuild;
    role = roleArg;
    action = actionArg;
    target = targetArg || 'humans';
    executorMember = executorMemberArg;
  }
  target = target || 'humans';

  if (!guild || !guild.members) {
    return { success: false, error: "Serveur Discord invalide ou inaccessible." };
  }

  const start = Date.now();

  // 1. Vérification des permissions du bot
  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageRoles)) {
    return {
      success: false,
      error: "Le bot ne possède pas la permission `Gérer les rôles` (ManageRoles) sur ce serveur."
    };
  }

  // 2. Vérification de la validité du rôle
  if (!role) {
    return { success: false, error: "Rôle invalide ou introuvable." };
  }

  if (role.id === guild.id) {
    return { success: false, error: "Impossible de modifier le rôle `@everyone`." };
  }

  if (role.managed) {
    return { success: false, error: "Ce rôle est géré par une intégration externe ou une application Discord et ne peut pas être modifié manuellement." };
  }

  // 3. Vérification de la hiérarchie du rôle du bot
  if (botMember.roles.highest.comparePositionTo(role) <= 0) {
    return {
      success: false,
      error: `Le rôle du bot (${botMember.roles.highest.name}) est inférieur ou égal au rôle cible (**${role.name}**). Veuillez placer le rôle du bot plus haut dans les paramètres du serveur.`
    };
  }

  // 4. Vérification de la hiérarchie de l'exécuteur
  if (executorMember && executorMember.roles && executorMember.roles.highest && executorMember.id !== guild.ownerId) {
    if (executorMember.roles.highest.comparePositionTo(role) <= 0) {
      return {
        success: false,
        error: `Votre rôle le plus élevé est inférieur ou égal au rôle cible (**${role.name}**).`
      };
    }
  }

  // 5. Chargement de tous les membres du serveur
  logger.info(`[MassRole] Récupération de tous les membres pour l'action ${action.toUpperCase()} sur ${guild.name}...`);
  let allMembers;
  try {
    allMembers = await guild.members.fetch({ force: false });
  } catch (fetchErr) {
    logger.error(`[MassRole] Erreur lors du fetch des membres :`, fetchErr.message);
    allMembers = guild.members.cache;
  }

  // 6. Filtrage des membres ciblés
  let targetMembers = allMembers.filter(member => {
    if (target === 'humans') return !member.user.bot;
    if (target === 'bots') return member.user.bot;
    return true; // 'all'
  });

  // Filtrage selon l'action souhaitée
  if (action === 'add') {
    targetMembers = targetMembers.filter(member => !member.roles.cache.has(role.id));
  } else if (action === 'remove') {
    targetMembers = targetMembers.filter(member => member.roles.cache.has(role.id));
  } else {
    return { success: false, error: "Action non reconnue (doit être 'add' ou 'remove')." };
  }

  const total = targetMembers.size;
  if (total === 0) {
    const actionLabel = action === 'add' ? 'déjà possédé par tous les membres éligibles' : 'déjà absent pour tous les membres éligibles';
    return {
      success: true,
      total: 0,
      modified: 0,
      failed: 0,
      durationSeconds: '0',
      message: `Aucun membre à modifier (le rôle **${role.name}** est ${actionLabel}).`
    };
  }

  logger.info(`[MassRole] Début de l'opération : ${action.toUpperCase()} pour ${total} membre(s) [Cible: ${target}] sur ${guild.name}`);

  let modified = 0;
  let failed = 0;

  // 7. Traitement cadencé par lot avec temporisation anti-rate limit Discord
  for (const [, member] of targetMembers) {
    try {
      if (action === 'add') {
        await member.roles.add(role, `Mass Role (${action}) par ${executorMember ? executorMember.user.tag : 'Admin'}`);
      } else {
        await member.roles.remove(role, `Mass Role (${action}) par ${executorMember ? executorMember.user.tag : 'Admin'}`);
      }
      modified++;
    } catch (err) {
      failed++;
      logger.warn(`[MassRole] Échec pour ${member.user.tag} (${member.id}) : ${err.message}`);
    }

    // Temporisation de 150 ms entre chaque requête pour respecter les quotas Discord API
    await sleep(150);
  }

  const durationSeconds = ((Date.now() - start) / 1000).toFixed(1);
  logger.info(`[MassRole] Terminé pour ${guild.name} en ${durationSeconds}s : ${modified} modifiés, ${failed} échecs.`);

  // 8. Journalisation système
  const targetLabel = target === 'humans' ? 'Humains uniquement' : (target === 'bots' ? 'Bots uniquement' : 'Tous les membres');
  const actionLabel = action === 'add' ? 'Attribution Massive' : 'Retrait Massif';

  try {
    await sendSystemLog(guild, 'log_serveur', {
      title: `👥 Mass Role — ${actionLabel}`,
      color: action === 'add' ? '#2ecc71' : '#e74c3c',
      description:
        `• **Action :** ${action === 'add' ? '➕ Ajout de rôle' : '➖ Retrait de rôle'}\n` +
        `• **Rôle concerné :** ${role} (\`${role.name}\` - \`${role.id}\`)\n` +
        `• **Cible :** \`${targetLabel}\`\n` +
        `• **Membres modifiés :** \`${modified} / ${total}\`\n` +
        (failed > 0 ? `• **Échecs :** \`${failed}\`\n` : '') +
        `• **Durée :** \`${durationSeconds}s\`\n` +
        `• **Exécuté par :** ${executorMember ? `${executorMember} (\`${executorMember.user.tag}\`)` : 'Système'}`
    });
  } catch (_) {}

  return {
    success: true,
    total,
    modified,
    failed,
    durationSeconds
  };
}

module.exports = {
  executeMassRole
};
