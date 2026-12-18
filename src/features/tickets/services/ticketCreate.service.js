// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS SERVICE — Création d'un salon ticket & initialisation
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ChannelType,
  PermissionsBitField,
  ActionRowBuilder,
  EmbedBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags
} = require('discord.js');
const { getGuildTicketConfig } = require('../../../utils/ticketConfig');
const { getNextTicketNumber } = require('../../../commands/tickets/counters');
const ticketStore = require('../../../data/tickets.db');
const { hasBotPermissions } = require('../../../utils/botPermissions');
const logger = require('../../../utils/logger');

/**
 * Répond proprement à l'interaction qu'elle soit différée ou non.
 */
async function respond(interaction, payload, isEphemeral = true) {
  try {
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply(payload);
    }
    if (typeof payload === 'string') {
      return await interaction.reply({ content: payload, flags: isEphemeral ? MessageFlags.Ephemeral : undefined });
    }
    return await interaction.reply({ ...payload, flags: isEphemeral ? (payload.flags || MessageFlags.Ephemeral) : payload.flags });
  } catch (err) {
    if (err.code !== 10062 && err.code !== 40060) {
      logger.error('[TicketService] Erreur lors de la réponse :', err.message);
    }
  }
}

/**
 * Crée le salon textuel du ticket et initialise son conteneur V2.
 *
 * @param {Interaction} interaction 
 * @param {string} type - Type ou nom de la catégorie de ticket
 * @param {Object|null} userInfo - Informations utilisateur optionnelles (nom, tel)
 * @returns {Promise<Channel|null>}
 */
async function createTicketChannel(interaction, type, userInfo = null) {
  // S'assurer que l'interaction est différée pour ne jamais dépasser les 3s
  if (!interaction.deferred && !interaction.replied) {
    try {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    } catch (_) {}
  }

  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild?.id);
  const cleanType = type?.trim();
  const categoryConfig = ticketCategories?.[cleanType];

  logger.debug(`[TicketCreate] Catégorie cible : "${cleanType}" | Config trouvée : ${!!categoryConfig}`);

  let categoryId = ticketSettings.globalCategory;
  if (!categoryId || categoryId.trim() === '') {
    categoryId = categoryConfig?.id || null;
  }

  if (!categoryId) {
    logger.error(`[TicketCreate] Aucune catégorie ID trouvée pour le type "${type}".`);
    await respond(interaction, '❌ **Erreur de configuration** : La catégorie Discord pour ce type de ticket est introuvable.');
    return null;
  }

  // 1. Vérification des permissions du bot
  const guild = interaction.guild;
  const requiredPerms = [
    PermissionsBitField.Flags.ManageChannels,
    PermissionsBitField.Flags.ViewChannel
  ];
  const targetParent = guild.channels.cache.get(categoryId);
  const checkTarget = targetParent || guild;

  if (!hasBotPermissions(checkTarget, requiredPerms)) {
    await respond(interaction, '❌ **Permissions du bot insuffisantes** : Le bot a besoin de la permission `Gérer les salons` pour créer un ticket.');
    return null;
  }

  // 2. Rôles et messages
  let viewRoles = categoryConfig?.viewRole || ticketSettings.viewRole;
  if (!Array.isArray(viewRoles)) viewRoles = viewRoles ? [viewRoles] : [];
  viewRoles = viewRoles.filter(r => r && typeof r === 'string' && r.trim() !== '');

  let mentionRoles = categoryConfig?.mentionRole || ticketSettings.mentionRole;
  if (!Array.isArray(mentionRoles)) mentionRoles = mentionRoles ? [mentionRoles] : [];
  mentionRoles = mentionRoles.filter(r => r && typeof r === 'string' && r.trim() !== '');

  const welcomeTitle = categoryConfig?.customWelcomeTitle || ticketSettings.ticketWelcomeTitle || 'Bienvenue dans votre ticket';
  const welcomeMsg = categoryConfig?.customWelcomeMessage || ticketSettings.ticketWelcomeMessage || "Bienvenue {user}";

  const ticketNumber = await getNextTicketNumber(interaction.guild?.id);
  ticketSettings.ticketCount = ticketNumber;

  let ticketName = `ticket-${interaction.user.id}-${Math.floor(Math.random() * 1000)}`;
  if (categoryConfig?.ticketName) {
    ticketName = categoryConfig.ticketName
      .replace(/{user}/g, interaction.user.username)
      .replace(/{id}/g, interaction.user.id)
      .replace(/{random}/g, Math.floor(Math.random() * 1000))
      .replace(/{number}/g, ticketNumber);
    ticketName = ticketName.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, '-').replace(/[^a-zA-Z0-9\-_]/g, '').substring(0, 99);
  }
  if (!ticketName || ticketName.length < 2) ticketName = `ticket-${ticketNumber}`;

  let channel;
  const parentCategory = categoryId ? (guild.channels.cache.get(categoryId) || await guild.channels.fetch(categoryId).catch(() => null)) : null;
  const validParentId = (parentCategory && parentCategory.type === ChannelType.GuildCategory) ? parentCategory.id : undefined;

  // 3. Création du salon textuel
  try {
    channel = await interaction.guild.channels.create({
      name: ticketName,
      type: ChannelType.GuildText,
      parent: validParentId,
      permissionOverwrites: [
        { id: interaction.guild.id, deny: [PermissionsBitField.Flags.ViewChannel] },
        { id: interaction.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
        { id: interaction.client.user.id, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] },
        ...viewRoles.map(roleId => ({ id: roleId, allow: [PermissionsBitField.Flags.ViewChannel, PermissionsBitField.Flags.SendMessages, PermissionsBitField.Flags.ReadMessageHistory] }))
      ]
    });
  } catch (error) {
    logger.error("[TicketCreate] Erreur lors de la création du salon ticket :", error);
    await respond(interaction, `❌ **Impossible de créer le ticket.**\nErreur technique : \`${error.message}\`\n👉 Vérifiez que la catégorie Discord existe toujours (ID: \`${categoryId}\`).`);
    return null;
  }

  // 4. Construction du conteneur V2
  const container = { type: 17, components: [] };
  container.components.push({ type: 12, items: [{ media: { url: interaction.user.displayAvatarURL({ extension: 'png', size: 128 }) } }] });
  container.components.push({ type: 10, content: `**${welcomeTitle}**` });
  container.components.push({ type: 14, spacing: 1, divider: true });
  container.components.push({ type: 10, content: welcomeMsg.replace('{user}', interaction.user.toString()) });
  container.components.push({ type: 14, spacing: 2 });
  container.components.push({ type: 10, content: `👤 **Créateur:** ${interaction.user} \n 📂 **Catégorie:** \`${type}\` \n 📅 **Date:** <t:${Math.floor(Date.now() / 1000)}:R>` });

  if (userInfo) {
    container.components.push({ type: 14, spacing: 1, divider: true });
    const safeName = (userInfo.name || 'Non renseigné').toString().trim().substring(0, 1000);
    let userFieldsContent = `📝 **Nom & Prénom:** ${safeName}`;
    const safePhone = (userInfo.phone || '').toString().trim();
    if (safePhone) userFieldsContent += `\n📞 **Téléphone:** ${safePhone.substring(0, 1000)}`;
    container.components.push({ type: 10, content: userFieldsContent });
  }
  container.components.push({ type: 14, spacing: 2 });

  // Boutons d'action dans le ticket (utilisent les customId canoniques ticket:action)
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:close').setLabel('Fermer le ticket').setStyle(ButtonStyle.Danger).setEmoji('🔒'),
    new ButtonBuilder().setCustomId('ticket:rename').setLabel('Renommer').setStyle(ButtonStyle.Secondary).setEmoji('✏️')
  );
  if (categoryConfig?.claimable) {
    row.addComponents(new ButtonBuilder().setCustomId('ticket:claim').setLabel('Prendre en charge').setStyle(ButtonStyle.Success).setEmoji('📌'));
  }
  container.components.push(row.toJSON());

  const mentionString = mentionRoles.map(r => `<@&${r}>`).join(' ');
  container.components.unshift({ type: 10, content: `${interaction.user} | ${mentionString}` });

  // 5. Envoi du message initial et pin
  try {
    const rawMessage = await interaction.client.rest.post(`/channels/${channel.id}/messages`, {
      body: { components: [container], flags: 32768 }
    });
    await interaction.client.rest.put(`/channels/${channel.id}/pins/${rawMessage.id}`);
  } catch (err) {
    logger.error("[TicketCreate] Erreur API REST V2, utilisation du fallback Embed :", err.message);
    try {
      const fallbackEmbed = new EmbedBuilder()
        .setTitle(`🎫 ${welcomeTitle}`)
        .setDescription(welcomeMsg.replace('{user}', interaction.user.toString()))
        .addFields(
          { name: '👤 Créateur', value: `${interaction.user}`, inline: true },
          { name: '📂 Catégorie', value: `\`${type}\``, inline: true }
        )
        .setColor('#2b2d31')
        .setFooter({ text: interaction.guild.name, iconURL: interaction.guild.iconURL() })
        .setTimestamp();
      const fallbackMsg = await channel.send({ content: `${interaction.user} | ${mentionString}`, embeds: [fallbackEmbed], components: [row] });
      await fallbackMsg.pin();
    } catch (fallbackErr) {
      logger.error("[TicketCreate] Le fallback Embed a également échoué :", fallbackErr.message);
    }
  }

  // 6. Réponse finale à l'utilisateur
  const confirmPayload = {
    components: [{
      type: 17,
      components: [{ type: 10, content: `✅ Ton ticket a été créé : ${channel}` }]
    }],
    flags: 32768 | MessageFlags.Ephemeral
  };
  await respond(interaction, confirmPayload);

  // 7. Sauvegarde dans MySQL
  try {
    await ticketStore.saveTicket({
      channelId: channel.id,
      ownerId: interaction.user.id,
      category: type,
      createdAt: Date.now(),
      isClosed: 0
    });
  } catch (e) {
    logger.error("[TicketCreate] Erreur sauvegarde tickets DB :", e.message);
  }

  return channel;
}

module.exports = {
  createTicketChannel
};
