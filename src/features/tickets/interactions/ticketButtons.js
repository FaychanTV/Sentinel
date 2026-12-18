// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS INTERACTIONS — Handlers de boutons utilisateurs
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { MessageFlags } = require('discord.js');
const { getGuildTicketConfig } = require('../../../utils/ticketConfig');
const { createTicketChannel } = require('../services/ticketCreate.service');
const { closeTicket, claimTicket, showRenameModal } = require('../services/ticketLifecycle.service');
const { getCguContainer, getUserInfoInitPayload } = require('../../../commands/tickets/options');
const {
  pendingForms,
  getUserInfoMenuPayload,
  showUserInfoModal,
  updateUserInfoMenu
} = require('../../../commands/tickets/userInfo');
const logger = require('../../../utils/logger');

/**
 * Gère le clic sur le bouton de création de ticket ou acceptation CGU.
 */
async function handleTicketCreateButton(interaction, client, context) {
  const customId = interaction.customId;
  let type = context?.target || '';

  // Rétrocompatibilité anciens customId
  if (!type) {
    if (customId.startsWith('create_ticket_')) {
      type = customId.replace('create_ticket_', '');
    } else if (customId.startsWith('cgu_accept_')) {
      type = customId.replace('cgu_accept_', '');
    }
  }

  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild?.id);
  type = type.trim() || ticketSettings.defaultCategory || 'default';

  const categoryConfig = ticketCategories?.[type];
  if (!categoryConfig) {
    if (interaction.deferred || interaction.replied) {
      return interaction.editReply({
        content: `❌ **Erreur** : La catégorie de ticket "${type}" est introuvable.`
      });
    }
    return interaction.reply({
      content: `❌ **Erreur** : La catégorie de ticket "${type}" est introuvable.`,
      flags: MessageFlags.Ephemeral
    });
  }

  const requireUserInfo = categoryConfig.requireUserInfo === true;
  const requireCgu = categoryConfig.requireCgu === true;

  // 1. CGU requises
  if (requireCgu && !customId.includes('cgu_accept')) {
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply(getCguContainer(type));
    }
    return await interaction.reply(getCguContainer(type));
  }

  // 2. Formulaire UserInfo requis
  if (requireUserInfo) {
    const payload = getUserInfoInitPayload(type, interaction.user.id, pendingForms, getUserInfoMenuPayload);
    if (customId.includes('cgu_accept')) {
      return await interaction.update(payload);
    }
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply(payload);
    }
    return await interaction.reply(payload);
  }

  // 3. Création directe
  if (customId.includes('cgu_accept')) {
    await interaction.update({
      components: [{ type: 17, components: [{ type: 10, content: "✅ CGU Acceptées. Création de votre ticket en cours..." }] }],
      flags: 32768
    });
  }

  return await createTicketChannel(interaction, type);
}

/**
 * Refus des CGU.
 */
async function handleCguRefuseButton(interaction) {
  return await interaction.update({
    content: '❌ Vous devez accepter les conditions générales d\'utilisation (CGU) pour pouvoir ouvrir un ticket.',
    components: [],
    embeds: []
  });
}

/**
 * Traitement des interactions de saisie d'informations utilisateur (boutons et modals).
 */
async function handleUserInfoInteraction(interaction) {
  const userId = interaction.user.id;
  const customId = interaction.customId;

  if (customId === 'userinfo_btn_submit' || customId === 'userinfo_submit') {
    const info = pendingForms.get(userId);
    if (!info) {
      return interaction.reply({ content: '❌ Session expirée. Veuillez recommencer.', flags: MessageFlags.Ephemeral });
    }
    const type = info.type;
    return await createTicketChannel(interaction, type);
  }

  if (customId.startsWith('userinfo_btn_')) {
    const modal = showUserInfoModal(interaction);
    if (modal) return await interaction.showModal(modal);
  }

  if (customId.startsWith('userinfo_modal_')) {
    const field = customId.replace('userinfo_modal_', '');
    const val = interaction.fields.getTextInputValue('input_value');
    const info = pendingForms.get(userId);
    if (info) {
      info[field] = val;
    }
    return await updateUserInfoMenu(interaction, userId, true);
  }
}

module.exports = {
  handleTicketCreateButton,
  handleCguRefuseButton,
  closeTicket,
  claimTicket,
  showRenameModal,
  handleUserInfoInteraction
};
