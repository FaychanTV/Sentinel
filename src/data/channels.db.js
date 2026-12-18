// ─────────────────────────────────────────────────────────────────────────────
//  CHANNELS & LOGS DATABASE ACCESS — Cache L1 & Persistance MySQL
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('./db');
const logger = require('../utils/logger');

// Cache L1 en mémoire vive indexé par `${botId}:${guildId}`
const channelsCache = new Map();

const DEFAULT_CHANNELS_CONFIG = {
  // Salons Fonctionnels Spéciaux
  welcome_channel_id: null,
  leave_channel_id: null,
  honeypot_channel_id: null,
  tempvoice_generator_id: null,
  tempvoice_category_id: null,
  sanction_panel_channel_id: null,
  boost_channel_id: null,
  // Salons de Logs par Catégorie
  log_security_channel_id: null,
  log_moderation_channel_id: null,
  log_messages_channel_id: null,
  log_voice_channel_id: null,
  log_members_channel_id: null,
  log_server_channel_id: null,
  // Interrupteurs d'activation des Logs (1 = ON, 0 = OFF)
  enable_security_logs: 1,
  enable_moderation_logs: 1,
  enable_messages_logs: 1,
  enable_voice_logs: 1,
  enable_members_logs: 1,
  enable_server_logs: 1,
  // Salons Ignorés par les logs de messages
  ignored_log_channels: []
};

/**
 * Normalise un champ JSON en tableau JS d'identifiants
 */
function parseJsonArray(val) {
  if (!val) return [];
  if (Array.isArray(val)) return val;
  try {
    const parsed = JSON.parse(val);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    return [];
  }
}

/**
 * Récupère la configuration des salons pour un serveur donné (avec cache L1).
 * 
 * @param {string} botId 
 * @param {string} guildId 
 * @returns {Promise<Object>}
 */
async function getGuildChannelsConfig(botId, guildId) {
  const safeBotId = botId || '';
  const key = `${safeBotId}:${guildId}`;

  if (channelsCache.has(key)) {
    return channelsCache.get(key);
  }

  const baseConfig = { ...DEFAULT_CHANNELS_CONFIG, bot_id: safeBotId, guild_id: guildId };

  if (!db) {
    channelsCache.set(key, baseConfig);
    return baseConfig;
  }

  try {
    const [rows] = await db.query(
      'SELECT * FROM guild_channels_config WHERE bot_id = ? AND guild_id = ?',
      [safeBotId, guildId]
    );

    if (rows && rows.length > 0) {
      const row = rows[0];
      const merged = {
        ...DEFAULT_CHANNELS_CONFIG,
        ...row,
        enable_security_logs: Number(row.enable_security_logs ?? 1),
        enable_moderation_logs: Number(row.enable_moderation_logs ?? 1),
        enable_messages_logs: Number(row.enable_messages_logs ?? 1),
        enable_voice_logs: Number(row.enable_voice_logs ?? 1),
        enable_members_logs: Number(row.enable_members_logs ?? 1),
        enable_server_logs: Number(row.enable_server_logs ?? 1),
        ignored_log_channels: parseJsonArray(row.ignored_log_channels)
      };
      channelsCache.set(key, merged);
      return merged;
    }

    // Si aucune ligne n'existe, on insère la configuration par défaut
    await db.query(
      `INSERT IGNORE INTO guild_channels_config (bot_id, guild_id) VALUES (?, ?)`,
      [safeBotId, guildId]
    ).catch(() => {});

    channelsCache.set(key, baseConfig);
    return baseConfig;

  } catch (err) {
    logger.error(`[ChannelsDB] Erreur lecture config (${guildId}) :`, err.message);
    channelsCache.set(key, baseConfig);
    return baseConfig;
  }
}

/**
 * Met à jour partiellement la configuration des salons et actualise immédiatement le cache L1.
 * 
 * @param {string} botId 
 * @param {string} guildId 
 * @param {Object} partialData 
 * @returns {Promise<Object>} Configuration complète mise à jour
 */
async function updateGuildChannelsConfig(botId, guildId, partialData) {
  const safeBotId = botId || '';
  const key = `${safeBotId}:${guildId}`;
  const current = await getGuildChannelsConfig(safeBotId, guildId);

  const updated = { ...current, ...partialData };

  if (Array.isArray(updated.ignored_log_channels)) {
    updated.ignored_log_channels = [...new Set(updated.ignored_log_channels.filter(Boolean))];
  }

  if (db) {
    try {
      const allowedCols = [
        'welcome_channel_id', 'leave_channel_id', 'honeypot_channel_id',
        'tempvoice_generator_id', 'tempvoice_category_id', 'sanction_panel_channel_id',
        'boost_channel_id',
        'log_security_channel_id', 'log_moderation_channel_id', 'log_messages_channel_id',
        'log_voice_channel_id', 'log_members_channel_id', 'log_server_channel_id',
        'enable_security_logs', 'enable_moderation_logs', 'enable_messages_logs',
        'enable_voice_logs', 'enable_members_logs', 'enable_server_logs',
        'ignored_log_channels'
      ];

      const columns = [];
      const values = [];

      for (const col of allowedCols) {
        if (col in partialData) {
          columns.push(col);
          let val = partialData[col];
          if (col === 'ignored_log_channels') {
            val = JSON.stringify(Array.isArray(val) ? val : []);
          } else if (col.startsWith('enable_')) {
            val = val ? 1 : 0;
          } else if (val === '' || val === undefined) {
            val = null;
          }
          values.push(val);
        }
      }

      if (columns.length > 0) {
        const insertColumns = ['bot_id', 'guild_id', ...columns];
        const placeholders = insertColumns.map(() => '?').join(', ');
        const updates = columns
          .map(col => `\`${col}\` = VALUES(\`${col}\`)`)
          .join(', ');
        await db.query(
          `INSERT INTO guild_channels_config (${insertColumns.map(col => `\`${col}\``).join(', ')}) ` +
          `VALUES (${placeholders}) ON DUPLICATE KEY UPDATE ${updates}`,
          [safeBotId, guildId, ...values]
        );
      }
    } catch (err) {
      logger.error(`[ChannelsDB] Erreur mise à jour config (${guildId}) :`, err.message);
      throw err;
    }
  }

  channelsCache.set(key, updated);
  return updated;
}

/**
 * Réinitialise une clé de salon spécifique à NULL (BDD + cache RAM)
 * Utile lorsqu'un salon a été supprimé sur Discord.
 * 
 * @param {string} botId 
 * @param {string} guildId 
 * @param {string} keyName 
 */
async function clearChannelConfigKey(botId, guildId, keyName) {
  return await updateGuildChannelsConfig(botId, guildId, { [keyName]: null });
}

/**
 * Précharge la configuration de tous les serveurs du bot au démarrage.
 * 
 * @param {import('discord.js').Client} client 
 */
async function preloadChannelsConfig(client) {
  if (!db || !client?.user) return;

  const botId = client.user.id;
  try {
    const [rows] = await db.query(
      'SELECT * FROM guild_channels_config WHERE bot_id = ? OR bot_id = ""',
      [botId]
    );

    if (rows && rows.length > 0) {
      for (const row of rows) {
        const key = `${botId}:${row.guild_id}`;
        channelsCache.set(key, {
          ...DEFAULT_CHANNELS_CONFIG,
          ...row,
          enable_security_logs: Number(row.enable_security_logs ?? 1),
          enable_moderation_logs: Number(row.enable_moderation_logs ?? 1),
          enable_messages_logs: Number(row.enable_messages_logs ?? 1),
          enable_voice_logs: Number(row.enable_voice_logs ?? 1),
          enable_members_logs: Number(row.enable_members_logs ?? 1),
          enable_server_logs: Number(row.enable_server_logs ?? 1),
          ignored_log_channels: parseJsonArray(row.ignored_log_channels)
        });
      }
      logger.info(`[ChannelsDB] 📋 Cache L1 préchargé pour ${rows.length} serveur(s).`);
    }
  } catch (err) {
    logger.warn('[ChannelsDB] Impossible de précharger le cache des salons :', err.message);
  }
}

module.exports = {
  DEFAULT_CHANNELS_CONFIG,
  getGuildChannelsConfig,
  updateGuildChannelsConfig,
  clearChannelConfigKey,
  preloadChannelsConfig
};
