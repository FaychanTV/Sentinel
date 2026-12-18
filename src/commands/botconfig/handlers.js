const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle
} = require('discord.js');

const { getGuildSettings, saveGuildSettings } = require('../../utils/guildSettingsCache');
const {
  getInteractivePanels,
  getRoleMenus,
  getRulesPanel,
  getInteractivePanelById,
  createInteractivePanel,
  updateInteractivePanel,
  deleteInteractivePanel,
  updateInteractivePanelMessage
} = require('../../data/autoroles.db');
const { saveGradeWithRoles, deleteGrade, getGradeByKey, getGuildGrades } = require('../../data/grades.db');
const config = require('../../config');
const logger = require('../../utils/logger');

const pendingGradeNames = new Map();

// Brouillons en mémoire pour la configuration fine des grades (Rôle Maître + Rôles Secondaires)
const gradeDrafts = new Map();
function getGradeDraft(guildId, userId) {
  return gradeDrafts.get(`${guildId}:${userId}`) || null;
}
function setGradeDraft(guildId, userId, draft) {
  gradeDrafts.set(`${guildId}:${userId}`, draft);
}
function clearGradeDraft(guildId, userId) {
  gradeDrafts.delete(`${guildId}:${userId}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sessions pour le Règlement Officiel (Administration)
// ─────────────────────────────────────────────────────────────────────────────
const reglementDrafts = new Map();
function getReglementDraft(guildId, userId) {
  return reglementDrafts.get(`${guildId}:${userId}`) || null;
}
function setReglementDraft(guildId, userId, draft) {
  reglementDrafts.set(`${guildId}:${userId}`, draft);
}
function clearReglementDraft(guildId, userId) {
  reglementDrafts.delete(`${guildId}:${userId}`);
}

// ─────────────────────────────────────────────────────────────────────────────
// Sessions pour les Role Menus Multiples (Général)
// ─────────────────────────────────────────────────────────────────────────────
const roleMenuDrafts = new Map();
const pendingRoleMenuOptions = new Map();

function getRoleMenuDraft(guildId, userId) {
  const key = `${guildId}:${userId}`;
  if (!roleMenuDrafts.has(key)) {
    roleMenuDrafts.set(key, {
      id: null,
      messageId: null,
      channelId: null,
      title: '🎭 Choix des Rôles',
      description: 'Cliquez sur les options ci-dessous pour choisir vos rôles.',
      color: '#5865F2',
      isPlainText: false,
      interactionType: 'buttons',
      options: []
    });
  }
  return roleMenuDrafts.get(key);
}

function setRoleMenuDraft(guildId, userId, draft) {
  roleMenuDrafts.set(`${guildId}:${userId}`, draft);
}

function clearRoleMenuDraft(guildId, userId) {
  roleMenuDrafts.delete(`${guildId}:${userId}`);
  pendingRoleMenuOptions.delete(`${guildId}:${userId}`);
}

// Rétrocompatibilité
const getPanelDraft = getRoleMenuDraft;
const clearPanelDraft = clearRoleMenuDraft;
const pendingPanelOptions = pendingRoleMenuOptions;

const {
  deployStatChannels,
  deleteAllStatChannels,
  validateTimezone
} = require('../../utils/statChannelsManager');
const {
  generateHubPayload,
  generateAdminCategoryPayload,
  generateSecurityCategoryPayload,
  generateGeneralCategoryPayload,
  generateCommunityCategoryPayload,
  generateServicesCategoryPayload,
  generateGeneralPayload,
  generateLogsPayload,
  generateTemplatesPayload,
  generateAntiNukePayload,
  generateRecruitmentPayload,
  generateGradeManagementPayload,
  generateCanvasPayload,
  generateSanctionPanelConfigPayload,
  generateBotConfigHelpPayload,
  generateReglementPayload,
  generateRoleMenusPayload,
  generateInteractivePanelsPayload,
  generateStatChannelsPayload,
  generateMassRolePayload,
  generateHoneypotPayload,
  getMassRoleState,
  setActiveHubTab
} = require('./generators');
const { executeMassRole } = require('../../services/massRole.service');

const antinukeActiveTabs = new Map();
function getActiveAntiNukeTab(guildId) {
  return antinukeActiveTabs.get(guildId) || 'overview';
}
function setActiveAntiNukeTab(guildId, tab) {
  antinukeActiveTabs.set(guildId, tab);
}

function isGuildAdmin(interaction) {
  const guild = interaction.guild;
  if (!guild || !interaction.member) return false;
  if (interaction.member.id === guild.ownerId) return true;
  const { PermissionFlagsBits } = require('discord.js');
  return interaction.member.permissions?.has(PermissionFlagsBits.Administrator);
}

function wrapSafeInteraction(interaction) {
  if (interaction && !interaction._isUpdatePatched && typeof interaction.update === 'function') {
    const originalUpdate = interaction.update.bind(interaction);
    interaction.update = async (payload) => {
      if (interaction.deferred || interaction.replied) {
        return await interaction.editReply(payload);
      }
      return await originalUpdate(payload);
    };
    interaction._isUpdatePatched = true;
  }
}

/**
 * Handlers pour la redirection / navigation des boutons
 */
async function handleBotConfigButtons(interaction) {
  wrapSafeInteraction(interaction);

  if (!isGuildAdmin(interaction)) {
    return await interaction.reply({
      content: '❌ **Permissions insuffisantes** : Vous devez être Administrateur pour configurer le bot.',
      flags: MessageFlags.Ephemeral
    });
  }

  const guild = interaction.guild;
  const customId = interaction.customId;

  if (customId.startsWith('btn_config_help_')) {
    const section = customId.replace('btn_config_help_', '');
    const payload = generateBotConfigHelpPayload(section, guild);
    return await interaction.update(payload);
  }

  // Anciens sous-menus intermédiaires de catégories -> Redirection directe Hub Principal
  if (
    customId === 'btn_config_cat_admin' ||
    customId === 'btn_config_cat_security' ||
    customId === 'btn_config_cat_general' ||
    customId === 'btn_config_cat_community' ||
    customId === 'btn_config_cat_services'
  ) {
    const payload = await generateHubPayload(guild);
    return await interaction.update(payload);
  }

  if (customId === 'btn_config_hub_honeypot') {
    const payload = await generateHoneypotPayload(guild);
    return await interaction.update(payload);
  }

  if (customId === 'btn_config_hub_antiraid' || customId === 'botconfig:antiraid:hub') {
    const { generateAntiRaidConfigPayload } = require('../../features/antiraid/antiRaidConfig.ui');
    const payload = await generateAntiRaidConfigPayload(guild, interaction.client?.user?.id, 'general');
    return await interaction.update(payload);
  }

  if (customId === 'btn_config_main_menu') {
    const payload = await generateHubPayload(guild);
    return await interaction.update(payload);
  }
  if (customId.startsWith('botconfig:hub:tab:')) {
    const targetTab = customId.split(':')[3] || 'security';
    setActiveHubTab(guild.id, targetTab);
    const payload = await generateHubPayload(guild, targetTab);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_general') {
    const payload = await generateGeneralPayload(guild);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_logs') {
    const payload = await generateLogsPayload(guild);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_templates' || customId === 'botconfig:hub:templates') {
    const templateModule = require('../template');
    const payload = await templateModule.generateTemplateHubPayload(guild, interaction.user.id);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_permissions') {
    const { getPermsFromDB, generateMainMenu } = require('../permissions');
    const perms = await getPermsFromDB(guild.id);
    const payload = generateMainMenu(guild, perms);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_antinuke') {
    const payload = await generateAntiRaidConfigPayload(guild, 'general');
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_recrutement' || customId === 'btn_config_hub_canvas') {
    const payload = await generateHubPayload(guild);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_reglement') {
    let draft = getReglementDraft(guild.id, interaction.user.id);
    if (!draft) {
      const existingRules = await getRulesPanel(guild.id);
      draft = {
        id: existingRules?.id || null,
        messageId: existingRules?.message_id || null,
        channelId: existingRules?.channel_id || null,
        title: existingRules?.title || '📜 Règlement du Serveur',
        description: existingRules?.description || 'Veuillez lire attentivement le règlement du serveur avant d\'interagir.\nCliquez sur le bouton ci-dessous pour accepter le règlement et débloquer vos accès.',
        color: existingRules?.color || '#5865F2',
        isPlainText: existingRules ? !!existingRules.is_plain_text : false,
        buttonLabel: existingRules?.options?.[0]?.label || 'Accepter le règlement',
        buttonEmoji: existingRules?.options?.[0]?.emoji || '✅',
        roleIds: existingRules?.options?.[0]?.role_ids || []
      };
      setReglementDraft(guild.id, interaction.user.id, draft);
    }
    const payload = await generateReglementPayload(guild, null, draft);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_role_menus' || customId === 'btn_config_hub_autorole_panels') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const payload = await generateRoleMenusPayload(guild, null, draft);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_stats') {
    const payload = await generateStatChannelsPayload(guild);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_hub_massrole') {
    const state = getMassRoleState(guild.id);
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_act_add') {
    const state = getMassRoleState(guild.id);
    state.action = 'add';
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_act_remove') {
    const state = getMassRoleState(guild.id);
    state.action = 'remove';
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_tgt_humans') {
    const state = getMassRoleState(guild.id);
    state.target = 'humans';
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_tgt_bots') {
    const state = getMassRoleState(guild.id);
    state.target = 'bots';
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_tgt_all') {
    const state = getMassRoleState(guild.id);
    state.target = 'all';
    const payload = generateMassRolePayload(guild, state);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_massrole_execute') {
    const state = getMassRoleState(guild.id);
    if (!state.roleId) {
      const payload = generateMassRolePayload(guild, state, '❌ **Aucun rôle sélectionné.**');
      return await interaction.update(payload);
    }

    const role = guild.roles.cache.get(state.roleId);
    if (!role) {
      const payload = generateMassRolePayload(guild, state, '❌ **Rôle introuvable sur ce serveur.**');
      return await interaction.update(payload);
    }

    await interaction.deferUpdate();

    const result = await executeMassRole({
      guild,
      role,
      action: state.action,
      target: state.target,
      executorMember: interaction.member
    });

    let statusMsg;
    if (result.success) {
      if (result.total === 0) {
        statusMsg = `ℹ️ ${result.message || 'Aucun membre à modifier.'}`;
      } else {
        statusMsg =
          `✅ **Opération terminée avec succès !**\n` +
          `• **Membres modifiés :** \`${result.modified} / ${result.total}\`\n` +
          (result.failed > 0 ? `• **Échecs :** \`${result.failed}\`\n` : '') +
          `• **Durée :** \`${result.durationSeconds}s\``;
      }
    } else {
      statusMsg = `❌ **Échec de l'opération :** ${result.error}`;
    }

    const payload = generateMassRolePayload(guild, state, statusMsg);
    return await interaction.editReply(payload);
  }
  if (customId === 'btn_config_hub_tickets') {
    const ticketsModule = require('../tickets');
    await ticketsModule.ticketconfig.executeButton(interaction);
    return;
  }
  if (customId === 'btn_config_hub_sanctions') {
    const payload = await generateSanctionPanelConfigPayload(guild);
    return await interaction.update(payload);
  }
  if (customId === 'btn_config_sanctions_deploy') {
    try {
      const { findChannelByBehavior } = require('../../utils/channelResolver');
      const { generateSanctionPanelPayload } = require('../../utils/sanctionManager');

      const panelChannel = await findChannelByBehavior(guild, 'sanction_panel');
      if (!panelChannel) {
        return await interaction.reply({
          content: '❌ Aucun salon `sanction_panel` trouvé sur ce serveur.',
          flags: MessageFlags.Ephemeral
        });
      }

      const payload = generateSanctionPanelPayload();
      await panelChannel.send(payload);

      const successText = `✅ **Panneau déployé** dans <#${panelChannel.id || panelChannel}> avec succès !`;
      const configPayload = await generateSanctionPanelConfigPayload(guild, successText);

      return await interaction.update(configPayload);
    } catch (err) {
      logger.error('[BotConfig] Erreur deploy panneau sanctions :', err.stack || err.message);
      if (!interaction.replied && !interaction.deferred) {
      }
    }
  }

  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};

  if (customId === 'btn_config_bot_toggle_autorole') {
    if (!template.settings.auto_role) template.settings.auto_role = { enabled: false };
    template.settings.auto_role.enabled = !template.settings.auto_role.enabled;
    await saveGuildSettings(guild.id, template);
    const payload = await generateGeneralPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_bot_prefix') {
    const modal = new ModalBuilder().setCustomId('modal_config_bot_prefix').setTitle('Modifier le préfixe');
    modal.addComponents(new ActionRowBuilder().addComponents(
      new TextInputBuilder().setCustomId('prefix_input').setLabel('Préfixe global').setStyle(TextInputStyle.Short).setValue(template.settings.prefix || '*').setMaxLength(5)
    ));
    await interaction.showModal(modal);
  }
  // ─────────────────────────────────────────────────────────────────────────────
  //  RÈGLEMENT DU SERVEUR (ADMINISTRATION)
  // ─────────────────────────────────────────────────────────────────────────────
  else if (customId === 'btn_reglement_set_channel') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    const payload = await generateReglementPayload(guild, null, draft, 'channel');
    return await interaction.update(payload);
  }
  else if (customId === 'btn_reglement_set_content') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    const modal = new ModalBuilder()
      .setCustomId('modal_reglement_content')
      .setTitle('Titre & Articles du Règlement');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('reglement_title')
          .setLabel('Titre du message de règlement')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.title || '')
          .setRequired(true)
          .setMaxLength(255)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('reglement_desc')
          .setLabel('Texte / Règles du serveur')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(draft.description || '')
          .setRequired(true)
          .setMaxLength(4000)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('reglement_color')
          .setLabel('Couleur Hexadécimale (si Embed Discord)')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.color || '#5865F2')
          .setRequired(false)
          .setMaxLength(10)
      )
    );
    return await interaction.showModal(modal);
  }
  else if (customId === 'btn_reglement_set_roles') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    const payload = await generateReglementPayload(guild, null, draft, 'roles');
    return await interaction.update(payload);
  }
  else if (customId === 'btn_reglement_toggle_format') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    draft.isPlainText = !draft.isPlainText;
    const msg = draft.isPlainText ? '📝 Format basculé sur **Texte brut** (idéal pour charte).' : '🎨 Format basculé sur **Embed Discord**.';
    const payload = await generateReglementPayload(guild, msg, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'btn_reglement_set_button') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    const modal = new ModalBuilder()
      .setCustomId('modal_reglement_button')
      .setTitle('Bouton d\'Acceptation');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('button_label')
          .setLabel('Libellé du bouton')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.buttonLabel || 'Accepter le règlement')
          .setRequired(true)
          .setMaxLength(80)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('button_emoji')
          .setLabel('Emoji (ex: ✅, 📜, 🛡️)')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.buttonEmoji || '✅')
          .setRequired(false)
          .setMaxLength(10)
      )
    );
    return await interaction.showModal(modal);
  }
  else if (customId === 'btn_reglement_publish') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    if (!draft.channelId || !draft.roleIds || draft.roleIds.length === 0) {
      const payload = await generateReglementPayload(guild, '❌ Impossible de publier : salon manquant ou aucun rôle attribué configuré.', draft);
      return await interaction.update(payload);
    }

    const channel = guild.channels.cache.get(draft.channelId);
    if (!channel || !channel.isTextBased()) {
      const payload = await generateReglementPayload(guild, '❌ Le salon sélectionné est introuvable ou n\'est pas un salon textuel.', draft);
      return await interaction.update(payload);
    }

    try {
      const btn = new ButtonBuilder()
        .setCustomId('reglement_btn_accept')
        .setLabel(draft.buttonLabel || 'Accepter le règlement')
        .setStyle(ButtonStyle.Success);
      if (draft.buttonEmoji) btn.setEmoji(draft.buttonEmoji);

      const components = [new ActionRowBuilder().addComponents(btn)];

      let messagePayload = {};
      if (draft.isPlainText) {
        messagePayload = {
          content: `${draft.title ? `## ${draft.title}\n\n` : ''}${draft.description}`,
          components
        };
      } else {
        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
          .setTitle(draft.title || '📜 Règlement du Serveur')
          .setDescription(draft.description || null)
          .setColor(draft.color || '#5865F2')
          .setTimestamp();
        messagePayload = {
          embeds: [embed],
          components
        };
      }

      let sentMsg = null;
      if (draft.messageId) {
        sentMsg = await channel.messages.fetch(draft.messageId).catch(() => null);
      }

      if (sentMsg) {
        await sentMsg.edit(messagePayload);
      } else {
        sentMsg = await channel.send(messagePayload);
        draft.messageId = sentMsg.id;
      }

      const options = [{
        id: 'accept',
        label: draft.buttonLabel || 'Accepter le règlement',
        emoji: draft.buttonEmoji || '✅',
        role_ids: draft.roleIds
      }];

      if (draft.id) {
        await updateInteractivePanel({
          id: draft.id,
          guild_id: guild.id,
          channel_id: draft.channelId,
          message_id: draft.messageId,
          title: draft.title,
          description: draft.description,
          color: draft.color,
          is_plain_text: draft.isPlainText ? 1 : 0,
          interaction_type: 'rules',
          options
        });
      } else {
        const newId = await createInteractivePanel({
          guild_id: guild.id,
          channel_id: draft.channelId,
          message_id: draft.messageId,
          title: draft.title,
          description: draft.description,
          color: draft.color,
          is_plain_text: draft.isPlainText ? 1 : 0,
          interaction_type: 'rules',
          options
        });
        draft.id = newId;
      }

      setReglementDraft(guild.id, interaction.user.id, draft);
      logger.info(`[Règlement] Règlement mis à jour/publié dans #${channel.name} sur ${guild.name} par ${interaction.user.tag}`);

      const payload = await generateReglementPayload(
        guild,
        `🚀 **Règlement officiel déployé avec succès !** Retrouvez-le dès maintenant dans <#${channel.id}>.`,
        draft
      );
      return await interaction.update(payload);
    } catch (err) {
      logger.error('[Règlement] Erreur lors de la publication du règlement :', err);
      const payloadErr = await generateReglementPayload(guild, `❌ **Erreur de publication** : ${err.message}`, draft);
      return await interaction.update(payloadErr);
    }
  }

  // ─────────────────────────────────────────────────────────────────────────────
  //  GESTIONNAIRE DE ROLE MENUS MULTIPLES (GÉNÉRAL)
  // ─────────────────────────────────────────────────────────────────────────────
  else if (customId === 'btn_rolemenu_new') {
    clearRoleMenuDraft(guild.id, interaction.user.id);
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const payload = await generateRoleMenusPayload(guild, '✨ Nouveau brouillon de Role Menu vierge initialisé.', draft);
    return await interaction.update(payload);
  }
  else if (customId === 'btn_rolemenu_set_channel' || customId === 'btn_autorole_panel_set_channel') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const payload = await generateRoleMenusPayload(guild, null, draft, 'channel');
    return await interaction.update(payload);
  }
  else if (customId === 'btn_rolemenu_set_content' || customId === 'btn_autorole_panel_set_content') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const modal = new ModalBuilder()
      .setCustomId('modal_rolemenu_content')
      .setTitle('Titre & Description du Role Menu');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('rolemenu_title')
          .setLabel('Titre du message')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.title || '')
          .setRequired(true)
          .setMaxLength(255)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('rolemenu_desc')
          .setLabel('Description / Consignes')
          .setStyle(TextInputStyle.Paragraph)
          .setValue(draft.description || '')
          .setRequired(true)
          .setMaxLength(4000)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('rolemenu_color')
          .setLabel('Couleur Hexadécimale (si Embed Discord)')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.color || '#5865F2')
          .setRequired(false)
          .setMaxLength(10)
      )
    );
    return await interaction.showModal(modal);
  }
  else if (customId === 'btn_rolemenu_toggle_format' || customId === 'btn_autorole_panel_toggle_format') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    draft.isPlainText = !draft.isPlainText;
    const msg = draft.isPlainText ? '📝 Format basculé sur **Texte brut**.' : '🎨 Format basculé sur **Embed Discord**.';
    const payload = await generateRoleMenusPayload(guild, msg, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'btn_rolemenu_toggle_type' || customId === 'btn_autorole_panel_toggle_type') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    draft.interactionType = draft.interactionType === 'buttons' ? 'dropdown' : 'buttons';
    const msg = draft.interactionType === 'dropdown' ? '📋 Type d\'interaction défini sur **Menu Déroulant**.' : '🔘 Type d\'interaction défini sur **Boutons**.';
    const payload = await generateRoleMenusPayload(guild, msg, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'btn_rolemenu_add_option' || customId === 'btn_autorole_panel_add_option') {
    const modal = new ModalBuilder()
      .setCustomId('modal_rolemenu_option')
      .setTitle('Ajouter une Option / Rôles');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('option_label')
          .setLabel('Libellé du bouton ou de l\'option')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setPlaceholder('ex: Notifs Annonces, Dev, Design...')
          .setMaxLength(80)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('option_emoji')
          .setLabel('Emoji facultatif (ex: 🔔, 💻, 🎨)')
          .setStyle(TextInputStyle.Short)
          .setRequired(false)
          .setMaxLength(10)
      )
    );
    return await interaction.showModal(modal);
  }
  else if (customId === 'btn_rolemenu_remove_option_menu') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const payload = await generateRoleMenusPayload(guild, null, draft, 'remove_option');
    return await interaction.update(payload);
  }
  else if (customId === 'btn_rolemenu_delete') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    if (!draft.id) {
      const payload = await generateRoleMenusPayload(guild, '❌ Aucun Role Menu n\'est actuellement en cours d\'édition.', draft);
      return await interaction.update(payload);
    }

    const panelId = draft.id;
    try {
      if (draft.channelId && draft.messageId) {
        const channel = guild.channels.cache.get(draft.channelId);
        if (channel && channel.isTextBased()) {
          const msg = await channel.messages.fetch(draft.messageId).catch(() => null);
          if (msg) await msg.delete().catch(() => {});
        }
      }

      await deleteInteractivePanel(guild.id, panelId);
      logger.info(`[RoleMenu] Role Menu #${panelId} supprimé sur ${guild.name} par ${interaction.user.tag}`);
      clearRoleMenuDraft(guild.id, interaction.user.id);

      const freshDraft = getRoleMenuDraft(guild.id, interaction.user.id);
      const payload = await generateRoleMenusPayload(guild, `🗑️ Le Role Menu #${panelId} a été supprimé avec succès.`, freshDraft);
      return await interaction.update(payload);
    } catch (err) {
      logger.error('[RoleMenu] Erreur suppression menu :', err.message);
      const payload = await generateRoleMenusPayload(guild, `❌ Erreur lors de la suppression : ${err.message}`, draft);
      return await interaction.update(payload);
    }
  }
  else if (customId === 'btn_rolemenu_publish' || customId === 'btn_autorole_panel_publish') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    if (!draft.channelId || !draft.options || draft.options.length === 0) {
      const payload = await generateRoleMenusPayload(guild, '❌ Impossible de publier : salon manquant ou aucune option configurée.', draft);
      return await interaction.update(payload);
    }

    const channel = guild.channels.cache.get(draft.channelId);
    if (!channel || !channel.isTextBased()) {
      const payload = await generateRoleMenusPayload(guild, '❌ Le salon cible est introuvable ou n\'est pas un salon textuel.', draft);
      return await interaction.update(payload);
    }

    try {
      // 1. Si nouveau menu, création préalable en BDD pour obtenir l'ID
      let panelId = draft.id;
      if (!panelId) {
        panelId = await createInteractivePanel({
          guild_id: guild.id,
          channel_id: draft.channelId,
          title: draft.title,
          description: draft.description,
          color: draft.color,
          is_plain_text: draft.isPlainText ? 1 : 0,
          interaction_type: draft.interactionType,
          options: draft.options
        });
        draft.id = panelId;
      }

      // 2. Construction des composants Discord
      const components = [];

      if (draft.interactionType === 'buttons') {
        const rows = [];
        let currentRow = new ActionRowBuilder();

        draft.options.forEach((opt) => {
          if (currentRow.components.length === 5) {
            rows.push(currentRow);
            currentRow = new ActionRowBuilder();
          }
          const btn = new ButtonBuilder()
            .setCustomId(`autorole_btn_${panelId}_${opt.id}`)
            .setLabel(opt.label)
            .setStyle(ButtonStyle.Primary);
          if (opt.emoji) btn.setEmoji(opt.emoji);
          currentRow.addComponents(btn);
        });

        if (currentRow.components.length > 0) {
          rows.push(currentRow);
        }
        components.push(...rows);
      } else {
        const { StringSelectMenuBuilder, StringSelectMenuOptionBuilder } = require('discord.js');
        const selectMenu = new StringSelectMenuBuilder()
          .setCustomId(`autorole_select_${panelId}`)
          .setPlaceholder('Sélectionnez vos rôles...')
          .setMinValues(0)
          .setMaxValues(draft.options.length)
          .addOptions(
            draft.options.map(opt => {
              const optBuilder = new StringSelectMenuOptionBuilder()
                .setLabel(opt.label.slice(0, 100))
                .setValue(String(opt.id))
                .setDescription(`Rôles associés (${opt.role_ids?.length || 0})`);
              if (opt.emoji) optBuilder.setEmoji(opt.emoji);
              return optBuilder;
            })
          );
        components.push(new ActionRowBuilder().addComponents(selectMenu));
      }

      let messagePayload = {};
      if (draft.isPlainText) {
        messagePayload = {
          content: `${draft.title ? `## ${draft.title}\n\n` : ''}${draft.description}`,
          components
        };
      } else {
        const { EmbedBuilder } = require('discord.js');
        const embed = new EmbedBuilder()
          .setTitle(draft.title || 'Choix des Rôles')
          .setDescription(draft.description || null)
          .setColor(draft.color || '#5865F2')
          .setTimestamp();
        messagePayload = {
          embeds: [embed],
          components
        };
      }

      // 3. Envoi ou mise à jour du message Discord existant
      let sentMessage = null;
      if (draft.messageId) {
        sentMessage = await channel.messages.fetch(draft.messageId).catch(() => null);
      }

      if (sentMessage) {
        await sentMessage.edit(messagePayload);
      } else {
        sentMessage = await channel.send(messagePayload);
        draft.messageId = sentMessage.id;
      }

      // 4. Mise à jour complète en base de données
      await updateInteractivePanel({
        id: panelId,
        guild_id: guild.id,
        channel_id: draft.channelId,
        message_id: draft.messageId,
        title: draft.title,
        description: draft.description,
        color: draft.color,
        is_plain_text: draft.isPlainText ? 1 : 0,
        interaction_type: draft.interactionType,
        options: draft.options
      });

      setRoleMenuDraft(guild.id, interaction.user.id, draft);
      logger.info(`[RoleMenu] Role Menu #${panelId} déployé/mis à jour dans #${channel.name} sur ${guild.name} par ${interaction.user.tag}`);

      const payloadSuccess = await generateRoleMenusPayload(
        guild,
        `🚀 **Role Menu #${panelId} publié / mis à jour avec succès !** Retrouvez-le dès maintenant dans <#${channel.id}>.`,
        draft
      );
      return await interaction.update(payloadSuccess);
    } catch (err) {
      logger.error('[RoleMenu] Erreur lors de la publication du menu :', err);
      const payloadErr = await generateRoleMenusPayload(guild, `❌ **Erreur de déploiement** : ${err.message}`, draft);
      return await interaction.update(payloadErr);
    }
  }
  else if (customId.startsWith('btn_config_bot_disable_log_') || customId === 'btn_config_bot_reset_clear') {
    const activeType = customId.replace('btn_config_bot_disable_log_', '');
    const typeMap = {
      'log_type_welcome': 'welcome_channel',
      'log_type_leave': 'leave_channel',
      'log_type_clear': 'clear_channels',
      'log_type_mod': 'log_moderation',
      'log_type_msg': 'log_messages',
      'log_type_srv': 'log_serveur',
      'log_type_mbr': 'log_membres',
      'log_type_acc': 'log_access',
      'log_type_voc': 'log_vocal'
    };
    const settingsKey = typeMap[activeType];
    if (settingsKey) {
      delete template.settings[settingsKey];
      if (activeType === 'log_type_clear') delete template.settings.clear_channel;
      await saveGuildSettings(guild.id, template);
    }
    const payload = await generateLogsPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_recrutement_set_channel') {
    const payload = await generateRecruitmentPayload(guild, 'recrutement_channel');
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_recrutement_set_roles') {
    const payload = await generateRecruitmentPayload(guild, 'recrutement_staff');
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_recrutement_add_grade') {
    const grades = await getGuildGrades(guild.id);
    let draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft) {
      if (grades.length > 0) {
        const g = grades[0];
        draft = {
          grade_key: g.grade_key,
          name: g.name,
          master_role_id: g.master_role_id || (g.role_ids[0] || null),
          secondary_role_ids: g.role_ids.filter(id => id !== (g.master_role_id || g.role_ids[0])),
          isNew: false
        };
      } else {
        draft = {
          grade_key: '',
          name: '',
          master_role_id: null,
          secondary_role_ids: [],
          isNew: true
        };
      }
      setGradeDraft(guild.id, interaction.user.id, draft);
    }
    const payload = await generateGradeManagementPayload(guild, draft);
    await interaction.update(payload);
  }
  else if (customId === 'btn_grade_new') {
    const draft = {
      grade_key: '',
      name: '',
      master_role_id: null,
      secondary_role_ids: [],
      isNew: true
    };
    setGradeDraft(guild.id, interaction.user.id, draft);
    const payload = await generateGradeManagementPayload(
      guild,
      draft,
      null,
      "✨ **Nouveau grade initialisé.** Cliquez sur **✏️ Nom & Clé** pour définir son identité."
    );
    await interaction.update(payload);
  }
  else if (customId === 'btn_grade_edit_info') {
    let draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft) {
      draft = { grade_key: '', name: '', master_role_id: null, secondary_role_ids: [], isNew: true };
      setGradeDraft(guild.id, interaction.user.id, draft);
    }
    const modal = new ModalBuilder()
      .setCustomId('modal_config_grade_info')
      .setTitle('Identité du Grade');

    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('grade_name')
          .setLabel('Nom affiché (ex: Modérateur, Guide)')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.name || '')
          .setRequired(true)
          .setMaxLength(64)
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('grade_key')
          .setLabel('Clé unique (ex: modo, guide)')
          .setStyle(TextInputStyle.Short)
          .setValue(draft.grade_key || '')
          .setRequired(true)
          .setMaxLength(32)
      )
    );
    await interaction.showModal(modal);
  }
  else if (customId === 'btn_grade_set_master') {
    const draft = getGradeDraft(guild.id, interaction.user.id);
    const payload = await generateGradeManagementPayload(
      guild,
      draft,
      'master',
      "👑 **Sélectionnez le Rôle Maître** dans le menu déroulant ci-dessous."
    );
    await interaction.update(payload);
  }
  else if (customId === 'btn_grade_set_secondary') {
    const draft = getGradeDraft(guild.id, interaction.user.id);
    const payload = await generateGradeManagementPayload(
      guild,
      draft,
      'secondary',
      "🎭 **Sélectionnez les Rôles Additionnels / Permissions** dans le menu déroulant ci-dessous."
    );
    await interaction.update(payload);
  }
  else if (customId === 'btn_grade_save') {
    const draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft || !draft.grade_key || !draft.name) {
      const payload = await generateGradeManagementPayload(
        guild,
        draft,
        null,
        "❌ **Informations incomplètes :** Veuillez d'abord renseigner le nom et la clé via le bouton **✏️ Nom & Clé**."
      );
      return await interaction.update(payload);
    }
    if (!draft.master_role_id) {
      const payload = await generateGradeManagementPayload(
        guild,
        draft,
        'master',
        "❌ **Rôle Maître manquant :** Un grade doit impérativement posséder un **Rôle Maître**. Sélectionnez-le ci-dessous."
      );
      return await interaction.update(payload);
    }

    try {
      await saveGradeWithRoles(
        guild.id,
        draft.grade_key,
        draft.name,
        draft.secondary_role_ids || [],
        draft.master_role_id
      );
      draft.isNew = false;
      setGradeDraft(guild.id, interaction.user.id, draft);
      const payload = await generateGradeManagementPayload(
        guild,
        draft,
        null,
        `✅ **Grade "${draft.name}" enregistré avec succès !**\n👑 Rôle Maître : <@&${draft.master_role_id}> | 🎭 ${draft.secondary_role_ids?.length || 0} rôle(s) secondaire(s).`
      );
      await interaction.update(payload);
    } catch (err) {
      logger.error('[BotConfig] Erreur sauvegarde grade :', err.message);
      const payload = await generateGradeManagementPayload(
        guild,
        draft,
        null,
        `❌ **Erreur d'enregistrement MariaDB :** ${err.message}`
      );
      await interaction.update(payload);
    }
  }
  else if (customId === 'btn_grade_delete') {
    const draft = getGradeDraft(guild.id, interaction.user.id);
    if (draft && draft.grade_key && !draft.isNew) {
      try {
        await deleteGrade(guild.id, draft.grade_key);
        clearGradeDraft(guild.id, interaction.user.id);
        const grades = await getGuildGrades(guild.id);
        let nextDraft = null;
        if (grades.length > 0) {
          const g = grades[0];
          nextDraft = {
            grade_key: g.grade_key,
            name: g.name,
            master_role_id: g.master_role_id || (g.role_ids[0] || null),
            secondary_role_ids: g.role_ids.filter(id => id !== (g.master_role_id || g.role_ids[0])),
            isNew: false
          };
          setGradeDraft(guild.id, interaction.user.id, nextDraft);
        }
        const payload = await generateGradeManagementPayload(
          guild,
          nextDraft,
          null,
          `🗑️ **Le grade "${draft.name}" a été définitivement supprimé.**`
        );
        await interaction.update(payload);
      } catch (err) {
        logger.error('[BotConfig] Erreur suppression grade :', err.message);
        const payload = await generateGradeManagementPayload(
          guild,
          draft,
          null,
          `❌ **Erreur lors de la suppression :** ${err.message}`
        );
        await interaction.update(payload);
      }
    }
  }
  else if (customId === 'btn_grade_back_recrutement') {
    clearGradeDraft(guild.id, interaction.user.id);
    const payload = await generateRecruitmentPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_recrutement_del_grade') {
    const payload = await generateRecruitmentPayload(guild, 'recrutement_del_grade');
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_recrutement_deploy') {
    const container = { type: 17, components: [] };
    container.components.push({ type: 10, content: "🤝 **Espace Recrutement & Candidatures**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({ type: 10, content: "Sélectionnez l'option souhaitée pour postuler ou modifier votre statut." });
    container.components.push({ type: 14, spacing: 2 });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('recrutement_btn_apply').setLabel('Postuler (Candidature)').setStyle(ButtonStyle.Success).setEmoji('📝'),
      new ButtonBuilder().setCustomId('recrutement_btn_upgrade').setLabel('Demander Grade / Promotion').setStyle(ButtonStyle.Primary).setEmoji('📈'),
      new ButtonBuilder().setCustomId('recrutement_btn_reset').setLabel('Retrait des Rôles').setStyle(ButtonStyle.Danger).setEmoji('🗑️')
    );
    container.components.push(row.toJSON());

    await interaction.channel.send({ components: [container] });

    const payload = await generateRecruitmentPayload(guild);
    if (payload.components[0]?.components) {
      payload.components[0].components.splice(1, 0, {
        type: 10,
        content: "✅ **Le panel de recrutement a été déployé avec succès dans ce salon !**\n"
      });
    }
    await interaction.update(payload);
  }
  else if (customId === 'btn_config_template_list') {
    const templateModule = require('../template');
    await templateModule.handleTemplateActions(interaction, 'list');
  }
  else if (customId === 'btn_config_template_load') {
    const templateModule = require('../template');
    await templateModule.handleTemplateActions(interaction, 'load');
  }
  else if (customId === 'btn_config_template_export') {
    const templateModule = require('../template');
    await templateModule.handleTemplateActions(interaction, 'export');
  }
  else if (customId === 'btn_canvas_edit_gradient') {
    const modal = new ModalBuilder().setCustomId('modal_canvas_gradient').setTitle('🎨 Dégradé de Fond (Canvas Welcome)');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('gradient_start').setLabel('Couleur de départ (ex: #0a0a0f)').setStyle(TextInputStyle.Short).setRequired(true).setValue(template.settings?.canvas?.gradient_start || '#0a0a0f')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('gradient_end').setLabel('Couleur centrale (ex: #201135)').setStyle(TextInputStyle.Short).setRequired(true).setValue(template.settings?.canvas?.gradient_end || '#201135')
      )
    );
    await interaction.showModal(modal);
  }
  else if (customId === 'btn_canvas_edit_neons') {
    const modal = new ModalBuilder().setCustomId('modal_canvas_neons').setTitle('✨ Couleurs Néons (Canvas Welcome)');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('neon_left').setLabel('Néon Gauche / Logo (ex: #9b59b6)').setStyle(TextInputStyle.Short).setRequired(true).setValue(template.settings?.canvas?.neon_left || '#9b59b6')
      ),
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('neon_right').setLabel('Néon Droit / Avatar (ex: #3498db)').setStyle(TextInputStyle.Short).setRequired(true).setValue(template.settings?.canvas?.neon_right || '#3498db')
      )
    );
    await interaction.showModal(modal);
  }
  else if (customId === 'btn_canvas_edit_bg') {
    const modal = new ModalBuilder().setCustomId('modal_canvas_bg').setTitle('🖼️ Image de Fond (Canvas Welcome)');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder().setCustomId('background_url').setLabel('URL de l\'image (vide = désactiver)').setStyle(TextInputStyle.Short).setRequired(false).setValue(template.settings?.canvas?.background_url || '')
      )
    );
    await interaction.showModal(modal);
  }
  else if (customId === 'btn_canvas_reset') {
    if (!template.settings) template.settings = {};
    delete template.settings.canvas;
    await saveGuildSettings(guild.id, template);
    const payload = await generateCanvasPayload(guild);
    await interaction.update(payload);
  }
  // ───────────────────────────────────────────────────────────────────────────────
  //  STAT CHANNELS — Boutons d'action
  // ───────────────────────────────────────────────────────────────────────────────
  else if (customId === 'btn_config_stats_timezone') {
    // Ouvrir un Modal pour saisir le fuseau horaire
    const currentTimezone = template.settings?.stat_channels?.timezone || 'Europe/Paris';
    const modal = new ModalBuilder()
      .setCustomId('modal_config_stats_timezone')
      .setTitle('🕒 Fuseau Horaire des Stat Channels');
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        new TextInputBuilder()
          .setCustomId('timezone_input')
          .setLabel('Fuseau horaire (ex: Europe/Paris)')
          .setStyle(TextInputStyle.Short)
          .setValue(currentTimezone)
          .setPlaceholder('Europe/Paris, America/Montreal, UTC, UTC+2...')
          .setRequired(true)
          .setMaxLength(50)
      )
    );
    return await interaction.showModal(modal);
  }
  else if (customId === 'btn_config_stats_deploy') {
    // Différer la réponse car le déploiement peut prendre du temps
    await interaction.deferUpdate();
    try {
      if (!template.settings) template.settings = {};
      if (!template.settings.stat_channels) template.settings.stat_channels = {};

      const statConfig = template.settings.stat_channels;
      const enabledStats = statConfig.enabled || [];

      if (enabledStats.length === 0) {
        const payload = await generateStatChannelsPayload(guild,
          '⚠️ **Aucune statistique sélectionnée.** Sélectionnez au moins une stat dans le menu avant de déployer.'
        );
        return await interaction.editReply(payload);
      }

      const existingIds = statConfig.channel_ids || {};
      const timezone = statConfig.timezone || 'Europe/Paris';

      logger.info(`[StatChannels] Déploiement par ${interaction.user.tag} sur ${guild.name} — stats: [${enabledStats.join(', ')}]`);

      const newIds = await deployStatChannels(guild, enabledStats, existingIds, timezone);

      template.settings.stat_channels.channel_ids = newIds;
      await saveGuildSettings(guild.id, template);

      const successMsg = `✅ **Déploiement terminé !** \`${enabledStats.length}\` salon(s) de stats créé(s)/mis à jour avec succès.`;
      const payload = await generateStatChannelsPayload(guild, successMsg);
      return await interaction.editReply(payload);
    } catch (err) {
      logger.error('[StatChannels] Erreur déploiement :', err.message);
      const payload = await generateStatChannelsPayload(guild,
        `❌ **Erreur lors du déploiement :** ${err.message}`
      );
      return await interaction.editReply(payload);
    }
  }
  else if (customId === 'btn_config_stats_delete_all') {
    await interaction.deferUpdate();
    try {
      if (!template.settings) template.settings = {};
      const channelIds = template.settings.stat_channels?.channel_ids || {};

      logger.info(`[StatChannels] Suppression totale par ${interaction.user.tag} sur ${guild.name}`);

      await deleteAllStatChannels(guild, channelIds);

      template.settings.stat_channels = {
        timezone: template.settings.stat_channels?.timezone || 'Europe/Paris',
        enabled: [],
        channel_ids: {}
      };
      await saveGuildSettings(guild.id, template);

      const payload = await generateStatChannelsPayload(guild,
        '🗑️ **Tous les salons de stats ont été supprimés** et la configuration réinitialisée.'
      );
      return await interaction.editReply(payload);
    } catch (err) {
      logger.error('[StatChannels] Erreur suppression :', err.message);
      const payload = await generateStatChannelsPayload(guild,
        `❌ **Erreur lors de la suppression :** ${err.message}`
      );
      return await interaction.editReply(payload);
    }
  }
}

/**
 * Handlers pour les sélections déroulantes
 */
async function handleBotConfigSelects(interaction) {
  wrapSafeInteraction(interaction);

  if (!isGuildAdmin(interaction)) {
    return await interaction.reply({
      content: '❌ **Permissions insuffisantes** : Vous devez être Administrateur pour configurer le bot.',
      flags: MessageFlags.Ephemeral
    });
  }

  const guild = interaction.guild;
  const customId = interaction.customId;
  const selectedId = interaction.values[0];

  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};

  if (customId === 'botconfig:hub:select_module' || customId === 'select_config_hub_module') {
    const selectedValue = interaction.values ? interaction.values[0] : null;
    if (selectedValue) {
      interaction.customId = selectedValue;
      return await handleBotConfigButtons(interaction);
    }
  }

  if (customId === 'select_config_antinuke_bypass_role') {
    if (!template.settings.antinuke) template.settings.antinuke = { bypass_roles: [] };
    if (!template.settings.antinuke.bypass_roles) template.settings.antinuke.bypass_roles = [];
    const index = template.settings.antinuke.bypass_roles.indexOf(selectedId);
    if (index > -1) template.settings.antinuke.bypass_roles.splice(index, 1);
    else template.settings.antinuke.bypass_roles.push(selectedId);
    await saveGuildSettings(guild.id, template);
    setActiveAntiNukeTab(guild.id, 'whitelist');
    const payload = await generateAntiNukePayload(guild, 'whitelist');
    await interaction.update(payload);
  }
  else if (customId === 'select_config_bot_autorole_role') {
    const role = guild.roles.cache.get(selectedId);
    if (role) {
      if (!template.roles) template.roles = [];
      const roleKey = role.name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9_]/g, '_');
      let roleConfig = template.roles.find(r => r.name === role.name);
      if (!roleConfig) {
        roleConfig = { key: roleKey, name: role.name, color: role.hexColor, hoist: role.hoist, permissions: [] };
        template.roles.push(roleConfig);
      }
      if (!template.settings.auto_role) template.settings.auto_role = {};
      template.settings.auto_role.default_role_key = roleConfig.key;
      delete template.settings.auto_role.default_role_id;
      await saveGuildSettings(guild.id, template);
      const payload = await generateGeneralPayload(guild);
      await interaction.update(payload);
    }
  }
  else if (customId === 'select_config_bot_autorole_bot_role') {
    const role = guild.roles.cache.get(selectedId);
    if (role) {
      if (!template.settings.auto_role) template.settings.auto_role = {};
      template.settings.auto_role.bot_role_id = role.id;
      await saveGuildSettings(guild.id, template);
      logger.info(`[BotConfig] Rôle Bot d'arrivée configuré sur "${role.name}" (${role.id}) par ${interaction.user.tag} sur ${guild.name}`);
      const payload = await generateGeneralPayload(guild);
      await interaction.update(payload);
    }
  }
  else if (customId === 'select_config_bot_choose_log_type') {
    const payload = await generateLogsPayload(guild, selectedId);
    await interaction.update(payload);
  }
  else if (customId.startsWith('select_config_bot_channel_selector_')) {
    const activeType = customId.replace('select_config_bot_channel_selector_', '');
    const typeMap = {
      'log_type_welcome': 'welcome_channel',
      'log_type_leave': 'leave_channel',
      'log_type_clear': 'clear_channels',
      'log_type_mod': 'log_moderation',
      'log_type_msg': 'log_messages',
      'log_type_srv': 'log_serveur',
      'log_type_mbr': 'log_membres',
      'log_type_acc': 'log_access',
      'log_type_voc': 'log_vocal'
    };
    const settingsKey = typeMap[activeType];
    if (settingsKey) {
      if (activeType === 'log_type_clear') {
        template.settings[settingsKey] = interaction.values;
      } else {
        template.settings[settingsKey] = selectedId;
      }
      await saveGuildSettings(guild.id, template);
    }
    const payload = await generateLogsPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'select_config_bot_remove_log_channels') {
    const typeMap = {
      'log_type_welcome': 'welcome_channel',
      'log_type_leave': 'leave_channel',
      'log_type_clear': 'clear_channels',
      'log_type_mod': 'log_moderation',
      'log_type_msg': 'log_messages',
      'log_type_srv': 'log_serveur',
      'log_type_mbr': 'log_membres',
      'log_type_acc': 'log_access',
      'log_type_voc': 'log_vocal'
    };

    for (const val of interaction.values) {
      const key = typeMap[val];
      if (key) {
        delete template.settings[key];
        if (val === 'log_type_clear') {
          delete template.settings.clear_channel;
        }
      }
    }

    await saveGuildSettings(guild.id, template);
    const payload = await generateLogsPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'select_config_recrutement_channel') {
    if (!template.settings.recruitment) template.settings.recruitment = {};
    template.settings.recruitment.channel_id = selectedId;
    await saveGuildSettings(guild.id, template);
    const payload = await generateRecruitmentPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'select_config_recrutement_staff_roles') {
    if (!template.settings.recruitment) template.settings.recruitment = {};
    template.settings.recruitment.staff_roles = interaction.values;
    await saveGuildSettings(guild.id, template);
    const payload = await generateRecruitmentPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'select_config_recrutement_delete_grade') {
    const gradeKey = interaction.values[0];
    await deleteGrade(guild.id, gradeKey);
    const payload = await generateRecruitmentPayload(guild);
    await interaction.update(payload);
  }
  else if (customId.startsWith('select_config_recrutement_grade_roles_')) {
    const gradeKey = customId.replace('select_config_recrutement_grade_roles_', '');
    const gradeName = pendingGradeNames.get(`${guild.id}:${gradeKey}`) || gradeKey;
    pendingGradeNames.delete(`${guild.id}:${gradeKey}`);

    await saveGradeWithRoles(guild.id, gradeKey, gradeName, interaction.values);

    const payload = await generateRecruitmentPayload(guild);
    await interaction.update(payload);
  }
  else if (customId === 'select_grade_manage_choose') {
    const chosen = interaction.values[0];
    if (chosen === '__new__') {
      const draft = { grade_key: '', name: '', master_role_id: null, secondary_role_ids: [], isNew: true };
      setGradeDraft(guild.id, interaction.user.id, draft);
      const payload = await generateGradeManagementPayload(
        guild,
        draft,
        null,
        "✨ **Nouveau grade initialisé.** Cliquez sur **✏️ Nom & Clé** pour commencer."
      );
      await interaction.update(payload);
    } else {
      const grade = await getGradeByKey(guild.id, chosen);
      if (grade) {
        const draft = {
          grade_key: grade.grade_key,
          name: grade.name,
          master_role_id: grade.master_role_id || (grade.role_ids[0] || null),
          secondary_role_ids: grade.role_ids.filter(id => id !== (grade.master_role_id || grade.role_ids[0])),
          isNew: false
        };
        setGradeDraft(guild.id, interaction.user.id, draft);
        const payload = await generateGradeManagementPayload(guild, draft);
        await interaction.update(payload);
      }
    }
  }
  else if (customId === 'select_grade_pick_master') {
    let draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft) {
      draft = { grade_key: '', name: '', master_role_id: null, secondary_role_ids: [], isNew: true };
    }
    const masterRoleId = interaction.values[0];
    const role = guild.roles.cache.get(masterRoleId);

    const botMember = guild.members.me;
    let notice = null;
    if (role && botMember && role.position >= botMember.roles.highest.position) {
      notice = `⚠️ **Attention hiérarchie :** Le rôle <@&${role.id}> est au-dessus ou équivalent au rôle de Sentinel. Le bot ne pourra pas l'attribuer tant qu'il n'est pas placé plus haut dans les paramètres du serveur Discord.`;
    } else {
      notice = `👑 **Rôle Maître défini sur** <@&${masterRoleId}>.`;
    }

    draft.master_role_id = masterRoleId;
    draft.secondary_role_ids = (draft.secondary_role_ids || []).filter(id => id !== masterRoleId);
    setGradeDraft(guild.id, interaction.user.id, draft);

    const payload = await generateGradeManagementPayload(guild, draft, null, notice);
    await interaction.update(payload);
  }
  else if (customId === 'select_grade_pick_secondary') {
    let draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft) {
      draft = { grade_key: '', name: '', master_role_id: null, secondary_role_ids: [], isNew: true };
    }
    const selected = (interaction.values || []).filter(id => id !== draft.master_role_id);
    draft.secondary_role_ids = selected;
    setGradeDraft(guild.id, interaction.user.id, draft);

    const payload = await generateGradeManagementPayload(
      guild,
      draft,
      null,
      `🎭 **${selected.length} rôle(s) secondaire(s) configuré(s)** pour ce grade.`
    );
    await interaction.update(payload);
  }
  else if (customId === 'select_reglement_channel') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    draft.channelId = selectedId;
    const payload = await generateReglementPayload(guild, `📢 Salon du règlement sélectionné : <#${selectedId}>`, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'select_reglement_roles') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    draft.roleIds = interaction.values;
    const payload = await generateReglementPayload(guild, `🎭 \`${interaction.values.length}\` rôle(s) assigné(s) à la validation du règlement.`, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'select_rolemenu_channel' || customId === 'select_autorole_panel_channel') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    draft.channelId = selectedId;
    const payload = await generateRoleMenusPayload(guild, `📢 Salon cible sélectionné : <#${selectedId}>`, draft);
    return await interaction.update(payload);
  }
  else if (customId === 'select_rolemenu_option_roles' || customId === 'select_autorole_panel_option_roles') {
    const pending = pendingRoleMenuOptions.get(`${guild.id}:${interaction.user.id}`);
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const selectedRoles = interaction.values;

    if (!pending) {
      const payload = await generateRoleMenusPayload(guild, '❌ Session d\'option expirée. Veuillez recommencer.', draft);
      return await interaction.update(payload);
    }

    const optId = `opt_${Date.now()}_${Math.floor(Math.random() * 1000)}`;
    draft.options.push({
      id: optId,
      label: pending.label,
      emoji: pending.emoji,
      role_ids: selectedRoles
    });
    pendingRoleMenuOptions.delete(`${guild.id}:${interaction.user.id}`);

    const payload = await generateRoleMenusPayload(
      guild,
      `✅ Option **"${pending.label}"** ajoutée avec succès (\`${selectedRoles.length}\` rôle(s) assigné(s)).`,
      draft
    );
    return await interaction.update(payload);
  }
  else if (customId === 'select_rolemenu_remove_option') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const targetVal = selectedId;
    draft.options = (draft.options || []).filter((opt, idx) => String(opt.id) !== targetVal && String(idx) !== targetVal);
    const payload = await generateRoleMenusPayload(guild, '🗑️ Option retirée du menu.', draft);
    return await interaction.update(payload);
  }
  else if (customId === 'select_rolemenu_load') {
    const panel = await getInteractivePanelById(selectedId);
    if (!panel) {
      const draft = getRoleMenuDraft(guild.id, interaction.user.id);
      const payload = await generateRoleMenusPayload(guild, '❌ Ce Role Menu n\'a pas été retrouvé en base de données.', draft);
      return await interaction.update(payload);
    }

    const loadedDraft = {
      id: panel.id,
      messageId: panel.message_id,
      channelId: panel.channel_id,
      title: panel.title,
      description: panel.description,
      color: panel.color || '#5865F2',
      isPlainText: !!panel.is_plain_text,
      interactionType: panel.interaction_type,
      options: [...(panel.options || [])]
    };
    setRoleMenuDraft(guild.id, interaction.user.id, loadedDraft);

    const payload = await generateRoleMenusPayload(
      guild,
      `✏️ **Role Menu #${panel.id} chargé dans l'éditeur.** Modifiez ses options ou son texte puis cliquez sur **Mettre à Jour**.`
    );
    return await interaction.update(payload);
  }
  else if (customId === 'select_autorole_panel_delete') {
    const panelId = selectedId;
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    try {
      await deleteInteractivePanel(guild.id, panelId);
      logger.info(`[RoleMenu] Panneau #${panelId} supprimé sur ${guild.name} par ${interaction.user.tag}`);
      const payload = await generateRoleMenusPayload(guild, `🗑️ Le panneau #${panelId} a été supprimé de la base de données.`, draft);
      return await interaction.update(payload);
    } catch (err) {
      logger.error('[RoleMenu] Erreur suppression panneau :', err.message);
      const payload = await generateRoleMenusPayload(guild, `❌ Erreur lors de la suppression : ${err.message}`, draft);
      return await interaction.update(payload);
    }
  }
  // ───────────────────────────────────────────────────────────────────────────────
  //  STAT CHANNELS — Sélection multi des stats
  // ───────────────────────────────────────────────────────────────────────────────
  else if (customId === 'select_config_stats_toggle') {
    // Les valeurs sélectionnées = les stats activées (minValues=0 donc peut être vide)
    const selectedStats = interaction.values || [];
    if (!template.settings) template.settings = {};
    if (!template.settings.stat_channels) template.settings.stat_channels = {};
    template.settings.stat_channels.enabled = selectedStats;
    await saveGuildSettings(guild.id, template);
    const payload = await generateStatChannelsPayload(guild,
      selectedStats.length > 0
        ? `✅ **Sélection mise à jour** : \`${selectedStats.length}\` statistique(s) sélectionnée(s). Cliquez sur **🚀 Déployer** pour appliquer.`
        : '⚠️ **Aucune statistique sélectionnée.** Les salons existants seront supprimés lors du prochain déploiement.'
    );
    await interaction.update(payload);
  }
  // ───────────────────────────────────────────────────────────────────────────────
  //  MASS ROLE — Sélection du rôle
  // ───────────────────────────────────────────────────────────────────────────────
  else if (customId === 'select_config_massrole_role') {
    const state = getMassRoleState(guild.id);
    state.roleId = interaction.values[0];
    const payload = generateMassRolePayload(guild, state);
    await interaction.update(payload);
  }
}

/**
 * Handlers pour les formulaires modals
 */
async function handleBotConfigModal(interaction) {
  wrapSafeInteraction(interaction);

  if (!isGuildAdmin(interaction)) {
    return await interaction.reply({
      content: '❌ **Permissions insuffisantes** : Vous devez être Administrateur pour configurer le bot.',
      flags: MessageFlags.Ephemeral
    });
  }

  const guild = interaction.guild;
  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};

  if (interaction.customId === 'modal_config_bot_prefix') {
    template.settings.prefix = interaction.fields.getTextInputValue('prefix_input');
    await saveGuildSettings(guild.id, template);
    const payload = await generateGeneralPayload(guild);
    await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_config_grade_info') {
    const rawKey = interaction.fields.getTextInputValue('grade_key');
    const gradeName = interaction.fields.getTextInputValue('grade_name').trim();
    const gradeKey = rawKey.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32);

    let draft = getGradeDraft(guild.id, interaction.user.id);
    if (!draft) {
      draft = { grade_key: gradeKey, name: gradeName, master_role_id: null, secondary_role_ids: [], isNew: true };
    } else {
      draft.grade_key = gradeKey;
      draft.name = gradeName;
    }
    setGradeDraft(guild.id, interaction.user.id, draft);

    const payload = await generateGradeManagementPayload(
      guild,
      draft,
      null,
      `✅ **Identité définie :** Nom = **${gradeName}** | Clé = \`${gradeKey}\`\n${!draft.master_role_id ? '👉 Cliquez maintenant sur **👑 Rôle Maître** pour choisir le rôle principal.' : ''}`
    );
    await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_config_recrutement_add_grade') {
    const rawKey = interaction.fields.getTextInputValue('grade_key');
    const gradeName = interaction.fields.getTextInputValue('grade_name').trim();
    const gradeKey = rawKey.toLowerCase().replace(/[^a-z0-9_-]/g, '_').slice(0, 32);

    pendingGradeNames.set(`${guild.id}:${gradeKey}`, gradeName);

    const payload = await generateRecruitmentPayload(guild, null, { grade_key: gradeKey, name: gradeName });
    await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_reglement_content') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    draft.title = interaction.fields.getTextInputValue('reglement_title').trim();
    draft.description = interaction.fields.getTextInputValue('reglement_desc').trim();
    const hex = interaction.fields.getTextInputValue('reglement_color')?.trim() || '';
    if (/^#[0-9A-Fa-f]{6}$/.test(hex)) {
      draft.color = hex;
    }
    const payload = await generateReglementPayload(guild, '✅ Contenu du règlement mis à jour avec succès.', draft);
    return await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_reglement_button') {
    const draft = getReglementDraft(guild.id, interaction.user.id);
    draft.buttonLabel = interaction.fields.getTextInputValue('button_label').trim();
    const emoji = interaction.fields.getTextInputValue('button_emoji')?.trim() || null;
    draft.buttonEmoji = emoji || '✅';
    const payload = await generateReglementPayload(guild, '✅ Bouton d\'acceptation mis à jour.', draft);
    return await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_rolemenu_content' || interaction.customId === 'modal_autorole_panel_content') {
    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const titleVal = interaction.fields.getTextInputValue('rolemenu_title') || interaction.fields.getTextInputValue('panel_title');
    const descVal = interaction.fields.getTextInputValue('rolemenu_desc') || interaction.fields.getTextInputValue('panel_desc');
    let hexVal = '';
    try {
      hexVal = (interaction.fields.getTextInputValue('rolemenu_color') || interaction.fields.getTextInputValue('panel_color'))?.trim() || '';
    } catch (_) {}

    draft.title = titleVal ? titleVal.trim() : '';
    draft.description = descVal ? descVal.trim() : '';
    if (/^#[0-9A-Fa-f]{6}$/.test(hexVal)) {
      draft.color = hexVal;
    }
    const payload = await generateRoleMenusPayload(guild, '✅ Contenu du Role Menu mis à jour avec succès.', draft);
    return await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_rolemenu_option' || interaction.customId === 'modal_autorole_panel_option') {
    const label = interaction.fields.getTextInputValue('option_label').trim();
    const emoji = interaction.fields.getTextInputValue('option_emoji')?.trim() || null;
    pendingRoleMenuOptions.set(`${guild.id}:${interaction.user.id}`, { label, emoji });

    const draft = getRoleMenuDraft(guild.id, interaction.user.id);
    const payload = await generateRoleMenusPayload(
      guild,
      `🎭 Option **"${label}"** définie. Choisissez maintenant le(s) rôle(s) à associer dans le menu déroulant :`,
      draft,
      'role_option'
    );
    return await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_canvas_gradient') {
    if (!template.settings) template.settings = {};
    if (!template.settings.canvas) template.settings.canvas = {};
    template.settings.canvas.gradient_start = interaction.fields.getTextInputValue('gradient_start').trim();
    template.settings.canvas.gradient_end = interaction.fields.getTextInputValue('gradient_end').trim();
    await saveGuildSettings(guild.id, template);
    const payload = await generateCanvasPayload(guild);
    await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_canvas_neons') {
    if (!template.settings) template.settings = {};
    if (!template.settings.canvas) template.settings.canvas = {};
    template.settings.canvas.neon_left = interaction.fields.getTextInputValue('neon_left').trim();
    template.settings.canvas.neon_right = interaction.fields.getTextInputValue('neon_right').trim();
    await saveGuildSettings(guild.id, template);
    const payload = await generateCanvasPayload(guild);
    await interaction.update(payload);
  }
  else if (interaction.customId === 'modal_canvas_bg') {
    if (!template.settings) template.settings = {};
    if (!template.settings.canvas) template.settings.canvas = {};
    const bgUrl = interaction.fields.getTextInputValue('background_url').trim();
    if (bgUrl) {
      template.settings.canvas.background_url = bgUrl;
    } else {
      delete template.settings.canvas.background_url;
    }
    await saveGuildSettings(guild.id, template);
    const payload = await generateCanvasPayload(guild);
    await interaction.update(payload);
  }
  // ───────────────────────────────────────────────────────────────────────────────
  //  STAT CHANNELS — Modal Fuseau Horaire
  // ───────────────────────────────────────────────────────────────────────────────
  else if (interaction.customId === 'modal_config_stats_timezone') {
    const rawInput = interaction.fields.getTextInputValue('timezone_input').trim();
    const result = validateTimezone(rawInput);

    if (!result.valid) {
      const payload = await generateStatChannelsPayload(guild, `❌ **Fuseau horaire invalide :** ${result.error}`);
      return await interaction.update(payload);
    }

    if (!template.settings) template.settings = {};
    if (!template.settings.stat_channels) template.settings.stat_channels = {};
    template.settings.stat_channels.timezone = result.normalized;
    await saveGuildSettings(guild.id, template);

    const payload = await generateStatChannelsPayload(guild,
      `✅ **Fuseau horaire mis à jour :** \`${result.normalized}\`. Les salons seront mis à jour lors de la prochaine échéance (ou à la prochaine actualisation).`
    );
    return await interaction.update(payload);
  }
}

module.exports = {
  handleBotConfigButtons,
  handleBotConfigSelects,
  handleBotConfigModal,
  getReglementDraft,
  setReglementDraft,
  clearReglementDraft,
  getRoleMenuDraft,
  setRoleMenuDraft,
  clearRoleMenuDraft
};
