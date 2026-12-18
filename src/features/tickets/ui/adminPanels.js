// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS UI — Panneaux d'administration (/ticketconfig)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags
} = require('discord.js');
const { getGuildTicketConfig } = require('../../../utils/ticketConfig');

/**
 * Formate un ou plusieurs identifiants de rôles en mentions Discord lisibles.
 */
function formatRoleList(roles, fallback = '`Aucun`') {
  if (Array.isArray(roles) && roles.length > 1) {
    return roles.map(r => `<@&${r}>`).join(', ');
  }
  if (Array.isArray(roles) && roles.length === 1) {
    return `<@&${roles[0]}>`;
  }
  return roles ? `<@&${roles}>` : fallback;
}

/**
 * Générateur du conteneur V2 principal pour la configuration des tickets.
 */
async function generateMainConfigPayload(guild) {
  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(guild.id);
  const categoriesList = Object.keys(ticketCategories)
    .map(k => `• **${k}** : ${ticketCategories[k].id ? `<#${ticketCategories[k].id}>` : '`Non assigné`'}`)
    .join('\n') || '*Aucune catégorie configurée.*';

  const globalCat = ticketSettings.globalCategory ? `<#${ticketSettings.globalCategory}>` : '`Par type`';
  const closeCat = ticketSettings.closeCategory ? `<#${ticketSettings.closeCategory}>` : '`Aucune (Juste permission)`';
  const globalStaff = formatRoleList(ticketSettings.viewRole, '`Aucun (Par catégorie)`');
  const globalRename = formatRoleList(ticketSettings.renameRole, '`Aucun`');
  const globalClaim = formatRoleList(ticketSettings.claimRole, '`Aucun`');

  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**⚙️ Configuration des Tickets — ${guild.name.toUpperCase()}**` });
  container.components.push({ type: 14, spacing: 1, divider: true });
  container.components.push({ type: 10, content: "Gérez les textes, les catégories, les rôles staff et les templates de tickets du serveur." });
  container.components.push({ type: 14, spacing: 2 });

  container.components.push({ type: 10, content: `**📨 Textes**\nPanel: \`${ticketSettings.panelTitle || 'Support'}\`\nTicket: \`${ticketSettings.ticketWelcomeTitle || 'Bienvenue dans votre ticket'}\`` });
  container.components.push({ type: 14, spacing: 1 });

  container.components.push({ type: 10, content: `**⚙️ Options & Rôles Globaux**\nMax Tickets: \`${ticketSettings.maxTickets || 1}\`\nCatégorie Globale: ${globalCat} | Archives: ${closeCat}\n👥 Rôles Staff: ${globalStaff}\n✏️ Rôle Renommer: ${globalRename} | 📌 Rôle Claim: ${globalClaim}` });
  container.components.push({ type: 14, spacing: 1 });

  container.components.push({ type: 10, content: `**📂 Catégories Configurées**\n${categoriesList}` });
  container.components.push({ type: 14, spacing: 2 });

  // Ligne 1 : Déploiement & Navigation principale
  const rowNav = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:config:btn_ticket_deploy_panel').setLabel('📢 Envoyer le Panel').setStyle(ButtonStyle.Primary).setEmoji('🚀'),
    new ButtonBuilder().setCustomId('btn_config_help_tickets').setLabel('Aide').setStyle(ButtonStyle.Secondary).setEmoji('❓'),
    new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
  );

  // Ligne 2 : Textes & Limites
  const rowTexts = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:config:config_edit_panel').setLabel('📝 Textes Panel').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('ticket:config:config_edit_ticket').setLabel('📝 Textes Ticket').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('ticket:config:config_set_limit').setLabel('🔢 Limite Tickets').setStyle(ButtonStyle.Secondary)
  );

  // Ligne 3 : Catégories & Templates
  const rowCategories = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:config:config_add_category').setLabel('➕ Ajouter Catégorie').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('ticket:config:config_remove_category').setLabel('➖ Supprimer Catégorie').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket:config:btn_ticket_import_template').setLabel('📥 Importer Template').setStyle(ButtonStyle.Success),
    new ButtonBuilder().setCustomId('ticket:config:btn_ticket_export_template').setLabel('📤 Exporter JSON').setStyle(ButtonStyle.Secondary)
  );

  // Ligne 4 : Rôles Globaux & Archives
  const rowRoles = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:config:config_set_roles').setLabel('👥 Rôles Globaux').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket:config:config_close_category').setLabel('📁 Archives').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('ticket:config:config_set_rename_role').setLabel('✏️ Rôle Renommer').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket:config:config_set_claim_role').setLabel('📌 Rôle Claim').setStyle(ButtonStyle.Primary)
  );

  container.components.push(rowNav.toJSON());
  container.components.push(rowTexts.toJSON());
  container.components.push(rowCategories.toJSON());
  container.components.push(rowRoles.toJSON());

  // Ligne 5 : Sélecteur pour modifier une catégorie spécifique (Max 5 action rows sous Discord)
  const options = Object.keys(ticketCategories).map(k => ({
    label: k.slice(0, 25),
    value: k,
    description: `Modifier les options de "${k}"`.slice(0, 50),
    emoji: ticketCategories[k].emoji || '🎫'
  }));

  if (options.length > 0) {
    const rowSelect = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('ticket:config:menu_edit_category')
        .setPlaceholder('🔧 Choisir une catégorie à modifier...')
        .addOptions(options.slice(0, 25))
    );
    container.components.push(rowSelect.toJSON());
  }

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Générateur de l'affichage d'édition d'une catégorie spécifique.
 */
async function generateCategoryEditPayload(guild, catName) {
  const { ticketCategories } = await getGuildTicketConfig(guild.id);
  const catData = ticketCategories[catName];
  if (!catData) {
    return {
      components: [{ type: 17, components: [{ type: 10, content: `❌ Catégorie "${catName}" introuvable.` }] }],
      flags: 32768 | MessageFlags.Ephemeral
    };
  }

  const formatRoles = (roles, fallback = '`Global`') => formatRoleList(roles, fallback);

  const renameRole = formatRoles(catData.renameRole);
  const claimable = catData.claimable ? '`✅ Activé`' : '`❌ Désactivé`';
  const claimRole = formatRoles(catData.claimRole);
  const privateOnClaim = catData.privateOnClaim ? '`✅ Activé`' : '`❌ Désactivé`';
  const removeRoleOnClaim = formatRoles(catData.removeRoleOnClaim, '`Aucun`');
  const removeRoleOnClose = formatRoles(catData.removeRoleOnClose, '`Aucun`');
  const userInfoRequired = catData.requireUserInfo ? '`✅ Activé`' : '`❌ Désactivé`';
  const styleMap = {
    Primary: 'Bleu (Primary)',
    Secondary: 'Gris (Secondary)',
    Success: 'Vert (Success)',
    Danger: 'Rouge (Danger)'
  };
  const currentStyle = catData.style || 'Primary';
  const parentChan = catData.id ? `<#${catData.id}> (\`${catData.id}\`)` : '`Non défini`';

  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**🔧 Configuration : ${catName}**\nModifiez les paramètres spécifiques pour la catégorie.` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  let infoContent = `🆔 Catégorie Discord: ${parentChan}\n🏷️ Format Nom: \`${catData.ticketName || 'ticket-{number}'}\`\n🎨 Emoji: \`${catData.emoji || '🎫'}\` | Couleur: \`${styleMap[currentStyle] || currentStyle}\``;
  infoContent += `\n\n👀 Rôle Accès: ${formatRoles(catData.viewRole)}\n🔔 Rôle Mention: ${formatRoles(catData.mentionRole)}\n✏️ Rôle Renommer: ${renameRole}\n👤 Infos Requises: ${userInfoRequired}`;
  infoContent += `\n\n📌 Claim: ${claimable} | Rôle Claim: ${claimRole}\n🔒 Privé si Claim: ${privateOnClaim}\n🚷 Retirés au Claim: ${removeRoleOnClaim}\n🚷 Retirés Fermeture: ${removeRoleOnClose}`;
  infoContent += `\n\n💬 Titre Accueil: \`${catData.customWelcomeTitle || 'Défaut Global'}\`\n💬 Message Accueil: \`${catData.customWelcomeMessage || 'Défaut Global'}\``;

  container.components.push({ type: 10, content: infoContent });
  container.components.push({ type: 14, spacing: 2 });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_rename_${catName}`).setLabel('✏️ Renommer').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_ticketname_${catName}`).setLabel('🏷️ Nom Ticket').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_emoji_${catName}`).setLabel('🎨 Emoji').setStyle(ButtonStyle.Secondary)
  );

  const row2_part1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_style_${catName}`).setLabel('🎨 Couleur').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_msg_${catName}`).setLabel('📝 Message').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_id_${catName}`).setLabel('🆔 ID Catégorie').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_toggle_userinfo_${catName}`).setLabel('👤 Infos User').setStyle(catData.requireUserInfo ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_toggle_claimable_${catName}`).setLabel('📌 Claim').setStyle(catData.claimable ? ButtonStyle.Success : ButtonStyle.Secondary)
  );

  const row2_part2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_toggle_claim_privacy_${catName}`).setLabel('🔒 Privé si Claim').setStyle(catData.privateOnClaim ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_remove_claim_${catName}`).setLabel('🚷 Retrait Claim').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_remove_close_${catName}`).setLabel('🚷 Retrait Fermeture').setStyle(ButtonStyle.Danger)
  );

  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_view_${catName}`).setLabel('👀 Rôle Accès').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_mention_${catName}`).setLabel('🔔 Rôle Mention').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_rename_role_${catName}`).setLabel('✏️ Rôle Renommer').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId(`ticket:config:btn_edit_cat_claim_role_${catName}`).setLabel('📌 Rôle Claim').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Danger)
  );

  container.components.push(row1.toJSON());
  container.components.push(row2_part1.toJSON());
  container.components.push(row2_part2.toJSON());
  container.components.push(row3.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Sous-panneau de choix de style/couleur pour le bouton d'une catégorie.
 */
function generateCategoryStylePayload(guild, catName, catData) {
  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**🎨 Couleur du Bouton — ${catName}**\nSélectionnez ci-dessous la couleur qui sera appliquée au bouton de cette catégorie sur le panneau public.` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const currentStyle = catData?.style || 'Primary';
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId(`ticket:config:select_cat_style_${catName}`)
    .setPlaceholder('🎨 Choisir la couleur du bouton...')
    .addOptions([
      { label: 'Bleu (Primary)', value: 'Primary', emoji: '🟦', description: 'Bouton d\'action principal bleu', default: currentStyle === 'Primary' },
      { label: 'Gris (Secondary)', value: 'Secondary', emoji: '⬜', description: 'Bouton neutre gris', default: currentStyle === 'Secondary' },
      { label: 'Vert (Success)', value: 'Success', emoji: '🟩', description: 'Bouton de validation vert', default: currentStyle === 'Success' },
      { label: 'Rouge (Danger)', value: 'Danger', emoji: '🟥', description: 'Bouton d\'alerte ou urgence rouge', default: currentStyle === 'Danger' }
    ]);

  const rowBack = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_back_cat_${catName}`).setLabel('🔙 Annuler / Retour').setStyle(ButtonStyle.Secondary)
  );

  container.components.push(new ActionRowBuilder().addComponents(selectMenu).toJSON());
  container.components.push(rowBack.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Sous-panneau de sélection de la catégorie Discord parente.
 */
function generateCategoryParentPayload(guild, catName) {
  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**📁 Catégorie Discord Parente — ${catName}**\nSélectionnez la catégorie Discord dans laquelle les salons de cette catégorie seront créés.` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId(`ticket:config:select_cat_parent_${catName}`)
    .setPlaceholder('📁 Choisir la catégorie Discord parente...')
    .setChannelTypes(ChannelType.GuildCategory);

  const rowBack = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_back_cat_${catName}`).setLabel('🔙 Annuler / Retour').setStyle(ButtonStyle.Secondary)
  );

  container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());
  container.components.push(rowBack.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Sous-panneau générique de sélection de rôle pour une catégorie.
 */
function generateCategoryRolePayload(guild, catName, roleType, title, description, maxValues = 5) {
  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**${title} — ${catName}**\n${description}` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const roleSelect = new RoleSelectMenuBuilder()
    .setCustomId(`ticket:config:select_cat_${roleType}_${catName}`)
    .setPlaceholder('👥 Sélectionner le ou les rôles...')
    .setMinValues(1)
    .setMaxValues(maxValues);

  const rowActions = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_reset_cat_${roleType}_${catName}`).setLabel('🔄 Réinitialiser (Défaut)').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId(`ticket:config:btn_back_cat_${catName}`).setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
  );

  container.components.push(new ActionRowBuilder().addComponents(roleSelect).toJSON());
  container.components.push(rowActions.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Sous-panneau générique pour les rôles globaux.
 */
function generateGlobalRolePayload(guild, settingKey, title, description, maxValues = 5) {
  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**${title}**\n${description}` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const roleSelect = new RoleSelectMenuBuilder()
    .setCustomId(`ticket:config:select_global_${settingKey}`)
    .setPlaceholder('👥 Sélectionner le ou les rôles globaux...')
    .setMinValues(1)
    .setMaxValues(maxValues);

  const rowActions = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(`ticket:config:btn_reset_global_${settingKey}`).setLabel('🔄 Réinitialiser').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
  );

  container.components.push(new ActionRowBuilder().addComponents(roleSelect).toJSON());
  container.components.push(rowActions.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Sous-panneau de choix de catégorie d'archives.
 */
function generateGlobalArchivePayload(guild) {
  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: `**📁 Catégorie Discord d'Archives**\nSélectionnez la catégorie Discord dans laquelle les tickets fermés seront déplacés.` });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const channelSelect = new ChannelSelectMenuBuilder()
    .setCustomId('ticket:config:select_global_close_category')
    .setPlaceholder('📁 Choisir la catégorie d\'archives...')
    .setChannelTypes(ChannelType.GuildCategory);

  const rowActions = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('ticket:config:btn_reset_global_close_category').setLabel('🔄 Désactiver (Pas de déplacement)').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('ticket:config:config_return_main').setLabel('🔙 Retour').setStyle(ButtonStyle.Secondary)
  );

  container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());
  container.components.push(rowActions.toJSON());

  return { components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

module.exports = {
  generateMainConfigPayload,
  generateCategoryEditPayload,
  generateCategoryStylePayload,
  generateCategoryParentPayload,
  generateCategoryRolePayload,
  generateGlobalRolePayload,
  generateGlobalArchivePayload
};
