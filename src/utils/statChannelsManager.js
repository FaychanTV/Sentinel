// ─────────────────────────────────────────────────────────────────────────────
//  STAT CHANNELS MANAGER — Salons vocaux de statistiques dynamiques
//  Gère la création, mise à jour (toutes les minutes) et suppression
//  des salons vocaux verrouillés affichant les stats du serveur.
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits, ChannelType } = require('discord.js');
const { getGuildSettings, saveGuildSettings } = require('./guildSettingsCache');
const logger = require('./logger');

// ── ID du serveur maison (pour la stat restreinte "Serveurs du Bot") ─────────
const HOME_GUILD_ID = '1526069555720618085';

// ── Définition de toutes les statistiques disponibles ────────────────────────
const STAT_DEFINITIONS = {
  time:     { label: '🕒 Heure',          emoji: '🕒', description: 'Heure actuelle dans le fuseau configuré' },
  humans:   { label: '👤 Humains',         emoji: '👤', description: 'Nombre de membres humains' },
  bots:     { label: '🤖 Bots',            emoji: '🤖', description: 'Nombre de bots sur le serveur' },
  online:   { label: '🟢 En ligne',        emoji: '🟢', description: 'Membres actuellement en ligne' },
  voice:    { label: '🎙️ En vocal',       emoji: '🎙️', description: 'Membres connectés en vocal' },
  arrivals: { label: '✨ Arrivées (24h)',  emoji: '✨', description: 'Nouveaux membres dans les dernières 24h' },
  messages: { label: '💬 Messages (24h)', emoji: '💬', description: 'Messages envoyés dans les dernières 24h' },
  boosts:   { label: '🚀 Boosts',          emoji: '🚀', description: 'Boosts et niveau du serveur' },
  roles:    { label: '🎭 Rôles',           emoji: '🎭', description: 'Nombre total de rôles sur le serveur' },
  channels: { label: '📁 Salons',          emoji: '📁', description: 'Nombre total de salons sur le serveur' },
  servers:  { label: '🌐 Serveurs du Bot', emoji: '🌐', description: 'Nombre de serveurs où est présent le bot', restricted: true }
};

// ── Compteurs en mémoire (réinitialisés toutes les 24h) ──────────────────────
/** @type {Map<string, number>} guildId → count de messages des dernières 24h */
const messageCounters = new Map();

/** @type {Map<string, number>} guildId → count d'arrivées des dernières 24h */
const arrivalCounters = new Map();

// Réinitialisation automatique des compteurs toutes les 24h (minuit)
function scheduleDailyReset() {
  const now = new Date();
  const midnight = new Date(now);
  midnight.setHours(24, 0, 0, 0); // prochain minuit
  const msUntilMidnight = midnight.getTime() - now.getTime();

  setTimeout(() => {
    messageCounters.clear();
    arrivalCounters.clear();
    logger.info('[StatChannels] Compteurs 24h réinitialisés à minuit.');
    // Relancer pour le prochain jour
    scheduleDailyReset();
  }, msUntilMidnight);
}

scheduleDailyReset();

// ── API publique des compteurs ────────────────────────────────────────────────

/**
 * Incrémente le compteur de messages 24h pour un serveur.
 * @param {string} guildId
 */
function incrementMessageCount(guildId) {
  if (!guildId) return;
  messageCounters.set(guildId, (messageCounters.get(guildId) || 0) + 1);
}

/**
 * Incrémente le compteur d'arrivées 24h pour un serveur.
 * @param {string} guildId
 */
function incrementArrivalCount(guildId) {
  if (!guildId) return;
  arrivalCounters.set(guildId, (arrivalCounters.get(guildId) || 0) + 1);
}

// ── Formatage des noms de salons ──────────────────────────────────────────────

/**
 * Formate le nom d'un salon stat en fonction de la clé et des données live du serveur.
 * @param {string} statKey - Clé de la stat (time, humans, bots, etc.)
 * @param {import('discord.js').Guild} guild
 * @param {Object} statConfig - { timezone, enabled, channel_ids }
 * @returns {string} Le nom formaté pour le salon vocal
 */
function formatStatName(statKey, guild, statConfig) {
  const timezone = statConfig.timezone || 'Europe/Paris';

  switch (statKey) {
    case 'time': {
      try {
        const now = new Date();
        const formatter = new Intl.DateTimeFormat('fr-FR', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          hour12: false
        });
        const timeStr = formatter.format(now);
        // Extraire le nom court de la ville depuis le timezone (ex: "Europe/Paris" → "Paris")
        const cityName = timezone.includes('/') ? timezone.split('/').pop().replace(/_/g, ' ') : timezone;
        return `🕒 ${timeStr} (${cityName})`;
      } catch {
        return `🕒 Heure : N/A`;
      }
    }

    case 'humans': {
      const humans = guild.members.cache.filter(m => !m.user.bot).size;
      return `👤 Humains : ${humans.toLocaleString('fr-FR')}`;
    }

    case 'bots': {
      const bots = guild.members.cache.filter(m => m.user.bot).size;
      return `🤖 Bots : ${bots.toLocaleString('fr-FR')}`;
    }

    case 'online': {
      // online, idle, dnd — nécessite GuildPresences intent
      const online = guild.members.cache.filter(
        m => !m.user.bot && m.presence && ['online', 'idle', 'dnd'].includes(m.presence.status)
      ).size;
      return `🟢 En ligne : ${online.toLocaleString('fr-FR')}`;
    }

    case 'voice': {
      const inVoice = guild.members.cache.filter(
        m => !m.user.bot && m.voice?.channelId
      ).size;
      return `🎙️ En vocal : ${inVoice.toLocaleString('fr-FR')}`;
    }

    case 'arrivals': {
      const count = arrivalCounters.get(guild.id) || 0;
      return `✨ Arrivées (24h) : ${count.toLocaleString('fr-FR')}`;
    }

    case 'messages': {
      const count = messageCounters.get(guild.id) || 0;
      return `💬 Messages (24h) : ${count.toLocaleString('fr-FR')}`;
    }

    case 'boosts': {
      const boosts = guild.premiumSubscriptionCount || 0;
      const level = guild.premiumTier || 0;
      return `🚀 Boosts : ${boosts.toLocaleString('fr-FR')} (Niv. ${level})`;
    }

    case 'roles': {
      const roleCount = guild.roles.cache.size - 1; // -1 pour exclure @everyone
      return `🎭 Rôles : ${roleCount.toLocaleString('fr-FR')}`;
    }

    case 'channels': {
      const channelCount = guild.channels.cache.filter(
        ch => ch.type !== 4 // exclure les catégories (type 4 = GuildCategory)
      ).size;
      return `📁 Salons : ${channelCount.toLocaleString('fr-FR')}`;
    }

    case 'servers': {
      // Stat restreinte — nombre de serveurs du bot
      const serverCount = guild.client.guilds.cache.size;
      return `🌐 Serveurs : ${serverCount.toLocaleString('fr-FR')}`;
    }

    default:
      return `📊 ${statKey}`;
  }
}

// ── Permissions des salons stat ───────────────────────────────────────────────

/**
 * Génère les overwrites de permissions pour un salon stat.
 * @everyone : ViewChannel=true, Connect=false
 * @admin roles : Connect=true
 * @param {import('discord.js').Guild} guild
 * @returns {Array}
 */
function buildPermissionOverwrites(guild) {
  const overwrites = [
    {
      id: guild.roles.everyone,
      allow: [PermissionFlagsBits.ViewChannel],
      deny: [PermissionFlagsBits.Connect]
    }
  ];

  // Donner Connect aux rôles Administrateur
  for (const [, role] of guild.roles.cache) {
    if (role.permissions.has(PermissionFlagsBits.Administrator) && !role.managed) {
      overwrites.push({
        id: role.id,
        allow: [PermissionFlagsBits.Connect]
      });
    }
  }

  return overwrites;
}

// ── Déploiement des salons ────────────────────────────────────────────────────

/**
 * Crée ou met à jour les salons vocaux de statistiques.
 * Supprime les salons dont la stat a été désactivée.
 *
 * @param {import('discord.js').Guild} guild
 * @param {string[]} enabledStats - Liste des clés de stats à activer
 * @param {Object} existingIds - { statKey: channelId } — IDs déjà créés
 * @param {string} timezone
 * @returns {Promise<Object>} nouveaux IDs { statKey: channelId }
 */
async function deployStatChannels(guild, enabledStats, existingIds = {}, timezone = 'Europe/Paris') {
  const newIds = { ...existingIds };
  const statConfig = { timezone, enabled: enabledStats, channel_ids: existingIds };
  const permissionOverwrites = buildPermissionOverwrites(guild);

  // ── 1. Supprimer les salons dont la stat est maintenant désactivée ─────────
  for (const statKey of Object.keys(existingIds)) {
    if (!enabledStats.includes(statKey)) {
      const channelId = existingIds[statKey];
      if (channelId) {
        try {
          const ch = guild.channels.cache.get(channelId)
            || await guild.channels.fetch(channelId).catch(() => null);
          if (ch) {
            await ch.delete('Stat Channels — stat désactivée').catch(e =>
              logger.warn(`[StatChannels] Impossible de supprimer ${channelId} :`, e.message)
            );
            logger.info(`[StatChannels] Salon supprimé : ${statKey} (${channelId}) sur ${guild.name}`);
          }
        } catch (err) {
          logger.error(`[StatChannels] Erreur suppression salon ${statKey} :`, err.message);
        }
        delete newIds[statKey];
        await new Promise(r => setTimeout(r, 800));
      }
    }
  }

  // ── 2. Créer/vérifier les salons actifs (du dernier vers le premier = position 0) ──
  // On inverse pour que le premier stat soit en haut (position 0)
  const statsToCreate = [...enabledStats].reverse();

  for (const statKey of statsToCreate) {
    const existingId = newIds[statKey];
    const channelName = formatStatName(statKey, guild, statConfig);

    // Vérifier si le salon existe déjà
    if (existingId) {
      const existing = guild.channels.cache.get(existingId)
        || await guild.channels.fetch(existingId).catch(() => null);

      if (existing) {
        // Le salon existe — juste mettre à jour le nom si nécessaire
        if (existing.name !== channelName) {
          await existing.setName(channelName).catch(err => {
            if (err.status === 429) logger.warn(`[StatChannels] Rate limit sur setName (${statKey})`);
            else logger.error(`[StatChannels] Erreur setName ${statKey} :`, err.message);
          });
          await new Promise(r => setTimeout(r, 1000));
        }
        // Repositionner en haut
        await existing.setPosition(0).catch(() => {});
        continue;
      } else {
        // L'ID est invalide (salon supprimé manuellement)
        delete newIds[statKey];
      }
    }

    // Créer le salon
    try {
      const newChannel = await guild.channels.create({
        name: channelName,
        type: ChannelType.GuildVoice,
        position: 0,         // tout en haut
        parent: null,        // hors catégorie
        permissionOverwrites,
        reason: `Stat Channels — création du salon ${statKey}`
      });

      newIds[statKey] = newChannel.id;
      logger.info(`[StatChannels] Salon créé : ${statKey} → #${newChannel.name} (${newChannel.id}) sur ${guild.name}`);
      await new Promise(r => setTimeout(r, 1200)); // délai entre créations
    } catch (err) {
      if (err.status === 429) {
        logger.warn(`[StatChannels] Rate limit lors de la création du salon ${statKey} sur ${guild.name}. Retry dans 5s...`);
        await new Promise(r => setTimeout(r, 5000));
        // Retry une fois
        try {
          const retryChannel = await guild.channels.create({
            name: channelName,
            type: ChannelType.GuildVoice,
            position: 0,
            parent: null,
            permissionOverwrites,
            reason: `Stat Channels — retry création ${statKey}`
          });
          newIds[statKey] = retryChannel.id;
          logger.info(`[StatChannels] Salon créé (retry) : ${statKey} sur ${guild.name}`);
        } catch (retryErr) {
          logger.error(`[StatChannels] Échec retry création ${statKey} :`, retryErr.message);
        }
      } else {
        logger.error(`[StatChannels] Erreur création salon ${statKey} sur ${guild.name} :`, err.message);
      }
    }
  }

  return newIds;
}

// ── Suppression complète ──────────────────────────────────────────────────────

/**
 * Supprime TOUS les salons stat existants pour un serveur.
 * @param {import('discord.js').Guild} guild
 * @param {Object} channelIds - { statKey: channelId }
 */
async function deleteAllStatChannels(guild, channelIds = {}) {
  for (const [statKey, channelId] of Object.entries(channelIds)) {
    if (!channelId) continue;
    try {
      const ch = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (ch) {
        await ch.delete('Stat Channels — suppression totale').catch(e =>
          logger.warn(`[StatChannels] Impossible de supprimer #${ch.name} :`, e.message)
        );
        logger.info(`[StatChannels] Salon supprimé : ${statKey} (${channelId}) sur ${guild.name}`);
      }
    } catch (err) {
      logger.error(`[StatChannels] Erreur suppression ${statKey} :`, err.message);
    }
    await new Promise(r => setTimeout(r, 700));
  }
}

// ── Mise à jour automatique ───────────────────────────────────────────────────

/**
 * Met à jour les noms des salons stat d'UN serveur.
 * Appelé par le job cron toutes les minutes.
 * @param {import('discord.js').Guild} guild
 */
async function updateGuildStatChannels(guild) {
  try {
    const template = await getGuildSettings(guild.id);
    if (!template?.settings?.stat_channels) return;

    const statConfig = template.settings.stat_channels;
    const enabled = statConfig.enabled || [];
    const channelIds = statConfig.channel_ids || {};
    const timezone = statConfig.timezone || 'Europe/Paris';

    if (enabled.length === 0) return;

    for (const statKey of enabled) {
      const channelId = channelIds[statKey];
      if (!channelId) continue;

      const ch = guild.channels.cache.get(channelId)
        || await guild.channels.fetch(channelId).catch(() => null);
      if (!ch) continue;

      const newName = formatStatName(statKey, guild, { ...statConfig, timezone });

      // Pour la stat "time", Discord appliquera son propre rate limit (2 renames/10min)
      // — on tente quand même à chaque minute pour garder l'heure à jour.
      if (ch.name !== newName) {
        await ch.setName(newName).catch(err => {
          if (err.status === 429) {
            logger.warn(`[StatChannels] Rate limit sur setName "${statKey}" (${guild.name}) — Discord throttle le rename, normal pour la stat time.`);
          } else {
            logger.error(`[StatChannels] Erreur setName "${statKey}" (${guild.name}) :`, err.message);
          }
        });
        // Petit délai uniquement quand un rename est effectué (évite les rafales)
        await new Promise(r => setTimeout(r, 500));
      }
    }
  } catch (err) {
    logger.error(`[StatChannels] Erreur updateGuildStatChannels (${guild.name}) :`, err.message);
  }
}

/**
 * Met à jour les salons stat de TOUS les serveurs.
 * Appelé toutes les minutes par le job cron.
 * @param {import('discord.js').Client} client
 */
async function updateAllStatChannels(client) {
  const guilds = [...client.guilds.cache.values()];
  logger.debug(`[StatChannels] Mise à jour de ${guilds.length} serveur(s)...`);

  for (const guild of guilds) {
    try {
      await updateGuildStatChannels(guild);
    } catch (err) {
      logger.error(`[StatChannels] Erreur critique sur ${guild.name} :`, err.message);
    }
    // Petite pause entre les serveurs pour éviter les rafales d'API
    await new Promise(r => setTimeout(r, 500));
  }
}

// ── Validation du fuseau horaire ──────────────────────────────────────────────

/**
 * Valide un fuseau horaire via Intl natif (aucune dépendance npm).
 * Supporte "Europe/Paris", "America/Montreal", "UTC", "UTC+2" etc.
 * @param {string} tz
 * @returns {{ valid: boolean, normalized: string|null, error: string|null }}
 */
function validateTimezone(tz) {
  if (!tz || typeof tz !== 'string') {
    return { valid: false, normalized: null, error: 'Fuseau horaire vide.' };
  }

  const trimmed = tz.trim();

  // Cas spéciaux : UTC, UTC+X, UTC-X (convertis en IANA si possible)
  const utcOffsetMatch = trimmed.match(/^UTC([+-]\d{1,2}(?::\d{2})?)?$/i);
  if (utcOffsetMatch) {
    const offset = utcOffsetMatch[1];
    if (!offset) return { valid: true, normalized: 'UTC', error: null };
    // Convertir UTC+2 → Etc/GMT-2 (inversé selon IANA)
    const sign = offset[0];
    const hours = parseInt(offset.slice(1));
    if (hours >= 0 && hours <= 14) {
      const ianaSign = sign === '+' ? '-' : '+';
      return { valid: true, normalized: `Etc/GMT${ianaSign}${hours}`, error: null };
    }
    return { valid: false, normalized: null, error: `Décalage UTC invalide : ${trimmed}` };
  }

  // Test via Intl.DateTimeFormat
  try {
    Intl.DateTimeFormat('fr-FR', { timeZone: trimmed });
    return { valid: true, normalized: trimmed, error: null };
  } catch {
    return {
      valid: false,
      normalized: null,
      error: `Fuseau horaire invalide : \`${trimmed}\`. Exemples valides : \`Europe/Paris\`, \`America/Montreal\`, \`UTC\`, \`UTC+2\``
    };
  }
}

// ── Exports publics ───────────────────────────────────────────────────────────

module.exports = {
  STAT_DEFINITIONS,
  HOME_GUILD_ID,
  incrementMessageCount,
  incrementArrivalCount,
  formatStatName,
  deployStatChannels,
  deleteAllStatChannels,
  updateGuildStatChannels,
  updateAllStatChannels,
  validateTimezone
};
