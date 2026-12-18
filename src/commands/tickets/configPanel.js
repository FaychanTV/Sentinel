// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS CONFIG PANEL (Passerelle de rétrocompatibilité)
//  La logique a été modarisée dans src/features/tickets/
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const ticketsFeature = require('../../features/tickets');
const { generatePublicTicketPanel } = require('../../features/tickets/ui/publicPanel');
const { generateMainConfigPayload, generateCategoryEditPayload } = require('../../features/tickets/ui/adminPanels');
const {
  handleConfigButtons,
  handleConfigMenu,
  handleConfigModals
} = require('../../features/tickets/interactions/ticketConfigInteractions');

module.exports = {
  generatePublicTicketPanel,
  generateMainConfigPayload,
  generateCategoryEditPayload,
  handleConfigButtons,
  handleConfigMenu,
  handleConfigModals,
  handleConfigRoleSelect: handleConfigMenu
};
