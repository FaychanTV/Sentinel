// ─────────────────────────────────────────────────────────────────────────────
//  TICKETS SERVICE — Cycle de vie des tickets V2 (Fermeture, Prise en charge,
//  Renommage anti-rate-limit, Salons Miroirs Staff, Gestion Membres & Transcriptions)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  PermissionsBitField,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  UserSelectMenuBuilder,
  MessageFlags,
  EmbedBuilder,
  AttachmentBuilder,
  ChannelType
} = require('discord.js');
const { getGuildTicketConfig } = require('../../../utils/ticketConfig');
const { getGuildTicketsConfig } = require('../../../data/tickets.db');
const { getNextClaimNumber } = require('../../../commands/tickets/counters');
const ticketStore = require('../../../data/tickets.db');
const { hasBotPermissions } = require('../../../utils/botPermissions');
const { sendGuildLog } = require('../../../utils/systemLogger');
const { removeChannelSnapshot } = require('../../antiraid/antiNukeV2.service');
const logger = require('../../../utils/logger');

const claimingInProgress = new Set();

// Anti-rate-limit Discord : 2 renommages par 10 minutes par salon
const channelRenameTracker = new Map(); // channelId -> Array<number>

function canRenameChannel(channelId) {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000; // 10 minutes
  const history = channelRenameTracker.get(channelId) || [];
  const validHistory = history.filter(t => now - t < windowMs);
  channelRenameTracker.set(channelId, validHistory);

  if (validHistory.length >= 2) {
    const oldest = validHistory[0];
    const waitSeconds = Math.ceil((windowMs - (now - oldest)) / 1000);
    return { allowed: false, waitSeconds };
  }
  return { allowed: true, waitSeconds: 0 };
}

function recordRename(channelId) {
  const now = Date.now();
  const history = channelRenameTracker.get(channelId) || [];
  history.push(now);
  channelRenameTracker.set(channelId, history);
}

function escapeHtml(text) {
  if (!text) return '';
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function getComponentText(components = []) {
  const textParts = [];
  const visit = (component) => {
    if (!component || typeof component !== 'object') return;

    const data = typeof component.toJSON === 'function' ? component.toJSON() : component;
    if (data.type === 10 && typeof data.content === 'string' && data.content.trim()) {
      textParts.push(data.content.trim());
    }

    if (Array.isArray(data.components)) data.components.forEach(visit);
    if (data.component) visit(data.component);
  };

  components.forEach(visit);
  return textParts.join('\n\n');
}

function renderMessageText(text) {
  return escapeHtml(text)
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>')
    .replace(/~~([^~]+)~~/g, '<del>$1</del>')
    .replace(/\n/g, '<br>');
}

function getEmbedText(embeds = []) {
  return embeds.map(embed => {
    const parts = [embed.title, embed.description]
      .filter(value => typeof value === 'string' && value.trim());
    for (const field of embed.fields || []) {
      if (field.name) parts.push(field.name);
      if (field.value) parts.push(field.value);
    }
    return parts.join('\n\n');
  }).filter(Boolean).join('\n\n');
}

/**
 * Génère une transcription HTML stylisée avec le thème sombre Discord
 */
async function generateHtmlTranscript(channel, ticketData) {
  let allMessages = [];
  let lastId = null;

  while (true) {
    const options = { limit: 100 };
    if (lastId) options.before = lastId;
    const batch = await channel.messages.fetch(options).catch(() => null);
    if (!batch || batch.size === 0) break;
    allMessages.push(...batch.values());
    lastId = batch.last().id;
    if (batch.size < 100) break;
  }

  allMessages.reverse();

  let messageRowsHtml = '';
  for (const msg of allMessages) {
    const authorTag = escapeHtml(msg.author.tag || msg.author.username || 'Utilisateur inconnu');
    const authorAvatar = msg.author.displayAvatarURL({ dynamic: true, size: 64 });
    const timeStr = new Date(msg.createdTimestamp).toLocaleString('fr-FR', {
      timeZone: 'Europe/Paris',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const contentText = [
      msg.content,
      getComponentText(msg.components || []),
      getEmbedText(msg.embeds || [])
    ].filter(value => typeof value === 'string' && value.trim()).join('\n\n');
    const content = renderMessageText(contentText);

    let attachmentsHtml = '';
    if (msg.attachments && msg.attachments.size > 0) {
      attachmentsHtml = '<div class="attachments">' +
        [...msg.attachments.values()].map(att => {
          const name = escapeHtml(att.name || 'Fichier joint');
          const url = escapeHtml(att.url);
          const preview = att.contentType?.startsWith('image/')
            ? `<a href="${url}" target="_blank" rel="noopener noreferrer"><img class="attachment-preview" src="${url}" alt="${name}"></a>`
            : '';
          return `${preview}<a href="${url}" target="_blank" rel="noopener noreferrer" class="attachment-link">📎 ${name}</a>`;
        }
        ).join('<br>') +
        '</div>';
    }

    const messageBody = content || (attachmentsHtml ? '' : '<em class="empty-message">(Message sans texte)</em>');
    messageRowsHtml += `
      <article class="message ${msg.author.bot ? 'from-bot' : ''}">
        <img class="avatar" src="${escapeHtml(authorAvatar)}" alt="${authorTag}">
        <div class="msg-content">
          <div class="msg-header">
            <span class="author ${msg.author.bot ? 'bot' : ''}">${authorTag}</span>
            <time class="timestamp" datetime="${new Date(msg.createdTimestamp).toISOString()}">${timeStr}</time>
          </div>
          <div class="text">${messageBody}</div>
          ${attachmentsHtml}
        </div>
      </article>
    `;
  }

  const ownerId = ticketData?.owner_id;
  const owner = ownerId
    ? channel.guild.members.cache.get(ownerId)?.user || channel.client.users.cache.get(ownerId)
    : null;
  const ownerLabel = owner ? `${owner.tag} (${ownerId})` : ownerId || 'Inconnu';

  const html = `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Transcription — #${escapeHtml(channel.name)}</title>
  <style>
    :root { color-scheme: light; font-family: "Segoe UI", Arial, sans-serif; background: #f3f4f6; color: #24262b; }
    * { box-sizing: border-box; }
    body { max-width: 1000px; margin: 0 auto; padding: 32px 20px; }
    .header { padding: 26px 30px; background: #fff; border: 1px solid #e1e4e8; border-top: 5px solid #5865f2; border-radius: 12px; box-shadow: 0 4px 16px #20242b0d; margin-bottom: 24px; }
    .header h1 { margin: 0 0 18px; font-size: 25px; color: #20232a; }
    .meta { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px 22px; }
    .meta p { margin: 0; color: #555b66; font-size: 14px; line-height: 1.5; overflow-wrap: anywhere; }
    .meta strong { color: #292d35; }
    .chat-container { display: flex; flex-direction: column; gap: 12px; }
    .message { display: flex; align-items: flex-start; gap: 14px; padding: 17px 20px; background: #fff; border: 1px solid #e3e6ea; border-radius: 10px; box-shadow: 0 2px 6px #20242b08; }
    .message.from-bot { background: #f8f8ff; border-left: 3px solid #7c83f6; }
    .avatar { flex: 0 0 42px; width: 42px; height: 42px; border-radius: 50%; background: #e8eaf0; }
    .msg-content { min-width: 0; flex: 1; }
    .msg-header { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px 12px; margin-bottom: 9px; }
    .author { font-weight: 700; font-size: 15px; color: #292d35; }
    .author.bot::after { content: "BOT"; background: #5865f2; color: #fff; font-size: 10px; font-weight: 700; padding: 3px 6px; border-radius: 4px; margin-left: 7px; vertical-align: 1px; }
    .timestamp { font-size: 12px; color: #737985; }
    .text { font-size: 15px; line-height: 1.65; color: #30343b; overflow-wrap: anywhere; }
    .text strong { color: #20232a; }
    .text code { padding: 2px 5px; background: #eef0f4; border-radius: 4px; font-family: Consolas, monospace; font-size: .92em; }
    .empty-message { color: #858b96; }
    .attachments { display: flex; flex-direction: column; align-items: flex-start; gap: 8px; margin-top: 12px; font-size: 14px; }
    .attachment-link { color: #3659c9; text-decoration: none; font-weight: 600; }
    .attachment-link:hover { text-decoration: underline; }
    .attachment-preview { display: block; max-width: min(100%, 520px); max-height: 360px; margin-bottom: 6px; border: 1px solid #e1e4e8; border-radius: 8px; object-fit: contain; }
    .empty-state { padding: 32px; text-align: center; color: #737985; background: #fff; border: 1px dashed #cbd0d8; border-radius: 10px; }
    .footer { padding: 22px 0 8px; text-align: center; font-size: 12px; color: #737985; }
    @media (max-width: 560px) { body { padding: 16px 10px; } .header { padding: 20px; } .message { padding: 14px; gap: 10px; } .avatar { flex-basis: 34px; width: 34px; height: 34px; } }
  </style>
</head>
<body>
  <div class="header">
    <h1>📋 Transcription de Ticket — #${escapeHtml(channel.name)}</h1>
    <div class="meta">
      <p><strong>Serveur :</strong> ${escapeHtml(channel.guild.name)}</p>
      <p><strong>Catégorie :</strong> ${escapeHtml(ticketData?.category || 'Général')}</p>
      <p><strong>Créateur :</strong> ${escapeHtml(ownerLabel)}</p>
      <p><strong>Messages :</strong> ${allMessages.length}</p>
      <p><strong>Généré le :</strong> ${new Date().toLocaleString('fr-FR', { timeZone: 'Europe/Paris' })}</p>
    </div>
  </div>
  <div class="chat-container">
    ${messageRowsHtml || '<p class="empty-state">Aucun message dans ce salon.</p>'}
  </div>
  <div class="footer">
    Sentinel v2.0 • Système de Gestion et Traçabilité Discord
  </div>
</body>
</html>`;

  return Buffer.from(html, 'utf-8');
}

/**
 * Envoie une demande de confirmation de fermeture dans le salon
 */
async function closeRequest(interaction) {
  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('ticket:close_confirm')
      .setLabel('Confirmer la fermeture')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔒'),
    new ButtonBuilder()
      .setCustomId('ticket:close_cancel')
      .setLabel('Annuler')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('✖️')
  );

  const container = {
    type: 17,
    components: [
      {
        type: 10,
        content: `⚠️ **Confirmation de Fermeture**\nÊtes-vous sûr de vouloir fermer et archiver ce ticket ? Une transcription complète sera automatiquement générée.`
      },
      row.toJSON()
    ]
  };

  if (!interaction.deferred && !interaction.replied) {
    return await interaction.reply({ components: [container], flags: 32768 });
  }
  return await interaction.followUp({ components: [container], flags: 32768 });
}

/**
 * Annule la demande de fermeture
 */
async function closeCancel(interaction) {
  return await interaction.update({
    components: [{
      type: 17,
      components: [{ type: 10, content: `✖️ Fermeture du ticket annulée par ${interaction.user}.` }]
    }],
    flags: 32768
  });
}

/**
 * Fermeture définitive du ticket :
 * - Génération transcription HTML
 * - Envoi à transcript_channel_id ou logs MODERATION
 * - Envoi en MP au créateur
 * - Retrait des snapshots Auto-Heal (antiNukeV2)
 * - Suppression salon ticket & miroir
 */
async function closeConfirm(interaction) {
  const channel = interaction.channel;
  if (!channel) return;

  if (!interaction.deferred && !interaction.replied) {
    try { await interaction.deferReply().catch(() => {}); } catch (_) {}
  }

  const botId = interaction.client.user.id;
  const guild = interaction.guild;
  const cfg = await getGuildTicketsConfig(botId, guild.id);

  let ticketData = null;
  try {
    ticketData = await ticketStore.getTicket(channel.id);
  } catch (e) {
    logger.error('[TicketLifecycle] Erreur lecture ticket DB :', e.message);
  }

  const durationMs = ticketData?.created_at ? (Date.now() - Number(ticketData.created_at)) : 0;
  const durationMinutes = Math.max(1, Math.round(durationMs / 60000));

  // 1. Génération de la transcription HTML
  const transcriptBuffer = await generateHtmlTranscript(channel, ticketData);
  const attachment = new AttachmentBuilder(transcriptBuffer, { name: `transcript-${channel.name}.html` });

  // 2. Embed récapitulatif
  const summaryEmbed = new EmbedBuilder()
    .setTitle(`📋 Ticket Fermé — #${channel.name}`)
    .setColor('#ED4245')
    .addFields(
      { name: '👤 Créateur', value: ticketData?.owner_id ? `<@${ticketData.owner_id}>` : 'Inconnu', inline: true },
      { name: '📂 Catégorie', value: `\`${ticketData?.category || 'Général'}\``, inline: true },
      { name: '⏱️ Durée', value: `${durationMinutes} minute(s)`, inline: true },
      { name: '📌 Pris en charge par', value: ticketData?.claimed_by ? `<@${ticketData.claimed_by}>` : 'Non réclamé', inline: true },
      { name: '🔒 Fermé par', value: `${interaction.user} (\`${interaction.user.tag}\`)`, inline: true }
    )
    .setFooter({ text: `${guild.name} • Transcription de ticket`, iconURL: guild.iconURL() })
    .setTimestamp();

  // 3. Envoi au salon de transcriptions configuré ou logs de modération
  let sentToLogs = false;
  if (cfg.transcript_channel_id) {
    const tChan = guild.channels.cache.get(cfg.transcript_channel_id);
    if (tChan && tChan.isTextBased()) {
      const sent = await tChan.send({ embeds: [summaryEmbed], files: [attachment] }).catch(() => null);
      sentToLogs = !!sent;
    }
  }

  if (!sentToLogs) {
    await sendGuildLog(interaction.client, guild, 'MODERATION', {
      embeds: [summaryEmbed],
      files: [attachment]
    }).catch(() => {});
  }

  // 4. Envoi en MP au créateur du ticket
  if (ticketData?.owner_id) {
    try {
      const owner = await interaction.client.users.fetch(ticketData.owner_id).catch(() => null);
      if (owner) {
        await owner.send({
          content: `Voici la transcription de votre ticket sur **${guild.name}** :`,
          embeds: [summaryEmbed],
          files: [attachment]
        }).catch(() => {});
      }
    } catch (_) {}
  }

  // 5. Nettoyage du salon miroir staff si existant
  if (ticketData?.mirror_channel_id) {
    try {
      if (typeof removeChannelSnapshot === 'function') {
        removeChannelSnapshot(ticketData.mirror_channel_id);
      }
      const mirrorChan = guild.channels.cache.get(ticketData.mirror_channel_id);
      if (mirrorChan) await mirrorChan.delete('Fermeture ticket parent').catch(() => {});
    } catch (_) {}
  }

  // 6. Retrait du salon ticket du snapshot RAM Auto-Heal
  if (typeof removeChannelSnapshot === 'function') {
    removeChannelSnapshot(channel.id);
  }

  // 7. Marquer le ticket comme fermé en base
  await ticketStore.updateTicket(channel.id, { isClosed: 1 }).catch(() => {});

  // 8. Notification de suppression imminente et suppression effective
  try {
    const notice = `🔒 **Ticket fermé par ${interaction.user}.** Suppression du salon dans 3 secondes...`;
    if (interaction.deferred || interaction.replied) {
      await interaction.editReply({ content: notice });
    } else {
      await interaction.reply({ content: notice });
    }
  } catch (_) {}

  setTimeout(async () => {
    try {
      await channel.delete('Ticket fermé définitivement');
    } catch (err) {
      logger.warn('[TicketLifecycle] Impossible de supprimer le salon ticket :', err.message);
    }
  }, 3000);
}

/**
 * Prend en charge un ticket par un membre du staff.
 */
async function claimTicket(interaction) {
  const channelId = interaction.channelId;

  if (claimingInProgress.has(channelId)) {
    return interaction.reply({
      content: '⏳ Une prise en charge est déjà en cours de traitement.',
      flags: MessageFlags.Ephemeral
    });
  }
  claimingInProgress.add(channelId);

  try {
    const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild?.id);
    let ticketData = null;
    try {
      ticketData = await ticketStore.getTicket(channelId);
    } catch (e) {
      logger.error('[TicketLifecycle] Erreur lecture tickets DB (claim) :', e.message);
    }

    if (!ticketData) {
      return interaction.reply({ content: '❌ Ticket introuvable dans la base de données.', flags: MessageFlags.Ephemeral });
    }

    const required = [
      PermissionsBitField.Flags.ManageChannels,
      PermissionsBitField.Flags.ManageRoles
    ];
    if (!hasBotPermissions(interaction.channel, required)) {
      return interaction.reply({
        content: '❌ **Permissions du bot insuffisantes** : Le bot a besoin des permissions `Gérer les salons` et `Gérer les rôles`.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (ticketData.claimed_by) {
      const claimer = await interaction.guild.members.fetch(ticketData.claimed_by).catch(() => null);
      const claimerName = claimer ? claimer.displayName : 'un membre du staff';
      return interaction.reply({ content: `⚠️ Ce ticket est déjà pris en charge par ${claimerName}.`, flags: MessageFlags.Ephemeral });
    }

    const categoryConfig = ticketCategories ? ticketCategories[ticketData.category] : null;
    let configuredClaimRoles = categoryConfig?.claimRole || ticketSettings?.claimRole || [];
    if (!Array.isArray(configuredClaimRoles)) configuredClaimRoles = [configuredClaimRoles];

    let viewRolesForClaim = categoryConfig?.viewRole || ticketSettings?.viewRole || [];
    if (!Array.isArray(viewRolesForClaim)) viewRolesForClaim = [viewRolesForClaim];

    let canClaimRoles = [...configuredClaimRoles, ...viewRolesForClaim].filter(r => r && typeof r === 'string' && r.trim() !== '');
    const member = interaction.member;
    const hasClaimRole = canClaimRoles.length > 0 && canClaimRoles.some(roleId => member.roles.cache.has(roleId));
    const isAdmin = member.permissions.has(PermissionsBitField.Flags.Administrator);

    if (!isAdmin && !hasClaimRole) {
      return interaction.reply({ content: "❌ Vous n'avez pas la permission de prendre ce ticket en charge.", flags: MessageFlags.Ephemeral });
    }

    const claimerId = interaction.user.id;
    if (!interaction.deferred && !interaction.replied) {
      try { await interaction.deferUpdate(); } catch (_) {}
    }

    await ticketStore.updateTicket(channelId, { claimedBy: claimerId, claimedAt: Date.now() });

    try {
      await interaction.channel?.permissionOverwrites?.edit(claimerId, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      });
    } catch (e) {
      logger.error('[TicketLifecycle] Erreur overwrites claim :', e.message);
    }

    const claimNumber = await getNextClaimNumber(claimerId);
    const activeTickets = await ticketStore.getActiveTicketsByClaimer(claimerId);
    const claimNotice = `📌 **${interaction.member.displayName}** a pris en charge ce ticket.\n> 🎯 **Prise en charge n°${claimNumber}** (${activeTickets.length} ticket(s) actif(s))`;
    await interaction.channel?.send(claimNotice).catch(() => {});

  } finally {
    claimingInProgress.delete(channelId);
  }
}

/**
 * Libère la prise en charge d'un ticket (Unclaim)
 */
async function unclaimTicket(interaction) {
  const channelId = interaction.channelId;
  const ticketData = await ticketStore.getTicket(channelId);

  if (!ticketData || !ticketData.claimed_by) {
    return interaction.reply({ content: '⚠️ Ce ticket n\'est pas actuellement pris en charge.', flags: MessageFlags.Ephemeral });
  }

  const isAdmin = interaction.member.permissions.has(PermissionsBitField.Flags.Administrator);
  if (ticketData.claimed_by !== interaction.user.id && !isAdmin) {
    return interaction.reply({ content: '❌ Seul le preneur en charge actuel ou un Administrateur peut libérer ce ticket.', flags: MessageFlags.Ephemeral });
  }

  await ticketStore.updateTicket(channelId, { claimedBy: null, claimedAt: null });

  try {
    await interaction.channel?.permissionOverwrites?.delete(ticketData.claimed_by);
  } catch (_) {}

  return interaction.reply({ content: `🔓 Le ticket a été libéré de sa prise en charge par ${interaction.user}.` });
}

/**
 * Affiche la modale pour renommer le ticket avec vérification anti-rate-limit
 */
async function showRenameModal(interaction) {
  const check = canRenameChannel(interaction.channelId);
  if (!check.allowed) {
    return interaction.reply({
      content: `⏳ **Anti-Rate-Limit Discord** : Ce salon a déjà été renommé 2 fois récemment. Veuillez patienter encore **${check.waitSeconds}s** avant de pouvoir le renommer à nouveau.`,
      flags: MessageFlags.Ephemeral
    });
  }

  const modal = new ModalBuilder()
    .setCustomId('ticket:modal:rename')
    .setTitle('Renommer le ticket');

  const nameInput = new TextInputBuilder()
    .setCustomId('new_name')
    .setLabel('Nouveau nom du salon')
    .setStyle(TextInputStyle.Short)
    .setRequired(true)
    .setValue(interaction.channel?.name || '')
    .setMaxLength(99);

  modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
  await interaction.showModal(modal);
}

/**
 * Traite la soumission de la modale de renommage avec anti-rate-limit
 */
async function handleRenameModal(interaction) {
  const check = canRenameChannel(interaction.channelId);
  if (!check.allowed) {
    return interaction.reply({
      content: `⏳ **Anti-Rate-Limit Discord** : Veuillez patienter encore **${check.waitSeconds}s** avant de renommer ce salon.`,
      flags: MessageFlags.Ephemeral
    });
  }

  const newName = interaction.fields.getTextInputValue('new_name')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '-')
    .replace(/[^a-zA-Z0-9\-_]/g, '')
    .toLowerCase()
    .substring(0, 99);

  if (!newName || newName.length < 2) {
    return interaction.reply({ content: '❌ Nom de salon invalide.', flags: MessageFlags.Ephemeral });
  }

  try {
    await interaction.channel.setName(newName);
    recordRename(interaction.channelId);
    await interaction.reply({ content: `✏️ Le ticket a été renommé en **#${newName}**.`, flags: MessageFlags.Ephemeral });
  } catch (error) {
    logger.error('[TicketLifecycle] Erreur renommage salon :', error.message);
    await interaction.reply({ content: `❌ Impossible de renommer le salon : ${error.message}`, flags: MessageFlags.Ephemeral });
  }
}

/**
 * Affiche le sélecteur d'utilisateur pour ajouter un membre au ticket
 */
async function showAddUserMenu(interaction) {
  const row = new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId('ticket:select_add_user')
      .setPlaceholder('Sélectionner le membre à ajouter au ticket...')
  );

  return await interaction.reply({
    components: [{
      type: 17,
      components: [
        { type: 10, content: '➕ **Ajouter un membre au ticket :**' },
        row.toJSON()
      ]
    }],
    flags: 32768 | MessageFlags.Ephemeral
  });
}

/**
 * Traite l'ajout du membre sélectionné
 */
async function handleAddUserSelect(interaction) {
  const targetId = interaction.values[0];
  try {
    await interaction.channel.permissionOverwrites.edit(targetId, {
      ViewChannel: true,
      SendMessages: true,
      ReadMessageHistory: true
    });
    await interaction.channel.send({ content: `✅ <@${targetId}> a été ajouté au ticket par ${interaction.user}.` }).catch(() => {});
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `✅ <@${targetId}> a été ajouté au ticket par ${interaction.user}.` }]
      }],
      flags: 32768
    });
  } catch (err) {
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `❌ Impossible d'ajouter le membre : ${err.message}` }]
      }],
      flags: 32768
    });
  }
}

/**
 * Affiche le sélecteur pour retirer un membre du ticket
 */
async function showRemoveUserMenu(interaction) {
  const row = new ActionRowBuilder().addComponents(
    new UserSelectMenuBuilder()
      .setCustomId('ticket:select_remove_user')
      .setPlaceholder('Sélectionner le membre à retirer du ticket...')
  );

  return await interaction.reply({
    components: [{
      type: 17,
      components: [
        { type: 10, content: '➖ **Retirer un membre du ticket :**' },
        row.toJSON()
      ]
    }],
    flags: 32768 | MessageFlags.Ephemeral
  });
}

/**
 * Traite le retrait du membre
 */
async function handleRemoveUserSelect(interaction) {
  const targetId = interaction.values[0];

  const ticketData = await ticketStore.getTicket(interaction.channelId).catch(() => null);
  if (ticketData && ticketData.owner_id === targetId) {
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `❌ Vous ne pouvez pas retirer le créateur du ticket.` }]
      }],
      flags: 32768
    });
  }

  if (targetId === interaction.client?.user?.id) {
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `❌ Vous ne pouvez pas retirer le bot du ticket.` }]
      }],
      flags: 32768
    });
  }

  try {
    await interaction.channel.permissionOverwrites.delete(targetId);
    await interaction.channel.send({ content: `✅ <@${targetId}> a été retiré du ticket par ${interaction.user}.` }).catch(() => {});
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `✅ <@${targetId}> a été retiré du ticket par ${interaction.user}.` }]
      }],
      flags: 32768
    });
  } catch (err) {
    return await interaction.update({
      components: [{
        type: 17,
        components: [{ type: 10, content: `❌ Impossible de retirer le membre : ${err.message}` }]
      }],
      flags: 32768
    });
  }
}

/**
 * Bascule la création ou suppression d'un salon miroir staff
 */
async function toggleMirror(interaction) {
  const channel = interaction.channel;
  const guild = interaction.guild;
  const ticketData = await ticketStore.getTicket(channel.id);

  if (!ticketData) {
    return interaction.reply({ content: '❌ Ticket introuvable dans la base.', flags: MessageFlags.Ephemeral });
  }

  // Si le miroir existe déjà -> suppression
  if (ticketData.mirror_channel_id) {
    const existingMirror = guild.channels.cache.get(ticketData.mirror_channel_id);
    if (existingMirror) {
      if (typeof removeChannelSnapshot === 'function') {
        removeChannelSnapshot(existingMirror.id);
      }
      await existingMirror.delete('Suppression miroir demandée').catch(() => {});
    }
    await ticketStore.updateTicket(channel.id, { mirrorChannelId: null });
    return interaction.reply({ content: '🪞 Salon miroir supprimé avec succès.', flags: MessageFlags.Ephemeral });
  }

  // Sinon création du salon miroir
  try {
    const mirror = await guild.channels.create({
      name: `miroir-${channel.name}`,
      type: ChannelType.GuildText,
      parent: channel.parentId,
      topic: `Salon miroir staff pour #${channel.name} (Créateur: <@${ticketData.owner_id}>)`
    });

    await ticketStore.updateTicket(channel.id, { mirrorChannelId: mirror.id });
    return interaction.reply({ content: `🪞 Salon miroir créé : ${mirror}`, flags: MessageFlags.Ephemeral });
  } catch (err) {
    return interaction.reply({ content: `❌ Erreur création salon miroir : ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

/**
 * Réouverture d'un ticket archivé
 */
async function reopenTicket(interaction) {
  const channel = interaction.channel;
  const ticketData = await ticketStore.getTicket(channel.id);

  if (!ticketData) {
    return interaction.reply({ content: '❌ Ticket introuvable.', flags: MessageFlags.Ephemeral });
  }

  try {
    if (ticketData.owner_id) {
      await channel.permissionOverwrites.edit(ticketData.owner_id, {
        ViewChannel: true,
        SendMessages: true,
        ReadMessageHistory: true
      });
    }
    await ticketStore.updateTicket(channel.id, { isClosed: 0 });
    return interaction.reply({ content: `🔓 Ticket réouvert avec succès par ${interaction.user}.` });
  } catch (err) {
    return interaction.reply({ content: `❌ Erreur lors de la réouverture : ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

module.exports = {
  closeRequest,
  closeConfirm,
  closeCancel,
  closeTicket: closeRequest, // Rétrocompatibilité
  claimTicket,
  unclaimTicket,
  showRenameModal,
  handleRenameModal,
  showAddUserMenu,
  handleAddUserSelect,
  showRemoveUserMenu,
  handleRemoveUserSelect,
  toggleMirror,
  reopenTicket,
  generateHtmlTranscript
};
