const { EmbedBuilder } = require('discord.js');
const { getGuildSettings } = require('./guildSettingsCache');
const { sendSystemLog } = require('./systemLogger');
const logger = require('./logger');

// Stockage temporaire des actions glissantes (guildId:actionType:userId -> Array de timestamps)
const actionLogs = new Map();

// Paramètres par défaut si l'Anti-Nuke n'est pas encore configuré
const DEFAULT_ANTINUKE_SETTINGS = {
  enabled: false,
  action: 'demote', // demote, kick, ban
  anti_link_mode: 'off', // off, all, custom
  blocked_link_prefixes: [],
  limits: {
    bans: 3,
    kicks: 3,
    channels_create: 3,
    channels_delete: 3,
    roles_create: 3,
    roles_delete: 3,
    bots: true
  },
  anti_spam_identical: {
    enabled: true,
    max_duplicates: 3, // Nombre max de messages identiques consécutifs autorisés
    time_window: 10,   // Fenêtre glissante en secondes
    action: 'timeout', // timeout, kick, ban, demote, delete_only
    auto_delete: true  // Purger automatiquement les messages identiques
  },
  anti_mass_mention: {
    enabled: true,
    max_mentions: 5,   // Nombre max de pings (utilisateurs + rôles + everyone/here)
    action: 'timeout', // timeout (10 min), kick, ban, demote
    duration: 600000   // 10 minutes par défaut
  },
  bypass_roles: [],
  bypass_users: []
};

/**
 * Récupère les paramètres Anti-Nuke pour un serveur donné.
 * @param {string} guildId 
 * @returns {Promise<Object>}
 */
async function getAntiNukeSettings(guildId) {
  const template = await getGuildSettings(guildId);
  const subLevel = template?.subscription_level || 'free';
  const antinuke = template?.settings?.antinuke || {};

  const spamConfig = {
    ...DEFAULT_ANTINUKE_SETTINGS.anti_spam_identical,
    ...(antinuke.anti_spam_identical || {})
  };

  const massMentionConfig = {
    ...DEFAULT_ANTINUKE_SETTINGS.anti_mass_mention,
    ...(antinuke.anti_mass_mention || {})
  };

  if (subLevel === 'free') {
    // Les serveurs Free utilisent les limites Anti-Nuke d'usine, mais conservent la configuration anti-spam et mass-mention
    return {
      enabled: antinuke.enabled ?? DEFAULT_ANTINUKE_SETTINGS.enabled,
      action: 'demote',
      anti_link_mode: 'off',
      blocked_link_prefixes: [],
      limits: DEFAULT_ANTINUKE_SETTINGS.limits,
      anti_spam_identical: spamConfig,
      anti_mass_mention: massMentionConfig,
      bypass_roles: [],
      bypass_users: []
    };
  }

  if (template && template.settings && template.settings.antinuke) {
    // Fusionner avec les valeurs par défaut pour s'assurer que toutes les propriétés existent
    return {
      enabled: antinuke.enabled ?? DEFAULT_ANTINUKE_SETTINGS.enabled,
      action: antinuke.action ?? DEFAULT_ANTINUKE_SETTINGS.action,
      anti_link_mode: antinuke.anti_link_mode || DEFAULT_ANTINUKE_SETTINGS.anti_link_mode,
      blocked_link_prefixes: antinuke.blocked_link_prefixes || DEFAULT_ANTINUKE_SETTINGS.blocked_link_prefixes,
      limits: {
        ...DEFAULT_ANTINUKE_SETTINGS.limits,
        ...(antinuke.limits || {})
      },
      anti_spam_identical: spamConfig,
      anti_mass_mention: massMentionConfig,
      bypass_roles: antinuke.bypass_roles || [],
      bypass_users: antinuke.bypass_users || []
    };
  }
  return DEFAULT_ANTINUKE_SETTINGS;
}

/**
 * Vérifie si un utilisateur est whitelisté/exempté du système.
 * @param {Guild} guild 
 * @param {GuildMember} member 
 * @param {Object} settings 
 * @returns {boolean}
 */
function isBypassed(guild, member, settings) {
  if (!member) return true;
  if (member.id === guild.client.user.id) return true; // Le bot lui-même
  if (member.id === guild.ownerId) return true; // Le propriétaire du serveur est toujours immunisé

  // Vérification de la liste d'utilisateurs whitelistés
  if (settings.bypass_users.includes(member.id)) return true;

  // Vérification des rôles whitelistés
  const hasBypassRole = member.roles.cache.some(role => settings.bypass_roles.includes(role.id));
  if (hasBypassRole) return true;

  return false;
}

/**
 * Enregistre une action et vérifie si la limite a été dépassée.
 * Si oui, exécute la punition configurée.
 * 
 * @param {Guild} guild 
 * @param {User} executorUser 
 * @param {string} actionType 
 * @returns {Promise<boolean>} - true si la limite a été dépassée et l'utilisateur puni
 */
async function checkLimitExceeded(guild, executorUser, actionType) {
  if (!guild || !executorUser) return false;

  const settings = await getAntiNukeSettings(guild.id);
  if (!settings.enabled) return false;

  const member = await guild.members.fetch(executorUser.id).catch(() => null);
  if (!member || isBypassed(guild, member, settings)) return false;

  const limit = settings.limits[actionType];
  if (limit === undefined) return false;

  const key = `${guild.id}:${actionType}:${executorUser.id}`;
  const now = Date.now();

  if (!actionLogs.has(key)) {
    actionLogs.set(key, []);
  }

  const timestamps = actionLogs.get(key);
  // Nettoyer les actions plus anciennes que 60 secondes (fenêtre glissante)
  const oneMinuteAgo = now - 60000;
  const activeTimestamps = timestamps.filter(t => t > oneMinuteAgo);
  activeTimestamps.push(now);
  actionLogs.set(key, activeTimestamps);

  logger.debug(`[AntiNuke] ${executorUser.tag} action: ${actionType} (${activeTimestamps.length}/${limit})`);

  if (activeTimestamps.length > limit) {
    // Réinitialiser pour éviter les triggers en chaîne pendant la punition
    actionLogs.set(key, []);
    await punishExecutor(guild, member, settings.action, actionType, activeTimestamps.length);
    return true;
  }

  return false;
}

/**
 * Exécute la sanction sur l'exécuteur malveillant.
 * 
 * @param {Guild} guild 
 * @param {GuildMember} member 
 * @param {string} action - demote, kick, ban
 * @param {string} triggerReason 
 * @param {number} actionCount 
 */
async function punishExecutor(guild, member, action, triggerReason, actionCount = 1) {
  const executorUser = member.user;
  logger.warn(`🚨 [AntiNuke] Limite/Infraction détectée pour ${executorUser.tag} sur ${guild.name} (Raison: ${triggerReason}, Actions: ${actionCount})`);

  let punishmentApplied = 'Aucune (Permissions insuffisantes)';
  const labelMap = {
    'bans': 'Bans excessifs',
    'kicks': 'Kicks excessifs',
    'channels_create': 'Création excessive de salons',
    'channels_delete': 'Suppression excessive de salons',
    'roles_create': 'Création excessive de rôles',
    'roles_delete': 'Suppression excessive de rôles',
    'bots': 'Invitation de bot non autorisé',
    'webhooks': 'Création/modification non autorisée de Webhook',
    'privilege_escalation': 'Élévation non autorisée de permissions de rôle',
    'mass_mention': 'Spam de mentions massives'
  };

  const reasonLabel = labelMap[triggerReason] || triggerReason;
  const reasonText = actionCount > 1 
    ? `Bouclier Anti-Nuke : Détection de ${reasonLabel} (${actionCount} actions en 60s)`
    : `Bouclier Anti-Nuke : ${reasonLabel}`;

  // Application de la sanction
  try {
    if (action === 'ban') {
      if (member.bannable) {
        await member.ban({ reason: reasonText });
        punishmentApplied = '🚫 Banni définitivement';
      }
    } else if (action === 'kick') {
      if (member.kickable) {
        await member.kick(reasonText);
        punishmentApplied = '🚪 Expulsé du serveur';
      }
    } else if (action === 'timeout') {
      if (member.moderatable) {
        await member.timeout(10 * 60 * 1000, reasonText);
        punishmentApplied = '⏱️ Exclu temporairement (10 min)';
      }
    } else {
      // Demote : Retirer tous les rôles administratifs configurables
      const botHighestRole = guild.members.me.roles.highest;
      const rolesToRemove = member.roles.cache.filter(role => 
        role.id !== guild.roles.everyone.id && 
        role.comparePositionTo(botHighestRole) < 0 &&
        !role.managed
      );

      if (rolesToRemove.size > 0) {
        await member.roles.remove(rolesToRemove, reasonText);
        punishmentApplied = `🛡️ Rôles retirés (${rolesToRemove.size} rôles)`;
      } else {
        punishmentApplied = '⚠️ Aucun rôle à retirer (Rôles au-dessus du bot)';
      }
    }
  } catch (err) {
    logger.error(`[AntiNuke] Impossible de punir ${executorUser.tag} :`, err.message);
    punishmentApplied = `❌ Erreur : ${err.message}`;
  }

  // 1. Envoyer le log système
  await sendSystemLog(guild, 'log_serveur', {
    title: '🛡️ Déclenchement Bouclier Anti-Nuke',
    color: '#e74c3c',
    description: `⚠️ **Alerte de Sécurité** : Une activité suspecte a été détectée sur le serveur.\n\n` +
                `👤 **Membre / Staff :** ${executorUser} (${executorUser.tag})\n` +
                `🚨 **Détection :** \`${reasonLabel}\`\n` +
                (actionCount > 1 ? `📊 **Volume :** \`${actionCount}\` actions en moins de 60s\n` : '') +
                `⚡ **Sanction configurée :** \`${action.toUpperCase()}\`\n` +
                `🔨 **Résultat :** **${punishmentApplied}**\n` +
                `🆔 **ID :** \`${executorUser.id}\``
  });

  // 2. Alerter le propriétaire en MP
  try {
    const owner = await guild.members.fetch(guild.ownerId);
    if (owner) {
      const dmEmbed = new EmbedBuilder()
        .setTitle(`🚨 ALERTE SÉCURITÉ — ${guild.name}`)
        .setDescription(`Le bouclier **Anti-Nuke** de votre serveur vient de se déclencher face à une infraction ou activité anormale.`)
        .setColor('#ED4245')
        .addFields(
          { name: '👤 Exécuteur', value: `${executorUser.tag} (\`${executorUser.id}\`)`, inline: true },
          { name: '⚡ Détection', value: `${reasonLabel}`, inline: true },
          { name: '🛡️ Sanction Appliquée', value: `**${punishmentApplied}**`, inline: true }
        )
        .setFooter({ text: 'Sentinel • Bouclier Anti-Nuke' })
        .setTimestamp();
      
      await owner.send({ embeds: [dmEmbed] });
    }
  } catch (dmErr) {
    logger.warn(`[AntiNuke] Impossible de notifier le propriétaire ${guild.ownerId} en MP :`, dmErr.message);
  }
}

module.exports = {
  checkLimitExceeded,
  getAntiNukeSettings,
  isBypassed,
  punishExecutor
};
