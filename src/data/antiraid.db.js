// ─────────────────────────────────────────────────────────────────────────────
//  ANTIRAID DATABASE ACCESS — Cache L1 & Persistance MySQL
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('./db');
const logger = require('../utils/logger');
const { PermissionFlagsBits } = require('discord.js');

// Cache L1 en mémoire vive indexé par `${botId}:${guildId}`
const antiraidCache = new Map();

const DEFAULT_ANTIRAID_CONFIG = {
  enabled: 1,
  // Protection des arrivées
  join_raid_enabled: 1,
  join_max_count: 6,
  join_window_sec: 10,
  join_action: 'kick', // 'kick', 'ban', 'timeout', 'quarantine'
  auto_pause_invites: 1,
  pause_duration_min: 30,
  auto_elevate_verification: 0,
  raid_cooldown_min: 10,
  // Filtrage des profils entrants
  min_account_age_days: 3,
  block_default_avatar: 0,
  block_invite_username: 1,
  similar_name_detection: 1,
  suspicious_action: 'captcha', // 'captcha', 'kick', 'ban', 'quarantine'
  // Captcha Visuel
  captcha_mode: 'smart', // 'off', 'smart', 'always'
  captcha_timeout_sec: 180,
  captcha_attempts: 3,
  captcha_fail_action: 'kick', // 'kick', 'ban', 'quarantine'
  captcha_delivery: 'channel_or_dm', // 'channel_or_dm', 'channel_only', 'dm_only'
  quarantine_role_id: null,
  verified_role_id: null,
  captcha_channel_id: null,
  // Anti-Spam & Filtres Chat
  antispam_enabled: 1,
  antispam_action: 'timeout', // 'timeout', 'kick', 'ban', 'quarantine', 'warn_escalate'
  antispam_timeout_min: 10,
  max_msgs_window: 5,
  msgs_window_sec: 4,
  max_cross_channels: 3,
  similarity_percent: 85,
  max_emojis: 12,
  max_lines: 25,
  max_mentions: 5,
  mass_mention_action: 'timeout', // 'timeout', 'kick', 'ban', 'demote'
  antilink_mode: 'off', // 'off', 'invites', 'all', 'custom'
  antilink_action: 'delete', // 'delete', 'timeout', 'kick', 'ban'
  blocked_link_prefixes: [],
  ignored_channels: [],
  voice_antihop_enabled: 1,
  voice_max_hops: 5,
  voice_antihop_window_sec: 10,
  voice_antihop_timeout_min: 5,
  // Anti-Nuke & Auto-Heal
  antinuke_enabled: 1,
  antinuke_action: 'strip_roles', // 'strip_roles', 'ban', 'kick'
  antinuke_max_actions: 3,
  antinuke_window_sec: 10,
  antinuke_block_bots: 1,
  antinuke_block_webhooks: 1,
  antinuke_protect_member_roles: 1,
  antinuke_protect_guild_update: 1,
  antinuke_protect_emojis: 1,
  antinuke_limits: {
    bans: 3,
    kicks: 3,
    channels_delete: 2,
    channels_create: 3,
    roles_delete: 2,
    roles_create: 3,
    emojis_delete: 3
  },
  auto_restore_channels: 1,
  auto_restore_roles: 1,
  emergency_slowmode_sec: 15,
  // Whitelist & Alertes
  alert_channel_id: null,
  whitelisted_users: [],
  whitelisted_roles: [],
  trusted_nuke_users: [],
  trusted_nuke_roles: []
};

/**
 * Normalise un champ JSON en tableau JS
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
 * Récupère la configuration Anti-Raid pour un serveur donné (avec cache L1).
 * 
 * @param {string} botId 
 * @param {string} guildId 
 * @returns {Promise<Object>}
 */
async function getAntiRaidConfig(botId, guildId) {
  const safeBotId = botId || '';
  const key = `${safeBotId}:${guildId}`;

  if (antiraidCache.has(key)) {
    return antiraidCache.get(key);
  }

  const baseConfig = { ...DEFAULT_ANTIRAID_CONFIG, bot_id: safeBotId, guild_id: guildId };

  if (!db) {
    antiraidCache.set(key, baseConfig);
    return baseConfig;
  }

  try {
    const [rows] = await db.query(
      'SELECT * FROM guild_antiraid_config WHERE bot_id = ? AND guild_id = ?',
      [safeBotId, guildId]
    );

    if (rows && rows.length > 0) {
      const row = rows[0];
      let parsedLimits = DEFAULT_ANTIRAID_CONFIG.antinuke_limits;
      if (row.antinuke_limits) {
        try {
          parsedLimits = typeof row.antinuke_limits === 'string' ? JSON.parse(row.antinuke_limits) : row.antinuke_limits;
        } catch (_) {}
      }

      const merged = {
        ...DEFAULT_ANTIRAID_CONFIG,
        ...row,
        enabled: Number(row.enabled),
        join_raid_enabled: Number(row.join_raid_enabled),
        auto_pause_invites: Number(row.auto_pause_invites),
        auto_elevate_verification: Number(row.auto_elevate_verification),
        block_default_avatar: Number(row.block_default_avatar),
        block_invite_username: Number(row.block_invite_username),
        similar_name_detection: Number(row.similar_name_detection),
        antispam_enabled: Number(row.antispam_enabled),
        voice_antihop_enabled: Number(row.voice_antihop_enabled),
        antinuke_enabled: Number(row.antinuke_enabled),
        antinuke_max_actions: Number(row.antinuke_max_actions ?? 3),
        antinuke_window_sec: Number(row.antinuke_window_sec ?? 10),
        antinuke_block_bots: Number(row.antinuke_block_bots ?? 1),
        antinuke_block_webhooks: Number(row.antinuke_block_webhooks ?? 1),
        antinuke_protect_member_roles: Number(row.antinuke_protect_member_roles ?? 1),
        antinuke_protect_guild_update: Number(row.antinuke_protect_guild_update ?? 1),
        antinuke_protect_emojis: Number(row.antinuke_protect_emojis ?? 1),
        antinuke_limits: {
          ...DEFAULT_ANTIRAID_CONFIG.antinuke_limits,
          ...(parsedLimits || {})
        },
        auto_restore_channels: Number(row.auto_restore_channels),
        auto_restore_roles: Number(row.auto_restore_roles),
        blocked_link_prefixes: parseJsonArray(row.blocked_link_prefixes),
        ignored_channels: parseJsonArray(row.ignored_channels),
        whitelisted_users: parseJsonArray(row.whitelisted_users),
        whitelisted_roles: parseJsonArray(row.whitelisted_roles),
        trusted_nuke_users: parseJsonArray(row.trusted_nuke_users),
        trusted_nuke_roles: parseJsonArray(row.trusted_nuke_roles)
      };
      antiraidCache.set(key, merged);
      return merged;
    }

    // Si aucune ligne n'existe, on insère la configuration par défaut
    await db.query(
      `INSERT IGNORE INTO guild_antiraid_config (bot_id, guild_id) VALUES (?, ?)`,
      [safeBotId, guildId]
    ).catch(() => {});

    antiraidCache.set(key, baseConfig);
    return baseConfig;

  } catch (err) {
    logger.error(`[AntiRaidDB] Erreur lecture config (${guildId}) :`, err.message);
    antiraidCache.set(key, baseConfig);
    return baseConfig;
  }
}

/**
 * Met à jour partiellement la configuration Anti-Raid et actualise le cache L1.
 * 
 * @param {string} botId 
 * @param {string} guildId 
 * @param {Object} partialData 
 * @returns {Promise<Object>} Configuration complète mise à jour
 */
async function updateAntiRaidConfig(botId, guildId, partialData) {
  const safeBotId = botId || '';
  const key = `${safeBotId}:${guildId}`;
  const current = await getAntiRaidConfig(safeBotId, guildId);

  const updated = { ...current, ...partialData };

  // Sérialisation propre des tableaux JSON
  const jsonArrayCols = [
    'whitelisted_users',
    'whitelisted_roles',
    'trusted_nuke_users',
    'trusted_nuke_roles',
    'blocked_link_prefixes',
    'ignored_channels'
  ];
  for (const arrCol of jsonArrayCols) {
    if (Array.isArray(updated[arrCol])) {
      updated[arrCol] = [...new Set(updated[arrCol].filter(Boolean))];
    }
  }

  antiraidCache.set(key, updated);

  if (db) {
    try {
      const allowedCols = [
        'enabled', 'join_raid_enabled', 'join_max_count', 'join_window_sec', 'join_action',
        'auto_pause_invites', 'pause_duration_min', 'auto_elevate_verification', 'raid_cooldown_min',
        'min_account_age_days', 'block_default_avatar', 'block_invite_username', 'similar_name_detection',
        'suspicious_action', 'captcha_mode', 'captcha_timeout_sec', 'captcha_attempts',
        'captcha_fail_action', 'captcha_delivery',
        'quarantine_role_id', 'verified_role_id', 'captcha_channel_id',
        'antispam_enabled', 'antispam_action', 'antispam_timeout_min',
        'max_msgs_window', 'msgs_window_sec', 'max_cross_channels',
        'similarity_percent', 'max_emojis', 'max_lines', 'max_mentions', 'mass_mention_action',
        'antilink_mode', 'antilink_action', 'blocked_link_prefixes', 'ignored_channels',
        'voice_antihop_enabled', 'voice_max_hops', 'voice_antihop_window_sec', 'voice_antihop_timeout_min',
        'antinuke_enabled', 'antinuke_action', 'antinuke_max_actions', 'antinuke_window_sec',
        'antinuke_block_bots', 'antinuke_block_webhooks',
        'antinuke_protect_member_roles', 'antinuke_protect_guild_update', 'antinuke_protect_emojis',
        'antinuke_limits', 'auto_restore_channels', 'auto_restore_roles',
        'emergency_slowmode_sec', 'alert_channel_id',
        'whitelisted_users', 'whitelisted_roles', 'trusted_nuke_users', 'trusted_nuke_roles'
      ];

      const setClauses = [];
      const values = [];

      for (const col of allowedCols) {
        if (partialData[col] !== undefined) {
          setClauses.push(`\`${col}\` = ?`);
          let val = partialData[col];
          if (jsonArrayCols.includes(col) || col === 'antinuke_limits') {
            val = JSON.stringify(val);
          }
          values.push(val);
        }
      }

      if (setClauses.length > 0) {
        values.push(safeBotId, guildId);
        await db.query(
          `UPDATE guild_antiraid_config SET ${setClauses.join(', ')} WHERE bot_id = ? AND guild_id = ?`,
          values
        );
      }
    } catch (err) {
      logger.error(`[AntiRaidDB] Erreur mise à jour config (${guildId}) :`, err.message);
    }
  }

  return updated;
}

/**
 * Vérifie si un membre est immunisé (whitelisté) selon le périmètre ('chat', 'join', 'antinuke', 'all').
 *
 * @param {import('discord.js').GuildMember} member
 * @param {Object} [config]
 * @param {'all'|'chat'|'join'|'antinuke'} [scope='all']
 * @returns {Promise<boolean>}
 */
async function isWhitelisted(member, config = null, scope = 'all') {
  if (!member || !member.guild) return true;

  // 1. Propriétaire du serveur
  if (member.id === member.guild.ownerId) return true;

  // 2. Administrateur natif Discord (sauf si on veut un contrôle strict, mais natif = bypass)
  if (member.permissions && member.permissions.has(PermissionFlagsBits.Administrator)) {
    return true;
  }

  // 3. Vérification de priorité hiérarchique Sentinel
  try {
    const { getMemberPriority } = require('../utils/hierarchyCheck');
    const priority = await getMemberPriority(member);
    if (priority === Infinity || priority >= 100) {
      return true;
    }
  } catch (_) {}

  // 4. Listes blanches spécifiques de la config
  const cfg = config || await getAntiRaidConfig(member.client?.user?.id, member.guild.id);
  if (!cfg) return false;

  const trustedNukeUsers = cfg.trusted_nuke_users || [];
  const trustedNukeRoles = cfg.trusted_nuke_roles || [];

  if (scope === 'antinuke') {
    if (trustedNukeUsers.includes(member.id)) return true;
    if (member.roles && member.roles.cache.some(r => trustedNukeRoles.includes(r.id))) return true;
    // Rétrocompatibilité : si aucune liste Anti-Nuke dédiée n'est configurée, on vérifie la whitelist générale
    if (trustedNukeUsers.length === 0 && trustedNukeRoles.length === 0) {
      const whitelistedUsers = cfg.whitelisted_users || [];
      if (whitelistedUsers.includes(member.id)) return true;
      const whitelistedRoles = cfg.whitelisted_roles || [];
      if (member.roles && member.roles.cache.some(r => whitelistedRoles.includes(r.id))) return true;
    }
    return false;
  }

  // Pour 'chat', 'join' ou 'all' : la liste Anti-Nuke + la whitelist chat/modération s'appliquent
  const whitelistedUsers = cfg.whitelisted_users || [];
  if (whitelistedUsers.includes(member.id) || trustedNukeUsers.includes(member.id)) return true;

  const whitelistedRoles = cfg.whitelisted_roles || [];
  if (member.roles && member.roles.cache.some(r => whitelistedRoles.includes(r.id) || trustedNukeRoles.includes(r.id))) {
    return true;
  }

  return false;
}

/**
 * Vérifie si un salon (ou sa catégorie parente) est exclu des filtres chat/spam.
 *
 * @param {import('discord.js').GuildBasedChannel} channel
 * @param {Object} config
 * @returns {boolean}
 */
function isChannelIgnored(channel, config) {
  if (!channel || !config) return false;
  const ignored = config.ignored_channels || [];
  if (ignored.length === 0) return false;
  if (ignored.includes(channel.id)) return true;
  if (channel.parentId && ignored.includes(channel.parentId)) return true;
  return false;
}

/**
 * Persistance d'état Anti-Raid (lockdown, captchas, crise) dans `guild_antiraid_state`
 */
async function getAntiRaidState(botId, guildId, stateKey) {
  if (!db) return null;
  const safeBotId = botId || '';
  try {
    const [rows] = await db.query(
      'SELECT state_value, expires_at FROM guild_antiraid_state WHERE bot_id = ? AND guild_id = ? AND state_key = ?',
      [safeBotId, guildId, stateKey]
    );
    if (!rows || rows.length === 0) return null;
    const row = rows[0];
    if (row.expires_at && Date.now() > Number(row.expires_at)) {
      await deleteAntiRaidState(safeBotId, guildId, stateKey);
      return null;
    }
    return row.state_value ? JSON.parse(row.state_value) : null;
  } catch (err) {
    logger.error(`[AntiRaidDB] Erreur lecture état (${stateKey}) :`, err.message);
    return null;
  }
}

async function setAntiRaidState(botId, guildId, stateKey, value, ttlMs = null) {
  if (!db) return;
  const safeBotId = botId || '';
  const expiresAt = ttlMs ? Date.now() + ttlMs : null;
  try {
    await db.query(
      `INSERT INTO guild_antiraid_state (bot_id, guild_id, state_key, state_value, expires_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE state_value = VALUES(state_value), expires_at = VALUES(expires_at)`,
      [safeBotId, guildId, stateKey, JSON.stringify(value), expiresAt]
    );
  } catch (err) {
    logger.error(`[AntiRaidDB] Erreur sauvegarde état (${stateKey}) :`, err.message);
  }
}

async function deleteAntiRaidState(botId, guildId, stateKey) {
  if (!db) return;
  const safeBotId = botId || '';
  try {
    await db.query(
      'DELETE FROM guild_antiraid_state WHERE bot_id = ? AND guild_id = ? AND state_key = ?',
      [safeBotId, guildId, stateKey]
    );
  } catch (_) {}
}

/**
 * Enregistre une sanction automatique Anti-Raid / Anti-Nuke dans la table MySQL `guild_sanctions`
 * 
 * @param {Object} options
 * @param {import('discord.js').Client} options.client
 * @param {import('discord.js').Guild} options.guild
 * @param {string} options.targetId
 * @param {string} [options.targetTag]
 * @param {'ban'|'kick'|'timeout'|'strip_roles'|'quarantine'} options.type
 * @param {string} options.reason
 * @param {string} [options.duration]
 */
async function recordAntiRaidSanction({ client, guild, targetId, targetTag, type, reason, duration = null }) {
  if (!guild || !targetId) return;

  const botId = client?.user?.id || process.env.CLIENT_ID || '';
  const guildId = guild.id;
  const tag = targetTag || targetId;
  const sanctionType = String(type || 'warn').toLowerCase();
  const sanctionReason = reason || 'Sanction automatique Anti-Raid V2';

  logger.security(`🛡️ [AntiRaid Sanction] ${sanctionType.toUpperCase()} appliqué à ${tag} (${targetId}) sur ${guild.name} : ${sanctionReason}`);

  if (db) {
    try {
      await db.query(
        `INSERT INTO guild_sanctions (bot_id, guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          botId,
          guildId,
          String(targetId),
          String(tag),
          botId,
          'Sentinel Anti-Raid V2',
          sanctionType,
          sanctionReason,
          duration ? String(duration) : null
        ]
      );
    } catch (err) {
      logger.error(`[AntiRaidDB] Erreur enregistrement sanction dans guild_sanctions :`, err.message);
    }
  }
}

module.exports = {
  DEFAULT_ANTIRAID_CONFIG,
  getAntiRaidConfig,
  updateAntiRaidConfig,
  isWhitelisted,
  isChannelIgnored,
  recordAntiRaidSanction,
  getAntiRaidState,
  setAntiRaidState,
  deleteAntiRaidState
};

