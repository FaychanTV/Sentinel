// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : STATISTIQUES SERVEUR & MEMBRE — Service de Données & Tracking
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('../../data/db');
const logger = require('../../utils/logger');

/**
 * Enregistre l'envoi d'un message pour un membre dans un salon.
 * @param {string} guildId 
 * @param {string} userId 
 * @param {string} channelId 
 */
async function recordMessageActivity(guildId, userId, channelId) {
  if (!db || !guildId || !userId || !channelId) return;

  try {
    await db.query(
      `INSERT INTO member_stats_daily (guild_id, user_id, channel_id, log_date, message_count, voice_seconds)
       VALUES (?, ?, ?, CURDATE(), 1, 0)
       ON DUPLICATE KEY UPDATE message_count = message_count + 1`,
      [guildId, userId, channelId]
    );
  } catch (err) {
    logger.error('[StatsService] Erreur recordMessageActivity :', err.message);
  }
}

/**
 * Enregistre le temps passé en vocal pour un membre dans un salon.
 * @param {string} guildId 
 * @param {string} userId 
 * @param {string} channelId 
 * @param {number} [seconds=60] 
 */
async function recordVoiceActivity(guildId, userId, channelId, seconds = 60) {
  if (!db || !guildId || !userId || !channelId) return;

  try {
    await db.query(
      `INSERT INTO member_stats_daily (guild_id, user_id, channel_id, log_date, message_count, voice_seconds)
       VALUES (?, ?, ?, CURDATE(), 0, ?)
       ON DUPLICATE KEY UPDATE voice_seconds = voice_seconds + VALUES(voice_seconds)`,
      [guildId, userId, channelId, seconds]
    );
  } catch (err) {
    logger.error('[StatsService] Erreur recordVoiceActivity :', err.message);
  }
}

/**
 * Récupère les statistiques détaillées d'un membre pour la génération de carte.
 * @param {Guild} guild 
 * @param {User} user 
 * @returns {Promise<Object>}
 */
async function getUserStats(guild, user) {
  if (!db || !guild || !user) return null;

  const member = await guild.members.fetch(user.id).catch(() => null);

  // Dates formatées
  const formatDate = (date) => {
    if (!date) return 'N/A';
    return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

  const createdOn = formatDate(user.createdAt);
  const joinedOn = formatDate(member?.joinedAt);

  // Activité en cours
  const activityName = member?.presence?.activities?.find(a => a.name)?.name || null;

  // 1. Messages 1d, 7d, 14d
  const [msgRows] = await db.query(
    `SELECT 
       COALESCE(SUM(CASE WHEN log_date = CURDATE() THEN message_count ELSE 0 END), 0) AS m1d,
       COALESCE(SUM(CASE WHEN log_date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) THEN message_count ELSE 0 END), 0) AS m7d,
       COALESCE(SUM(CASE WHEN log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) THEN message_count ELSE 0 END), 0) AS m14d
     FROM member_stats_daily
     WHERE guild_id = ? AND user_id = ?`,
    [guild.id, user.id]
  );

  const m1d = Number(msgRows[0]?.m1d || 0);
  const m7d = Number(msgRows[0]?.m7d || 0);
  const m14d = Number(msgRows[0]?.m14d || 0);

  // 2. Vocal 1d, 7d, 14d (en secondes)
  const [voiceRows] = await db.query(
    `SELECT 
       COALESCE(SUM(CASE WHEN log_date = CURDATE() THEN voice_seconds ELSE 0 END), 0) AS v1d,
       COALESCE(SUM(CASE WHEN log_date >= DATE_SUB(CURDATE(), INTERVAL 6 DAY) THEN voice_seconds ELSE 0 END), 0) AS v7d,
       COALESCE(SUM(CASE WHEN log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY) THEN voice_seconds ELSE 0 END), 0) AS v14d
     FROM member_stats_daily
     WHERE guild_id = ? AND user_id = ?`,
    [guild.id, user.id]
  );

  const v1dSeconds = Number(voiceRows[0]?.v1d || 0);
  const v7dSeconds = Number(voiceRows[0]?.v7d || 0);
  const v14dSeconds = Number(voiceRows[0]?.v14d || 0);

  const formatHours = (sec) => (sec / 3600).toFixed(2);
  const v1dHours = formatHours(v1dSeconds);
  const v7dHours = formatHours(v7dSeconds);
  const v14dHours = formatHours(v14dSeconds);

  // 3. Rangs serveur sur 14 jours
  let messageRank = '#1';
  let voiceRank = '#1';

  if (m14d > 0) {
    const [mRankRows] = await db.query(
      `SELECT COUNT(*) + 1 AS rank_num FROM (
         SELECT user_id, SUM(message_count) AS total
         FROM member_stats_daily
         WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         GROUP BY user_id
         HAVING total > ?
       ) AS higher`,
      [guild.id, m14d]
    );
    messageRank = `#${mRankRows[0]?.rank_num || 1}`;
  }

  if (v14dSeconds > 0) {
    const [vRankRows] = await db.query(
      `SELECT COUNT(*) + 1 AS rank_num FROM (
         SELECT user_id, SUM(voice_seconds) AS total
         FROM member_stats_daily
         WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
         GROUP BY user_id
         HAVING total > ?
       ) AS higher`,
      [guild.id, v14dSeconds]
    );
    voiceRank = `#${vRankRows[0]?.rank_num || 1}`;
  }

  // 4. Top Salons sur 14 jours
  const [topTextRows] = await db.query(
    `SELECT channel_id, SUM(message_count) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND user_id = ? AND message_count > 0 AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY channel_id
     ORDER BY total DESC
     LIMIT 1`,
    [guild.id, user.id]
  );
  let topTextChannelName = 'N/A';
  let topTextCount = 0;
  if (topTextRows[0]) {
    const ch = guild.channels.cache.get(topTextRows[0].channel_id);
    topTextChannelName = ch ? `#${ch.name}` : `#salon-${topTextRows[0].channel_id.slice(-4)}`;
    topTextCount = Number(topTextRows[0].total);
  }

  const [topVoiceRows] = await db.query(
    `SELECT channel_id, SUM(voice_seconds) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND user_id = ? AND voice_seconds > 0 AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY channel_id
     ORDER BY total DESC
     LIMIT 1`,
    [guild.id, user.id]
  );
  let topVoiceChannelName = 'N/A';
  let topVoiceHours = '0.00';
  if (topVoiceRows[0]) {
    const ch = guild.channels.cache.get(topVoiceRows[0].channel_id);
    topVoiceChannelName = ch ? ch.name : `Vocal-${topVoiceRows[0].channel_id.slice(-4)}`;
    topVoiceHours = formatHours(Number(topVoiceRows[0].total));
  }

  // 5. Données du graphique (14 derniers jours)
  const [chartRows] = await db.query(
    `SELECT 
       log_date,
       SUM(message_count) AS msgs,
       SUM(voice_seconds) AS voice_sec
     FROM member_stats_daily
     WHERE guild_id = ? AND user_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY log_date
     ORDER BY log_date ASC`,
    [guild.id, user.id]
  );

  const chartMap = new Map();
  for (const r of chartRows) {
    const dStr = new Date(r.log_date).toISOString().split('T')[0];
    chartMap.set(dStr, {
      msgs: Number(r.msgs || 0),
      voiceHours: Number(formatHours(Number(r.voice_sec || 0)))
    });
  }

  // Construire 14 jours continus
  const chartDays = [];
  for (let i = 13; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    const dStr = d.toISOString().split('T')[0];
    const data = chartMap.get(dStr) || { msgs: 0, voiceHours: 0 };
    chartDays.push({
      date: dStr,
      dayNum: d.getDate(),
      msgs: data.msgs,
      voiceHours: data.voiceHours
    });
  }

  return {
    user: {
      id: user.id,
      username: user.username,
      displayName: member?.displayName || user.username,
      avatarUrl: user.displayAvatarURL({ extension: 'png', size: 256 }),
      createdOn,
      joinedOn,
      activity: activityName
    },
    guild: {
      id: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ extension: 'png', size: 256 })
    },
    ranks: {
      message: messageRank,
      voice: voiceRank
    },
    messages: {
      d1: m1d,
      d7: m7d,
      d14: m14d
    },
    voice: {
      d1: v1dHours,
      d7: v7dHours,
      d14: v14dHours
    },
    topChannels: {
      text: { name: topTextChannelName, count: topTextCount },
      voice: { name: topVoiceChannelName, hours: topVoiceHours },
      app: activityName || 'N/A'
    },
    chartDays
  };
}

/**
 * Récupère les classements Top du serveur (Messages & Vocal) sur 14 jours.
 * @param {Guild} guild 
 * @returns {Promise<Object>}
 */
async function getServerTopStats(guild) {
  if (!db || !guild) return null;

  // 1. Top 3 Membres Messages
  const [topMsgUsers] = await db.query(
    `SELECT user_id, SUM(message_count) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY user_id
     ORDER BY total DESC
     LIMIT 3`,
    [guild.id]
  );

  // 2. Top 3 Salons Messages
  const [topMsgChannels] = await db.query(
    `SELECT channel_id, SUM(message_count) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY channel_id
     ORDER BY total DESC
     LIMIT 3`,
    [guild.id]
  );

  // 3. Top 3 Membres Vocal
  const [topVoiceUsers] = await db.query(
    `SELECT user_id, SUM(voice_seconds) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY user_id
     ORDER BY total DESC
     LIMIT 3`,
    [guild.id]
  );

  // 4. Top 3 Salons Vocal
  const [topVoiceChannels] = await db.query(
    `SELECT channel_id, SUM(voice_seconds) AS total
     FROM member_stats_daily
     WHERE guild_id = ? AND log_date >= DATE_SUB(CURDATE(), INTERVAL 13 DAY)
     GROUP BY channel_id
     ORDER BY total DESC
     LIMIT 3`,
    [guild.id]
  );

  // Résolution des noms et objets
  const resolveMembers = async (rows, isVoice = false) => {
    const list = [];
    for (let i = 0; i < 3; i++) {
      const r = rows[i];
      if (r) {
        const member = await guild.members.fetch(r.user_id).catch(() => null);
        const name = member?.displayName || member?.user?.username || `Utilisateur-${r.user_id.slice(-4)}`;
        const val = isVoice ? `${(Number(r.total) / 3600).toFixed(2)} h` : `${Number(r.total).toLocaleString('fr-FR')}`;
        list.push({ rank: i + 1, name, value: val, active: true });
      } else {
        list.push({ rank: i + 1, name: 'N/A', value: isVoice ? '0 h' : '0', active: false });
      }
    }
    return list;
  };

  const resolveChannels = (rows, isVoice = false) => {
    const list = [];
    for (let i = 0; i < 3; i++) {
      const r = rows[i];
      if (r) {
        const ch = guild.channels.cache.get(r.channel_id);
        const name = ch ? (isVoice ? ch.name : `#${ch.name}`) : (isVoice ? `Vocal-${r.channel_id.slice(-4)}` : `#salon-${r.channel_id.slice(-4)}`);
        const val = isVoice ? `${(Number(r.total) / 3600).toFixed(2)} h` : `${Number(r.total).toLocaleString('fr-FR')}`;
        list.push({ rank: i + 1, name, value: val, active: true });
      } else {
        list.push({ rank: i + 1, name: 'N/A', value: isVoice ? '0 h' : '0', active: false });
      }
    }
    return list;
  };

  return {
    guild: {
      id: guild.id,
      name: guild.name,
      iconUrl: guild.iconURL({ extension: 'png', size: 256 })
    },
    topMessageUsers: await resolveMembers(topMsgUsers, false),
    topMessageChannels: resolveChannels(topMsgChannels, false),
    topVoiceUsers: await resolveMembers(topVoiceUsers, true),
    topVoiceChannels: resolveChannels(topVoiceChannels, true)
  };
}

module.exports = {
  recordMessageActivity,
  recordVoiceActivity,
  getUserStats,
  getServerTopStats
};
