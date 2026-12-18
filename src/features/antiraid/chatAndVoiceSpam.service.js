// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ANTI-SPAM COMPORTEMENTAL (TEXTE MULTI-SALONS & ANTI-HOP VOCAL)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const logger = require('../../utils/logger');
const { getAntiRaidConfig, isWhitelisted, isChannelIgnored, recordAntiRaidSanction } = require('../../data/antiraid.db');
const { sendSystemLog } = require('../../utils/systemLogger');

// Suivi des messages par utilisateur (userId -> Array<{ timestamp, channelId, content }>)
const userMessageHistory = new Map();

// Suivi des avertissements pour l'escalade progressive (guildId:userId -> { count, expiresAt })
const userSpamWarnings = new Map();

// Suivi des sauts vocaux (guildId:userId -> Array<number>)
const userVoiceHops = new Map();

/**
 * Calcule le coefficient de Dice (similarité de bigrammes entre 0 et 100)
 */
function getDiceSimilarity(str1, str2) {
  const s1 = str1.replace(/\s+/g, '').toLowerCase();
  const s2 = str2.replace(/\s+/g, '').toLowerCase();

  if (s1 === s2) return 100;
  if (s1.length < 2 || s2.length < 2) return 0;

  const getBigrams = (str) => {
    const bigrams = new Map();
    for (let i = 0; i < str.length - 1; i++) {
      const bigram = str.substring(i, i + 2);
      bigrams.set(bigram, (bigrams.get(bigram) || 0) + 1);
    }
    return bigrams;
  };

  const b1 = getBigrams(s1);
  const b2 = getBigrams(s2);

  let intersection = 0;
  for (const [bigram, count] of b1.entries()) {
    if (b2.has(bigram)) {
      intersection += Math.min(count, b2.get(bigram));
    }
  }

  const total = (s1.length - 1) + (s2.length - 1);
  return Math.round((2.0 * intersection / total) * 100);
}

/**
 * Compte les emojis (Unicode standard + Custom Discord <a?:name:id>)
 */
function countEmojis(content) {
  if (!content) return 0;
  // Custom emojis Discord
  const customMatches = content.match(/<a?:[a-zA-Z0-9_]+:\d+>/g) || [];
  // Unicode emojis courants
  const unicodeRegex = /[\u{1F300}-\u{1F9FF}\u{2600}-\u{26FF}\u{2700}-\u{27BF}\u{1FA00}-\u{1FAFF}]/gu;
  const unicodeMatches = content.match(unicodeRegex) || [];
  return customMatches.length + unicodeMatches.length;
}

/**
 * Analyse et filtre le spam textuel dans messageCreate.
 * 
 * @param {import('discord.js').Message} message 
 * @returns {Promise<boolean>} true si un spam a été neutralisé
 */
async function handleChatSpam(message) {
  if (!message.guild || !message.member || message.author.bot) return false;

  const botId = message.client?.user?.id;
  const config = await getAntiRaidConfig(botId, message.guild.id);

  if (!config.enabled || !config.antispam_enabled) return false;

  if (isChannelIgnored(message.channel, config)) return false;

  // Immunité des membres whitelistés (périmètre 'chat')
  if (await isWhitelisted(message.member, config, 'chat')) {
    return false;
  }

  const now = Date.now();
  const userId = message.author.id;
  const content = message.content || '';

  // 1. Initialiser l'historique utilisateur
  if (!userMessageHistory.has(userId)) {
    userMessageHistory.set(userId, []);
  }
  const history = userMessageHistory.get(userId);

  // Conserver uniquement les messages des 12 dernières secondes
  const recentHistory = history.filter(item => now - item.timestamp < 12000);
  recentHistory.push({ timestamp: now, channelId: message.channel.id, content });
  userMessageHistory.set(userId, recentHistory);

  let violated = false;
  let reason = '';

  // ── A. Vélocité brute (Messages excessifs dans la fenêtre) ───────────────────
  const velocityWindowMs = (config.msgs_window_sec || 4) * 1000;
  const inWindowMsgs = recentHistory.filter(item => now - item.timestamp <= velocityWindowMs);
  if (inWindowMsgs.length > (config.max_msgs_window || 5)) {
    violated = true;
    reason = `Débit excessif (${inWindowMsgs.length} messages en ${config.msgs_window_sec}s)`;
  }

  // ── B. Spam Multi-Salons (Cross-Channel Flood) ──────────────────────────────
  if (!violated) {
    const crossChannels = new Set(recentHistory.filter(i => now - i.timestamp < 6000).map(i => i.channelId));
    if (crossChannels.size > (config.max_cross_channels || 3)) {
      violated = true;
      reason = `Spam multi-salons détecté (${crossChannels.size} salons distincts en moins de 6s)`;
    }
  }

  // ── C. Similarité comportementale entre messages consécutifs ─────────────────
  if (!violated && content.length >= 10 && recentHistory.length >= 2) {
    const previous = recentHistory[recentHistory.length - 2];
    if (previous && previous.content.length >= 10) {
      const similarity = getDiceSimilarity(content, previous.content);
      if (similarity >= (config.similarity_percent || 85)) {
        violated = true;
        reason = `Messages consécutifs quasi-identiques (${similarity}% de similarité)`;
      }
    }
  }

  // ── D. Abus d'Emojis ───────────────────────────────────────────────────────
  if (!violated && config.max_emojis > 0) {
    const emojiCount = countEmojis(content);
    if (emojiCount > config.max_emojis) {
      violated = true;
      reason = `Nombre d'emojis excessif (${emojiCount} > limite: ${config.max_emojis})`;
    }
  }

  // ── E. Abus de Lignes (Flood vertical) ──────────────────────────────────────
  if (!violated && config.max_lines > 0) {
    const lineCount = content.split('\n').length;
    if (lineCount > config.max_lines) {
      violated = true;
      reason = `Nombre de retours à la ligne excessif (${lineCount} > limite: ${config.max_lines})`;
    }
  }

  // ── APPLICATION DE LA SANCTION ─────────────────────────────────────────────
  if (violated) {
    // 1. Suppression immédiate du message indésirable
    let messageDeleted = false;
    if (message.deletable) {
      await message.delete().catch(() => {});
      messageDeleted = true;
    }

    const timeoutMin = Math.max(1, Number(config.antispam_timeout_min || 10));
    let action = config.antispam_action || 'timeout';

    // Escalade progressive : 1er = warn, 2e = timeout, 3e+ = kick
    if (action === 'warn_escalate') {
      const warnKey = `${message.guild.id}:${message.author.id}`;
      const existing = userSpamWarnings.get(warnKey);
      const count = (existing && existing.expiresAt > now) ? existing.count + 1 : 1;
      userSpamWarnings.set(warnKey, { count, expiresAt: now + 30 * 60 * 1000 });
      if (count === 1) action = 'warn';
      else if (count === 2) action = 'timeout';
      else action = 'kick';
    }

    let sanctionApplied = false;
    let sanctionLabel = 'Message supprimé';

    if (action === 'ban' && message.member.bannable) {
      await message.member.ban({ reason: `Sentinel Anti-Spam : ${reason}`, deleteMessageSeconds: 3600 }).catch(() => {});
      await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'ban', reason: `Anti-Spam : ${reason}` });
      sanctionApplied = true;
      sanctionLabel = 'Bannissement + Message supprimé';
    } else if (action === 'kick' && message.member.kickable) {
      await message.member.kick(`Sentinel Anti-Spam : ${reason}`).catch(() => {});
      await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'kick', reason: `Anti-Spam : ${reason}` });
      sanctionApplied = true;
      sanctionLabel = 'Expulsion (Kick) + Message supprimé';
    } else if (action === 'quarantine' && config.quarantine_role_id) {
      const qRole = message.guild.roles.cache.get(config.quarantine_role_id);
      if (qRole) {
        await message.member.roles.add(qRole, `Sentinel Anti-Spam : ${reason}`).catch(() => {});
        await recordAntiRaidSanction({ client: message.client, guild: message.guild, targetId: message.author.id, targetTag: message.author.tag, type: 'quarantine', reason: `Anti-Spam : ${reason}` });
        sanctionApplied = true;
        sanctionLabel = 'Mise en Quarantaine + Message supprimé';
      }
    } else if (action === 'timeout' && message.member.moderatable) {
      try {
        await message.member.timeout(timeoutMin * 60 * 1000, `Sentinel Anti-Spam : ${reason}`);
        sanctionApplied = true;
        sanctionLabel = `Timeout ${timeoutMin} minute(s) + Message supprimé`;
        await recordAntiRaidSanction({
          client: message.client,
          guild: message.guild,
          targetId: message.author.id,
          targetTag: message.author.tag,
          type: 'timeout',
          duration: `${timeoutMin}m`,
          reason: `Anti-Spam : ${reason}`
        });
      } catch (err) {
        logger.warn(`[AntiSpam] Échec du timeout pour ${message.author.tag} : ${err.message}`);
      }
    } else if (action === 'warn') {
      sanctionLabel = 'Avertissement (1ère infraction) + Message supprimé';
    } else {
      logger.warn(`[AntiSpam] Membre ${message.author.tag} non modérable (hiérarchie des rôles ou permissions insuffisantes).`);
    }

    logger.security(`🚨 [AntiSpam] Infraction neutralisée pour ${message.author.tag} dans #${message.channel.name} (${reason}). Sanction: ${sanctionLabel}`);

    // 3. Avertissement temporaire dans le salon
    let warnContent = '';
    if (action === 'warn') {
      warnContent = `⚠️ **Anti-Spam** : <@${message.author.id}>, veuillez ralentir (Avertissement). Motif : *${reason}*.`;
    } else if (sanctionApplied) {
      warnContent = `⚠️ **Anti-Spam** : <@${message.author.id}> sanctionné (**${sanctionLabel}**). Motif : *${reason}*.`;
    } else if (messageDeleted) {
      warnContent = `⚠️ **Anti-Spam** : Message de <@${message.author.id}> supprimé pour spam. Motif : *${reason}*.`;
    } else {
      warnContent = `⚠️ **Anti-Spam** : <@${message.author.id}>, attention au spam ! Motif : *${reason}*.`;
    }

    const warnMsg = await message.channel.send({
      content: warnContent
    }).catch(() => null);

    if (warnMsg) {
      setTimeout(() => warnMsg.delete().catch(() => {}), 6000);
    }

    // 4. Log système (signature correcte: guild, category, embedData)
    sendSystemLog(message.guild, 'security', {
      title: sanctionApplied ? '🚨 Sanction Anti-Spam Appliquée' : '⚠️ Infraction Anti-Spam',
      description: `• **Membre :** <@${message.author.id}> (\`${message.author.tag}\`)\n• **Salon :** <#${message.channel.id}>\n• **Motif :** ${reason}\n• **Sanction :** ${sanctionLabel}`,
      color: sanctionApplied ? '#ED4245' : '#FEE75C'
    }).catch(() => {});

    return true;
  }

  return false;
}

/**
 * Traite les mouvements vocaux rapides (Anti-Hop) dans voiceStateUpdate.
 * 
 * @param {import('discord.js').VoiceState} oldState 
 * @param {import('discord.js').VoiceState} newState 
 * @param {import('discord.js').Client} client 
 */
async function handleVoiceAntiHop(oldState, newState, client) {
  const member = newState.member || oldState.member;
  if (!member || member.user.bot || !newState.guild) return;

  const oldCh = oldState.channelId;
  const newCh = newState.channelId;
  if (oldCh === newCh) return; // Pas de changement de salon

  const botId = client?.user?.id;
  const config = await getAntiRaidConfig(botId, newState.guild.id);

  if (!config.enabled || !config.voice_antihop_enabled) return;

  // Immunité des membres whitelistés (périmètre 'chat')
  if (await isWhitelisted(member, config, 'chat')) return;

  const now = Date.now();
  const key = `${newState.guild.id}:${member.id}`;

  if (!userVoiceHops.has(key)) {
    userVoiceHops.set(key, []);
  }

  const hopWindowSec = Math.max(3, Number(config.voice_antihop_window_sec || 10));
  const hops = userVoiceHops.get(key).filter(t => now - t < hopWindowSec * 1000);
  hops.push(now);
  userVoiceHops.set(key, hops);

  const maxHops = config.voice_max_hops || 5;

  if (hops.length > maxHops) {
    userVoiceHops.delete(key);

    // Déconnexion forcée du salon vocal
    if (newState.channelId) {
      await newState.disconnect('Sentinel Anti-Hop Vocal : Abus de connexions rapides').catch(() => {});
    }

    // Timeout configurable
    const hopTimeoutMin = Math.max(1, Number(config.voice_antihop_timeout_min || 5));
    let hopTimeoutApplied = false;
    if (member.moderatable) {
      try {
        await member.timeout(hopTimeoutMin * 60 * 1000, `Sentinel Anti-Hop Vocal : ${hops.length} sauts en moins de ${hopWindowSec}s`);
        hopTimeoutApplied = true;
        await recordAntiRaidSanction({
          client,
          guild: newState.guild,
          targetId: member.id,
          targetTag: member.user?.tag,
          type: 'timeout',
          duration: `${hopTimeoutMin}m`,
          reason: `Anti-Hop Vocal : ${hops.length} sauts en moins de ${hopWindowSec}s`
        });
      } catch (err) {
        logger.warn(`[AntiHop] Échec timeout pour ${member.user?.tag} : ${err.message}`);
      }
    } else {
      logger.warn(`[AntiHop] Membre ${member.user?.tag} non modérable pour le saut vocal.`);
    }

    logger.security(`🚨 [AntiHop] ${member.user.tag} sanctionné pour spam vocal (${hops.length} sauts/${hopWindowSec}s) sur ${newState.guild.name}. Timeout: ${hopTimeoutApplied}`);

    sendSystemLog(newState.guild, 'security', {
      title: '🎙️ Sanction Anti-Hop Vocal',
      description: `• **Membre :** <@${member.id}> (\`${member.user.tag}\`)\n• **Détection :** ${hops.length} changements de salons vocaux en moins de ${hopWindowSec}s\n• **Sanction :** Déconnexion vocale${hopTimeoutApplied ? ` + Timeout ${hopTimeoutMin} minute(s)` : ' (Timeout non appliqué : hiérarchie insuffisante)'}`,
      color: hopTimeoutApplied ? '#ED4245' : '#FEE75C'
    }).catch(() => {});
  }
}

module.exports = {
  handleChatSpam,
  handleVoiceAntiHop
};
