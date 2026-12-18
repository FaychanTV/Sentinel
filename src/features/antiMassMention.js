// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ANTI-MASS-MENTION (Protection contre les pings de masse)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { sendSystemLog } = require('../utils/systemLogger');
const { getAntiRaidConfig, isWhitelisted, isChannelIgnored, recordAntiRaidSanction } = require('../data/antiraid.db');
const logger = require('../utils/logger');

// Cache anti-spam court pour éviter les alertes en double dans la même milliseconde
const recentViolations = new Set();

/**
 * Analyse un message et applique la sanction si le nombre de mentions dépasse la limite autorisée.
 * 
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true si une infraction a été détectée et traitée
 */
async function handleMassMention(message) {
  if (!message.guild || !message.member || message.author.bot) return false;

  const botId = message.client?.user?.id;
  const config = await getAntiRaidConfig(botId, message.guild.id);
  if (!config || !config.enabled || !config.antispam_enabled) return false;

  if (isChannelIgnored(message.channel, config)) return false;

  if (await isWhitelisted(message.member, config, 'chat')) return false;

  // Calcul du total des pings (membres + rôles + everyone/here)
  const userMentions = message.mentions.users?.size || 0;
  const roleMentions = message.mentions.roles?.size || 0;
  const everyoneMention = message.mentions.everyone ? 1 : 0;
  const totalMentions = userMentions + roleMentions + everyoneMention;

  const maxMentions = config.max_mentions || 5;
  if (maxMentions <= 0) return false;

  if (totalMentions > maxMentions) {
    const violationKey = `${message.guild.id}:${message.author.id}:${Math.floor(Date.now() / 2000)}`;
    if (recentViolations.has(violationKey)) return true;
    recentViolations.add(violationKey);
    setTimeout(() => recentViolations.delete(violationKey), 5000);

    logger.warn(`🚨 [AntiMassMention] Détection de ${totalMentions} mentions par ${message.author.tag} dans #${message.channel.name}`);

    // 1. Suppression immédiate du message
    try {
      if (message.deletable) {
        await message.delete();
      }
    } catch (delErr) {
      logger.error(`[AntiMassMention] Impossible de supprimer le message :`, delErr.message);
    }

    // 2. Avertissement temporaire dans le salon
    try {
      const warnMsg = await message.channel.send({
        content: `⚠️ **Attention ${message.author} !** Les mentions de masse ne sont pas autorisées sur ce serveur (${totalMentions}/${maxMentions} pings).`
      }).catch(() => null);

      if (warnMsg) {
        setTimeout(() => warnMsg.delete().catch(() => {}), 5000);
      }
    } catch (_) {}

    // 3. Application de la sanction
    const reasonText = `Bouclier Anti-Raid : Mentions de masse excessives (${totalMentions} pings, max: ${maxMentions})`;
    let sanctionApplied = 'Aucune';

    const action = config.mass_mention_action || 'timeout';
    const timeoutMin = config.antispam_timeout_min || 10;
    const duration = timeoutMin * 60 * 1000;

    try {
      if (action === 'ban' && message.member.bannable) {
        await message.member.ban({ reason: reasonText, deleteMessageSeconds: 3600 });
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'ban', reason: reasonText });
        sanctionApplied = '🚫 Banni définitivement';
      } else if (action === 'kick' && message.member.kickable) {
        await message.member.kick(reasonText);
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'kick', reason: reasonText });
        sanctionApplied = '🚪 Expulsé du serveur';
      } else if (action === 'demote') {
        const botHighestRole = message.guild.members.me.roles.highest;
        const rolesToRemove = message.member.roles.cache.filter(role =>
          role.id !== message.guild.roles.everyone.id &&
          role.comparePositionTo(botHighestRole) < 0 &&
          !role.managed
        );
        if (rolesToRemove.size > 0) {
          await message.member.roles.remove(rolesToRemove, reasonText);
          await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'strip_roles', reason: reasonText });
          sanctionApplied = `🛡️ Rôles retirés (${rolesToRemove.size} rôles)`;
        }
      } else {
        // timeout par défaut
        if (message.member.moderatable) {
          await message.member.timeout(duration, reasonText);
          await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'timeout', duration: `${timeoutMin}m`, reason: reasonText });
          sanctionApplied = `⏱️ Exclu temporairement (${timeoutMin} min)`;
        } else {
          sanctionApplied = '⚠️ Impossible de mute (Permissions insuffisantes)';
        }
      }
    } catch (punishErr) {
      logger.error(`[AntiMassMention] Erreur sanction :`, punishErr.message);
      sanctionApplied = `❌ Erreur : ${punishErr.message}`;
    }

    // 4. Envoi du log de modération
    await sendSystemLog(message.guild, 'log_moderation', {
      title: '🚨 Anti-Nuke : Mentions de Masse Détectées',
      color: '#e74c3c',
      thumbnail: { url: message.author.displayAvatarURL({ dynamic: true }) },
      description: `⚠️ **Infraction de sécurité** : Un membre a envoyé un nombre excessif de mentions.\n\n` +
                  `• **Membre :** ${message.author} (\`${message.author.tag}\` - \`${message.author.id}\`)\n` +
                  `• **Salon :** ${message.channel} (\`#${message.channel.name}\`)\n` +
                  `• **Mentions détectées :** \`${totalMentions}\` (Limite: \`${maxMentions}\`)\n` +
                  `• **Sanction :** **${sanctionApplied}**\n\n` +
                  `**Extrait du message :**\n\`\`\`\n${message.content.substring(0, 500) || '*Contenu vide*'}\n\`\`\``
    });

    return true;
  }

  return false;
}

module.exports = {
  handleMassMention
};
