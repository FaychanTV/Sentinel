// ─────────────────────────────────────────────────────────────────────────────
//  PERSISTANCE MODE CONFÉRENCE — Gestion des Mutes Temporaires en Base MySQL
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('./db');
const logger = require('../utils/logger');

/**
 * Enregistre un utilisateur muté par le bot en mode conférence
 */
async function addMutedUser(botId, guildId, userId, channelId) {
  if (!db) return;
  try {
    await db.query(
      'INSERT INTO temp_voice_muted_users (bot_id, guild_id, user_id, channel_id) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE channel_id = VALUES(channel_id)',
      [botId || '', guildId, userId, channelId]
    );
  } catch (err) {
    logger.warn('[TempVoiceMuteDB] Erreur ajout mute :', err.message);
  }
}

/**
 * Supprime un utilisateur muté de la base
 */
async function removeMutedUser(botId, guildId, userId) {
  if (!db) return;
  try {
    await db.query(
      'DELETE FROM temp_voice_muted_users WHERE (bot_id = ? OR bot_id = "") AND guild_id = ? AND user_id = ?',
      [botId || '', guildId, userId]
    );
  } catch (err) {
    logger.warn('[TempVoiceMuteDB] Erreur suppression mute :', err.message);
  }
}

/**
 * Supprime tous les utilisateurs mutés d'un salon supprimé
 */
async function removeMutedUsersForChannel(channelId) {
  if (!db) return;
  try {
    await db.query('DELETE FROM temp_voice_muted_users WHERE channel_id = ?', [channelId]);
  } catch (err) {
    logger.warn('[TempVoiceMuteDB] Erreur suppression mutes salon :', err.message);
  }
}

/**
 * Réconcilie les utilisateurs mutés au démarrage du bot.
 * Si le salon n'existe plus ou que l'utilisateur n'est plus dans un salon en mode conférence,
 * le démute immédiatement et nettoie la base de données.
 */
async function reconcileMutedUsersOnReady(client) {
  if (!db || !client?.user?.id) return;
  try {
    const [rows] = await db.query(
      'SELECT * FROM temp_voice_muted_users WHERE bot_id = ? OR bot_id = ""',
      [client.user.id]
    );
    if (!rows || rows.length === 0) return;

    logger.discord(`[TempVoiceMute] 🎙️ Vérification de ${rows.length} membre(s) muté(s) en base...`);
    const shared = require('../shared');

    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) {
        await removeMutedUser(client.user.id, row.guild_id, row.user_id);
        continue;
      }

      const member = guild.members.cache.get(row.user_id) || await guild.members.fetch(row.user_id).catch(() => null);
      if (!member || !member.voice?.channelId) {
        await removeMutedUser(client.user.id, row.guild_id, row.user_id);
        if (shared.botMutedUsers) shared.botMutedUsers.delete(row.user_id);
        continue;
      }

      const channel = guild.channels.cache.get(row.channel_id);
      const isStillInConf = channel && shared.tempVoiceChannels.has(channel.id) && shared.tempVoiceChannels.get(channel.id).conferenceMode;

      if (!isStillInConf || member.voice.channelId !== row.channel_id) {
        try {
          if (member.voice.serverMute) {
            await member.voice.setMute(false, 'Réconciliation démarrage : fin mode conférence');
          }
        } catch (_) {}
        await removeMutedUser(client.user.id, row.guild_id, row.user_id);
        if (shared.botMutedUsers) shared.botMutedUsers.delete(row.user_id);
        logger.debug(`[TempVoiceMute] Membre ${member.user?.tag || row.user_id} démuté automatiquement sur ${guild.name}.`);
      } else {
        if (shared.botMutedUsers) shared.botMutedUsers.add(row.user_id);
      }
    }
  } catch (err) {
    logger.error('[TempVoiceMute] Erreur réconciliation au démarrage :', err.message);
  }
}

module.exports = {
  addMutedUser,
  removeMutedUser,
  removeMutedUsersForChannel,
  reconcileMutedUsersOnReady
};
