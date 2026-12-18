const {
  EmbedBuilder,
  StringSelectMenuBuilder,
  ActionRowBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  ChannelType,
  PermissionFlagsBits,
  RoleSelectMenuBuilder
} = require('discord.js');
const db = require('../data/db');
const logger = require('../utils/logger');
const { updateGuildSettings } = require('../utils/guildSettingsCache');

// Dictionnaire de correspondance pour mapper les permissions JSON (chaînes) vers les bits de permissions Discord.js
const PERM_MAPPING = {
  "ADMINISTRATOR": PermissionFlagsBits.Administrator,
  "MANAGE_GUILD": PermissionFlagsBits.ManageGuild,
  "MANAGE_ROLES": PermissionFlagsBits.ManageRoles,
  "MANAGE_CHANNELS": PermissionFlagsBits.ManageChannels,
  "KICK_MEMBERS": PermissionFlagsBits.KickMembers,
  "BAN_MEMBERS": PermissionFlagsBits.BanMembers,
  "VIEW_AUDIT_LOG": PermissionFlagsBits.ViewAuditLog,
  "MANAGE_MESSAGES": PermissionFlagsBits.ManageMessages,
  "MUTE_MEMBERS": PermissionFlagsBits.MuteMembers,
  "MOVE_MEMBERS": PermissionFlagsBits.MoveMembers,
  "USE_EXTERNAL_EMOJIS": PermissionFlagsBits.UseExternalEmojis,
  "EMBED_LINKS": PermissionFlagsBits.EmbedLinks,
  "VIEW_CHANNEL": PermissionFlagsBits.ViewChannel,
  "SEND_MESSAGES": PermissionFlagsBits.SendMessages,
  "READ_MESSAGE_HISTORY": PermissionFlagsBits.ReadMessageHistory,
  "USE_APPLICATION_COMMANDS": PermissionFlagsBits.UseApplicationCommands
};

/**
 * Convertit un tableau de noms de permissions en bitfield BigInt pour Discord.js
 */
function getPermissionsBitfield(permsArray) {
  let bitfield = 0n;
  if (!permsArray || !Array.isArray(permsArray)) return bitfield;
  
  for (const perm of permsArray) {
    const bit = PERM_MAPPING[perm.toUpperCase()];
    if (bit) {
      bitfield |= bit;
    }
  }
  return bitfield;
}

module.exports = async (interaction, client) => {
  const customId = interaction.customId;
  const userId = interaction.user.id;
  const selectedValue = interaction.values ? interaction.values[0] : null;

  // Sélection de la catégorie dans la commande /help
  if (customId === 'help_category_select') {
    const { generateHelpPayload } = require('../commands/general');
    const payload = generateHelpPayload(selectedValue);
    return await interaction.update(payload);
  }

  // Menus de permissions
  if (customId.startsWith('perm_')) {
    const { handlePermissionsInteraction } = require('../commands/permissions');
    return await handlePermissionsInteraction(interaction);
  }

  // Sélections de recrutement public
  if (customId.startsWith('recrutement_select_')) {
    const recrutementModule = require('../commands/recrutement');
    return await recrutementModule.handleRecrutementSelects(interaction);
  }

  // 3. Select menus de configuration du bot (botconfig, règlement & role menus)
  if (
    customId.startsWith('select_config_') ||
    customId.startsWith('select_autorole_panel_') ||
    customId.startsWith('select_reglement_') ||
    customId.startsWith('select_rolemenu_')
  ) {
    const botConfigModule = require('../commands/botconfig');
    if (botConfigModule.handleBotConfigSelects) {
      return await botConfigModule.handleBotConfigSelects(interaction);
    }
  }

  // 3b. Menu déroulant des Panneaux Interactifs / Règlements publics
  if (customId.startsWith('autorole_select_')) {
    const { handleInteractiveSelect } = require('../features/autoroles/interactiveAutoroles.service');
    return await handleInteractiveSelect(interaction);
  }

  // Menus de gestion des salons vocaux temporaires
  if (customId.startsWith('tempvoice_select_')) {
    const { handleVoiceSelectMenu } = require('../utils/tempVoiceManager');
    return await handleVoiceSelectMenu(interaction, client);
  }

  logger.debug(`[SelectMenu] Menu activé : "${customId}" par ${interaction.user.tag} (Valeur : "${selectedValue}")`);
};
