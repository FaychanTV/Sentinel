// ─────────────────────────────────────────────────────────────────────────────
//  UTILITAIRE : ANTI-LIEN (Détection, Blocage et Sanctions)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { getAntiRaidConfig, isWhitelisted, isChannelIgnored, recordAntiRaidSanction } = require('../data/antiraid.db');
const { sendSystemLog } = require('./systemLogger');
const logger = require('./logger');

const INVITE_REGEX = /(?:discord\.gg|discord\.com\/invite|discordapp\.com\/invite|dsc\.gg|discord\.me)\/[a-zA-Z0-9-]+/i;
const LINK_REGEX = /(https?:\/\/|ftps?:\/\/|www\.|discord\.gg|discord\.com\/invite|dsc\.gg|discord\.me|[a-zA-Z0-9-]+\.(?:com|net|org|io|gg|fr|co|be|me|tv|app|dev|xyz|store|tech|online|site|info|link|tk|ml|ga|cf|gq|ru|uk|de|us|ca|jp|cn|biz|live|top|pro|vip|club)(?:\/[^\s]*)?|[a-zA-Z0-9-]+\.[a-zA-Z]{2,}\/[^\s]+)/i;

/**
 * Vérifie si un message contient un lien interdit selon la configuration du serveur.
 * Supprime le message, applique la sanction configurée, envoie un avertissement éphémère et enregistre le log.
 * 
 * @param {import('discord.js').Message} message 
 * @param {boolean} isEdit - Indique si le message provient d'une édition
 * @returns {Promise<boolean>} true si un lien a été bloqué
 */
async function checkAndFilterMessageLinks(message, isEdit = false) {
  if (!message.guild || message.author?.bot) return false;

  const botId = message.client?.user?.id;
  const config = await getAntiRaidConfig(botId, message.guild.id);
  if (!config || !config.enabled) return false;

  const antiLinkMode = config.antilink_mode || 'off';
  if (antiLinkMode === 'off') return false;

  if (isChannelIgnored(message.channel, config)) return false;

  // Ignorer les membres whitelistés ou administrateurs
  if (await isWhitelisted(message.member, config, 'chat')) return false;

  const content = (message.content || '').toLowerCase();
  let shouldBlock = false;
  let matchReason = '';

  if (antiLinkMode === 'invites') {
    if (INVITE_REGEX.test(content)) {
      shouldBlock = true;
      matchReason = 'Invitation Discord non autorisée';
    }
  } else if (antiLinkMode === 'all') {
    if (LINK_REGEX.test(content)) {
      shouldBlock = true;
      matchReason = 'Tous les liens sont interdits';
    }
  } else if (antiLinkMode === 'custom') {
    const blockedPrefixes = config.blocked_link_prefixes || [];
    for (const prefix of blockedPrefixes) {
      if (prefix && content.includes(prefix.toLowerCase())) {
        shouldBlock = true;
        matchReason = `Lien/Préfixe interdit : \`${prefix}\``;
        break;
      }
    }
  }

  if (shouldBlock) {
    try {
      if (message.deletable) {
        await message.delete();
      }

      const action = config.antilink_action || 'delete';
      const timeoutMin = config.antispam_timeout_min || 10;
      let sanctionText = 'Message supprimé';

      if (action === 'timeout' && message.member?.moderatable) {
        await message.member.timeout(timeoutMin * 60 * 1000, `Sentinel Anti-Lien : ${matchReason}`).catch(() => {});
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'timeout', duration: `${timeoutMin}m`, reason: `Anti-Lien : ${matchReason}` });
        sanctionText = `Message supprimé + Timeout ${timeoutMin}m`;
      } else if (action === 'kick' && message.member?.kickable) {
        await message.member.kick(`Sentinel Anti-Lien : ${matchReason}`).catch(() => {});
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'kick', reason: `Anti-Lien : ${matchReason}` });
        sanctionText = 'Message supprimé + Kick';
      } else if (action === 'ban' && message.member?.bannable) {
        await message.member.ban({ reason: `Sentinel Anti-Lien : ${matchReason}`, deleteMessageSeconds: 3600 }).catch(() => {});
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'ban', reason: `Anti-Lien : ${matchReason}` });
        sanctionText = 'Message supprimé + Ban';
      }

      const warnMsg = await message.channel.send({
        content: `⚠️ ${message.author}, les liens ne sont pas autorisés dans ce salon !${matchReason && matchReason !== 'Tous les liens sont interdits' ? ` (${matchReason})` : ''}`
      }).catch(() => null);

      if (warnMsg) {
        setTimeout(() => warnMsg.delete().catch(() => {}), 5000);
      }

      await sendSystemLog(message.guild, 'security', {
        title: isEdit ? '🛡️ Anti-Lien : Lien Interdit Détecté (Édition)' : '🛡️ Anti-Lien : Lien Interdit Supprimé',
        color: '#e67e22',
        description: `⚠️ **Message ${isEdit ? 'modifié et supprimé' : 'supprimé'}** : ${message.author} (${message.author?.tag}) a ${isEdit ? 'modifié son message pour inclure' : 'tenté d\'envoyer'} un lien non autorisé.\n\n` +
                    `📍 **Salon :** ${message.channel}\n` +
                    `🔍 **Raison :** ${matchReason}\n` +
                    `⚖️ **Sanction :** ${sanctionText}\n` +
                    `💬 **Contenu :** \`\`\`${(message.content || '').substring(0, 500)}\`\`\``
      });

      return true;
    } catch (err) {
      logger.error('[AntiLink] Erreur lors du blocage de lien :', err.message);
    }
  }

  return false;
}

module.exports = {
  checkAndFilterMessageLinks,
  LINK_REGEX,
  INVITE_REGEX
};
