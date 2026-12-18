const shared = require('../../shared');
const db = require('../../data/db');
const logger = require('../logger');
const { getUserPlanLevel } = require('./presetDb');

async function addActiveChannel(guildId, channelId, ownerId) {
  if (!db) return;
  try {
    await db.query(
      'INSERT INTO temp_active_channels (guild_id, channel_id, owner_id) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE owner_id = owner_id',
      [guildId, channelId, ownerId]
    );
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur addActiveChannel :', err.message);
  }
}

async function updateActiveChannelPanel(channelId, panelMessageId) {
  if (!db) return;
  try {
    await db.query(
      'UPDATE temp_active_channels SET panel_message_id = ? WHERE channel_id = ?',
      [panelMessageId, channelId]
    );
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur updateActiveChannelPanel :', err.message);
  }
}

async function removeActiveChannel(channelId) {
  if (!db) return;
  try {
    await db.query(
      'DELETE FROM temp_active_channels WHERE channel_id = ?',
      [channelId]
    );
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur removeActiveChannel :', err.message);
  }
}

async function loadActiveChannels(client) {
  if (!db) return;
  try {
    const { refreshPanel } = require('./panelHandlers');
    const [rows] = await db.query('SELECT * FROM temp_active_channels');
    logger.system(`[TempVoiceManager] Restauration de ${rows.length} salon(s) vocal(aux) depuis la base de données...`);
    
    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) {
        await removeActiveChannel(row.channel_id);
        continue;
      }

      const channel = guild.channels.cache.get(row.channel_id);
      if (!channel) {
        await removeActiveChannel(row.channel_id);
        continue;
      }

      const isRoleVoice = channel.parentId && guild.roles.cache.some(r => r.name === guild.channels.cache.get(channel.parentId)?.name);
      const plan = await getUserPlanLevel(client, row.owner_id, guild);
      const configData = {
        ownerId: row.owner_id,
        plan: plan,
        locked: isRoleVoice ? true : false,
        hidden: false,
        limit: channel.userLimit || 0,
        whitelist: new Set([row.owner_id]),
        blacklist: new Set(),
        conferenceMode: false,
        allowedSpeakers: new Set([row.owner_id]),
        logs: [`Salon restauré depuis la base de données (PM2 restart)`],
        status: "",
        rtcRegion: channel.rtcRegion || "auto",
        bitrate: channel.bitrate || 64000,
        panelMessageId: row.panel_message_id,
        isPermanent: isRoleVoice ? true : false
      };
      shared.tempVoiceChannels.set(channel.id, configData);

      let panelMsg = null;
      if (row.panel_message_id) {
        panelMsg = await channel.messages.fetch(row.panel_message_id).catch(() => null);
      }

      if (!panelMsg) {
        try {
          const fetched = await channel.messages.fetch({ limit: 10 }).catch(() => null);
          if (fetched) {
            panelMsg = fetched.find(m => 
              m.author.id === client.user.id && 
              m.embeds.length > 0 && 
              m.embeds[0].title && 
              m.embeds[0].title.includes('Gestion du Salon Vocal')
            );
          }
        } catch (e) {}
      }

      if (panelMsg) {
        configData.panelMessageId = panelMsg.id;
        await updateActiveChannelPanel(channel.id, panelMsg.id);
        await refreshPanel(channel);
        logger.debug(`[TempVoiceManager] Panneau du salon "${channel.name}" mis à jour au démarrage.`);
      }

      logger.debug(`[TempVoiceManager] Restauration du salon "${channel.name}" réussie pour ${row.owner_id}`);
    }
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur loadActiveChannels :', err.message);
  }
}

module.exports = {
  addActiveChannel,
  updateActiveChannelPanel,
  removeActiveChannel,
  loadActiveChannels
};
