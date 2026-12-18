// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS INTERACTIONS — Handlers de configuration administrateur
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  AttachmentBuilder,
  MessageFlags
} = require('discord.js');
const { getGuildTicketConfig, saveGuildTicketConfig, TICKET_PRESET_TEMPLATES } = require('../../../utils/ticketConfig');
const { getGuildSettings } = require('../../../utils/guildSettingsCache');
const {
  generateMainConfigPayload,
  generateCategoryEditPayload,
  generateCategoryStylePayload,
  generateCategoryParentPayload,
  generateCategoryRolePayload,
  generateGlobalRolePayload,
  generateGlobalArchivePayload
} = require('../ui/adminPanels');
const { generatePublicTicketPanel } = require('../ui/publicPanel');
const logger = require('../../../utils/logger');

/**
 * Met à jour ou répond à l'interaction de manière sécurisée.
 */
async function safeUpdateOrReply(interaction, payload) {
  try {
    if (interaction.isModalSubmit()) {
      if (typeof interaction.update === 'function') {
        return await interaction.update(payload);
      }
      return await interaction.reply(payload);
    }
    if (interaction.isButton() || interaction.isAnySelectMenu()) {
      return await interaction.update(payload);
    }
    return await interaction.reply(payload);
  } catch (err) {
    logger.warn('[TicketConfig] Fallback safe reply :', err.message);
    if (!interaction.replied && !interaction.deferred) {
      return await interaction.reply(payload).catch(() => {});
    }
    return await interaction.followUp(payload).catch(() => {});
  }
}

async function saveAndLog(interaction, ticketCategories, ticketSettings) {
  return await saveGuildTicketConfig(interaction.guild.id, ticketCategories, ticketSettings);
}

/**
 * Traitement des boutons du panneau de configuration des tickets.
 */
async function handleConfigButtons(interaction) {
  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild.id);
  const customId = interaction.customId;
  const action = customId.replace('ticket:config:', '');

  // ── Actions Principales ──
  if (action === 'btn_ticket_deploy_panel') {
    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId('ticket:config:select_ticket_deploy_channel')
      .setPlaceholder('📢 Choisir le salon où publier le panneau de tickets...')
      .setChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement);

    const container = { type: 17, components: [] };
    container.components.push({ type: 10, content: "**🚀 Envoyer le Panneau de Tickets**\nSélectionnez ci-dessous le salon texte dans lequel le bot doit poster le panneau d'ouverture de tickets :" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());

    const rowBack = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
    );
    container.components.push(rowBack.toJSON());

    return await safeUpdateOrReply(interaction, { components: [container], flags: 32768 | MessageFlags.Ephemeral });
  }

  if (action === 'config_edit_panel') {
    const modal = new ModalBuilder().setCustomId('ticket:config:modal_config_panel').setTitle('Configuration du Panel');
    const titleInput = new TextInputBuilder().setCustomId('panelTitle').setLabel('Titre du Panel').setStyle(TextInputStyle.Short).setValue(ticketSettings.panelTitle || 'Support');
    const descInput = new TextInputBuilder().setCustomId('panelDescription').setLabel('Description du Panel').setStyle(TextInputStyle.Paragraph).setValue(ticketSettings.panelDescription || '');
    const btnInput = new TextInputBuilder().setCustomId('buttonLabel').setLabel('Texte du Menu (Placeholder)').setStyle(TextInputStyle.Short).setValue(ticketSettings.buttonLabel || 'Ouvrir un ticket');
    const limitInput = new TextInputBuilder().setCustomId('maxTickets').setLabel('Limite Max de Tickets (ex: 1)').setStyle(TextInputStyle.Short).setValue(String(ticketSettings.maxTickets || 1));
    const globalCatInput = new TextInputBuilder().setCustomId('globalCategory').setLabel('ID Catégorie Unique (Vide = par type)').setStyle(TextInputStyle.Short).setRequired(false).setValue(ticketSettings.globalCategory || '');

    modal.addComponents(
      new ActionRowBuilder().addComponents(titleInput),
      new ActionRowBuilder().addComponents(descInput),
      new ActionRowBuilder().addComponents(btnInput),
      new ActionRowBuilder().addComponents(limitInput),
      new ActionRowBuilder().addComponents(globalCatInput)
    );
    return await interaction.showModal(modal);
  }

  if (action === 'config_edit_ticket') {
    const modal = new ModalBuilder().setCustomId('ticket:config:modal_config_ticket').setTitle('Configuration du Ticket');
    const welcomeTitle = new TextInputBuilder().setCustomId('ticketWelcomeTitle').setLabel('Titre Message Bienvenue').setStyle(TextInputStyle.Short).setValue(ticketSettings.ticketWelcomeTitle || '');
    const welcomeMsg = new TextInputBuilder().setCustomId('ticketWelcomeMessage').setLabel('Message de Bienvenue').setStyle(TextInputStyle.Paragraph).setValue(ticketSettings.ticketWelcomeMessage || '');
    modal.addComponents(
      new ActionRowBuilder().addComponents(welcomeTitle),
      new ActionRowBuilder().addComponents(welcomeMsg)
    );
    return await interaction.showModal(modal);
  }

  if (action === 'config_set_limit') {
    const modal = new ModalBuilder().setCustomId('ticket:config:modal_config_limit').setTitle('Limite de Tickets');
    const limitInput = new TextInputBuilder().setCustomId('maxTickets').setLabel('Max tickets par personne').setStyle(TextInputStyle.Short).setValue(String(ticketSettings.maxTickets || 1));
    modal.addComponents(new ActionRowBuilder().addComponents(limitInput));
    return await interaction.showModal(modal);
  }

  if (action === 'config_add_category') {
    const limit = 10;
    const currentCount = Object.keys(ticketCategories).length;

    if (currentCount >= limit) {
      return interaction.reply({
        content: `❌ **Limite de catégories atteinte** : Le maximum autorisé est de **${limit} catégories**.`,
        flags: MessageFlags.Ephemeral
      });
    }

    const modal = new ModalBuilder().setCustomId('ticket:config:modal_config_add_cat').setTitle('Ajouter une catégorie');
    const nameInput = new TextInputBuilder().setCustomId('catName').setLabel('Nom (ex: support)').setStyle(TextInputStyle.Short);
    const idInput = new TextInputBuilder().setCustomId('catId').setLabel('ID de la catégorie Discord').setStyle(TextInputStyle.Short);
    modal.addComponents(new ActionRowBuilder().addComponents(nameInput), new ActionRowBuilder().addComponents(idInput));
    return await interaction.showModal(modal);
  }

  if (action === 'btn_ticket_import_template') {
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('ticket:config:select_ticket_import_preset')
      .setPlaceholder('📥 Sélectionner un modèle de ticket à importer...')
      .addOptions([
        { label: '🤝 Support Général & Technique', value: 'general', description: 'Categories: Support Tech, Infos, Signalement' },
        { label: '💳 Boutique, VIP & Communauté', value: 'vip_shop', description: 'Categories: Boutique, Support Général, Partenariat' },
        { label: '🎮 Gaming, Tournois & Recrutement', value: 'gaming', description: 'Categories: Inscriptions, Recrutement, Problème Tech' }
      ]);

    const container = { type: 17, components: [] };
    container.components.push({ type: 10, content: "**📥 Importation de Modèle de Tickets**\nChoisissez un modèle préconfiguré pour mettre à jour automatiquement vos catégories et réglages de tickets." });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push(new ActionRowBuilder().addComponents(selectMenu).toJSON());

    const rowBack = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
    );
    container.components.push(rowBack.toJSON());

    return await safeUpdateOrReply(interaction, { components: [container], flags: 32768 | MessageFlags.Ephemeral });
  }

  if (action === 'btn_ticket_export_template') {
    const exportData = {
      guildId: interaction.guild.id,
      guildName: interaction.guild.name,
      exportedAt: new Date().toISOString(),
      ticketSettings,
      ticketCategories
    };

    const buffer = Buffer.from(JSON.stringify(exportData, null, 2), 'utf-8');
    const attachment = new AttachmentBuilder(buffer, { name: `ticket-config-${interaction.guild.id}.json` });

    return interaction.reply({
      content: `📤 **Exportation réussie !** Voici la configuration des tickets pour **${interaction.guild.name}** au format JSON :`,
      files: [attachment],
      flags: MessageFlags.Ephemeral
    });
  }

  if (action === 'config_remove_category') {
    const options = Object.keys(ticketCategories).map(k => ({ label: k, value: k, emoji: ticketCategories[k].emoji || '🎫' }));
    if (options.length === 0) {
      return interaction.reply({ content: "Aucune catégorie à supprimer.", flags: MessageFlags.Ephemeral });
    }
    const row = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder().setCustomId('ticket:config:menu_remove_category').setPlaceholder('Choisir la catégorie à supprimer').addOptions(options)
    );
    const rowBack = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
    );
    const container = { type: 17, components: [] };
    container.components.push({ type: 10, content: "**🗑️ Supprimer une catégorie**\nSélectionnez la catégorie à supprimer définitivement :" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push(row.toJSON());
    container.components.push(rowBack.toJSON());
    return await safeUpdateOrReply(interaction, { components: [container], flags: 32768 | MessageFlags.Ephemeral });
  }

  if (action === 'config_return_main') {
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Boutons de configuration globale (Rôles & Archives) ──
  if (action === 'config_set_roles') {
    const payload = generateGlobalRolePayload(
      interaction.guild,
      'view_roles',
      '👥 Rôles Staff Globaux',
      'Sélectionnez les rôles staff ayant accès à tous les tickets par défaut.',
      10
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'config_close_category') {
    const payload = generateGlobalArchivePayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'config_set_rename_role') {
    const payload = generateGlobalRolePayload(
      interaction.guild,
      'rename_role',
      '✏️ Rôle Renommer Global',
      'Sélectionnez le ou les rôles autorisés à renommer n\'importe quel ticket.',
      5
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'config_set_claim_role') {
    const payload = generateGlobalRolePayload(
      interaction.guild,
      'claim_role',
      '📌 Rôle Claim Global',
      'Sélectionnez le ou les rôles autorisés à prendre en charge (claim) n\'importe quel ticket.',
      5
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Réinitialisations Globales ──
  if (action === 'btn_reset_global_view_roles') {
    ticketSettings.viewRole = null;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'btn_reset_global_close_category') {
    ticketSettings.closeCategory = null;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'btn_reset_global_rename_role') {
    ticketSettings.renameRole = null;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action === 'btn_reset_global_claim_role') {
    ticketSettings.claimRole = null;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Délégation vers les actions d'édition de catégorie ──
  return await handleCategoryConfigAction(interaction, action, ticketCategories, ticketSettings);
}

/**
 * Traitement des actions spécifiques à une catégorie sélectionnée.
 */
async function handleCategoryConfigAction(interaction, action, ticketCategories, ticketSettings) {
  // 1. Bouton Rôle Renommer (à vérifier AVANT btn_edit_cat_rename_ pour éviter conflit de préfixe)
  if (action.startsWith('btn_edit_cat_rename_role_')) {
    const catName = action.replace('btn_edit_cat_rename_role_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'rename_role',
      '✏️ Rôle Autorisé à Renommer',
      `Sélectionnez le ou les rôles autorisés à renommer un ticket de la catégorie **${catName}**.`
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  // 2. Bouton Renommer la catégorie
  if (action.startsWith('btn_edit_cat_rename_')) {
    const catName = action.replace('btn_edit_cat_rename_', '');
    const modal = new ModalBuilder()
      .setCustomId(`ticket:config:modal_config_rename_cat_${catName}`)
      .setTitle(`Renommer : ${catName}`.slice(0, 45));

    const nameInput = new TextInputBuilder()
      .setCustomId('newCatName')
      .setLabel('Nouveau nom de la catégorie')
      .setStyle(TextInputStyle.Short)
      .setValue(catName)
      .setMaxLength(32)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
    return await interaction.showModal(modal);
  }

  // 3. Bouton Format Nom Ticket
  if (action.startsWith('btn_edit_cat_ticketname_')) {
    const catName = action.replace('btn_edit_cat_ticketname_', '');
    const modal = new ModalBuilder()
      .setCustomId(`ticket:config:modal_config_ticketname_${catName}`)
      .setTitle(`Format Nom : ${catName}`.slice(0, 45));

    const currentFormat = ticketCategories[catName]?.ticketName || 'ticket-{number}';
    const nameInput = new TextInputBuilder()
      .setCustomId('ticketNameFormat')
      .setLabel('Format du salon (ex: ticket-{number})')
      .setPlaceholder('{number}, {user}, {id}, {random}')
      .setStyle(TextInputStyle.Short)
      .setValue(currentFormat)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
    return await interaction.showModal(modal);
  }

  // 4. Bouton Emoji
  if (action.startsWith('btn_edit_cat_emoji_')) {
    const catName = action.replace('btn_edit_cat_emoji_', '');
    const modal = new ModalBuilder()
      .setCustomId(`ticket:config:modal_config_emoji_${catName}`)
      .setTitle(`Emoji : ${catName}`.slice(0, 45));

    const currentEmoji = ticketCategories[catName]?.emoji || '🎫';
    const emojiInput = new TextInputBuilder()
      .setCustomId('emoji')
      .setLabel('Emoji affiché sur le bouton')
      .setStyle(TextInputStyle.Short)
      .setValue(currentEmoji)
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(emojiInput));
    return await interaction.showModal(modal);
  }

  // 5. Bouton Couleur / Style
  if (action.startsWith('btn_edit_cat_style_')) {
    const catName = action.replace('btn_edit_cat_style_', '');
    const payload = generateCategoryStylePayload(interaction.guild, catName, ticketCategories[catName]);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 6. Bouton Message de bienvenue personnalisé
  if (action.startsWith('btn_edit_cat_msg_')) {
    const catName = action.replace('btn_edit_cat_msg_', '');
    const catData = ticketCategories[catName] || {};
    const modal = new ModalBuilder()
      .setCustomId(`ticket:config:modal_config_cat_msg_${catName}`)
      .setTitle(`Message Accueil : ${catName}`.slice(0, 45));

    const titleInput = new TextInputBuilder()
      .setCustomId('customWelcomeTitle')
      .setLabel('Titre du message (vide = global)')
      .setStyle(TextInputStyle.Short)
      .setValue(catData.customWelcomeTitle || '')
      .setRequired(false);

    const msgInput = new TextInputBuilder()
      .setCustomId('customWelcomeMessage')
      .setLabel('Message d\'accueil ({user} supporté)')
      .setStyle(TextInputStyle.Paragraph)
      .setValue(catData.customWelcomeMessage || '')
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder().addComponents(titleInput),
      new ActionRowBuilder().addComponents(msgInput)
    );
    return await interaction.showModal(modal);
  }

  // 7. Bouton ID Catégorie Discord
  if (action.startsWith('btn_edit_cat_id_')) {
    const catName = action.replace('btn_edit_cat_id_', '');
    const payload = generateCategoryParentPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 8. Toggles rapides
  if (action.startsWith('btn_toggle_claimable_')) {
    const catName = action.replace('btn_toggle_claimable_', '');
    if (ticketCategories[catName]) {
      ticketCategories[catName].claimable = !ticketCategories[catName].claimable;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
      const payload = await generateCategoryEditPayload(interaction.guild, catName);
      return await safeUpdateOrReply(interaction, payload);
    }
  }

  if (action.startsWith('btn_toggle_userinfo_')) {
    const catName = action.replace('btn_toggle_userinfo_', '');
    if (ticketCategories[catName]) {
      ticketCategories[catName].requireUserInfo = !ticketCategories[catName].requireUserInfo;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
      const payload = await generateCategoryEditPayload(interaction.guild, catName);
      return await safeUpdateOrReply(interaction, payload);
    }
  }

  if (action.startsWith('btn_toggle_claim_privacy_')) {
    const catName = action.replace('btn_toggle_claim_privacy_', '');
    if (ticketCategories[catName]) {
      ticketCategories[catName].privateOnClaim = !ticketCategories[catName].privateOnClaim;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
      const payload = await generateCategoryEditPayload(interaction.guild, catName);
      return await safeUpdateOrReply(interaction, payload);
    }
  }

  // 9. Sélecteurs de Rôles pour Catégorie
  if (action.startsWith('btn_edit_cat_view_')) {
    const catName = action.replace('btn_edit_cat_view_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'view',
      '👀 Rôle(s) d\'Accès Staff',
      `Sélectionnez les rôles autorisés à voir et traiter les tickets de la catégorie **${catName}**.`,
      10
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action.startsWith('btn_edit_cat_mention_')) {
    const catName = action.replace('btn_edit_cat_mention_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'mention',
      '🔔 Rôle(s) Mentionnés à l\'Ouverture',
      `Sélectionnez le ou les rôles qui recevront une mention ping lors de l'ouverture d'un ticket **${catName}**.`
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action.startsWith('btn_edit_cat_claim_role_')) {
    const catName = action.replace('btn_edit_cat_claim_role_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'claim_role',
      '📌 Rôle Autorisé à Claim',
      `Sélectionnez le ou les rôles autorisés à prendre en charge (claim) un ticket **${catName}**.`
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action.startsWith('btn_edit_cat_remove_claim_')) {
    const catName = action.replace('btn_edit_cat_remove_claim_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'remove_claim',
      '🚷 Retrait Rôles au Claim',
      `Sélectionnez le ou les rôles dont l'accès au salon sera révoqué lorsqu'un agent staff claim le ticket.`
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  if (action.startsWith('btn_edit_cat_remove_close_')) {
    const catName = action.replace('btn_edit_cat_remove_close_', '');
    const payload = generateCategoryRolePayload(
      interaction.guild,
      catName,
      'remove_close',
      '🚷 Retrait Rôles à la Fermeture',
      `Sélectionnez le ou les rôles dont l'accès au salon sera révoqué lors de la fermeture du ticket.`
    );
    return await safeUpdateOrReply(interaction, payload);
  }

  // 10. Réinitialisations de rôles par catégorie
  if (action.startsWith('btn_reset_cat_')) {
    const cleanAction = action.replace('btn_reset_cat_', '');
    const roleTypes = ['rename_role', 'claim_role', 'remove_claim', 'remove_close', 'view', 'mention'];
    let matchedType = null;
    let catName = '';

    for (const type of roleTypes) {
      if (cleanAction.startsWith(type + '_')) {
        matchedType = type;
        catName = cleanAction.replace(type + '_', '');
        break;
      }
    }

    if (matchedType && ticketCategories[catName]) {
      const fieldMap = {
        'view': 'viewRole',
        'mention': 'mentionRole',
        'rename_role': 'renameRole',
        'claim_role': 'claimRole',
        'remove_claim': 'removeRoleOnClaim',
        'remove_close': 'removeRoleOnClose'
      };
      ticketCategories[catName][fieldMap[matchedType]] = null;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
      const payload = await generateCategoryEditPayload(interaction.guild, catName);
      return await safeUpdateOrReply(interaction, payload);
    }
  }

  // 11. Retour au panneau de la catégorie
  if (action.startsWith('btn_back_cat_')) {
    const catName = action.replace('btn_back_cat_', '');
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }
}

/**
 * Traitement des Select Menus du panneau de configuration.
 */
async function handleConfigMenu(interaction) {
  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild.id);
  const customId = interaction.customId;
  const selectedValue = interaction.values ? interaction.values[0] : null;

  // ── Sélection d'une catégorie à configurer ──
  if (customId.includes('menu_edit_category')) {
    const payload = await generateCategoryEditPayload(interaction.guild, selectedValue);
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Suppression d'une catégorie ──
  if (customId.includes('menu_remove_category')) {
    delete ticketCategories[selectedValue];
    if (Array.isArray(ticketSettings.ticketCategoryOrder)) {
      ticketSettings.ticketCategoryOrder = ticketSettings.ticketCategoryOrder.filter(c => c !== selectedValue);
    }
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Import de Template Preset ──
  if (customId.includes('select_ticket_import_preset')) {
    const preset = TICKET_PRESET_TEMPLATES[selectedValue];
    if (preset) {
      const mergedSettings = { ...ticketSettings, ...preset.ticketSettings };
      const mergedCategories = { ...preset.ticketCategories };
      await saveAndLog(interaction, mergedCategories, mergedSettings);
      const payload = await generateMainConfigPayload(interaction.guild);
      return await safeUpdateOrReply(interaction, payload);
    }
  }

  // ── Déploiement dans un salon texte ──
  if (customId.includes('select_ticket_deploy_channel')) {
    const targetChannelId = selectedValue;
    const targetChannel = interaction.guild.channels.cache.get(targetChannelId);
    if (!targetChannel || !targetChannel.isTextBased()) {
      return await safeUpdateOrReply(interaction, {
        content: '❌ Salon invalide ou non textuel.',
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour Menu').setStyle(ButtonStyle.Secondary)
          ).toJSON()
        ]
      });
    }

    try {
      const panelPayload = await generatePublicTicketPanel(interaction.guild);
      await targetChannel.send(panelPayload);
      ticketSettings.panelChannelId = targetChannelId;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
      return await safeUpdateOrReply(interaction, {
        content: `✅ Panneau de tickets déployé avec succès dans le salon ${targetChannel} !`,
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour au Panneau').setStyle(ButtonStyle.Success)
          ).toJSON()
        ]
      });
    } catch (deployErr) {
      return await safeUpdateOrReply(interaction, {
        content: `❌ Impossible d'envoyer le message dans ce salon : ${deployErr.message}`,
        components: [
          new ActionRowBuilder().addComponents(
            new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour Menu').setStyle(ButtonStyle.Secondary)
          ).toJSON()
        ]
      });
    }
  }

  // ── Rôles & Catégorie Globaux ──
  if (customId.includes('select_global_view_roles')) {
    ticketSettings.viewRole = interaction.values;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_global_close_category')) {
    ticketSettings.closeCategory = selectedValue;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_global_rename_role')) {
    ticketSettings.renameRole = interaction.values;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_global_claim_role')) {
    ticketSettings.claimRole = interaction.values;
    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // ── Sélections spécifiques aux catégories ──
  if (customId.includes('select_cat_style_')) {
    const catName = customId.split('select_cat_style_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].style = selectedValue;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_parent_')) {
    const catName = customId.split('select_cat_parent_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].id = selectedValue;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_view_')) {
    const catName = customId.split('select_cat_view_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].viewRole = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_mention_')) {
    const catName = customId.split('select_cat_mention_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].mentionRole = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_rename_role_')) {
    const catName = customId.split('select_cat_rename_role_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].renameRole = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_claim_role_')) {
    const catName = customId.split('select_cat_claim_role_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].claimRole = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_remove_claim_')) {
    const catName = customId.split('select_cat_remove_claim_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].removeRoleOnClaim = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  if (customId.includes('select_cat_remove_close_')) {
    const catName = customId.split('select_cat_remove_close_')[1];
    if (ticketCategories[catName]) {
      ticketCategories[catName].removeRoleOnClose = interaction.values;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }
}

/**
 * Traitement des Modals de configuration des tickets.
 */
async function handleConfigModals(interaction) {
  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild.id);
  const customId = interaction.customId;

  // 1. Modal Textes Panel
  if (customId.includes('modal_config_panel')) {
    ticketSettings.panelTitle = interaction.fields.getTextInputValue('panelTitle');
    ticketSettings.panelDescription = interaction.fields.getTextInputValue('panelDescription');
    ticketSettings.buttonLabel = interaction.fields.getTextInputValue('buttonLabel');
    ticketSettings.maxTickets = parseInt(interaction.fields.getTextInputValue('maxTickets'), 10) || 1;
    ticketSettings.globalCategory = interaction.fields.getTextInputValue('globalCategory');

    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 2. Modal Textes Ticket
  if (customId.includes('modal_config_ticket')) {
    ticketSettings.ticketWelcomeTitle = interaction.fields.getTextInputValue('ticketWelcomeTitle').trim();
    ticketSettings.ticketWelcomeMessage = interaction.fields.getTextInputValue('ticketWelcomeMessage').trim();

    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 3. Modal Limite Max Tickets
  if (customId.includes('modal_config_limit')) {
    ticketSettings.maxTickets = parseInt(interaction.fields.getTextInputValue('maxTickets'), 10) || 1;

    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateMainConfigPayload(interaction.guild);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 4. Modal Ajouter une catégorie
  if (customId.includes('modal_config_add_cat')) {
    const catName = interaction.fields.getTextInputValue('catName').trim();
    const catId = interaction.fields.getTextInputValue('catId').trim();

    ticketCategories[catName] = {
      id: catId,
      ticketName: 'ticket-{number}',
      style: 'Primary',
      emoji: '🎫',
      requireUserInfo: false,
      claimable: true
    };

    if (Array.isArray(ticketSettings.ticketCategoryOrder)) {
      if (!ticketSettings.ticketCategoryOrder.includes(catName)) {
        ticketSettings.ticketCategoryOrder.push(catName);
      }
    }

    await saveAndLog(interaction, ticketCategories, ticketSettings);
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 5. Modal Renommer une catégorie
  if (customId.includes('modal_config_rename_cat_')) {
    const oldCatName = customId.split('modal_config_rename_cat_')[1];
    const newCatName = interaction.fields.getTextInputValue('newCatName').trim();

    if (!ticketCategories[oldCatName]) {
      const payload = await generateMainConfigPayload(interaction.guild);
      return await safeUpdateOrReply(interaction, payload);
    }

    if (!newCatName || newCatName === oldCatName) {
      const payload = await generateCategoryEditPayload(interaction.guild, oldCatName);
      return await safeUpdateOrReply(interaction, payload);
    }

    if (ticketCategories[newCatName]) {
      return await interaction.reply({
        content: `❌ Une catégorie nommée "**${newCatName}**" existe déjà.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // Réorganisation de l'objet en préservant les données
    const updatedCategories = {};
    for (const [k, v] of Object.entries(ticketCategories)) {
      if (k === oldCatName) {
        updatedCategories[newCatName] = v;
      } else {
        updatedCategories[k] = v;
      }
    }

    if (Array.isArray(ticketSettings.ticketCategoryOrder)) {
      ticketSettings.ticketCategoryOrder = ticketSettings.ticketCategoryOrder.map(c => c === oldCatName ? newCatName : c);
    }

    await saveAndLog(interaction, updatedCategories, ticketSettings);
    const payload = await generateCategoryEditPayload(interaction.guild, newCatName);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 6. Modal Format Nom de Ticket
  if (customId.includes('modal_config_ticketname_')) {
    const catName = customId.split('modal_config_ticketname_')[1];
    const format = interaction.fields.getTextInputValue('ticketNameFormat').trim();

    if (ticketCategories[catName]) {
      ticketCategories[catName].ticketName = format || 'ticket-{number}';
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 7. Modal Emoji de catégorie
  if (customId.includes('modal_config_emoji_')) {
    const catName = customId.split('modal_config_emoji_')[1];
    const emoji = interaction.fields.getTextInputValue('emoji').trim();

    if (ticketCategories[catName]) {
      ticketCategories[catName].emoji = emoji || '🎫';
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }

  // 8. Modal Message d'accueil par catégorie
  if (customId.includes('modal_config_cat_msg_')) {
    const catName = customId.split('modal_config_cat_msg_')[1];
    const customTitle = interaction.fields.getTextInputValue('customWelcomeTitle').trim();
    const customMsg = interaction.fields.getTextInputValue('customWelcomeMessage').trim();

    if (ticketCategories[catName]) {
      ticketCategories[catName].customWelcomeTitle = customTitle || null;
      ticketCategories[catName].customWelcomeMessage = customMsg || null;
      await saveAndLog(interaction, ticketCategories, ticketSettings);
    }
    const payload = await generateCategoryEditPayload(interaction.guild, catName);
    return await safeUpdateOrReply(interaction, payload);
  }
}

module.exports = {
  handleConfigButtons,
  handleConfigMenu,
  handleConfigModals,
  handleConfigRoleSelect: handleConfigMenu
};
