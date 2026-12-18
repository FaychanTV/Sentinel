// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDES TICKETS — Ajouter / Retirer un membre (Menu Contextuel & Slash)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ContextMenuCommandBuilder,
  SlashCommandBuilder,
  ApplicationCommandType,
  PermissionsBitField,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const { getGuildTicketConfig } = require('../../utils/ticketConfig');
const ticketStore = require('../../data/tickets.db');
const { showAddUserMenu, showRemoveUserMenu } = require('../../features/tickets/services/ticketLifecycle.service');

const MIRROR_GUILD_ID = '1494698469494095927';

/**
 * Vérifie si l'utilisateur est staff (Owner de guilde, admin, claimRole, viewRole)
 */
async function isStaff(member, channelId) {
  if (!member || !member.guild) return false;
  if (member.id === member.guild.ownerId) return true;
  if (member.permissions?.has(PermissionsBitField.Flags.Administrator)) return true;

  const { ticketCategories, ticketSettings } = await getGuildTicketConfig(member.guild?.id);
  let staffRoles = [];

  try {
    const ticketData = await ticketStore.getTicket(channelId);
    if (ticketData && ticketData.category && ticketCategories?.[ticketData.category]) {
      const cat = ticketCategories[ticketData.category];
      const claimRoles = Array.isArray(cat.claimRole) ? cat.claimRole : (cat.claimRole ? [cat.claimRole] : []);
      const viewRoles  = Array.isArray(cat.viewRole)  ? cat.viewRole  : (cat.viewRole  ? [cat.viewRole]  : []);
      staffRoles = [...claimRoles, ...viewRoles];
    }
  } catch (e) { /* ignore */ }

  if (staffRoles.length === 0 && ticketSettings) {
    const cr = ticketSettings.claimRole;
    const vr = ticketSettings.viewRole;
    staffRoles = [
      ...(Array.isArray(cr) ? cr : (cr ? [cr] : [])),
      ...(Array.isArray(vr) ? vr : (vr ? [vr] : []))
    ];
  }

  return staffRoles.some(roleId => member.roles?.cache?.has(roleId));
}

const TICKET_CHANNEL_PREFIXES = ['ticket-', 'tech-', 'shop-', 'tournoi-', 'recrut-', 'bug-', 'report-', 'info-'];

/**
 * Détermine si le salon courant est un ticket
 */
async function isTicketChannel(channel, guildId) {
  if (!channel) return { isTicket: false, ticketData: null };
  if (guildId === MIRROR_GUILD_ID) return { isTicket: true, ticketData: null };

  const ticketData = await ticketStore.getTicket(channel.id).catch(() => null);
  if (ticketData) return { isTicket: true, ticketData };

  if (channel.name && TICKET_CHANNEL_PREFIXES.some(p => channel.name.startsWith(p))) {
    return { isTicket: true, ticketData: null };
  }

  return { isTicket: false, ticketData: null };
}

/**
 * Récupère les tickets ouverts accessibles à l'utilisateur sur un serveur.
 */
async function getAccessibleOpenTickets(guild, member, clientId, isMemberStaff) {
  const results = [];
  const seenChannelIds = new Set();

  const dbTickets = await ticketStore.getAllOpenTickets(clientId).catch(() => []);
  for (const row of dbTickets) {
    const channel = guild.channels.cache.get(row.channel_id);
    if (!channel || !channel.isTextBased()) continue;
    if (!isMemberStaff && row.owner_id !== member.id) continue;

    seenChannelIds.add(channel.id);
    const ownerMember = guild.members.cache.get(row.owner_id);
    results.push({
      channel,
      category: row.category || 'Ticket',
      ownerLabel: ownerMember ? ownerMember.displayName : `ID: ${row.owner_id}`
    });
  }

  // Fallback pour les tickets sans entrée DB (ou serveur miroir) si l'utilisateur est staff
  if (isMemberStaff) {
    for (const channel of guild.channels.cache.values()) {
      if (seenChannelIds.has(channel.id) || !channel.isTextBased()) continue;
      if (channel.name && TICKET_CHANNEL_PREFIXES.some(p => channel.name.startsWith(p))) {
        results.push({
          channel,
          category: 'Ticket',
          ownerLabel: 'Salon ticket'
        });
      }
    }
  }

  return results;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. MENU CONTEXTUEL (Clic Droit sur Utilisateur / Bot -> Applications)
// ─────────────────────────────────────────────────────────────────────────────

const addTicketContextMenu = {
  data: new ContextMenuCommandBuilder()
    .setName('Ajouter au ticket')
    .setType(ApplicationCommandType.User)
    .setDMPermission(false),

  async execute(interaction, client) {
    if (!interaction.guild) {
      return interaction.reply({
        content: '❌ Cette commande ne peut être utilisée que sur un serveur.',
        flags: MessageFlags.Ephemeral
      });
    }

    const targetUser = interaction.targetUser;
    const targetMember = interaction.targetMember;

    // Clic droit sur le bot Sentinel dans un ticket -> Afficher le menu de sélection de membre
    if (targetUser.id === client.user.id) {
      const { isTicket } = await isTicketChannel(interaction.channel, interaction.guildId);
      if (isTicket) {
        return await showAddUserMenu(interaction);
      }
      return interaction.reply({
        content: 'ℹ️ Faites un clic droit sur le **membre** que vous souhaitez ajouter à un ticket.',
        flags: MessageFlags.Ephemeral
      });
    }

    // Clic droit sur soi-même
    if (targetUser.id === interaction.user.id) {
      return interaction.reply({
        content: 'ℹ️ Vous ne pouvez pas vous ajouter vous-même via cette action.',
        flags: MessageFlags.Ephemeral
      });
    }

    const isMemberStaff = await isStaff(interaction.member, interaction.channelId);
    const openTickets = await getAccessibleOpenTickets(
      interaction.guild,
      interaction.member,
      client.user?.id,
      isMemberStaff
    );

    if (openTickets.length === 0) {
      return interaction.reply({
        content: isMemberStaff
          ? '❌ Aucun ticket ouvert trouvé sur ce serveur.'
          : '❌ Vous n\'avez aucun ticket ouvert sur ce serveur (ou vous n\'êtes pas membre du staff).',
        flags: MessageFlags.Ephemeral
      });
    }

    const displayedTickets = openTickets.slice(0, 25);
    const targetDisplayName = targetMember?.displayName || targetUser.username;

    const dmEmbed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('🎫 Ajouter un membre à un ticket')
      .setThumbnail(targetUser.displayAvatarURL({ dynamic: true }))
      .setDescription(
        `Vous souhaitez ajouter **${targetDisplayName}** (<@${targetUser.id}>) à un ticket sur **${interaction.guild.name}**.\n\n` +
        `Sélectionnez ci-dessous le ticket dans lequel vous voulez l'ajouter.` +
        (openTickets.length > 25 ? `\n\n*(25 tickets les plus récents affichés sur ${openTickets.length})*` : '')
      )
      .setFooter({ text: `Serveur : ${interaction.guild.name}` })
      .setTimestamp();

    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId(`ticket:dm_add_select:${interaction.guildId}:${targetUser.id}`)
      .setPlaceholder('Choisissez un ticket ouvert...')
      .addOptions(
        displayedTickets.map(t => ({
          label: `#${t.channel.name}`.slice(0, 100),
          description: `${t.category} • ${t.ownerLabel}`.slice(0, 100),
          value: t.channel.id,
          emoji: '🎫'
        }))
      );

    const cancelBtn = new ButtonBuilder()
      .setCustomId('ticket:dm_add_cancel')
      .setLabel('Annuler')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Secondary);

    const selectRow = new ActionRowBuilder().addComponents(selectMenu);
    const cancelRow = new ActionRowBuilder().addComponents(cancelBtn);

    try {
      await interaction.user.send({
        embeds: [dmEmbed],
        components: [selectRow, cancelRow]
      });

      return interaction.reply({
        content: `📩 Je vous ai envoyé un **message privé (MP)** avec la liste des **${openTickets.length}** ticket(s) ouvert(s) pour choisir où ajouter **${targetDisplayName}**.`,
        flags: MessageFlags.Ephemeral
      });
    } catch (dmErr) {
      // Fallback si les MPs de l'utilisateur sont fermés
      return interaction.reply({
        content: '⚠️ Vos messages privés sont fermés, voici la liste directement ici :',
        embeds: [dmEmbed],
        components: [selectRow, cancelRow],
        flags: MessageFlags.Ephemeral
      });
    }
  }
};

/**
 * Traite la sélection d'un ticket depuis le MP (ou le fallback éphémère)
 * customId: ticket:dm_add_select:<guildId>:<targetUserId>
 */
async function handleDmAddTicketSelect(interaction, client, context) {
  const [guildId, targetUserId] = context.args || [];
  const channelId = interaction.values?.[0];

  if (!guildId || !targetUserId || !channelId) {
    return interaction.update({
      content: '❌ Données de sélection invalides.',
      embeds: [],
      components: []
    });
  }

  const guild = client.guilds.cache.get(guildId) || await client.guilds.fetch(guildId).catch(() => null);
  if (!guild) {
    return interaction.update({
      content: '❌ Serveur introuvable.',
      embeds: [],
      components: []
    });
  }

  const channel = guild.channels.cache.get(channelId) || await guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased()) {
    return interaction.update({
      content: '❌ Ce salon de ticket n\'existe plus.',
      embeds: [],
      components: []
    });
  }

  const moderatorMember = await guild.members.fetch(interaction.user.id).catch(() => null);
  if (!moderatorMember) {
    return interaction.update({
      content: '❌ Vous n\'êtes plus membre de ce serveur.',
      embeds: [],
      components: []
    });
  }

  const ticketData = await ticketStore.getTicket(channelId).catch(() => null);
  const isMemberStaff = await isStaff(moderatorMember, channelId);
  const isOwner = ticketData ? ticketData.owner_id === interaction.user.id : false;

  if (!isMemberStaff && !isOwner) {
    return interaction.update({
      content: '❌ Vous n\'avez plus la permission d\'ajouter des membres à ce ticket.',
      embeds: [],
      components: []
    });
  }

  const targetMember = await guild.members.fetch(targetUserId).catch(() => null);
  const targetUser = targetMember?.user || await client.users.fetch(targetUserId).catch(() => null);
  const targetName = targetMember?.displayName || targetUser?.username || targetUserId;

  const currentOverwrite = channel.permissionOverwrites.cache.get(targetUserId);
  if (currentOverwrite && currentOverwrite.allow.has(PermissionsBitField.Flags.ViewChannel)) {
    return interaction.update({
      content: `ℹ️ **${targetName}** a déjà accès au ticket **#${channel.name}**.`,
      embeds: [],
      components: []
    });
  }

  try {
    await channel.permissionOverwrites.edit(targetMember || targetUserId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    });

    await channel.send({
      content: `✅ **${targetName}** (<@${targetUserId}>) a été ajouté au ticket par ${interaction.user}.`
    }).catch(() => {});

    return interaction.update({
      content: `✅ **${targetName}** a bien été ajouté au ticket **#${channel.name}** (<#${channel.id}>) !`,
      embeds: [],
      components: []
    });
  } catch (e) {
    console.error('[ContextMenu DM: Ajouter au ticket] Erreur permission overwrite:', e);
    return interaction.update({
      content: `❌ Impossible d'ajouter **${targetName}** à **#${channel.name}** : vérifiez la hiérarchie des rôles du bot.`,
      embeds: [],
      components: []
    });
  }
}

/**
 * Annule la sélection d'ajout au ticket depuis le MP
 */
async function handleDmAddTicketCancel(interaction) {
  return interaction.update({
    content: '❌ Ajout au ticket annulé.',
    embeds: [],
    components: []
  });
}

const removeTicketContextMenu = {
  data: new ContextMenuCommandBuilder()
    .setName('Retirer du ticket')
    .setType(ApplicationCommandType.User)
    .setDMPermission(false),

  async execute(interaction, client) {
    if (!interaction.guild) {
      return interaction.reply({
        content: '❌ Cette commande ne peut être utilisée que sur un serveur.',
        flags: MessageFlags.Ephemeral
      });
    }

    const { isTicket, ticketData } = await isTicketChannel(interaction.channel, interaction.guildId);
    if (!isTicket) {
      return interaction.reply({
        content: '❌ Cette action doit être utilisée dans un salon de ticket.',
        flags: MessageFlags.Ephemeral
      });
    }

    const isMemberStaff = await isStaff(interaction.member, interaction.channelId);
    if (!isMemberStaff) {
      return interaction.reply({
        content: '❌ Seul le staff peut retirer des membres d\'un ticket.',
        flags: MessageFlags.Ephemeral
      });
    }

    const targetUser = interaction.targetUser;
    const targetMember = interaction.targetMember;

    // Clic droit sur le bot Sentinel -> Afficher le menu de sélection de membre à retirer
    if (targetUser.id === client.user.id) {
      return await showRemoveUserMenu(interaction);
    }

    // Empêcher de retirer le propriétaire du ticket
    if (ticketData && ticketData.owner_id === targetUser.id) {
      return interaction.reply({
        content: '❌ Vous ne pouvez pas retirer le créateur du ticket.',
        flags: MessageFlags.Ephemeral
      });
    }

    // Empêcher de retirer l'owner du serveur
    if (targetUser.id === interaction.guild.ownerId) {
      return interaction.reply({
        content: '❌ Vous ne pouvez pas retirer le propriétaire du serveur.',
        flags: MessageFlags.Ephemeral
      });
    }

    // Empêcher de se retirer soi-même
    if (targetUser.id === interaction.user.id) {
      return interaction.reply({
        content: '❌ Vous ne pouvez pas vous retirer vous-même du ticket via cette action.',
        flags: MessageFlags.Ephemeral
      });
    }

    try {
      await interaction.channel.permissionOverwrites.delete(targetMember || targetUser.id);

      return interaction.reply({
        content: `✅ **${targetMember?.displayName || targetUser.username}** (<@${targetUser.id}>) a été retiré du ticket par ${interaction.user}.`
      });
    } catch (e) {
      console.error('[ContextMenu: Retirer du ticket] Erreur permission overwrite:', e);
      return interaction.reply({
        content: `❌ Impossible de retirer **${targetMember?.displayName || targetUser.username}** : vérifiez la hiérarchie des rôles du bot.`,
        flags: MessageFlags.Ephemeral
      });
    }
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. COMMANDES SLASH (/add & /remove)
// ─────────────────────────────────────────────────────────────────────────────

const addCommand = {
  data: new SlashCommandBuilder()
    .setName('add')
    .setDescription('Ajoute un membre au ticket actuel.')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('L\'utilisateur à ajouter au ticket')
        .setRequired(true)
    )
    .setDMPermission(false),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('user');
    const targetMember = interaction.options.getMember('user');

    if (!targetUser || !targetMember) {
      return interaction.reply({ content: '❌ Utilisateur introuvable sur ce serveur.', flags: MessageFlags.Ephemeral });
    }

    const { isTicket, ticketData } = await isTicketChannel(interaction.channel, interaction.guildId);
    if (!isTicket) {
      return interaction.reply({ content: '❌ Cette commande doit être utilisée dans un salon de ticket.', flags: MessageFlags.Ephemeral });
    }

    const isMemberStaff = await isStaff(interaction.member, interaction.channelId);
    const isOwner = ticketData ? ticketData.owner_id === interaction.user.id : false;

    if (!isMemberStaff && !isOwner) {
      return interaction.reply({ content: '❌ Seul le staff ou le créateur du ticket peut ajouter des membres.', flags: MessageFlags.Ephemeral });
    }

    try {
      await interaction.channel.permissionOverwrites.edit(targetMember, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      });
      return interaction.reply({ content: `✅ **${targetMember.displayName}** (<@${targetUser.id}>) a été ajouté au ticket par ${interaction.user}.` });
    } catch (e) {
      console.error('[/add] Erreur permission overwrite:', e);
      return interaction.reply({ content: `❌ Impossible d'ajouter **${targetMember.displayName}** : vérifiez la hiérarchie des rôles du bot.`, flags: MessageFlags.Ephemeral });
    }
  }
};

const removeCommand = {
  data: new SlashCommandBuilder()
    .setName('remove')
    .setDescription('Retire un membre du ticket actuel.')
    .addUserOption(opt =>
      opt.setName('user')
        .setDescription('L\'utilisateur à retirer du ticket')
        .setRequired(true)
    )
    .setDMPermission(false),

  async execute(interaction) {
    const targetUser = interaction.options.getUser('user');
    const targetMember = interaction.options.getMember('user');

    if (!targetUser || !targetMember) {
      return interaction.reply({ content: '❌ Utilisateur introuvable sur ce serveur.', flags: MessageFlags.Ephemeral });
    }

    const { isTicket, ticketData } = await isTicketChannel(interaction.channel, interaction.guildId);
    if (!isTicket) {
      return interaction.reply({ content: '❌ Cette commande doit être utilisée dans un salon de ticket.', flags: MessageFlags.Ephemeral });
    }

    const isMemberStaff = await isStaff(interaction.member, interaction.channelId);
    if (!isMemberStaff) {
      return interaction.reply({ content: '❌ Seul le staff peut retirer des membres d\'un ticket.', flags: MessageFlags.Ephemeral });
    }

    if (ticketData && ticketData.owner_id === targetUser.id) {
      return interaction.reply({ content: '❌ Vous ne pouvez pas retirer le créateur du ticket.', flags: MessageFlags.Ephemeral });
    }

    if (targetUser.id === interaction.guild?.ownerId) {
      return interaction.reply({ content: '❌ Vous ne pouvez pas retirer le propriétaire du serveur.', flags: MessageFlags.Ephemeral });
    }

    try {
      await interaction.channel.permissionOverwrites.delete(targetMember);
      return interaction.reply({ content: `✅ **${targetMember.displayName}** (<@${targetUser.id}>) a été retiré du ticket par ${interaction.user}.` });
    } catch (e) {
      console.error('[/remove] Erreur permission overwrite:', e);
      return interaction.reply({ content: `❌ Impossible de retirer **${targetMember.displayName}** : vérifiez la hiérarchie des rôles du bot.`, flags: MessageFlags.Ephemeral });
    }
  }
};

module.exports = {
  addTicketContextMenu,
  removeTicketContextMenu,
  addCommand,
  removeCommand,
  handleDmAddTicketSelect,
  handleDmAddTicketCancel
};
