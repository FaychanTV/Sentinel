const db = require('./db');
const logger = require('../utils/logger');

async function getTicket(channelId) {
  if (!db) return null;
  const [rows] = await db.query('SELECT * FROM tickets WHERE channel_id = ?', [channelId]);
  if (rows.length === 0) return null;
  return rows[0];
}

async function saveTicket(ticket) {
  if (!db) return;
  const bot_id = ticket.bot_id || ticket.botId || process.env.CLIENT_ID || '';
  const channel_id = ticket.channelId || ticket.channel_id;
  const owner_id = ticket.ownerId || ticket.owner_id;
  const category = ticket.category;
  const is_closed = ticket.isClosed !== undefined ? ticket.isClosed : (ticket.is_closed !== undefined ? ticket.is_closed : 0);
  const claimed_by = ticket.claimedBy || ticket.claimed_by || null;
  const claimed_at = ticket.claimedAt || ticket.claimed_at || null;
  const mirror_channel_id = ticket.mirrorChannelId || ticket.mirror_channel_id || null;
  const created_at = ticket.createdAt || ticket.created_at || Date.now();

  await db.query(
    'INSERT INTO tickets (bot_id, channel_id, owner_id, category, is_closed, claimed_by, claimed_at, mirror_channel_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE owner_id = ?, category = ?, is_closed = ?, claimed_by = ?, claimed_at = ?, mirror_channel_id = ?',
    [
      bot_id, channel_id, owner_id, category, is_closed, claimed_by, claimed_at, mirror_channel_id, created_at,
      owner_id, category, is_closed, claimed_by, claimed_at, mirror_channel_id
    ]
  );
}

async function updateTicket(channelId, updates) {
  if (!db) return;
  const fields = [];
  const values = [];

  const mapping = {
    botId: 'bot_id',
    bot_id: 'bot_id',
    ownerId: 'owner_id',
    owner_id: 'owner_id',
    category: 'category',
    isClosed: 'is_closed',
    is_closed: 'is_closed',
    claimedBy: 'claimed_by',
    claimed_by: 'claimed_by',
    claimedAt: 'claimed_at',
    claimed_at: 'claimed_at',
    mirrorChannelId: 'mirror_channel_id',
    mirror_channel_id: 'mirror_channel_id',
    createdAt: 'created_at',
    created_at: 'created_at'
  };

  for (const [key, value] of Object.entries(updates)) {
    const dbField = mapping[key];
    if (dbField) {
      fields.push(`${dbField} = ?`);
      values.push(value);
    }
  }

  if (fields.length === 0) return;

  values.push(channelId);
  await db.query(`UPDATE tickets SET ${fields.join(', ')} WHERE channel_id = ?`, values);
}

async function getNextTicketNumber(configCount) {
  if (!db) return configCount + 1;
  const [rows] = await db.query('SELECT COUNT(*) as count FROM tickets');
  const count = rows[0].count;
  return Math.max(configCount + 1, count + 1);
}

async function getNextClaimNumber(claimerId) {
  if (!db) return 1;
  const [rows] = await db.query('SELECT COUNT(*) as count FROM tickets WHERE claimed_by = ?', [claimerId]);
  return rows[0].count + 1;
}

async function getOpenTicketsByOwner(userId) {
  if (!db) return [];
  const [rows] = await db.query('SELECT * FROM tickets WHERE owner_id = ? AND is_closed = 0', [userId]);
  return rows;
}

async function getActiveTicketsByClaimer(claimerId) {
  if (!db) return [];
  const [rows] = await db.query('SELECT * FROM tickets WHERE claimed_by = ? AND is_closed = 0', [claimerId]);
  return rows;
}

async function getAllOpenTickets(botId) {
  if (!db) return [];
  if (botId) {
    const [rows] = await db.query(
      'SELECT * FROM tickets WHERE is_closed = 0 AND (bot_id = ? OR bot_id = "") ORDER BY created_at DESC',
      [botId]
    );
    return rows;
  }
  const [rows] = await db.query('SELECT * FROM tickets WHERE is_closed = 0 ORDER BY created_at DESC');
  return rows;
}

// ─────────────────────────────────────────────────────────────────────────────
// CONFIGURATION DÉDIÉE DES TICKETS (TABLE guild_tickets_config & CACHE L1)
// ─────────────────────────────────────────────────────────────────────────────

const ticketsConfigCache = new Map();

const DEFAULT_TICKETS_CONFIG = {
  enabled: 1,
  panel_channel_id: null,
  panel_message_id: null,
  transcript_channel_id: null,
  max_open_per_user: 1,
  require_cgu: 0,
  cgu_text: null,
  categories: {
    'Support': {
      label: 'Support Général',
      ticketName: 'ticket-{number}',
      emoji: '🎫',
      style: 'Primary',
      requireUserInfo: false,
      requireCgu: false,
      claimable: true
    }
  }
};

function parseJsonCategories(val) {
  if (!val) return { ...DEFAULT_TICKETS_CONFIG.categories };
  if (typeof val === 'object' && val !== null) return val;
  try {
    const parsed = JSON.parse(val);
    return typeof parsed === 'object' && parsed !== null ? parsed : { ...DEFAULT_TICKETS_CONFIG.categories };
  } catch (_) {
    return { ...DEFAULT_TICKETS_CONFIG.categories };
  }
}

/**
 * Récupère la configuration des tickets d'un serveur (Cache L1 RAM puis MySQL).
 * Si absente, effectue une migration transparente depuis template.settings.
 */
async function getGuildTicketsConfig(botId, guildId) {
  const bId = botId || '';
  const cacheKey = `${bId}:${guildId}`;

  if (ticketsConfigCache.has(cacheKey)) {
    return ticketsConfigCache.get(cacheKey);
  }

  if (!db) {
    const fallback = { bot_id: bId, guild_id: guildId, ...DEFAULT_TICKETS_CONFIG };
    ticketsConfigCache.set(cacheKey, fallback);
    return fallback;
  }

  try {
    const [rows] = await db.query(
      'SELECT * FROM guild_tickets_config WHERE (bot_id = ? OR bot_id = "") AND guild_id = ? LIMIT 1',
      [bId, guildId]
    );

    if (rows && rows.length > 0) {
      const row = rows[0];
      const parsed = {
        bot_id: row.bot_id || bId,
        guild_id: row.guild_id,
        enabled: Number(row.enabled ?? 1),
        panel_channel_id: row.panel_channel_id || null,
        panel_message_id: row.panel_message_id || null,
        transcript_channel_id: row.transcript_channel_id || null,
        max_open_per_user: Number(row.max_open_per_user ?? 1),
        require_cgu: Number(row.require_cgu ?? 0),
        cgu_text: row.cgu_text || null,
        categories: parseJsonCategories(row.categories_json)
      };
      ticketsConfigCache.set(cacheKey, parsed);
      return parsed;
    }

    // Migration transparente si l'ancienne configuration existe dans guildSettingsCache
    let migratedCategories = { ...DEFAULT_TICKETS_CONFIG.categories };
    let panelChan = null;
    let maxOpen = 1;

    try {
      const { getGuildSettings } = require('../utils/guildSettingsCache');
      const template = await getGuildSettings(guildId);
      if (template?.ticketCategories && Object.keys(template.ticketCategories).length > 0) {
        migratedCategories = template.ticketCategories;
      }
      if (template?.ticketSettings) {
        maxOpen = Number(template.ticketSettings.maxTickets ?? 1);
        panelChan = template.ticketSettings.globalCategory || null;
      }
    } catch (_) {}

    await db.query(
      `INSERT IGNORE INTO guild_tickets_config 
       (bot_id, guild_id, enabled, panel_channel_id, max_open_per_user, categories_json) 
       VALUES (?, ?, 1, ?, ?, ?)`,
      [bId, guildId, panelChan, maxOpen, JSON.stringify(migratedCategories)]
    );

    const newConfig = {
      bot_id: bId,
      guild_id: guildId,
      enabled: 1,
      panel_channel_id: panelChan,
      panel_message_id: null,
      transcript_channel_id: null,
      max_open_per_user: maxOpen,
      require_cgu: 0,
      cgu_text: null,
      categories: migratedCategories
    };

    ticketsConfigCache.set(cacheKey, newConfig);
    return newConfig;

  } catch (err) {
    logger.error(`[TicketsDB] Erreur lecture config (${guildId}) :`, err.message);
    const fallback = { bot_id: bId, guild_id: guildId, ...DEFAULT_TICKETS_CONFIG };
    ticketsConfigCache.set(cacheKey, fallback);
    return fallback;
  }
}

/**
 * Met à jour la configuration des tickets et rafraîchit immédiatement le cache L1.
 */
async function updateGuildTicketsConfig(botId, guildId, partialData) {
  const bId = botId || '';
  const current = await getGuildTicketsConfig(bId, guildId);
  const updated = { ...current, ...partialData };

  const dbCategories = partialData.categories !== undefined 
    ? (typeof partialData.categories === 'string' ? partialData.categories : JSON.stringify(partialData.categories))
    : JSON.stringify(updated.categories);

  if (db) {
    try {
      await db.query(
        `INSERT INTO guild_tickets_config 
         (bot_id, guild_id, enabled, panel_channel_id, panel_message_id, transcript_channel_id, max_open_per_user, require_cgu, cgu_text, categories_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           enabled = VALUES(enabled),
           panel_channel_id = VALUES(panel_channel_id),
           panel_message_id = VALUES(panel_message_id),
           transcript_channel_id = VALUES(transcript_channel_id),
           max_open_per_user = VALUES(max_open_per_user),
           require_cgu = VALUES(require_cgu),
           cgu_text = VALUES(cgu_text),
           categories_json = VALUES(categories_json)`,
        [
          bId,
          guildId,
          updated.enabled,
          updated.panel_channel_id,
          updated.panel_message_id,
          updated.transcript_channel_id,
          updated.max_open_per_user,
          updated.require_cgu,
          updated.cgu_text,
          dbCategories
        ]
      );
    } catch (err) {
      logger.error(`[TicketsDB] Erreur mise à jour config (${guildId}) :`, err.message);
    }
  }

  const cacheKey = `${bId}:${guildId}`;
  const finalObj = {
    ...updated,
    categories: typeof updated.categories === 'string' ? parseJsonCategories(updated.categories) : updated.categories
  };
  ticketsConfigCache.set(cacheKey, finalObj);
  return finalObj;
}

/**
 * Précharge le cache L1 au démarrage
 */
async function preloadTicketsConfig(client) {
  if (!db || !client?.user?.id) return;
  const botId = client.user.id;
  try {
    const [rows] = await db.query(
      'SELECT * FROM guild_tickets_config WHERE bot_id = ? OR bot_id = ""',
      [botId]
    );
    if (rows && rows.length > 0) {
      for (const row of rows) {
        const key = `${botId}:${row.guild_id}`;
        ticketsConfigCache.set(key, {
          bot_id: row.bot_id || botId,
          guild_id: row.guild_id,
          enabled: Number(row.enabled ?? 1),
          panel_channel_id: row.panel_channel_id || null,
          panel_message_id: row.panel_message_id || null,
          transcript_channel_id: row.transcript_channel_id || null,
          max_open_per_user: Number(row.max_open_per_user ?? 1),
          require_cgu: Number(row.require_cgu ?? 0),
          cgu_text: row.cgu_text || null,
          categories: parseJsonCategories(row.categories_json)
        });
      }
      logger.info(`[TicketsDB] 🎫 Cache L1 préchargé pour ${rows.length} serveur(s).`);
    }
  } catch (err) {
    logger.warn('[TicketsDB] Impossible de précharger le cache tickets :', err.message);
  }
}

module.exports = {
  getTicket,
  saveTicket,
  updateTicket,
  getNextTicketNumber,
  getNextClaimNumber,
  getOpenTicketsByOwner,
  getActiveTicketsByClaimer,
  getAllOpenTickets,
  // Fonctions de configuration tickets V2 avec Cache L1
  DEFAULT_TICKETS_CONFIG,
  getGuildTicketsConfig,
  updateGuildTicketsConfig,
  preloadTicketsConfig
};
