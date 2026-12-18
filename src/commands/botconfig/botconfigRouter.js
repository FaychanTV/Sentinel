// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ROUTEUR CENTRALISÉ DU PANNEAU /BOTCONFIG (COMPONENT ROUTER V2)
//  Intègre l'ensemble des modules (Hub, Logs, Général, Honeypot, Sanctions, MassRole, Templates)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  PermissionFlagsBits,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ActionRowBuilder,
  ChannelType,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} = require('discord.js');
const router = require('../../core/router');
const logger = require('../../utils/logger');
const db = require('../../data/db');
const { getGuildSettings, saveGuildSettings } = require('../../utils/guildSettingsCache');
const { getGuildChannelsConfig, updateGuildChannelsConfig } = require('../../data/channels.db');
const { updateAntiRaidConfig } = require('../../data/antiraid.db');
const {
  generateHubPayload,
  generateAdminCategoryPayload,
  generateGeneralCategoryPayload,
  generateCommunityCategoryPayload,
  generateServicesCategoryPayload,
  generateLogsPayload,
  generateGeneralPayload,
  generateHoneypotPayload,
  generateSanctionPanelConfigPayload,
  generateTemplatesPayload,
  generateMassRolePayload,
  getMassRoleState,
  setActiveHubTab,
  setActiveLogTab,
  setActiveChannelTab,
  setActiveGeneralTab,
  setActiveLogSelectedType,
  setActiveSpecialSelectedType,
  getRoleVoiceDraft,
  setRoleVoiceDraft,
  clearRoleVoiceDraft
} = require('./generators');
const { handleHoneypotButton, getHoneypotChannelId, saveHoneypotChannelId, getHoneypotWarningEmbed } = require('../../features/honeypot/honeypot.service');
const { findChannelByBehavior } = require('../../utils/channelResolver');
const { generateSanctionPanelPayload } = require('../../utils/sanctionManager');
const { executeMassRole } = require('../../services/massRole.service');

function getManualRoleSyncSources(interaction) {
  return [...interaction.client.guilds.cache.values()]
    .filter(guild => {
      if (guild.id === interaction.guildId) return false;
      if (guild.ownerId === interaction.user.id) return true;
      return guild.members.cache.get(interaction.user.id)?.permissions
        ?.has(PermissionFlagsBits.Administrator) || false;
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function buildManualRoleSyncSourcePayload(interaction, page = 0) {
  const sources = getManualRoleSyncSources(interaction);
  const pageSize = 25;
  const pageCount = Math.max(1, Math.ceil(sources.length / pageSize));
  const currentPage = Math.max(0, Math.min(page, pageCount - 1));
  const options = sources.slice(currentPage * pageSize, (currentPage + 1) * pageSize)
    .map(guild => ({
      label: guild.name.slice(0, 100),
      description: 'Choix manuel — vérifiez que les rôles sont compatibles',
      value: guild.id
    }));

  const components = [];
  if (options.length) {
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('botconfig:general:role_sync:select_source_manual')
      .setPlaceholder('Choisir manuellement le serveur source...')
      .addOptions(options);
    components.push(new ActionRowBuilder().addComponents(selectMenu).toJSON());
  }

  if (pageCount > 1) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`botconfig:general:role_sync:manual_page:${currentPage - 1}`)
        .setLabel('Précédent')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(currentPage === 0),
      new ButtonBuilder()
        .setCustomId(`botconfig:general:role_sync:manual_page:${currentPage + 1}`)
        .setLabel('Suivant')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(currentPage === pageCount - 1),
      new ButtonBuilder()
        .setCustomId('botconfig:general:role_sync:cancel')
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Danger)
    ).toJSON());
  } else if (options.length) {
    components.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:general:role_sync:cancel')
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Secondary)
    ).toJSON());
  }

  return {
    content: sources.length
      ? `❌ Aucun serveur n’atteint 80 % de similarité.\nSélectionne manuellement un serveur source. Le seuil sera ignoré **uniquement pour cette synchronisation**. Les rôles seront associés par nom ; vérifie la source avant de confirmer.\n*Page ${currentPage + 1}/${pageCount}*`
      : '❌ Aucun autre serveur accessible par le bot sur lequel tu es administrateur.',
    components,
    allowedMentions: { parse: [] }
  };
}

async function executeRoleSyncConfirmation(
  interaction,
  sourceGuildId,
  allowNonSimilar,
  requireSourceAdmin = allowNonSimilar
) {
  const sourceGuild = interaction.client.guilds.cache.get(sourceGuildId);
  if (!sourceGuild || sourceGuild.id === interaction.guildId) {
    return await interaction.editReply({
      content: '❌ Ce serveur source n’est plus disponible. Aucune synchronisation effectuée.',
      components: []
    });
  }

  if (requireSourceAdmin) {
    const sourceMember = sourceGuild.members.cache.get(interaction.user.id) ||
      await sourceGuild.members.fetch(interaction.user.id).catch(() => null);
    if (sourceGuild.ownerId !== interaction.user.id &&
        !sourceMember?.permissions?.has(PermissionFlagsBits.Administrator)) {
      return await interaction.editReply({
        content: '❌ Tu dois toujours être administrateur du serveur source. Aucune synchronisation effectuée.',
        components: []
      });
    }
  }

  await interaction.editReply({
    content: `🔄 Synchronisation depuis **${sourceGuild.name}** en cours…`,
    components: [],
    allowedMentions: { parse: [] }
  });

  const { syncGuildRolesFromSimilarGuild } = require('../../services/similarGuildRoleSync.service');
  const result = await syncGuildRolesFromSimilarGuild(
    interaction.guild,
    interaction.client,
    sourceGuildId,
    { allowNonSimilar }
  );
  if (result.status !== 'completed') {
    return await interaction.editReply({
      content: allowNonSimilar
        ? '❌ Impossible d’utiliser ce serveur comme source. Aucune synchronisation effectuée.'
        : '❌ Ce serveur ne correspond plus au seuil de similarité de 80 %. Aucune synchronisation effectuée.',
      components: []
    });
  }

  return await interaction.editReply({
    content:
      `✅ **Synchronisation manuelle terminée**\n` +
      `• Serveur source : **${result.sourceGuild.name}** (${Math.round(result.similarity * 100)} % similaire)\n` +
      `${allowNonSimilar && result.similarity < 0.8 ? '• Mode : sélection manuelle (seuil de 80 % ignoré pour cette opération)\n' : ''}` +
      `• Membres humains traités : **${result.targetMembers}**\n` +
      `• Membres présents sur la source : **${result.matchedMembers}**\n` +
      `• Membres absents de la source : **${result.unmatchedMembers}**\n` +
      `• Rôles attribués : **${result.assignedRoles}**\n` +
      `• Membres en erreur : **${result.failedMembers}**`,
    components: [],
    allowedMentions: { parse: [] }
  });
}

// ── 1. NAVIGATION PRINCIPALE (HUBS & CATÉGORIES) ──────────────────────────────

router.register('botconfig:nav:main', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_main_menu', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// Changement d'onglet de sous-catégorie du Hub Principal
router.register('botconfig:hub:tab', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetTab = parts[3] || 'security';
  setActiveHubTab(interaction.guildId, targetTab);
  const payload = await generateHubPayload(interaction.guild, targetTab);
  return await interaction.editReply(payload);
});

// Menu Déroulant Principal de Sélection des Modules
router.register('botconfig:hub:select_module', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction, client) => {
  const selectedValue = interaction.values ? interaction.values[0] : null;
  if (!selectedValue) return;

  interaction.customId = selectedValue;
  const handled = await router.handle(interaction, client);
  if (!handled) {
    const { handleBotConfigButtons } = require('./handlers');
    await handleBotConfigButtons(interaction);
  }
});
router.register('select_config_hub_module', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction, client) => {
  const selectedValue = interaction.values ? interaction.values[0] : null;
  if (!selectedValue) return;

  interaction.customId = selectedValue;
  const handled = await router.handle(interaction, client);
  if (!handled) {
    const { handleBotConfigButtons } = require('./handlers');
    await handleBotConfigButtons(interaction);
  }
});

router.register('botconfig:nav:admin', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_cat_admin', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:nav:general', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_cat_general', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:nav:community', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_cat_community', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:nav:services', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_cat_services', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// ── 2. SALONS SPÉCIAUX & GESTIONNAIRE DE LOGS V2 ─────────────────────────────

router.register('botconfig:hub:logs', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateLogsPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_logs', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateLogsPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// Changement d'onglet
router.register('botconfig:channels:tab_special', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  setActiveChannelTab(interaction.guildId, 'special');
  const payload = await generateLogsPayload(interaction.guild, 'special');
  return await interaction.editReply(payload);
});
router.register('botconfig:channels:tab_logs', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  setActiveChannelTab(interaction.guildId, 'logs');
  const payload = await generateLogsPayload(interaction.guild, 'logs');
  return await interaction.editReply(payload);
});
router.register('botconfig:channels:tab', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetTab = parts[3] === 'logs' ? 'logs' : 'special';
  setActiveChannelTab(interaction.guildId, targetTab);
  const payload = await generateLogsPayload(interaction.guild, targetTab);
  return await interaction.editReply(payload);
});
router.register('botconfig:logs:tab', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetTab = parts[3] === 'annonces' ? 'special' : 'logs';
  setActiveChannelTab(interaction.guildId, targetTab);
  const payload = await generateLogsPayload(interaction.guild, targetTab);
  return await interaction.editReply(payload);
});

// ── Salons Spéciaux : Sélection du type
router.register('botconfig:channels:select_special_type', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedType = interaction.values[0];
  setActiveSpecialSelectedType(interaction.guildId, selectedType);
  const payload = await generateLogsPayload(interaction.guild, 'special', selectedType);
  return await interaction.editReply(payload);
});

// ── Salons Spéciaux : Configuration du salon
router.register('botconfig:channels:set_special_channel', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const selectedType = parts[3] || 'welcome';
  const channelId = interaction.values[0];
  const botId = interaction.client.user.id;

  const fieldMap = {
    'welcome': 'welcome_channel_id',
    'leave': 'leave_channel_id',
    'honeypot': 'honeypot_channel_id',
    'tempvoice_gen': 'tempvoice_generator_id',
    'tempvoice_cat': 'tempvoice_category_id',
    'sanctions': 'sanction_panel_channel_id',
    'boost': 'boost_channel_id'
  };

  const dbField = fieldMap[selectedType];
  if (dbField) {
    await updateGuildChannelsConfig(botId, interaction.guildId, { [dbField]: channelId });

    // Rétrocompatibilité Honeypot et Templates
    if (selectedType === 'honeypot') {
      await saveHoneypotChannelId(interaction.guildId, channelId).catch(() => {});
    }
    const template = await getGuildSettings(interaction.guildId) || { settings: {} };
    if (!template.settings) template.settings = {};
    if (selectedType === 'welcome') template.settings.welcome_channel = channelId;
    if (selectedType === 'leave') template.settings.leave_channel = channelId;
    if (selectedType === 'honeypot') template.settings.honeypot_channel = channelId;
    await saveGuildSettings(interaction.guildId, template).catch(() => {});

    logger.info(`[BotConfig Salons] ${interaction.user.tag} a défini ${dbField} = ${channelId} sur ${interaction.guild.name}.`);
  }

  const payload = await generateLogsPayload(interaction.guild, 'special', selectedType);
  return await interaction.editReply(payload);
});

// ── Salons Spéciaux : Création directe du salon générateur TempVoice
router.register('botconfig:channels:create_tempvoice_generator', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const guild = interaction.guild;
  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);

  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return await interaction.followUp({
      content: '❌ Sentinel doit avoir la permission **Gérer les salons** pour créer le salon Creator.',
      flags: MessageFlags.Ephemeral
    });
  }

  const botId = interaction.client.user.id;
  const channelsConfig = await getGuildChannelsConfig(botId, guild.id);
  if (channelsConfig.tempvoice_generator_id) {
    const existingChannel = guild.channels.cache.get(channelsConfig.tempvoice_generator_id);
    if (existingChannel) {
      return await interaction.followUp({
        content: `ℹ️ Un salon Creator est déjà configuré : <#${existingChannel.id}>. Réinitialise-le avant d'en créer un autre.`,
        flags: MessageFlags.Ephemeral
      });
    }
  }

  const categoryId = channelsConfig.tempvoice_category_id;
  const category = categoryId ? guild.channels.cache.get(categoryId) : null;
  if (categoryId && (!category || category.type !== ChannelType.GuildCategory)) {
    return await interaction.followUp({
      content: '❌ La catégorie TempVoice configurée est introuvable. Réinitialise-la ou choisis-en une autre avant de créer le salon Creator.',
      flags: MessageFlags.Ephemeral
    });
  }

  let creatorChannel;
  try {
    creatorChannel = await guild.channels.create({
      name: '➕・Créer un vocal',
      type: ChannelType.GuildVoice,
      ...(category ? { parent: category.id } : {}),
      reason: `Salon Creator TempVoice créé par ${interaction.user.tag}`
    });

    await updateGuildChannelsConfig(botId, guild.id, {
      tempvoice_generator_id: creatorChannel.id
    });
  } catch (err) {
    if (creatorChannel) {
      await creatorChannel.delete('Nettoyage après échec de configuration TempVoice').catch(cleanupError => {
        logger.warn(`[BotConfig TempVoice] Impossible de supprimer le salon créé après échec de sauvegarde :`, cleanupError.message);
      });
    }
    logger.error(`[BotConfig TempVoice] Impossible de créer le salon Creator sur ${guild.name} :`, err.message);
    return await interaction.followUp({
      content: `❌ Impossible de créer ou configurer le salon Creator : ${err.message}`,
      flags: MessageFlags.Ephemeral
    });
  }

  setActiveSpecialSelectedType(guild.id, 'tempvoice_gen');
  logger.info(`[BotConfig TempVoice] ${interaction.user.tag} a créé le salon Creator ${creatorChannel.id} sur ${guild.name}.`);
  const payload = await generateLogsPayload(guild, 'special', 'tempvoice_gen');
  return await interaction.editReply(payload);
});

// ── Salons Spéciaux : Réinitialisation
router.register('botconfig:channels:reset_special', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const selectedType = parts[3] || 'welcome';
  const botId = interaction.client.user.id;

  const fieldMap = {
    'welcome': 'welcome_channel_id',
    'leave': 'leave_channel_id',
    'honeypot': 'honeypot_channel_id',
    'tempvoice_gen': 'tempvoice_generator_id',
    'tempvoice_cat': 'tempvoice_category_id',
    'sanctions': 'sanction_panel_channel_id',
    'boost': 'boost_channel_id'
  };

  const dbField = fieldMap[selectedType];
  if (dbField) {
    await updateGuildChannelsConfig(botId, interaction.guildId, { [dbField]: null });

    if (selectedType === 'honeypot') {
      await saveHoneypotChannelId(interaction.guildId, null).catch(() => {});
    }
    const template = await getGuildSettings(interaction.guildId) || { settings: {} };
    if (template.settings) {
      if (selectedType === 'welcome') delete template.settings.welcome_channel;
      if (selectedType === 'leave') delete template.settings.leave_channel;
      if (selectedType === 'honeypot') delete template.settings.honeypot_channel;
      await saveGuildSettings(interaction.guildId, template).catch(() => {});
    }
    logger.info(`[BotConfig Salons] ${interaction.user.tag} a réinitialisé ${dbField} sur ${interaction.guild.name}.`);
  }

  const payload = await generateLogsPayload(interaction.guild, 'special', selectedType);
  return await interaction.editReply(payload);
});

// ── Salons Spéciaux : Déploiement d'Embed Officiel
router.register('botconfig:channels:deploy_embed', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const deployType = parts[3];
  const botId = interaction.client.user.id;
  const cfg = await getGuildChannelsConfig(botId, interaction.guildId);

  if (deployType === 'honeypot' && cfg.honeypot_channel_id) {
    const ch = interaction.guild.channels.cache.get(cfg.honeypot_channel_id);
    if (ch && ch.isTextBased()) {
      await ch.send({ embeds: [getHoneypotWarningEmbed()] }).catch(() => {});
      logger.info(`[BotConfig] Embed Honeypot déployé dans #${ch.name} par ${interaction.user.tag}.`);
    }
  } else if (deployType === 'sanctions' && cfg.sanction_panel_channel_id) {
    const ch = interaction.guild.channels.cache.get(cfg.sanction_panel_channel_id);
    if (ch && ch.isTextBased()) {
      await ch.send(generateSanctionPanelPayload()).catch(() => {});
      logger.info(`[BotConfig] Panneau Sanctions déployé dans #${ch.name} par ${interaction.user.tag}.`);
    }
  }

  const payload = await generateLogsPayload(interaction.guild, 'special', deployType);
  return await interaction.editReply(payload);
});

// ── Salons de Logs : Sélection du type
router.register('botconfig:channels:select_log_type', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedType = interaction.values[0];
  setActiveLogSelectedType(interaction.guildId, selectedType);
  const payload = await generateLogsPayload(interaction.guild, 'logs', selectedType);
  return await interaction.editReply(payload);
});

// ── Salons de Logs : Configuration du salon
router.register('botconfig:channels:set_log_channel', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const selectedLogType = parts[3] || 'security';
  const channelId = interaction.values[0];
  const botId = interaction.client.user.id;

  const fieldMap = {
    'security': 'log_security_channel_id',
    'moderation': 'log_moderation_channel_id',
    'messages': 'log_messages_channel_id',
    'voice': 'log_voice_channel_id',
    'members': 'log_members_channel_id',
    'server': 'log_server_channel_id'
  };

  const dbField = fieldMap[selectedLogType];
  if (dbField) {
    await updateGuildChannelsConfig(botId, interaction.guildId, { [dbField]: channelId });

    // Synchronisation alert_channel_id de l'Anti-Raid si log_security
    if (selectedLogType === 'security') {
      await updateAntiRaidConfig(botId, interaction.guildId, { alert_channel_id: channelId }).catch(() => {});
    }

    // Rétrocompatibilité template.settings
    const legacyTemplateMap = {
      'moderation': 'log_moderation',
      'messages': 'log_messages',
      'server': 'log_serveur',
      'members': 'log_membres',
      'voice': 'log_vocal'
    };
    if (legacyTemplateMap[selectedLogType]) {
      const template = await getGuildSettings(interaction.guildId) || { settings: {} };
      if (!template.settings) template.settings = {};
      template.settings[legacyTemplateMap[selectedLogType]] = channelId;
      await saveGuildSettings(interaction.guildId, template).catch(() => {});
    }

    logger.info(`[BotConfig Logs] ${interaction.user.tag} a défini ${dbField} = ${channelId} sur ${interaction.guild.name}.`);
  }

  const payload = await generateLogsPayload(interaction.guild, 'logs', selectedLogType);
  return await interaction.editReply(payload);
});

// ── Salons de Logs : Bascule ON/OFF (Toggle)
router.register('botconfig:channels:toggle_log', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const selectedLogType = parts[3] || 'security';
  const botId = interaction.client.user.id;
  const cfg = await getGuildChannelsConfig(botId, interaction.guildId);

  const toggleMap = {
    'security': 'enable_security_logs',
    'moderation': 'enable_moderation_logs',
    'messages': 'enable_messages_logs',
    'voice': 'enable_voice_logs',
    'members': 'enable_members_logs',
    'server': 'enable_server_logs'
  };

  const toggleField = toggleMap[selectedLogType];
  if (toggleField) {
    const currentVal = Number(cfg[toggleField] ?? 1);
    const nextVal = currentVal === 1 ? 0 : 1;
    await updateGuildChannelsConfig(botId, interaction.guildId, { [toggleField]: nextVal });
    logger.info(`[BotConfig Logs] ${interaction.user.tag} a basculé ${toggleField} = ${nextVal} sur ${interaction.guild.name}.`);
  }

  const payload = await generateLogsPayload(interaction.guild, 'logs', selectedLogType);
  return await interaction.editReply(payload);
});

// ── Salons de Logs : Retirer le salon
router.register('botconfig:channels:reset_log', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const selectedLogType = parts[3] || 'security';
  const botId = interaction.client.user.id;

  const fieldMap = {
    'security': 'log_security_channel_id',
    'moderation': 'log_moderation_channel_id',
    'messages': 'log_messages_channel_id',
    'voice': 'log_voice_channel_id',
    'members': 'log_members_channel_id',
    'server': 'log_server_channel_id'
  };

  const dbField = fieldMap[selectedLogType];
  if (dbField) {
    await updateGuildChannelsConfig(botId, interaction.guildId, { [dbField]: null });
    logger.info(`[BotConfig Logs] ${interaction.user.tag} a retiré ${dbField} sur ${interaction.guild.name}.`);
  }

  const payload = await generateLogsPayload(interaction.guild, 'logs', selectedLogType);
  return await interaction.editReply(payload);
});

// ── Salons Ignorés pour les logs messages
router.register('botconfig:channels:set_ignored_channels', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const ignoredIds = interaction.values || [];
  const botId = interaction.client.user.id;
  await updateGuildChannelsConfig(botId, interaction.guildId, { ignored_log_channels: ignoredIds });
  logger.info(`[BotConfig Logs] ${interaction.user.tag} a mis à jour les salons ignorés (${ignoredIds.length}) sur ${interaction.guild.name}.`);
  const payload = await generateLogsPayload(interaction.guild, 'logs');
  return await interaction.editReply(payload);
});

router.register('botconfig:channels:clear_ignored_channels', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const botId = interaction.client.user.id;
  await updateGuildChannelsConfig(botId, interaction.guildId, { ignored_log_channels: [] });
  logger.info(`[BotConfig Logs] ${interaction.user.tag} a réinitialisé les salons ignorés sur ${interaction.guild.name}.`);
  const payload = await generateLogsPayload(interaction.guild, 'logs');
  return await interaction.editReply(payload);
});

// ── BOUTON MAGIQUE : AUTO-CRÉATION DE L'INFRASTRUCTURE DE LOGS ──────────────
router.register('botconfig:channels:auto_setup_logs', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const guild = interaction.guild;
  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);

  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return await interaction.followUp({
      content: '❌ **Permission manquante :** Sentinel doit posséder la permission `Gérer les salons` (Manage Channels) pour générer l\'infrastructure de logs.',
      flags: MessageFlags.Ephemeral
    });
  }

  const botId = interaction.client.user.id;
  const channelsConfig = await getGuildChannelsConfig(botId, guild.id);

  // 1. Calcul des permissions pour la catégorie privée
  const overwrites = [
    {
      id: guild.roles.everyone.id,
      deny: [PermissionFlagsBits.ViewChannel]
    },
    {
      id: botMember.id,
      allow: [
        PermissionFlagsBits.ViewChannel,
        PermissionFlagsBits.SendMessages,
        PermissionFlagsBits.EmbedLinks,
        PermissionFlagsBits.AttachFiles,
        PermissionFlagsBits.ManageChannels,
        PermissionFlagsBits.ReadMessageHistory
      ]
    }
  ];

  // Autoriser tous les rôles Administrateur du serveur
  guild.roles.cache.forEach(role => {
    if (role.id !== guild.roles.everyone.id && role.permissions.has(PermissionFlagsBits.Administrator)) {
      overwrites.push({
        id: role.id,
        allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]
      });
    }
  });

  // Autoriser également les rôles configurés dans custom_permissions
  try {
    const [rows] = await db.query('SELECT role_ids FROM custom_permissions WHERE guild_id = ?', [guild.id]);
    if (rows && rows.length > 0) {
      for (const row of rows) {
        let rids = [];
        try {
          rids = typeof row.role_ids === 'string' ? JSON.parse(row.role_ids) : row.role_ids;
        } catch (_) {}
        if (Array.isArray(rids)) {
          for (const rid of rids) {
            if (guild.roles.cache.has(rid) && !overwrites.some(o => o.id === rid)) {
              overwrites.push({
                id: rid,
                allow: [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory]
              });
            }
          }
        }
      }
    }
  } catch (err) {
    logger.warn('[AutoSetupLogs] Impossible de lire custom_permissions :', err.message);
  }

  // 2. Trouver ou créer la catégorie 📋・LOGS SENTINEL
  let category = guild.channels.cache.find(
    c => c.type === ChannelType.GuildCategory && c.name.toLowerCase().includes('logs sentinel')
  );

  if (!category) {
    try {
      category = await guild.channels.create({
        name: '📋・LOGS SENTINEL',
        type: ChannelType.GuildCategory,
        permissionOverwrites: overwrites
      });
    } catch (err) {
      logger.error('[AutoSetupLogs] Erreur création catégorie :', err.message);
      return await interaction.followUp({
        content: `❌ **Erreur :** Impossible de créer la catégorie de logs : ${err.message}`,
        flags: MessageFlags.Ephemeral
      });
    }
  }

  // 3. Définition des 6 salons de logs requis
  const logChannelsDef = [
    {
      key: 'log_security_channel_id',
      name: '🛡️・logs-sécurité',
      topic: 'Audit de sécurité automatique : Anti-Raid V2, Anti-Nuke, Honeypot & Auto-Heal'
    },
    {
      key: 'log_moderation_channel_id',
      name: '🔨・logs-modération',
      topic: 'Historique des sanctions : Bans, Kicks, Mutes, Warns, Purges & Locks'
    },
    {
      key: 'log_messages_channel_id',
      name: '💬・logs-messages',
      topic: 'Surveillance des messages : Suppressions, modifications, Anti-Spam & Anti-Link'
    },
    {
      key: 'log_voice_channel_id',
      name: '🔊・logs-vocaux',
      topic: 'Traçabilité vocale : Connexions, déconnexions, déplacements & TempVoice'
    },
    {
      key: 'log_members_channel_id',
      name: '📥・logs-membres',
      topic: 'Mouvements des membres : Arrivées, départs, changements de rôles & profils'
    },
    {
      key: 'log_server_channel_id',
      name: '⚙️・logs-serveur',
      topic: 'Structure du serveur : Création et modification de salons, rôles, émojis'
    }
  ];

  const dbUpdates = {};

  for (const def of logChannelsDef) {
    const existingId = channelsConfig[def.key];
    const existingChan = existingId ? guild.channels.cache.get(existingId) : null;

    if (existingChan) {
      // Déjà configuré et existant sur le serveur -> conserver
      continue;
    }

    // Salon non configuré ou supprimé : chercher par nom dans la catégorie ou créer
    let chan = guild.channels.cache.find(
      c => c.parentId === category.id && (c.name === def.name || c.name.includes(def.name.split('・')[1] || def.name))
    );

    if (!chan) {
      try {
        chan = await guild.channels.create({
          name: def.name,
          type: ChannelType.GuildText,
          parent: category.id,
          topic: def.topic
        });
      } catch (err) {
        logger.error(`[AutoSetupLogs] Erreur création salon ${def.name} :`, err.message);
        continue;
      }
    }

    if (chan) {
      dbUpdates[def.key] = chan.id;
    }
  }

  // 4. Sauvegarde dans MySQL et cache L1
  if (Object.keys(dbUpdates).length > 0) {
    await updateGuildChannelsConfig(botId, guild.id, dbUpdates);

    // Si le salon de sécurité a été créé/assigné, synchroniser alert_channel_id de l'Anti-Raid
    if (dbUpdates.log_security_channel_id) {
      await updateAntiRaidConfig(botId, guild.id, { alert_channel_id: dbUpdates.log_security_channel_id }).catch(() => {});
    }

    logger.info(`[AutoSetupLogs] Infrastructure de logs déployée pour ${guild.name} par ${interaction.user.tag} (${Object.keys(dbUpdates).length} salons affectés).`);
  }

  const payload = await generateLogsPayload(guild, 'logs');
  return await interaction.editReply(payload);
});

// ── 3. PARAMÈTRES GÉNÉRAUX & AUTO-RÔLE V2 ──────────────────────────────────────

router.register('botconfig:hub:general', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_general', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:general:tab', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetTab = parts[3] || 'autorole';
  if (setActiveGeneralTab) setActiveGeneralTab(interaction.guildId, targetTab);
  const payload = await generateGeneralPayload(interaction.guild, targetTab);
  return await interaction.editReply(payload);
});

router.register('botconfig:general:toggle:autorole', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: false };

  template.settings.auto_role.enabled = !template.settings.auto_role.enabled;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_bot_toggle_autorole', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: false };

  template.settings.auto_role.enabled = !template.settings.auto_role.enabled;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:general:role_sync:toggle', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.role_sync) template.settings.role_sync = { enabled: false };

  template.settings.role_sync.enabled = !template.settings.role_sync.enabled;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild, 'rolesync');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:role_sync:run', { permission: PermissionFlagsBits.Administrator, defer: 'reply-ephemeral' }, async (interaction) => {
  const { findFreshSimilarGuilds } = require('../../services/similarGuildRoleSync.service');
  const candidates = await findFreshSimilarGuilds(interaction.client, interaction.guild);

  if (candidates.length === 0) {
    return await interaction.editReply(buildManualRoleSyncSourcePayload(interaction));
  }

  if (candidates.length > 0) {
    const candidateSummary = candidates.slice(0, 10)
      .map(({ guild, similarity }) => `• ${guild.name.replace(/[\r\n]/g, ' ')} — ${Math.round(similarity * 100)} %`)
      .join('\n');
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('botconfig:general:role_sync:select_source')
      .setPlaceholder('Choisir le serveur source des rôles...')
      .addOptions(candidates.slice(0, 25).map(({ guild, similarity }) => ({
        label: guild.name.slice(0, 100),
        description: `${Math.round(similarity * 100)} % de similarité`,
        value: guild.id
      })));

    return await interaction.editReply({
      content:
        `${candidates.length > 1 ? '⚠️ **Plusieurs serveurs similaires ont été trouvés**' : '✅ **Un serveur similaire a été trouvé**'} (seuil automatique : 80 %).\n` +
        `${candidateSummary}` +
        `${candidates.length > 10 ? `\n… et ${candidates.length - 10} autre(s) source(s) dans le menu.` : ''}` +
        `${candidates.length > 25 ? `\nLe menu affiche les 25 sources les plus similaires.` : ''}\n\n` +
        `Choisis une source similaire dans la liste, ou sélectionne manuellement un autre serveur pour ignorer le seuil. Une confirmation sera demandée avant l'attribution des rôles.`,
      components: [
        new ActionRowBuilder().addComponents(selectMenu).toJSON(),
        new ActionRowBuilder().addComponents(
          new ButtonBuilder()
            .setCustomId('botconfig:general:role_sync:manual')
            .setLabel('Choisir un autre serveur (ignorer 80 %)')
            .setStyle(ButtonStyle.Secondary)
        ).toJSON()
      ],
      allowedMentions: { parse: [] }
    });
  }
});

router.register(customId => customId === 'botconfig:general:role_sync:manual', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  return await interaction.editReply(buildManualRoleSyncSourcePayload(interaction));
});

router.register('botconfig:general:role_sync:select_source', {
  type: 'select',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sourceGuild = interaction.client.guilds.cache.get(interaction.values[0]);
  if (!sourceGuild || sourceGuild.id === interaction.guildId) {
    return await interaction.editReply({
      content: '❌ Ce serveur source n’est plus disponible. Relance la recherche.',
      components: []
    });
  }

  const confirmButton = new ButtonBuilder()
    .setCustomId(`botconfig:general:role_sync:confirm:${sourceGuild.id}`)
    .setLabel('Confirmer la synchronisation')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('⚠️');
  const cancelButton = new ButtonBuilder()
    .setCustomId('botconfig:general:role_sync:cancel')
    .setLabel('Annuler')
    .setStyle(ButtonStyle.Secondary);

  return await interaction.editReply({
    content:
      `Tu as choisi **${sourceGuild.name}** comme serveur source.\n` +
      `Confirme pour attribuer sur **${interaction.guild.name}** les rôles correspondants trouvés sur ce serveur.`,
    components: [new ActionRowBuilder().addComponents(confirmButton, cancelButton).toJSON()],
    allowedMentions: { parse: [] }
  });
});

router.register('botconfig:general:role_sync:manual_page', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const page = Number.parseInt(interaction.customId.split(':')[5], 10);
  return await interaction.editReply(buildManualRoleSyncSourcePayload(interaction, Number.isNaN(page) ? 0 : page));
});

router.register('botconfig:general:role_sync:select_source_manual', {
  type: 'select',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sourceGuild = interaction.client.guilds.cache.get(interaction.values[0]);
  if (!sourceGuild || sourceGuild.id === interaction.guildId) {
    return await interaction.editReply({
      content: '❌ Ce serveur source n’est plus disponible. Relance la synchronisation.',
      components: []
    });
  }

  const sourceMember = sourceGuild.members.cache.get(interaction.user.id) ||
    await sourceGuild.members.fetch(interaction.user.id).catch(() => null);
  if (sourceGuild.ownerId !== interaction.user.id &&
      !sourceMember?.permissions?.has(PermissionFlagsBits.Administrator)) {
    return await interaction.editReply({
      content: '❌ Tu dois être administrateur du serveur source pour autoriser cette synchronisation manuelle.',
      components: []
    });
  }

  const similarity = await require('../../services/similarGuildRoleSync.service')
    .calculateGuildSimilarity(interaction.guild, sourceGuild);
  const confirmButton = new ButtonBuilder()
    .setCustomId(`botconfig:general:role_sync:confirm_manual:${sourceGuild.id}`)
    .setLabel('Confirmer la synchronisation')
    .setStyle(ButtonStyle.Danger)
    .setEmoji('⚠️');
  const cancelButton = new ButtonBuilder()
    .setCustomId('botconfig:general:role_sync:cancel')
    .setLabel('Annuler')
    .setStyle(ButtonStyle.Secondary);

  return await interaction.editReply({
    content:
      `Tu as choisi manuellement **${sourceGuild.name}** comme serveur source (${Math.round(similarity * 100)} % de similarité).\n` +
      `Le seuil de 80 % sera ignoré pour cette opération seulement. Les rôles seront attribués aux membres correspondants par ID utilisateur et nom de rôle. Confirme uniquement si ces serveurs sont compatibles.`,
    components: [new ActionRowBuilder().addComponents(confirmButton, cancelButton).toJSON()],
    allowedMentions: { parse: [] }
  });
});

router.register(customId => /^botconfig:general:role_sync:confirm_manual:\d+$/.test(customId), {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sourceGuildId = interaction.customId.split(':')[4];
  return await executeRoleSyncConfirmation(interaction, sourceGuildId, true);
});

router.register(customId => /^botconfig:general:role_sync:confirm:\d+$/.test(customId), {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sourceGuildId = interaction.customId.split(':')[4];
  return await executeRoleSyncConfirmation(interaction, sourceGuildId, true, false);
});

router.register('botconfig:general:role_sync:cancel', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => interaction.editReply({
  content: '❌ Synchronisation annulée. Aucun rôle n’a été attribué.',
  components: [],
  allowedMentions: { parse: [] }
}));

router.register('botconfig:general:set_role:member', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: true };

  template.settings.auto_role.default_role_id = selectedRoleId;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('select_config_bot_autorole_role', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: true };

  template.settings.auto_role.default_role_id = selectedRoleId;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:general:set_role:bot', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: true };

  template.settings.auto_role.bot_role_id = selectedRoleId;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('select_config_bot_autorole_bot_role', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) template.settings.auto_role = { enabled: true };

  template.settings.auto_role.bot_role_id = selectedRoleId;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// Modal Préfixe (Pas de defer automatique car showModal doit être appelé immédiatement)
router.register('botconfig:general:modal_open:prefix', { permission: PermissionFlagsBits.Administrator, type: 'button' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  const currentPrefix = template.settings?.prefix || '*';

  const modal = new ModalBuilder()
    .setCustomId('botconfig:general:modal:prefix')
    .setTitle('⌨️ Modifier le Préfixe du Bot');

  const input = new TextInputBuilder()
    .setCustomId('prefix_val')
    .setLabel('Nouveau préfixe (ex: +, !, ?)')
    .setStyle(TextInputStyle.Short)
    .setValue(currentPrefix)
    .setMaxLength(5)
    .setMinLength(1)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return await interaction.showModal(modal);
});
router.register('btn_config_bot_prefix', { permission: PermissionFlagsBits.Administrator, type: 'button' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  const currentPrefix = template.settings?.prefix || '*';

  const modal = new ModalBuilder()
    .setCustomId('botconfig:general:modal:prefix')
    .setTitle('⌨️ Modifier le Préfixe du Bot');

  const input = new TextInputBuilder()
    .setCustomId('prefix_val')
    .setLabel('Nouveau préfixe (ex: +, !, ?)')
    .setStyle(TextInputStyle.Short)
    .setValue(currentPrefix)
    .setMaxLength(5)
    .setMinLength(1)
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return await interaction.showModal(modal);
});

router.register('botconfig:general:modal:prefix', { permission: PermissionFlagsBits.Administrator, type: 'modal', defer: 'update' }, async (interaction) => {
  const newPrefix = interaction.fields.getTextInputValue('prefix_val')?.trim() || '*';
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  template.settings.prefix = newPrefix;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild, 'prefix');
  return await interaction.editReply(payload);
});
router.register('modal_config_prefix', { permission: PermissionFlagsBits.Administrator, type: 'modal', defer: 'update' }, async (interaction) => {
  const newPrefix = interaction.fields.getTextInputValue('prefix')?.trim() || '*';
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  template.settings.prefix = newPrefix;
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:general:reset:prefix', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  template.settings.prefix = '*';
  await saveGuildSettings(interaction.guildId, template);

  const payload = await generateGeneralPayload(interaction.guild, 'prefix');
  return await interaction.editReply(payload);
});

// ── 3b. VOCAUX DE RÔLE & CATÉGORIE (TAB 3) ───────────────────────────────────

router.register('botconfig:general:rolevoice:toggle', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.role_voice) template.settings.role_voice = { enabled: false, rules: [] };
  if (!Array.isArray(template.settings.role_voice.rules)) template.settings.role_voice.rules = [];

  template.settings.role_voice.enabled = !template.settings.role_voice.enabled;
  await saveGuildSettings(interaction.guildId, template);

  if (template.settings.role_voice.enabled) {
    const { syncGuildVoiceChannels } = require('../../utils/roleVoiceSync');
    syncGuildVoiceChannels(interaction.guild, false).catch(() => {});
  }

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:rolevoice:select_role', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const draft = getRoleVoiceDraft(interaction.guildId);
  draft.roleId = selectedRoleId;
  setRoleVoiceDraft(interaction.guildId, draft);

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:rolevoice:select_category', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedCategoryId = interaction.values[0];
  const draft = getRoleVoiceDraft(interaction.guildId);
  draft.categoryId = selectedCategoryId;
  setRoleVoiceDraft(interaction.guildId, draft);

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:rolevoice:save', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const draft = getRoleVoiceDraft(interaction.guildId);
  if (!draft.roleId || !draft.categoryId) {
    const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
    return await interaction.editReply(payload);
  }

  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.role_voice) template.settings.role_voice = { enabled: true, rules: [] };
  if (!Array.isArray(template.settings.role_voice.rules)) template.settings.role_voice.rules = [];

  template.settings.role_voice.enabled = true;

  const existingIdx = template.settings.role_voice.rules.findIndex(r => r.role_id === draft.roleId);
  if (existingIdx !== -1) {
    template.settings.role_voice.rules[existingIdx].category_id = draft.categoryId;
  } else {
    template.settings.role_voice.rules.push({
      role_id: draft.roleId,
      category_id: draft.categoryId
    });
  }

  // Rétrocompatibilité role_voice_roles
  template.settings.role_voice_roles = template.settings.role_voice.rules.map(r => r.role_id);

  clearRoleVoiceDraft(interaction.guildId);
  await saveGuildSettings(interaction.guildId, template);

  const { syncGuildVoiceChannels } = require('../../utils/roleVoiceSync');
  syncGuildVoiceChannels(interaction.guild, false).catch(() => {});

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:rolevoice:delete_rule', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const roleIdToDelete = interaction.values[0];
  const template = await getGuildSettings(interaction.guildId) || { settings: {} };
  if (template.settings?.role_voice?.rules && Array.isArray(template.settings.role_voice.rules)) {
    template.settings.role_voice.rules = template.settings.role_voice.rules.filter(r => r.role_id !== roleIdToDelete);
    template.settings.role_voice_roles = template.settings.role_voice.rules.map(r => r.role_id);
    await saveGuildSettings(interaction.guildId, template);

    const { syncGuildVoiceChannels } = require('../../utils/roleVoiceSync');
    syncGuildVoiceChannels(interaction.guild, true).catch(() => {});
  }

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

router.register('botconfig:general:rolevoice:sync', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { syncGuildVoiceChannels } = require('../../utils/roleVoiceSync');
  await syncGuildVoiceChannels(interaction.guild, true).catch(() => {});

  const payload = await generateGeneralPayload(interaction.guild, 'rolevoice');
  return await interaction.editReply(payload);
});

// ── 4. HONEYPOT ANTI-HACK V2 ──────────────────────────────────────────────────

router.register('botconfig:hub:honeypot', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHoneypotPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_honeypot', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateHoneypotPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:honeypot:setup', { permission: PermissionFlagsBits.Administrator }, async (interaction) => {
  return await handleHoneypotButton(interaction);
});
router.register('btn_setup_honeypot', { permission: PermissionFlagsBits.Administrator }, async (interaction) => {
  return await handleHoneypotButton(interaction);
});

router.register('botconfig:honeypot:disable', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const existingChanId = await getHoneypotChannelId(interaction.guildId);
  if (existingChanId) {
    const ch = interaction.guild.channels.cache.get(existingChanId);
    if (ch) await ch.delete('Honeypot désactivé via /botconfig').catch(() => {});
    await saveHoneypotChannelId(interaction.guildId, null);
  }

  const payload = await generateHoneypotPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// ── 5. SANCTIONS & MODÉRATION V2 ──────────────────────────────────────────────

router.register('botconfig:hub:sanctions', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateSanctionPanelConfigPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_sanctions', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const payload = await generateSanctionPanelConfigPayload(interaction.guild);
  return await interaction.editReply(payload);
});

router.register('botconfig:sanctions:set_channel', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const targetChannelId = interaction.values[0];
  const targetChan = interaction.guild.channels.cache.get(targetChannelId);

  if (targetChan) {
    const currentTopic = targetChan.topic || '';
    if (!currentTopic.includes('behavior:sanction_panel')) {
      const newTopic = currentTopic ? `${currentTopic} [behavior:sanction_panel]` : '[behavior:sanction_panel]';
      await targetChan.setTopic(newTopic).catch(err => {
        logger.warn(`[Sanctions Config] Impossible de modifier le topic de #${targetChan.name} :`, err.message);
      });
    }
  }

  const payload = await generateSanctionPanelConfigPayload(
    interaction.guild,
    `✅ **Salon assigné avec succès :** <#${targetChannelId}>. Vous pouvez maintenant déployer le panneau.`
  );
  return await interaction.editReply(payload);
});

router.register('botconfig:sanctions:deploy', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const panelChannel = await findChannelByBehavior(interaction.guild, 'sanction_panel');
  if (!panelChannel) {
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      '❌ **Erreur :** Aucun salon de sanctions détecté. Veuillez en sélectionner un d\'abord.'
    );
    return await interaction.editReply(payload);
  }

  try {
    const panelPayload = generateSanctionPanelPayload();
    await panelChannel.send(panelPayload);
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      `⚖️ **Panneau de sanctions déployé avec succès dans** <#${panelChannel.id}> !`
    );
    return await interaction.editReply(payload);
  } catch (err) {
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      `❌ **Erreur lors du déploiement :** ${err.message}`
    );
    return await interaction.editReply(payload);
  }
});
router.register('btn_config_sanctions_deploy', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const panelChannel = await findChannelByBehavior(interaction.guild, 'sanction_panel');
  if (!panelChannel) {
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      '❌ **Erreur :** Aucun salon de sanctions détecté.'
    );
    return await interaction.editReply(payload);
  }

  try {
    const panelPayload = generateSanctionPanelPayload();
    await panelChannel.send(panelPayload);
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      `⚖️ **Panneau de sanctions déployé dans** <#${panelChannel.id}> !`
    );
    return await interaction.editReply(payload);
  } catch (err) {
    const payload = await generateSanctionPanelConfigPayload(
      interaction.guild,
      `❌ **Erreur :** ${err.message}`
    );
    return await interaction.editReply(payload);
  }
});

// ── 6. MASS ROLE V2 ───────────────────────────────────────────────────────────

router.register('botconfig:hub:massrole', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_massrole', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});

router.register('botconfig:massrole:action', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const action = parts[3]; // 'add' | 'remove'
  const state = getMassRoleState(interaction.guildId);
  state.action = action;

  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_massrole_act_add', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  state.action = 'add';
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_massrole_act_remove', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  state.action = 'remove';
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});

router.register('botconfig:massrole:target', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const target = parts[3]; // 'humans' | 'bots' | 'all'
  const state = getMassRoleState(interaction.guildId);
  state.target = target;

  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_massrole_tgt_humans', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  state.target = 'humans';
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_massrole_tgt_bots', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  state.target = 'bots';
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('btn_config_massrole_tgt_all', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const state = getMassRoleState(interaction.guildId);
  state.target = 'all';
  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});

router.register('botconfig:massrole:set_role', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const state = getMassRoleState(interaction.guildId);
  state.roleId = selectedRoleId;

  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});
router.register('select_config_massrole_role', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const selectedRoleId = interaction.values[0];
  const state = getMassRoleState(interaction.guildId);
  state.roleId = selectedRoleId;

  const payload = generateMassRolePayload(interaction.guild, state);
  return await interaction.editReply(payload);
});

async function handleMassRoleExecution(interaction) {
  const state = getMassRoleState(interaction.guildId);
  if (!state.roleId) {
    const payload = generateMassRolePayload(interaction.guild, state, '❌ **Aucun rôle sélectionné.**');
    return await interaction.editReply(payload);
  }

  const role = interaction.guild.roles.cache.get(state.roleId);
  if (!role) {
    const payload = generateMassRolePayload(interaction.guild, state, '❌ **Rôle introuvable sur ce serveur.**');
    return await interaction.editReply(payload);
  }

  try {
    const result = await executeMassRole({
      guild: interaction.guild,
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

    const payload = generateMassRolePayload(interaction.guild, state, statusMsg);
    return await interaction.editReply(payload);
  } catch (err) {
    const payload = generateMassRolePayload(interaction.guild, state, `❌ **Erreur d'exécution :** ${err.message}`);
    return await interaction.editReply(payload);
  }
}

router.register('botconfig:massrole:execute', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, handleMassRoleExecution);
router.register('btn_config_massrole_execute', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, handleMassRoleExecution);

// ── 7. TEMPLATES JSON V2 ──────────────────────────────────────────────────────

router.register('botconfig:hub:templates', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_templates', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});

router.register('botconfig:template:list', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});
router.register('btn_config_template_list', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});

router.register('botconfig:template:load', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});
router.register('btn_config_template_load', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});

router.register('botconfig:template:export', { permission: PermissionFlagsBits.Administrator, defer: 'reply-ephemeral' }, async (interaction) => {
  const { executeExport } = require('../template/exportHelper');
  return await executeExport(interaction);
});
router.register('btn_config_template_export', { permission: PermissionFlagsBits.Administrator, defer: 'reply-ephemeral' }, async (interaction) => {
  const { executeExport } = require('../template/exportHelper');
  return await executeExport(interaction);
});

// ── 8. PERMISSIONS DYNAMIQUES & HIÉRARCHIE V2 ─────────────────────────────────

router.register('botconfig:hub:permissions', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getPermsFromDB, generateMainMenu } = require('../permissions');
  const perms = await getPermsFromDB(interaction.guildId);
  const payload = generateMainMenu(interaction.guild, perms);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_permissions', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getPermsFromDB, generateMainMenu } = require('../permissions');
  const perms = await getPermsFromDB(interaction.guildId);
  const payload = generateMainMenu(interaction.guild, perms);
  return await interaction.editReply(payload);
});

// ── 9. TICKETS SUPPORT V2 DANS BOTCONFIG ─────────────────────────────────────

router.register('botconfig:hub:tickets', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateMainConfigPayload } = require('../../features/tickets');
  const payload = await generateMainConfigPayload(interaction.guild);
  payload.flags = 32768 | MessageFlags.Ephemeral;
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_tickets', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateMainConfigPayload } = require('../../features/tickets');
  const payload = await generateMainConfigPayload(interaction.guild);
  payload.flags = 32768 | MessageFlags.Ephemeral;
  return await interaction.editReply(payload);
});

// ── 10. RÈGLEMENT, ROLE MENUS & STAT CHANNELS ───────────────────────────────

router.register('btn_config_hub_reglement', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getReglementDraft, setReglementDraft } = require('./handlers');
  const { getRulesPanel } = require('../../data/autoroles.db');
  const { generateReglementPayload } = require('./generators');

  let draft = getReglementDraft(interaction.guildId, interaction.user.id);
  if (!draft) {
    const existingRules = await getRulesPanel(interaction.guildId);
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
    setReglementDraft(interaction.guildId, interaction.user.id, draft);
  }
  const payload = await generateReglementPayload(interaction.guild, null, draft);
  return await interaction.editReply(payload);
});
router.register('botconfig:hub:reglement', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getReglementDraft, setReglementDraft } = require('./handlers');
  const { getRulesPanel } = require('../../data/autoroles.db');
  const { generateReglementPayload } = require('./generators');

  let draft = getReglementDraft(interaction.guildId, interaction.user.id);
  if (!draft) {
    const existingRules = await getRulesPanel(interaction.guildId);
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
    setReglementDraft(interaction.guildId, interaction.user.id, draft);
  }
  const payload = await generateReglementPayload(interaction.guild, null, draft);
  return await interaction.editReply(payload);
});

router.register('btn_config_hub_role_menus', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getRoleMenuDraft } = require('./handlers');
  const { generateRoleMenusPayload } = require('./generators');
  const draft = getRoleMenuDraft(interaction.guildId, interaction.user.id);
  const payload = await generateRoleMenusPayload(interaction.guild, null, draft);
  return await interaction.editReply(payload);
});
router.register('botconfig:hub:role_menus', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getRoleMenuDraft } = require('./handlers');
  const { generateRoleMenusPayload } = require('./generators');
  const draft = getRoleMenuDraft(interaction.guildId, interaction.user.id);
  const payload = await generateRoleMenusPayload(interaction.guild, null, draft);
  return await interaction.editReply(payload);
});
router.register('btn_config_hub_autorole_panels', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { getRoleMenuDraft } = require('./handlers');
  const { generateRoleMenusPayload } = require('./generators');
  const draft = getRoleMenuDraft(interaction.guildId, interaction.user.id);
  const payload = await generateRoleMenusPayload(interaction.guild, null, draft);
  return await interaction.editReply(payload);
});

router.register('btn_config_hub_stats', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateStatChannelsPayload } = require('./generators');
  const payload = await generateStatChannelsPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('botconfig:hub:stats', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateStatChannelsPayload } = require('./generators');
  const payload = await generateStatChannelsPayload(interaction.guild);
  return await interaction.editReply(payload);
});

// ── 11. GUIDE & DOCUMENTATION BOTCONFIG ──────────────────────────────────────

router.register('btn_config_help_hub', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateBotConfigHelpPayload } = require('./generators');
  const payload = generateBotConfigHelpPayload('hub', interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_help_prefix', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateBotConfigHelpPayload } = require('./generators');
  const payload = generateBotConfigHelpPayload('prefix', interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_config_help_modules', { permission: PermissionFlagsBits.Administrator, defer: 'update' }, async (interaction) => {
  const { generateBotConfigHelpPayload } = require('./generators');
  const payload = generateBotConfigHelpPayload('modules', interaction.guild);
  return await interaction.editReply(payload);
});

// ── 12. RACCOURCIS AIDE (HELP NAVIGATION) ───────────────────────────────────

router.register('btn_help_nav_config', { permission: PermissionFlagsBits.Administrator, defer: 'reply-ephemeral' }, async (interaction) => {
  const payload = await generateHubPayload(interaction.guild);
  return await interaction.editReply(payload);
});
router.register('btn_help_nav_template', { permission: PermissionFlagsBits.Administrator, defer: 'reply-ephemeral' }, async (interaction) => {
  const templateModule = require('../template');
  const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
  return await interaction.editReply(payload);
});

logger.discord('🎛️ Routeur moderne BotConfig V2 enregistré dans ComponentRouter.');

module.exports = true;
