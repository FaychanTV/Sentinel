const { EmbedBuilder, MessageFlags } = require('discord.js');
const db = require('../data/db');
const logger = require('../utils/logger');


module.exports = async (interaction, client) => {
  const customId = interaction.customId;
  const userId = interaction.user.id;

  logger.debug(`[Modal] Modal activé : "${customId}" par ${interaction.user.tag}`);

  // Modals du système de permissions
  if (customId.startsWith('perm_modal_')) {
    const { handlePermissionsInteraction } = require('../commands/permissions');
    return await handlePermissionsInteraction(interaction);
  }

  // Modals de recrutement public
  if (customId.startsWith('modal_recrutement_')) {
    const recrutementModule = require('../commands/recrutement');
    return await recrutementModule.handleRecrutementModals(interaction);
  }

  // Modals du panneau de sanctions
  if (customId.startsWith('modal_sanction_')) {
    const { handleSanctionModalSubmit } = require('../utils/sanctionManager');
    return await handleSanctionModalSubmit(interaction);
  }

  // Modals de gestion des salons vocaux temporaires
  if (customId.startsWith('modal_tempvoice_')) {
    const { handleVoiceModal } = require('../utils/tempVoiceManager');
    return await handleVoiceModal(interaction, client);
  }

  if (!db) {
    return interaction.reply({
      content: '❌ Base de données indisponible.',
      flags: MessageFlags.Ephemeral
    });
  }
};
