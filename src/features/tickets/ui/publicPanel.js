// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS UI — Panneau public de tickets
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { getGuildTicketConfig } = require('../../../utils/ticketConfig');
const EmbedFactory = require('../../../utils/embedFactory');
const theme = require('../../../utils/theme');

/**
 * Génère le panneau public déployé dans le salon de tickets.
 * Utilise les customId modernes "ticket:create:<cat>"
 * 
 * @param {Guild} guild 
 * @returns {Promise<{embeds: Array, components: Array}>}
 */
async function generatePublicTicketPanel(guild) {
  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(guild.id);
  const embed = EmbedFactory.createPanelEmbed({
    title: ticketSettings.panelTitle || '🎫 Centre de Support & Tickets',
    description: ticketSettings.panelDescription || 'Cliquez sur l\'un des boutons ci-dessous pour ouvrir un ticket.',
    color: theme.colors.primary,
    thumbnail: guild.iconURL(),
    guild: guild
  });

  const categories = ticketCategories || {};
  const orderList  = Array.isArray(ticketSettings.ticketCategoryOrder) ? ticketSettings.ticketCategoryOrder : [];
  const existing   = orderList.filter(n => categories[n]);
  const missing    = Object.keys(categories).filter(n => !existing.includes(n));
  const orderedCats = [...existing, ...missing];

  const rows = [];
  let currentRow   = new ActionRowBuilder();
  let currentCount = 0;

  orderedCats.forEach((cat, idx) => {
    const catData = categories[cat];
    if (!catData) return;

    if ((catData.newRow && idx > 0) || currentCount >= 5) {
      if (currentCount > 0) rows.push(currentRow);
      currentRow   = new ActionRowBuilder();
      currentCount = 0;
    }

    const emoji    = catData.emoji || '🎫';
    const styleStr = catData.style || 'Primary';
    const style    = ButtonStyle[styleStr] || ButtonStyle.Primary;

    currentRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`ticket:create:${cat}`)
        .setLabel(cat)
        .setStyle(style)
        .setEmoji(emoji)
    );
    currentCount++;
  });

  if (currentCount > 0) rows.push(currentRow);

  return { embeds: [embed], components: rows };
}

module.exports = {
  generatePublicTicketPanel
};
