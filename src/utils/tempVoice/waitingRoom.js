'use strict';

const { ChannelType, PermissionFlagsBits } = require('discord.js');
const logger = require('../logger');

/**
 * Récupère ou crée le salon vocal "⏳・Salle d'attente" tout en haut de la catégorie
 * @param {CategoryChannel} category 
 * @returns {Promise<VoiceChannel|null>}
 */
async function getOrCreateWaitingRoom(category) {
  if (!category || category.type !== ChannelType.GuildCategory) return null;
  const guild = category.guild;

  try {
    // 1. Chercher si un salon d'attente existe déjà dans cette catégorie
    let waitingRoom = guild.channels.cache.find(c =>
      c.parentId === category.id &&
      c.type === ChannelType.GuildVoice &&
      (c.name.toLowerCase().includes('attente') || c.name.toLowerCase().includes('waiting'))
    );

    if (waitingRoom) {
      // S'assurer qu'il est positionné tout en haut (position 0)
      if (waitingRoom.position !== 0) {
        await waitingRoom.setPosition(0).catch(() => {});
      }
      return waitingRoom;
    }

    // 2. Création du salon "⏳・Salle d'attente" tout en haut de la catégorie
    logger.debug(`[TempVoice] Création du salon "⏳・Salle d'attente" dans la catégorie "${category.name}"`);
    waitingRoom = await guild.channels.create({
      name: "⏳・Salle d'attente",
      type: ChannelType.GuildVoice,
      parent: category.id,
      position: 0,
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.Connect
          ]
        }
      ],
      reason: "Création automatique du salon Salle d'attente (Verrouillé)"
    });

    await waitingRoom.setPosition(0).catch(() => {});
    return waitingRoom;

  } catch (err) {
    logger.error(`[TempVoice] Erreur getOrCreateWaitingRoom dans "${category.name}" :`, err.message);
    return null;
  }
}

module.exports = {
  getOrCreateWaitingRoom
};
