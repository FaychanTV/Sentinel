// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ANTI-SPAM DE MESSAGES IDENTIQUES (DOUBLONS / FLOOD)
//  Intégré au bouclier de sécurité Anti-Nuke de Sentinel
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { getAntiNukeSettings, isBypassed } = require('./antiNukeTracker');
const { sendSystemLog } = require('./systemLogger');
const logger = require('./logger');

// Cache glissant en mémoire pour l'anti-spam de messages identiques
// Clé: `${guildId}:${userId}` -> Valeur: Array<{ id: string, channelId: string, normalized: string, timestamp: number }>
const spamHistory = new Map();

// Nettoyage régulier toutes les 5 minutes pour éviter toute fuite mémoire
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [key, list] of spamHistory.entries()) {
    const active = list.filter(item => (now - item.timestamp) < 60000);
    if (active.length === 0) {
      spamHistory.delete(key);
    } else {
      spamHistory.set(key, active);
    }
  }
}, 5 * 60 * 1000);
cleanupInterval.unref();

/**
 * Normalise le contenu d'un message pour comparer les doublons
 * (supprime espaces superflus, casse, etc.)
 * @param {string} text
 * @returns {string}
 */
function normalizeContent(text) {
  if (!text || typeof text !== 'string') return '';
  return text.trim().toLowerCase().replace(/\s+/g, ' ');
}

/**
 * Analyse un message entrant et sanctionne si détection de spam de messages identiques.
 * 
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true si un spam a été neutralisé (permet d'arrêter le traitement)
 */
async function handleDuplicateMessageSpam(message) {
  if (!message.guild || !message.member || message.author.bot) return false;

  // Récupération des paramètres Anti-Nuke du serveur
  const settings = await getAntiNukeSettings(message.guild.id);
  if (!settings || !settings.enabled) return false;

  const spamConfig = settings.anti_spam_identical;
  if (!spamConfig || spamConfig.enabled === false) return false;

  // Vérification des exceptions / whitelist
  if (isBypassed(message.guild, message.member, settings)) return false;

  // Normalisation du contenu textuel ou pièces jointes
  const normalizedText = normalizeContent(message.content);
  let finalComparison = normalizedText;

  if (!finalComparison && message.attachments.size > 0) {
    const attachmentNames = [...message.attachments.values()].map(a => a.name).sort().join(',');
    finalComparison = `[attachment:${attachmentNames}]`;
  } else if (!finalComparison && message.stickers.size > 0) {
    const stickerNames = [...message.stickers.values()].map(s => s.name).sort().join(',');
    finalComparison = `[sticker:${stickerNames}]`;
  }

  // Si le message est totalement vide (impossible à comparer)
  if (!finalComparison) return false;

  const now = Date.now();
  const timeWindowSec = spamConfig.time_window || 10;
  const timeWindowMs  = timeWindowSec * 1000;
  const maxDuplicates = spamConfig.max_duplicates || 3;
  const configuredAction = spamConfig.action || 'timeout';
  const autoDelete = spamConfig.auto_delete !== false;

  const key = `${message.guild.id}:${message.author.id}`;
  const currentList = spamHistory.get(key) || [];

  // Filtrer les messages dans la fenêtre glissante
  const recentMessages = currentList.filter(item => (now - item.timestamp) <= timeWindowMs);

  // Compter les messages strictement identiques
  const identicalMatches = recentMessages.filter(item => item.normalized === finalComparison);
  const totalIdenticalCount = identicalMatches.length + 1; // En comptant le message actuel

  if (totalIdenticalCount >= maxDuplicates) {
    // 🚨 SPAM DÉTECTÉ : Neutralisation immédiate
    logger.warn(`🚨 [AntiSpam] ${message.author.tag} sur "${message.guild.name}" : ${totalIdenticalCount} messages identiques en <${timeWindowSec}s. Sanction: ${configuredAction}`);

    // Vider l'historique utilisateur pour éviter les triggers en chaîne
    spamHistory.delete(key);

    // 1. Suppression du message courant
    await message.delete().catch(() => null);

    // 2. Purge automatique des messages identiques précédents
    if (autoDelete && identicalMatches.length > 0) {
      for (const oldMsg of identicalMatches) {
        try {
          const ch = message.guild.channels.cache.get(oldMsg.channelId);
          if (ch && ch.isTextBased()) {
            const fetched = await ch.messages.fetch(oldMsg.id).catch(() => null);
            if (fetched) await fetched.delete().catch(() => null);
          }
        } catch (_) {}
      }
    }

    // 3. Application de la sanction
    const reasonText = `Bouclier Anti-Nuke : Spam de messages identiques (${totalIdenticalCount} répétitions en ${timeWindowSec}s)`;
    let appliedLabel = 'Aucune';
    const member = message.member;

    try {
      if (configuredAction === 'timeout') {
        const hasAdmin = member.permissions.has(PermissionFlagsBits.Administrator);
        if (member.moderatable && !hasAdmin) {
          // Timeout de 10 minutes (600 000 ms)
          await member.timeout(10 * 60 * 1000, reasonText);
          appliedLabel = '⏳ Mis en exclusion temporaire (Timeout 10 min)';
        } else {
          appliedLabel = '⚠️ Non exclu (Permissions insuffisantes ou Administrateur)';
        }
      } else if (configuredAction === 'kick') {
        if (member.kickable) {
          await member.kick(reasonText);
          appliedLabel = '🚪 Expulsé du serveur (Kick)';
        } else {
          appliedLabel = '⚠️ Non expulsé (Permissions insuffisantes)';
        }
      } else if (configuredAction === 'ban') {
        if (member.bannable) {
          await member.ban({ reason: reasonText, deleteMessageSeconds: 300 });
          appliedLabel = '🚫 Banni définitivement (Ban)';
        } else {
          appliedLabel = '⚠️ Non banni (Permissions insuffisantes)';
        }
      } else if (configuredAction === 'demote') {
        const botHighestRole = message.guild.members.me.roles.highest;
        const rolesToRemove = member.roles.cache.filter(role =>
          role.id !== message.guild.roles.everyone.id &&
          role.comparePositionTo(botHighestRole) < 0 &&
          !role.managed
        );
        if (rolesToRemove.size > 0) {
          await member.roles.remove(rolesToRemove, reasonText);
          appliedLabel = `🛡️ Rétrogradé (${rolesToRemove.size} rôles retirés)`;
        } else {
          appliedLabel = '⚠️ Aucun rôle retirable';
        }
      } else if (configuredAction === 'delete_only') {
        appliedLabel = '🗑️ Suppression des messages (Avertissement)';
      }
    } catch (sanctionErr) {
      logger.error(`[AntiSpam] Erreur sanction ${message.author.tag} :`, sanctionErr.message);
      appliedLabel = `❌ Erreur : ${sanctionErr.message}`;
    }

    // 4. Message d'avertissement temporaire dans le salon
    try {
      const warnMsg = await message.channel.send({
        content: `⚠️ **Anti-Spam** : ${message.author}, le spam de messages identiques est strictement interdit ! (${appliedLabel})`
      }).catch(() => null);

      if (warnMsg) {
        setTimeout(() => warnMsg.delete().catch(() => {}), 6000);
      }
    } catch (_) {}

    // 5. Envoi des logs système
    await sendSystemLog(message.guild, 'log_serveur', {
      title: '🛡️ Anti-Nuke : Spam de Messages Identiques Neutralisé',
      color: '#ED4245',
      description:
        `⚠️ **Détection Anti-Spam** : Un membre a floodé des messages identiques consécutifs.\n\n` +
        `👤 **Membre :** ${message.author} (${message.author.tag})\n` +
        `📍 **Salon :** ${message.channel}\n` +
        `📊 **Volume :** \`${totalIdenticalCount}\` messages identiques en moins de \`${timeWindowSec}s\`\n` +
        `⚡ **Sanction configurée :** \`${configuredAction.toUpperCase()}\`\n` +
        `🔨 **Résultat :** **${appliedLabel}**\n` +
        `💬 **Contenu :** \`\`\`${finalComparison.substring(0, 400)}\`\`\``
    });

    if (configuredAction !== 'delete_only') {
      await sendSystemLog(message.guild, 'log_moderation', {
        title: '🔨 Sanction Automatique Anti-Nuke',
        color: '#e74c3c',
        description:
          `👤 **Membre sanctionné :** ${message.author} (${message.author.tag})\n` +
          `⚡ **Sanction :** ${appliedLabel}\n` +
          `📝 **Raison :** Spam de ${totalIdenticalCount} messages identiques\n` +
          `📍 **Salon :** ${message.channel}`
      });
    }

    return true; // Détection positive : message supprimé et traité
  }

  // Aucun spam : on enregistre le message dans l'historique
  recentMessages.push({
    id: message.id,
    channelId: message.channel.id,
    normalized: finalComparison,
    timestamp: now
  });
  spamHistory.set(key, recentMessages);

  return false;
}

module.exports = {
  handleDuplicateMessageSpam,
  normalizeContent
};
