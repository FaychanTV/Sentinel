const { Events, ChannelType } = require('discord.js');
const logger = require('../utils/logger');
const shared = require('../shared');
const { refreshPanel } = require('../utils/tempVoiceManager');

/**
 * Écouteur d'événement pour la mise à jour des salons (synchronisation en direct du panneau vocal)
 */
function registerChannelUpdateEvent(client) {
  client.on(Events.ChannelUpdate, async (oldChannel, newChannel) => {
    try {
      if (!newChannel || newChannel.type !== ChannelType.GuildVoice) return;
      if (!shared.tempVoiceChannels.has(newChannel.id)) return;

      const config = shared.tempVoiceChannels.get(newChannel.id);
      if (!config) return;

      let changed = false;

      // Synchroniser la limite si modifiée
      if (newChannel.userLimit !== undefined && newChannel.userLimit !== config.limit) {
        config.limit = newChannel.userLimit;
        changed = true;
      }

      // Synchroniser le bitrate si modifié
      if (newChannel.bitrate !== undefined && newChannel.bitrate !== config.bitrate) {
        config.bitrate = newChannel.bitrate;
        changed = true;
      }

      // Synchroniser la région RTC si modifiée
      if (newChannel.rtcRegion !== undefined && newChannel.rtcRegion !== config.rtcRegion) {
        config.rtcRegion = newChannel.rtcRegion || 'auto';
        changed = true;
      }

      // Détecter si le nom a changé
      if (oldChannel.name !== newChannel.name) {
        changed = true;
      }

      // Détecter si les permissions ont changé (Lock / Visibility)
      const everyoneOverwrite = newChannel.permissionOverwrites?.cache?.get(newChannel.guild.roles.everyone.id);
      if (everyoneOverwrite) {
        const cannotConnect = everyoneOverwrite.deny?.has('Connect');
        const cannotView = everyoneOverwrite.deny?.has('ViewChannel');

        if (cannotConnect !== undefined && cannotConnect !== config.locked) {
          config.locked = cannotConnect;
          changed = true;
        }

        if (cannotView !== undefined && cannotView !== config.hidden) {
          config.hidden = cannotView;
          changed = true;
        }
      }

      if (changed) {
        logger.debug(`[ChannelUpdate] Synchronisation en direct du salon temporaire "${newChannel.name}"`);
        await refreshPanel(newChannel);
      }
    } catch (err) {
      logger.error(`[ChannelUpdate] Erreur lors de la synchronisation du salon vocal :`, err.message);
    }
  });
}

module.exports = registerChannelUpdateEvent;
