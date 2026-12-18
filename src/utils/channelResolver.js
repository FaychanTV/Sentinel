'use strict';

const { getGuildSettings } = require('./guildSettingsCache');
const { getGuildChannelsConfig, clearChannelConfigKey } = require('../data/channels.db');
const logger = require('./logger');

/**
 * Normalise une chaîne pour comparaison insensible à la casse et aux caractères spéciaux
 */
function normalizeName(str) {
  if (!str) return '';
  return str.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
}

/**
 * Mappe un nom de comportement vers la colonne MySQL correspondante dans guild_channels_config
 */
const BEHAVIOR_TO_COLUMN = {
  // Salons fonctionnels
  'welcome_channel': 'welcome_channel_id',
  'welcome': 'welcome_channel_id',
  'leave_channel': 'leave_channel_id',
  'leave': 'leave_channel_id',
  'honeypot': 'honeypot_channel_id',
  'honeypot_channel': 'honeypot_channel_id',
  'tempvoice_generator': 'tempvoice_generator_id',
  'create_vocale': 'tempvoice_generator_id',
  'tempvoice_category': 'tempvoice_category_id',
  'sanction_panel': 'sanction_panel_channel_id',
  'sanctions': 'sanction_panel_channel_id',
  'boost_channel': 'boost_channel_id',
  'boost': 'boost_channel_id',

  // Salons de logs par catégorie
  'log_security': 'log_security_channel_id',
  'security': 'log_security_channel_id',
  'log_moderation': 'log_moderation_channel_id',
  'moderation': 'log_moderation_channel_id',
  'log_messages': 'log_messages_channel_id',
  'messages': 'log_messages_channel_id',
  'log_vocal': 'log_voice_channel_id',
  'log_voice': 'log_voice_channel_id',
  'voice': 'log_voice_channel_id',
  'log_membres': 'log_members_channel_id',
  'log_members': 'log_members_channel_id',
  'members': 'log_members_channel_id',
  'log_serveur': 'log_server_channel_id',
  'log_server': 'log_server_channel_id',
  'log_access': 'log_server_channel_id',
  'server': 'log_server_channel_id'
};

/**
 * Trouve un salon Discord par son comportement (behavior).
 * 1. PRIORITÉ ABSOLUE : Table MySQL guild_channels_config via Cache RAM L1
 * 2. Vérification d'existence sur Discord + Nettoyage automatique en BDD si salon supprimé
 * 3. FALLBACK : Ancien template.settings, template.categories, topics [behavior:XXX], heuristique par nom
 * 
 * @param {import('discord.js').Guild} guild 
 * @param {string} behavior 
 * @returns {Promise<import('discord.js').GuildBasedChannel|null>}
 */
async function findChannelByBehavior(guild, behavior) {
  if (!guild) return null;

  const botId = guild.client?.user?.id || '';
  const colName = BEHAVIOR_TO_COLUMN[behavior];

  // ── 1. VÉRIFICATION PRIORITAIRE DANS GUILD_CHANNELS_CONFIG (CACHE L1) ───────
  if (colName) {
    try {
      const channelsConfig = await getGuildChannelsConfig(botId, guild.id);
      const configuredId = channelsConfig?.[colName];

      if (configuredId) {
        let channel = guild.channels.cache.get(configuredId);
        if (!channel) {
          channel = await guild.channels.fetch(configuredId).catch(() => null);
        }

        if (channel) {
          return channel;
        }

        // Le salon a été supprimé sur Discord : nettoyage automatique de la configuration
        logger.warn(`[ChannelResolver] Salon ${configuredId} (${colName}) introuvable sur ${guild.name}. Remise à NULL automatique.`);
        await clearChannelConfigKey(botId, guild.id, colName).catch(() => {});
      }
    } catch (dbErr) {
      logger.error(`[ChannelResolver] Erreur lecture config pour ${behavior} :`, dbErr.message);
    }
  }

  // ── 2. FALLBACK SECONDAIRE : ANCIEN TEMPLATE & GUILD SETTINGS ────────────────
  const template = await getGuildSettings(guild.id);

  if (template && template.settings) {
    let channelId = template.settings[behavior];
    if (!channelId && behavior === 'clear_channels') channelId = template.settings.clear_channel;

    if (Array.isArray(channelId)) channelId = channelId[0];

    if (channelId) {
      const chan = await guild.channels.fetch(channelId).catch(() => null);
      if (chan) return chan;
    }
  }

  // ── 3. FALLBACK : TEMPLATE.CATEGORIES ───────────────────────────────────────
  if (template && template.categories) {
    for (const cat of template.categories) {
      for (const ch of (cat.channels || [])) {
        if (ch.behavior === behavior) {
          if (ch.discordId) {
            const chan = await guild.channels.fetch(ch.discordId).catch(() => null);
            if (chan) return chan;
          }
          const normTarget = normalizeName(ch.name || '');
          const foundInCache = guild.channels.cache.find(c =>
            normalizeName(c.name) === normTarget
          );
          if (foundInCache) return foundInCache;
        }
      }
    }
  }

  // ── 4. FALLBACK : TAG [behavior:XXX] DANS LES DESCRIPTIONS DE SALONS ─────────
  const tag = `[behavior:${behavior}]`;
  let found = guild.channels.cache.find(c => c.topic && c.topic.includes(tag));
  if (found) return found;

  try {
    const fetchedChannels = await guild.channels.fetch();
    found = fetchedChannels.find(c => c && c.topic && c.topic.includes(tag));
    if (found) return found;
  } catch (_) {}

  // ── 5. FALLBACK : RECHERCHE HEURISTIQUE PAR NOM ──────────────────────────────
  const nameFallbacks = {
    'welcome_channel': ['bienvenue', 'welcome', 'arriver', 'arrivee', 'arrivées'],
    'leave_channel': ['depart', 'départ', 'goodbye', 'bye', 'departs'],
    'honeypot': ['salon-piege', 'honeypot', 'piege'],
    'create_vocale': ['créer-vocal', 'creer-vocal', 'créer vocal', 'creer vocal', 'join-to-create'],
    'log_vocal': ['logs-vocal', 'log-vocal', 'log_vocal', 'logs_vocal'],
    'log_moderation': ['logs-moderation', 'logs-modération', 'log-moderation'],
    'log_messages': ['logs-messages', 'log-messages'],
    'log_serveur': ['logs-serveur', 'log-serveur', 'logs-server'],
    'log_membres': ['logs-membres', 'log-membres', 'logs-members'],
    'log_security': ['logs-securite', 'logs-sécurité', 'log-securite', 'log-security'],
    'log_access': ['logs-acces', 'logs-accès', 'log-access', 'logs-access'],
  };

  const aliases = nameFallbacks[behavior];
  if (aliases) {
    found = guild.channels.cache.find(c => {
      const clean = normalizeName(c.name);
      return aliases.some(alias => clean.includes(normalizeName(alias)));
    });
    if (found) return found;
  }

  return null;
}

module.exports = {
  findChannelByBehavior,
  BEHAVIOR_TO_COLUMN
};
