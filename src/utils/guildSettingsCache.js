const db = require('../data/db');
const logger = require('./logger');

// Cache contenant les configurations JSON de chaque serveur (guild_id -> template_content JSON)
const cache = new Map();

/**
 * Charge toutes les configurations depuis la base de données au démarrage.
 */
async function initCache() {
  if (!db) {
    logger.warn('[Cache Guild] DB non disponible. Le cache ne sera pas initialisé.');
    return;
  }
  try {
    const [rows] = await db.query('SELECT guild_id, template_content, subscription_level, subscription_expires_at FROM guild_settings');
    cache.clear();
    for (const row of rows) {
      try {
        const parsed = JSON.parse(row.template_content);
        parsed.subscription_level = row.subscription_level || 'free';
        parsed.subscription_expires_at = row.subscription_expires_at || null;
        cache.set(row.guild_id, parsed);
      } catch (err) {
        logger.error(`[Cache Guild] Erreur de parsing JSON pour le serveur ${row.guild_id} :`, err.message);
      }
    }
    logger.debug(`[Cache Guild] Initialisation terminée. ${cache.size} configurations de serveur(s) chargées en mémoire.`);
  } catch (err) {
    logger.error('[Cache Guild] Erreur lors de l\'initialisation du cache :', err.message);
  }
}

/**
 * Récupère la configuration d'un serveur depuis la mémoire.
 * Si non présente en cache, tente de la lire depuis la base de données.
 * 
 * @param {string} guildId 
 * @returns {Object|null}
 */
async function getGuildSettings(guildId) {
  if (cache.has(guildId)) {
    return cache.get(guildId);
  }
  
  if (db) {
    try {
      const [rows] = await db.query('SELECT template_content, subscription_level, subscription_expires_at FROM guild_settings WHERE guild_id = ?', [guildId]);
      if (rows.length > 0) {
        const parsed = JSON.parse(rows[0].template_content);
        parsed.subscription_level = rows[0].subscription_level || 'free';
        parsed.subscription_expires_at = rows[0].subscription_expires_at || null;
        cache.set(guildId, parsed);
        return parsed;
      }
    } catch (err) {
      logger.error(`[Cache Guild] Erreur de récupération pour le serveur ${guildId} :`, err.message);
    }
  }
  return null;
}

/**
 * Met à jour le cache mémoire pour un serveur spécifique (à appeler lors de l'enregistrement en DB).
 * 
 * @param {string} guildId 
 * @param {Object|string} content 
 */
function updateGuildSettings(guildId, content) {
  try {
    const parsed = typeof content === 'string' ? JSON.parse(content) : content;
    cache.set(guildId, parsed);
    logger.debug(`[Cache Guild] Configuration mise à jour en cache pour le serveur ${guildId}.`);
  } catch (err) {
    logger.error(`[Cache Guild] Erreur lors du rafraîchissement du cache pour ${guildId} :`, err.message);
  }
}

async function saveGuildSettings(guildId, content, botId = null) {
  try {
    const parsed = typeof content === 'string' ? JSON.parse(content) : content;
    const contentStr = JSON.stringify(parsed);

    // ── Mise à jour du cache mémoire EN PREMIER (toujours, même si DB est KO) ──
    cache.set(guildId, parsed);

    if (db) {
      const resolvedBotId = botId || parsed.bot_id || process.env.CLIENT_ID || '';
      const subLevel = parsed.subscription_level || 'free';
      const expiresAt = parsed.subscription_expires_at || null;
      await db.query(
        'INSERT INTO guild_settings (bot_id, guild_id, template_content, subscription_level, subscription_expires_at) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE template_content = ?, subscription_level = ?, subscription_expires_at = ?',
        [resolvedBotId, guildId, contentStr, subLevel, expiresAt, contentStr, subLevel, expiresAt]
      );
    }
    logger.debug(`[Cache Guild] Configuration mise à jour en cache et BDD pour le serveur ${guildId}.`);
    return true;
  } catch (err) {
    logger.error(`[Cache Guild] Erreur lors de l'enregistrement de la config pour ${guildId} :`, err.message);
    // Le cache est déjà mis à jour — la session continue normalement
    return false;
  }
}

/**
 * Synchronise le plan d'abonnement d'un serveur en vérifiant les rôles du propriétaire
 * sur le serveur principal de Gayr's Umbra.
 * Met à jour la BDD et le cache si le plan a changé.
 *
 * @param {Client} client - Instance Discord.js
 * @param {Guild}  guild  - Serveur client à synchroniser
 * @returns {Promise<'free'|'premium'|'gold'>}
 */
async function syncSubscriptionLevel(client, guild) {
  try {
    const { resolveSubscriptionLevel } = require('./subscriptionResolver');
    const current = await getGuildSettings(guild.id);
    const level = await resolveSubscriptionLevel(client, guild, current);

    // Protection anti-downgrade : si le serveur a un plan payant (Gold ou Premium)
    // et que sa date d'expiration n'est pas dépassée (ou est permanente / null),
    // NE JAMAIS le rétrograder en 'free' au démarrage du bot !
    if (current && (current.subscription_level === 'gold' || current.subscription_level === 'premium')) {
      const expiresAt = current.subscription_expires_at;
      const isExpired = expiresAt && new Date(expiresAt) <= new Date();
      if (!isExpired && level === 'free') {
        logger.warn(`[SubscriptionSync] Protection active pour ${guild.name} (${guild.id}) : conservation du plan ${current.subscription_level.toUpperCase()} (anti-downgrade).`);
        return current.subscription_level;
      }
    }

    if (current && current.subscription_level === level) return level;

    // Mettre à jour en BDD et en cache
    if (db) {
      await db.query(
        'INSERT INTO guild_settings (guild_id, template_content, subscription_level) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE subscription_level = ?',
        [guild.id, current ? JSON.stringify(current) : '{}', level, level]
      );
    }
    if (current) {
      current.subscription_level = level;
      cache.set(guild.id, current);
    }
    logger.info(`[SubscriptionSync] Serveur ${guild.id} → plan mis à jour : ${level}`);
    return level;
  } catch (err) {
    logger.error('[SubscriptionSync] Erreur lors de la synchronisation du plan :', err.message);
    const fallback = cache.get(guild?.id);
    return fallback?.subscription_level || 'free';
  }
}

/**
 * Met à jour uniquement la structure Discord d'un template (roles, categories, channels)
 * en conservant intacts tous les réglages métier du bot (clé settings existante).
 * 
 * @param {string} guildId 
 * @param {Object} structuralData - Contient categories, roles, channels, metadata
 * @param {string} [botId]
 * @returns {Promise<Object>}
 */
async function applyTemplateStructureToGuildSettings(guildId, structuralData, botId = null) {
  const current = (await getGuildSettings(guildId)) || {};
  const currentSettings = current.settings || {};

  const merged = {
    ...current,
    categories: structuralData.categories || current.categories || [],
    roles: structuralData.roles || current.roles || [],
    channels: structuralData.channels || current.channels || [],
    serverName: structuralData.serverName || current.serverName || '',
    settings: currentSettings, // Préservation stricte des réglages métier existants
    subscription_level: current.subscription_level || 'free',
    subscription_expires_at: current.subscription_expires_at || null,
    bot_id: botId || current.bot_id || process.env.CLIENT_ID || ''
  };

  await saveGuildSettings(guildId, merged, botId);
  return merged;
}

module.exports = {
  initCache,
  getGuildSettings,
  updateGuildSettings,
  saveGuildSettings,
  applyTemplateStructureToGuildSettings,
  syncSubscriptionLevel,
  cache
};
