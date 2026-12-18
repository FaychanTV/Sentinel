'use strict';

const { Events } = require('discord.js');
const logger = require('../utils/logger');
const { handleUserUpdate } = require('../services/userArchiver.service');

/**
 * Enregistre l'écouteur d'événement userUpdate pour détecter automatiquement
 * et archiver les changements de pseudo, d'avatar ou de bannière d'un utilisateur Discord.
 *
 * @param {Client} client - L'instance du client Discord
 */
function registerUserUpdateEvent(client) {
  client.on(Events.UserUpdate, async (oldUser, newUser) => {
    try {
      if (!newUser || !newUser.id) return;

      const usernameChanged = oldUser?.username !== newUser.username;
      const globalNameChanged = (oldUser?.globalName || oldUser?.global_name) !== (newUser.globalName || newUser.global_name);
      const avatarChanged = oldUser?.avatar !== newUser.avatar;
      const bannerChanged = oldUser?.banner !== newUser.banner;

      // Si aucune des propriétés surveillées n'a été modifiée, ignorer
      if (!usernameChanged && !globalNameChanged && !avatarChanged && !bannerChanged) {
        return;
      }

      logger.info(`[UserUpdate] Changement détecté pour ${newUser.tag} (${newUser.id}) [Pseudo: ${usernameChanged}, Global: ${globalNameChanged}, Avatar: ${avatarChanged}, Bannière: ${bannerChanged}]`);

      await handleUserUpdate(oldUser, newUser);
    } catch (err) {
      logger.error(`[UserUpdate] Échec de l'archivage lors de la mise à jour de ${newUser?.id} :`, err.message);
    }
  });

  logger.system('[Events] Écouteur UserUpdate (Archivage local automatique) prêt.');
}

module.exports = registerUserUpdateEvent;
