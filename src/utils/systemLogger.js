// ─────────────────────────────────────────────────────────────────────────────
//  SYSTEM LOGGER V2 — Routeur de Logs Centralisé avec Anti-Rate-Limit Batching
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { EmbedBuilder } = require('discord.js');
const logger = require('./logger');
const { getGuildChannelsConfig, clearChannelConfigKey } = require('../data/channels.db');
const { findChannelByBehavior } = require('./channelResolver');

/**
 * File d'attente de batching par salon Discord
 * Map<channelId, { channel: TextChannel, items: Array<EmbedBuilder> }>
 */
const channelQueues = new Map();
const queueTimers = new Map();
const BATCH_INTERVAL_MS = 1500;
const MAX_EMBEDS_PER_MESSAGE = 10;

/**
 * Formate un objet date en composants exploitables pour la recherche et l'affichage
 */
function formatLogDate(dateInput = new Date()) {
  const now = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const day = String(now.getDate()).padStart(2, '0');
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const year = now.getFullYear();
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');

  return {
    day,
    month,
    year,
    dateFormatted: `${day}/${month}/${year}`,
    timeFormatted: `${hours}:${minutes}:${seconds}`,
    isoDate: `${year}-${month}-${day}`,
    unix: Math.floor(now.getTime() / 1000)
  };
}

/**
 * Envoie les embeds en attente pour un salon donné par paquet de 10
 */
async function flushChannelQueue(channelId) {
  queueTimers.delete(channelId);
  const entry = channelQueues.get(channelId);
  if (!entry || entry.items.length === 0) {
    channelQueues.delete(channelId);
    return;
  }

  const batch = entry.items.splice(0, MAX_EMBEDS_PER_MESSAGE);

  try {
    if (entry.channel && entry.channel.isTextBased()) {
      const embeds = batch.map(item => item.embed);
      const files = batch.flatMap(item => item.files || []);
      await entry.channel.send({ embeds, files });
    }
  } catch (err) {
    logger.error(`[SystemLogger] Échec de l'envoi du batch de logs sur #${entry.channel?.name || channelId} :`, err.message);
  }

  // S'il reste des logs en file d'attente pour ce salon, réarmer le timer pour le paquet suivant
  if (entry.items.length > 0) {
    const nextTimer = setTimeout(() => flushChannelQueue(channelId), BATCH_INTERVAL_MS);
    queueTimers.set(channelId, nextTimer);
  } else {
    channelQueues.delete(channelId);
  }
}

/**
 * Ajoute un embed dans la file d'attente anti-rate-limit d'un salon
 */
function queueLogEmbed(channel, embed, files = []) {
  if (!channel || !embed) return;
  const channelId = channel.id;

  if (!channelQueues.has(channelId)) {
    channelQueues.set(channelId, { channel, items: [] });
  }

  const entry = channelQueues.get(channelId);
  entry.channel = channel; // Actualiser la référence
  entry.items.push({ embed, files });

  if (!queueTimers.has(channelId)) {
    const timer = setTimeout(() => flushChannelQueue(channelId), BATCH_INTERVAL_MS);
    queueTimers.set(channelId, timer);
  }
}

/**
 * Normalise et prépare un EmbedBuilder pour les logs Discord
 */
function buildStandardLogEmbed(guild, category, embedData, dateInfo) {
  if (embedData instanceof EmbedBuilder) {
    return embedData;
  }

  const { dateFormatted, timeFormatted, unix } = dateInfo;
  const embed = new EmbedBuilder();

  if (embedData.title) embed.setTitle(embedData.title);

  // Détection automatique d'ID pour l'index de recherche
  let detectedId = embedData.targetId || embedData.userId || null;
  if (!detectedId && embedData.description) {
    const idMatch = embedData.description.match(/(?:ID(?:\s+\w+)?|\buser|\bmember|\bchannel|\bsalon)\s*[:=]?\s*`?(\d{17,20})`?/i);
    if (idMatch) detectedId = idMatch[1];
  }

  // Formatage de la description avec horodatage indexable (Jour, Mois, Année)
  let fullDesc = embedData.description || '';
  if (!fullDesc.includes(dateFormatted)) {
    const dateBlock = `\n\n📅 **Date :** \`${dateFormatted}\` à \`${timeFormatted}\` • <t:${unix}:F>`;
    fullDesc = fullDesc ? (fullDesc + dateBlock) : `📅 **Date :** \`${dateFormatted}\` à \`${timeFormatted}\` • <t:${unix}:F>`;
  }
  embed.setDescription(fullDesc);

  if (embedData.url) embed.setUrl(embedData.url);
  if (embedData.fields) embed.addFields(embedData.fields);
  if (embedData.thumbnail) embed.setThumbnail(typeof embedData.thumbnail === 'string' ? embedData.thumbnail : embedData.thumbnail.url);
  if (embedData.image) embed.setImage(typeof embedData.image === 'string' ? embedData.image : embedData.image.url);
  if (embedData.author) embed.setAuthor(embedData.author);

  const categoryColors = {
    'SECURITY': '#ED4245',
    'MODERATION': '#E67E22',
    'MESSAGES': '#FEE75C',
    'VOICE': '#5865F2',
    'MEMBERS': '#57F287',
    'SERVER': '#9B59B6'
  };

  embed.setColor(embedData.color || categoryColors[category] || '#2b2d31');

  // Footer standardisé avec date complète (JJ/MM/AAAA) et ID indexables pour la recherche Discord
  let footerText = `📅 ${dateFormatted} ${timeFormatted}`;
  if (detectedId) footerText += ` • ID: ${detectedId}`;
  if (embedData.footer?.text) {
    footerText += ` • ${embedData.footer.text}`;
  } else if (guild?.name) {
    footerText += ` • ${guild.name}`;
  }

  embed.setFooter({
    text: footerText,
    iconURL: embedData.footer?.iconURL || guild?.iconURL() || undefined
  });

  if (embedData.timestamp !== null) {
    embed.setTimestamp(embedData.timestamp ? new Date(embedData.timestamp) : new Date());
  }

  return embed;
}

/**
 * Méthode principale V2 : Envoie un log système dans la catégorie dédiée avec gestion anti-rate-limit.
 * 
 * @param {import('discord.js').Client} client 
 * @param {import('discord.js').Guild} guild 
 * @param {'SECURITY'|'MODERATION'|'MESSAGES'|'VOICE'|'MEMBERS'|'SERVER'} category 
 * @param {Object|EmbedBuilder} embedOrOptions 
 */
async function sendGuildLog(client, guild, category, embedOrOptions) {
  if (!guild || !embedOrOptions) return;

  const validCategory = (category || 'SERVER').toUpperCase();
  const dateInfo = formatLogDate(embedOrOptions.timestamp);

  // 1. Journalisation texte continue signée HMAC SHA-256 dans les fichiers locaux pour la commande +logs
  const title = embedOrOptions?.title || embedOrOptions?.data?.title || `Log ${validCategory}`;
  const desc = (embedOrOptions?.description || embedOrOptions?.data?.description || '').replace(/\n+/g, ' ');
  const sourceFields = embedOrOptions?.fields || embedOrOptions?.data?.fields || [];
  const fieldsText = sourceFields
    .map(field => `${field.name}: ${String(field.value).replace(/\n+/g, ' ')}`)
    .join(' | ');
  const files = embedOrOptions?.files || [];
  const fileNames = files
    .map(file => file?.name || file?.attachment?.name || file?.attachment || '')
    .filter(Boolean)
    .join(', ');
  const transcriptText = fileNames ? ` | Transcription: ${fileNames}` : '';
  logger.logAction('BOT_ACTION', `[${validCategory}] [${dateInfo.dateFormatted} ${dateInfo.timeFormatted}] Sur "${guild.name}" (${guild.id}) - ${title}: ${desc}${fieldsText ? ` | ${fieldsText}` : ''}${transcriptText}`);

  try {
    const botId = client?.user?.id || guild.client?.user?.id || '';
    const channelsConfig = await getGuildChannelsConfig(botId, guild.id);

    // 2. Vérification de l'interrupteur d'activation de la catégorie
    const enableMap = {
      'SECURITY': channelsConfig.enable_security_logs,
      'MODERATION': channelsConfig.enable_moderation_logs,
      'MESSAGES': channelsConfig.enable_messages_logs,
      'VOICE': channelsConfig.enable_voice_logs,
      'MEMBERS': channelsConfig.enable_members_logs,
      'SERVER': channelsConfig.enable_server_logs
    };

    if (enableMap[validCategory] === 0) {
      // Catégorie explicitement désactivée sur ce serveur
      return;
    }

    // 3. Pour la catégorie MESSAGES : vérifier si le salon source est dans les salons ignorés
    if (validCategory === 'MESSAGES') {
      const sourceChannelId = embedOrOptions.sourceChannelId || embedOrOptions.channelId;
      if (sourceChannelId && Array.isArray(channelsConfig.ignored_log_channels)) {
        if (channelsConfig.ignored_log_channels.includes(sourceChannelId)) {
          return; // Salon ignoré
        }
      }
    }

    // 4. Résolution du salon de destination
    const columnMap = {
      'SECURITY': 'log_security_channel_id',
      'MODERATION': 'log_moderation_channel_id',
      'MESSAGES': 'log_messages_channel_id',
      'VOICE': 'log_voice_channel_id',
      'MEMBERS': 'log_members_channel_id',
      'SERVER': 'log_server_channel_id'
    };

    const targetCol = columnMap[validCategory];
    const targetChannelId = channelsConfig?.[targetCol];

    let targetChannel = null;

    if (targetChannelId) {
      targetChannel = guild.channels.cache.get(targetChannelId) || await guild.channels.fetch(targetChannelId).catch(() => null);
      if (!targetChannel) {
        // Salon supprimé de Discord : nettoyage en BDD
        await clearChannelConfigKey(botId, guild.id, targetCol).catch(() => {});
      }
    }

    // Fallback de secours via channelResolver si non configuré
    if (!targetChannel) {
      const behaviorFallbacks = {
        'SECURITY': 'log_security',
        'MODERATION': 'log_moderation',
        'MESSAGES': 'log_messages',
        'VOICE': 'log_vocal',
        'MEMBERS': 'log_membres',
        'SERVER': 'log_serveur'
      };
      targetChannel = await findChannelByBehavior(guild, behaviorFallbacks[validCategory]);
    }

    if (targetChannel && targetChannel.isTextBased()) {
      const embed = buildStandardLogEmbed(guild, validCategory, embedOrOptions, dateInfo);
      // Envoi groupé avec anti-rate-limit batching
      queueLogEmbed(targetChannel, embed, embedOrOptions.files || []);
    }

  } catch (err) {
    logger.error(`[SystemLogger] Erreur lors du routage de log (${validCategory}) :`, err.message);
  }
}

/**
 * Méthode de rétrocompatibilité pour tous les modules existants
 * Mappe l'ancien logKey vers la catégorie unifiée V2
 * Supporte aussi bien (guild, logKey, embedData) que (client, guild, logKey, embedData)
 */
async function sendSystemLog(arg1, arg2, arg3, arg4) {
  let client, guild, logKey, embedData;

  // Si arg1 possède la propriété client ou channels (c'est une Guild)
  if (arg1 && (arg1.client || (arg1.channels && !arg1.guilds))) {
    guild = arg1;
    client = guild.client || arg1;
    logKey = arg2;
    embedData = arg3;
  } else {
    client = arg1;
    guild = arg2;
    logKey = arg3;
    embedData = arg4;
  }

  if (!guild || !embedData) return;

  const keyMap = {
    'log_moderation': 'MODERATION',
    'log_messages': 'MESSAGES',
    'log_vocal': 'VOICE',
    'log_voice': 'VOICE',
    'log_membres': 'MEMBERS',
    'log_members': 'MEMBERS',
    'log_serveur': 'SERVER',
    'log_server': 'SERVER',
    'log_access': 'MEMBERS',
    'log_security': 'SECURITY',
    'log_securite': 'SECURITY',
    'antiraid': 'SECURITY',
    'antinuke': 'SECURITY',
    'honeypot': 'SECURITY'
  };

  const category = keyMap[logKey] || (['SECURITY', 'MODERATION', 'MESSAGES', 'VOICE', 'MEMBERS', 'SERVER'].includes(logKey?.toUpperCase()) ? logKey.toUpperCase() : 'SERVER');
  return await sendGuildLog(client || guild.client, guild, category, embedData);
}

module.exports = {
  sendGuildLog,
  sendSystemLog,
  formatLogDate
};
