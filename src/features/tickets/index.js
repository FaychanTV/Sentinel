// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE TICKETS — Point d'entrée, Enregistrement Routeur & Slash Commands
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  SlashCommandBuilder,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const router = require('../../core/router');
const { hasCommandPermission } = require('../../utils/permissions');
const { generatePublicTicketPanel } = require('./ui/publicPanel');
const { generateMainConfigPayload } = require('./ui/adminPanels');
const {
  handleTicketCreateButton,
  handleCguRefuseButton,
  closeTicket,
  claimTicket,
  showRenameModal,
  handleUserInfoInteraction
} = require('./interactions/ticketButtons');
const {
  closeRequest,
  closeConfirm,
  closeCancel,
  unclaimTicket,
  handleRenameModal,
  showAddUserMenu,
  handleAddUserSelect,
  showRemoveUserMenu,
  handleRemoveUserSelect,
  toggleMirror,
  reopenTicket
} = require('./services/ticketLifecycle.service');
const {
  handleConfigButtons,
  handleConfigMenu,
  handleConfigModals
} = require('./interactions/ticketConfigInteractions');
const { generateCategoryEditPayload } = require('./ui/adminPanels');
const {
  handleDmAddTicketSelect,
  handleDmAddTicketCancel
} = require('../../commands/tickets/addRemove');

// ── ENREGISTREMENT DANS LE COMPONENT ROUTER ──────────────────────────────────

// 1. Création de ticket & CGU (avec defer: 'reply-ephemeral' automatique)
router.register('ticket:create', { type: 'button', defer: 'reply-ephemeral' }, handleTicketCreateButton);
router.register('create_ticket_', { type: 'button', defer: 'reply-ephemeral' }, handleTicketCreateButton);
router.register('ticket:cgu_accept', { type: 'button', defer: 'reply-ephemeral' }, handleTicketCreateButton);
router.register('cgu_accept_', { type: 'button', defer: 'reply-ephemeral' }, handleTicketCreateButton);
router.register('ticket:cgu_refuse', { type: 'button' }, handleCguRefuseButton);
router.register('cgu_refuse', { type: 'button' }, handleCguRefuseButton);

// 2. Formulaires UserInfo (Boutons, Modales et Soumission)
router.register('userinfo_btn_', { type: 'button' }, handleUserInfoInteraction);
router.register('userinfo_btn_submit', { type: 'button', defer: 'reply-ephemeral' }, handleUserInfoInteraction);
router.register('userinfo_submit', { type: 'button', defer: 'reply-ephemeral' }, handleUserInfoInteraction);
router.register('userinfo_modal_', { type: 'modal' }, handleUserInfoInteraction);

// 3. Cycle de vie dans un ticket (Close, Confirm, Cancel, Claim, Unclaim, Rename, Mirror, Add/Remove User, Reopen)
router.register(/^ticket:close$/, { type: 'button' }, closeRequest);
router.register('ticket_close', { type: 'button' }, closeRequest);
router.register('ticket:close_request', { type: 'button' }, closeRequest);
router.register('ticket:close_confirm', { type: 'button', defer: 'reply-ephemeral' }, closeConfirm);
router.register('ticket:close_cancel', { type: 'button' }, closeCancel);
router.register('ticket:claim', { type: 'button', defer: 'update' }, claimTicket);
router.register('ticket_claim', { type: 'button', defer: 'update' }, claimTicket);
router.register('ticket:unclaim', { type: 'button' }, unclaimTicket);
router.register('ticket:rename', { type: 'button' }, showRenameModal);
router.register('ticket_rename', { type: 'button' }, showRenameModal);
router.register('ticket:modal:rename', { type: 'modal' }, handleRenameModal);
router.register('ticket_rename_modal', { type: 'modal' }, handleRenameModal);
router.register('ticket:add_user', { type: 'button' }, showAddUserMenu);
router.register('ticket:select_add_user', { defer: 'update' }, handleAddUserSelect);
router.register('ticket:remove_user', { type: 'button' }, showRemoveUserMenu);
router.register('ticket:select_remove_user', { defer: 'update' }, handleRemoveUserSelect);
router.register('ticket:dm_add_select', { type: 'select' }, handleDmAddTicketSelect);
router.register('ticket:dm_add_cancel', { type: 'button' }, handleDmAddTicketCancel);
router.register('ticket:mirror', { type: 'button' }, toggleMirror);
router.register('ticket:reopen', { type: 'button' }, reopenTicket);

// 4. Panneau de configuration administrateur (sécurisé par permission Administrator)
router.register('ticket:config', { permission: PermissionFlagsBits.Administrator }, async (interaction) => {
  if (interaction.isButton()) {
    return await handleConfigButtons(interaction);
  }
  if (interaction.isAnySelectMenu()) {
    return await handleConfigMenu(interaction);
  }
  if (interaction.isModalSubmit()) {
    return await handleConfigModals(interaction);
  }
});
router.register('btn_ticket_', { permission: PermissionFlagsBits.Administrator }, async (interaction) => {
  if (interaction.isButton()) {
    return await handleConfigButtons(interaction);
  }
});

// ── BOUTON CONFIG DU HUB BOTCONFIG ──────────────────────────────────────────

const ticketConfigHelper = {
  async executeButton(interaction) {
    const payload = await generateMainConfigPayload(interaction.guild);
    payload.flags = 32768 | MessageFlags.Ephemeral;
    await interaction.update(payload);
  }
};

module.exports = {
  ticketconfig: ticketConfigHelper,
  generatePublicTicketPanel,
  generateMainConfigPayload,
  generateCategoryEditPayload,
  handleTicketCreation: handleTicketCreateButton,
  handleTicketClose: closeTicket,
  handleTicketClaim: claimTicket,
  handleTicketRenameBtn: showRenameModal,
  handleTicketRenameModal: handleRenameModal,
  handleUserInfoInteraction,
  handleConfigButtons,
  handleConfigMenu,
  handleConfigModals,
  handleConfigRoleSelect: handleConfigMenu
};
