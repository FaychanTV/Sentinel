const {
  EmbedBuilder, 
  ActionRowBuilder, 
  ButtonBuilder, 
  ButtonStyle, 
  ChannelType, 
  PermissionFlagsBits,
  StringSelectMenuBuilder,
  UserSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');
const shared = require('../../shared');
const logger = require('../logger');
const { getPanelEmbed, getWhitelistControlPayload, getPanelComponents } = require('./panelEmbed');
const { 
  getUserPlanLevel, 
  saveUserPreset, 
  getUserPreset, 
  listUserPresets, 
  setUserDefaultPreset, 
  removeUserDefaultPreset 
} = require('./presetDb');
const { updateActiveChannelPanel } = require('./activeChannels');

/**
 * Envoie le panneau de contrôle dans le salon textuel du vocal
 */
async function sendControlPanel(channel, ownerMember) {
  try {
    const config = shared.tempVoiceChannels.get(channel.id);
    if (!config) return;

    const embed = getPanelEmbed(channel, config);
    const components = getPanelComponents(config);

    const panelMsg = await channel.send({
      embeds: [embed],
      components: components
    });

    config.panelMessageId = panelMsg.id;
    await updateActiveChannelPanel(channel.id, panelMsg.id);
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur envoi panneau de contrôle :', err.message);
  }
}

/**
 * Rafraîchit le panneau de contrôle existant
 */
async function refreshPanel(channel) {
  try {
    const config = shared.tempVoiceChannels.get(channel.id);
    if (!config || !config.panelMessageId) return;

    const freshChannel = channel.guild?.channels?.cache?.get(channel.id) || 
      (channel.guild ? await channel.guild.channels.fetch(channel.id).catch(() => channel) : channel);

    const embed = getPanelEmbed(freshChannel, config);
    const components = getPanelComponents(config);

    const msg = await freshChannel.messages.fetch(config.panelMessageId).catch(() => null);
    if (msg) {
      await msg.edit({ embeds: [embed], components });
    }
  } catch (err) {
    logger.error('[TempVoiceManager] Erreur rafraîchissement panneau :', err.message);
  }
}

/**
 * Vérifie si le membre est le propriétaire ou un modérateur
 */
function isAuthorized(member, config) {
  if (member.id === config.ownerId) return true;
  return member.permissions.has(PermissionFlagsBits.ManageChannels);
}

/**
 * Gestionnaire principal des clics sur les boutons du panneau
 */
async function handleVoiceButton(interaction, client) {
  const customId = interaction.customId;
  const channel = interaction.channel;

  if (!channel || channel.type !== ChannelType.GuildVoice || !shared.tempVoiceChannels.has(channel.id)) {
    return await interaction.reply({ content: '❌ Ce salon n\'est plus enregistré comme un salon temporaire actif.', flags: MessageFlags.Ephemeral });
  }

  const config = shared.tempVoiceChannels.get(channel.id);
  const plan = config.plan || 'free';

  // 0. Gestion du preset par défaut
  if (customId.startsWith('tempvoice_set_default_')) {
    const slot = parseInt(customId.split('_')[3], 10);
    await setUserDefaultPreset(interaction.guildId, interaction.user.id, slot);
    return await interaction.update({ content: `⭐ Le preset du **Slot ${slot}** a été défini comme votre preset par défaut !`, components: [] });
  }

  if (customId === 'tempvoice_remove_default') {
    await removeUserDefaultPreset(interaction.guildId, interaction.user.id);
    return await interaction.update({ content: '⚪ Vos préférences de création ont été réinitialisées.', components: [] });
  }

  // ─── GESTION SALLE D'ATTENTE (ACCEPTATION / REFUS) ─────────────────────────
  if (customId.startsWith('tempvoice_wa_accept:') || customId.startsWith('tempvoice_wa_refuse:')) {
    const isAccept = customId.startsWith('tempvoice_wa_accept:');
    const parts = customId.split(':');
    const targetChannelId = parts[1];
    const targetUserId = parts[2];

    const voiceChannel = interaction.guild.channels.cache.get(targetChannelId) || channel;
    const voiceConfig = shared.tempVoiceChannels.get(voiceChannel.id) || config;

    if (interaction.user.id !== voiceConfig.ownerId && !interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
      return await interaction.reply({
        content: '❌ Seul le propriétaire de ce salon vocal peut accepter ou refuser les demandes.',
        flags: MessageFlags.Ephemeral
      });
    }

    const targetMember = await interaction.guild.members.fetch(targetUserId).catch(() => null);

    if (isAccept) {
      if (!voiceConfig.whitelist) voiceConfig.whitelist = new Set([voiceConfig.ownerId]);
      if (!voiceConfig.temporaryGuests) voiceConfig.temporaryGuests = new Set();

      // Si le membre n'était pas déjà dans la whitelist manuelle ("whitelist voulue"),
      // on l'enregistre comme invité temporaire pour que le bot le retire automatiquement dès qu'il quitte le vocal
      if (!voiceConfig.whitelist.has(targetUserId)) {
        voiceConfig.temporaryGuests.add(targetUserId);
      }
      voiceConfig.whitelist.add(targetUserId);

      // Donner les permissions de connexion explicites sur ce salon
      try {
        await voiceChannel.permissionOverwrites.edit(targetUserId, {
          Connect: true,
          Speak: true,
          ViewChannel: true
        });
      } catch (err) {}

      // Déplacer l'utilisateur depuis la salle d'attente vers ce salon
      let moved = false;
      if (targetMember && targetMember.voice?.channelId) {
        try {
          await targetMember.voice.setChannel(voiceChannel, `Accepté par le propriétaire ${interaction.user.tag}`);
          moved = true;
        } catch (err) {
          logger.warn(`[TempVoice] Impossible de déplacer le membre accepté :`, err.message);
        }
      }

      voiceConfig.logs.push(`Accès accordé à ${targetMember?.user?.tag || targetUserId}`);

      const contentSuccess = moved 
        ? `✅ **<@${targetUserId}>** a été accepté et déplacé dans votre salon vocal !`
        : `✅ **<@${targetUserId}>** a été accepté dans la liste blanche (non connecté en vocal actuellement).`;

      await interaction.update({
        content: contentSuccess,
        components: []
      });

      // Supprimer le message après 10 secondes pour garder le salon textuel propre
      setTimeout(() => {
        interaction.message.delete().catch(() => {});
      }, 10000);

      await refreshPanel(voiceChannel);
      return;

    } else {
      voiceConfig.logs.push(`Accès refusé à ${targetMember?.user?.tag || targetUserId}`);

      await interaction.update({
        content: `❌ Demande d'accès de **<@${targetUserId}>** refusée par <@${interaction.user.id}>.`,
        components: []
      });

      setTimeout(() => {
        interaction.message.delete().catch(() => {});
      }, 10000);

      return;
    }
  }

  // Vérification autorisation globale
  if (!isAuthorized(interaction.member, config)) {
    return await interaction.reply({ content: '❌ Seul le propriétaire du salon peut utiliser ces commandes.', flags: MessageFlags.Ephemeral });
  }

  switch (customId) {
    case 'tempvoice_rename': {
      const modal = new ModalBuilder()
        .setCustomId('modal_tempvoice_rename')
        .setTitle('Renommer le salon');
      const input = new TextInputBuilder()
        .setCustomId('name_input')
        .setLabel('Nouveau nom du salon')
        .setStyle(TextInputStyle.Short)
        .setValue(channel.name)
        .setRequired(true)
        .setMaxLength(100);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      break;
    }

    case 'tempvoice_lock': {
      config.locked = !config.locked;
      const { getOrCreateWaitingRoom } = require('./waitingRoom');
      if (config.locked) {
        if (channel.parent) {
          await getOrCreateWaitingRoom(channel.parent);
        }
        try {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
            Connect: true,
            ViewChannel: !config.hidden
          });
        } catch (e) {}
        config.logs.push('Salon verrouillé (Salle d\'attente activée)');
        await interaction.reply({
          content: '🔒 Le salon est désormais verrouillé avec **Salle d\'attente**. Les membres qui s\'y connectent seront redirigés vers la salle d\'attente et vous recevrez une demande pour les accepter ou refuser.',
          flags: MessageFlags.Ephemeral
        });
      } else {
        try {
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
            Connect: true,
            ViewChannel: !config.hidden
          });
        } catch (e) {}
        config.logs.push('Salon déverrouillé');
        await interaction.reply({
          content: '🔓 Le salon est désormais ouvert à tous.',
          flags: MessageFlags.Ephemeral
        });
      }
      await refreshPanel(channel);
      break;
    }

    case 'tempvoice_visibility': {
      config.hidden = !config.hidden;
      try {
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
          ViewChannel: !config.hidden
        });
      } catch (e) {}
      config.logs.push(config.hidden ? 'Salon masqué' : 'Salon affiché');
      await interaction.reply({ content: config.hidden ? '👁️ Le salon est désormais masqué.' : '👁️ Le salon est désormais visible.', flags: MessageFlags.Ephemeral });
      await refreshPanel(channel);
      break;
    }

    case 'tempvoice_limit': {
      const modal = new ModalBuilder()
        .setCustomId('modal_tempvoice_limit')
        .setTitle('Limite de membres');
      const input = new TextInputBuilder()
        .setCustomId('limit_input')
        .setLabel('Limite (0 pour illimité, max 99)')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(2);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      break;
    }

    case 'tempvoice_kick': {
      const select = new UserSelectMenuBuilder()
        .setCustomId('tempvoice_select_kick')
        .setPlaceholder('Sélectionnez un membre à renvoyer / expulser...');
      await interaction.reply({ content: '🚷 Sélectionnez le membre à renvoyer :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_server_mute': {
      const voiceMembers = Array.from(channel.members.values()).filter(m => !m.user.bot);
      if (voiceMembers.length === 0) {
        return await interaction.reply({ content: '❌ Aucun membre n\'est actuellement connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
      }

      const selectOptions = voiceMembers.slice(0, 25).map(m => {
        const isMuted = m.voice.serverMute;
        return {
          label: (m.displayName || m.user.username).substring(0, 100),
          value: m.id,
          description: isMuted ? 'Actuellement : Muet (Micro OFF)' : 'Actuellement : Micro ON',
          emoji: isMuted ? '🔇' : '🎙️'
        };
      });

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_server_mute')
        .setPlaceholder('Sélectionnez un membre de votre vocal...')
        .addOptions(selectOptions);

      await interaction.reply({ content: '🔇 **Mute Micro Serveur**\nSélectionnez le membre connecté à votre vocal :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_server_deaf': {
      const voiceMembers = Array.from(channel.members.values()).filter(m => !m.user.bot);
      if (voiceMembers.length === 0) {
        return await interaction.reply({ content: '❌ Aucun membre n\'est actuellement connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
      }

      const selectOptions = voiceMembers.slice(0, 25).map(m => {
        const isDeaf = m.voice.serverDeaf;
        return {
          label: (m.displayName || m.user.username).substring(0, 100),
          value: m.id,
          description: isDeaf ? 'Actuellement : Assourdi (Casque OFF)' : 'Actuellement : Casque ON',
          emoji: isDeaf ? '🎧' : '🔊'
        };
      });

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_server_deaf')
        .setPlaceholder('Sélectionnez un membre de votre vocal...')
        .addOptions(selectOptions);

      await interaction.reply({ content: '🎧 **Mute Casque / Assourdir Serveur**\nSélectionnez le membre connecté à votre vocal :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_ban': {
      const select = new UserSelectMenuBuilder()
        .setCustomId('tempvoice_select_ban')
        .setPlaceholder('Sélectionnez un membre à bannir...');
      await interaction.reply({ content: '🚫 Sélectionnez le membre à bannir :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    // Embed temporaire de gestion de la Whitelist / Blacklist
    case 'tempvoice_whitelist':
    case 'tempvoice_unwhitelist': {
      const wlPayload = getWhitelistControlPayload(channel, config);
      await interaction.reply(wlPayload);
      break;
    }

    // Sous-boutons du panneau éphémère Whitelist
    case 'tempvoice_wl_add': {
      const select = new UserSelectMenuBuilder()
        .setCustomId('tempvoice_select_whitelist')
        .setPlaceholder('Sélectionnez un membre à whitelister...');
      await interaction.reply({ content: '➕ **Ajouter à la Whitelist**\nSélectionnez le membre à autoriser :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_wl_remove': {
      const wlMembers = Array.from(config.whitelist || []).filter(id => id !== config.ownerId);

      if (wlMembers.length === 0) {
        return await interaction.reply({ content: '❌ Aucun membre n\'est actuellement dans la Whitelist de ce salon.', flags: MessageFlags.Ephemeral });
      }

      const options = [];
      for (const id of wlMembers.slice(0, 25)) {
        const m = await interaction.guild.members.fetch(id).catch(() => null);
        options.push({
          label: m ? m.displayName : `Membre ID: ${id}`,
          value: id,
          description: m ? `@${m.user.tag}` : `ID: ${id}`
        });
      }

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_unwhitelist')
        .setPlaceholder('Sélectionnez un membre à retirer de la Whitelist...')
        .addOptions(options);

      await interaction.reply({ 
        content: '➖ **Retirer de la Whitelist**\nSélectionnez le membre à retirer :', 
        components: [new ActionRowBuilder().addComponents(select)], 
        flags: MessageFlags.Ephemeral 
      });
      break;
    }

    case 'tempvoice_wl_ban': {
      const select = new UserSelectMenuBuilder()
        .setCustomId('tempvoice_select_ban')
        .setPlaceholder('Sélectionnez un membre à bannir du vocal...');
      await interaction.reply({ content: '🚫 **Bannir du Salon Vocal**\nSélectionnez le membre à interdire d\'accès :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_wl_unban': {
      const blMembers = Array.from(config.blacklist || []);

      if (blMembers.length === 0) {
        return await interaction.reply({ content: '❌ Aucun membre n\'est actuellement banni de ce salon vocal.', flags: MessageFlags.Ephemeral });
      }

      const options = [];
      for (const id of blMembers.slice(0, 25)) {
        const m = await interaction.guild.members.fetch(id).catch(() => null);
        options.push({
          label: m ? m.displayName : `Membre ID: ${id}`,
          value: id,
          description: m ? `@${m.user.tag}` : `ID: ${id}`
        });
      }

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_unban')
        .setPlaceholder('Sélectionnez un membre à débannir du vocal...')
        .addOptions(options);

      await interaction.reply({ 
        content: '🔓 **Débannir du Salon Vocal**\nSélectionnez le membre à autoriser de nouveau :', 
        components: [new ActionRowBuilder().addComponents(select)], 
        flags: MessageFlags.Ephemeral 
      });
      break;
    }

    case 'tempvoice_transfer': {
      const select = new UserSelectMenuBuilder()
        .setCustomId('tempvoice_select_transfer')
        .setPlaceholder('Sélectionnez le nouveau propriétaire...');
      await interaction.reply({ content: '👑 Sélectionnez le nouveau propriétaire :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_bitrate': {
      const options = [
        { label: '64 kbps (Standard)', value: '64000' },
        { label: '96 kbps (Qualité Haute)', value: '96000' },
        { label: '128 kbps (Très Haute Qualité)', value: '128000' },
        { label: '256 kbps (Haute Définition)', value: '256000' },
        { label: '384 kbps (Qualité Studio)', value: '384000' }
      ];

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_bitrate')
        .setPlaceholder('Choisissez le débit audio (Bitrate)...')
        .addOptions(options);

      await interaction.reply({ content: '🔊 Ajustez la qualité audio :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_region': {
      const options = [
        { label: 'Automatique', value: 'auto' },
        { label: 'Europe (Rotterdam)', value: 'rotterdam' },
        { label: 'US East', value: 'us-east' },
        { label: 'US West', value: 'us-west' },
        { label: 'Singapour', value: 'singapore' }
      ];

      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_region')
        .setPlaceholder('Choisissez la région du salon...')
        .addOptions(options);

      await interaction.reply({ content: '🌐 Modifiez la région RTC :', components: [new ActionRowBuilder().addComponents(select)], flags: MessageFlags.Ephemeral });
      break;
    }

    case 'tempvoice_status': {
      const modal = new ModalBuilder()
        .setCustomId('modal_tempvoice_status')
        .setTitle('Statut Vocal');
      const input = new TextInputBuilder()
        .setCustomId('status_input')
        .setLabel('Entrez le statut textuel du salon')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(50);
      modal.addComponents(new ActionRowBuilder().addComponents(input));
      await interaction.showModal(modal);
      break;
    }

    case 'tempvoice_default': {
      try {
        const presets = await listUserPresets(interaction.guildId, interaction.user.id);
        if (presets.length === 0) {
          return await interaction.reply({ content: '❌ Vous n\'avez pas encore de presets sauvegardés sur ce serveur. Sauvegardez-en un d\'abord.', flags: MessageFlags.Ephemeral });
        }
        
        const select = new StringSelectMenuBuilder()
          .setCustomId('tempvoice_select_default_preset')
          .setPlaceholder('Choisissez le preset par défaut...');
          
        const options = [
          {
            label: '⚪ Rendre neutre (Aucun par défaut)',
            value: 'default_neutral',
            description: 'Les salons démarreront avec les paramètres standards.'
          }
        ];

        presets.forEach(p => {
          options.push({
            label: p.preset_name ? `Slot ${p.preset_id} : ${p.preset_name}` : `Slot ${p.preset_id}`,
            value: `default_slot_${p.preset_id}`,
            description: p.is_default === 1 ? '⭐ Actuellement sélectionné' : undefined
          });
        });

        select.addOptions(options);

        await interaction.reply({
          content: '⭐ **Configuration du preset par défaut**\nChoisissez le preset qui sera automatiquement appliqué lors de votre connexion :',
          components: [new ActionRowBuilder().addComponents(select)],
          flags: MessageFlags.Ephemeral
        });
      } catch (err) {
        logger.error('[TempVoiceManager] Erreur list presets default :', err.message);
        await interaction.reply({ content: '❌ Impossible d\'accéder à vos presets.', flags: MessageFlags.Ephemeral });
      }
      break;
    }

    case 'tempvoice_save': {
      const maxPresets = 10;
      const select = new StringSelectMenuBuilder()
        .setCustomId('tempvoice_select_save_slot')
        .setPlaceholder('Choisissez un emplacement (Slot)...');
      
      const options = [];
      for (let i = 1; i <= maxPresets; i++) {
        options.push({ label: `Emplacement ${i}`, value: `${i}` });
      }
      select.addOptions(options);

      await interaction.reply({ 
        content: `💾 Choisissez l'emplacement où sauvegarder votre preset (Limite : **${maxPresets}** presets) :`, 
        components: [new ActionRowBuilder().addComponents(select)], 
        flags: MessageFlags.Ephemeral 
      });
      break;
    }

    case 'tempvoice_load': {
      try {
        const presets = await listUserPresets(interaction.guildId, interaction.user.id);
        if (presets.length === 0) {
          return await interaction.reply({ content: '❌ Vous n\'avez pas de configuration sauvegardée.', flags: MessageFlags.Ephemeral });
        }

        const select = new StringSelectMenuBuilder()
          .setCustomId('tempvoice_select_load_slot')
          .setPlaceholder('Choisissez le preset à charger...');
        
        const options = presets.map(p => ({
          label: p.preset_name ? `Slot ${p.preset_id} : ${p.preset_name}` : `Slot ${p.preset_id}`,
          value: `${p.preset_id}`
        }));
        select.addOptions(options);

        await interaction.reply({ 
          content: '📂 Sélectionnez le preset à charger :', 
          components: [new ActionRowBuilder().addComponents(select)], 
          flags: MessageFlags.Ephemeral 
        });
      } catch (err) {
        logger.error('[TempVoiceManager] Erreur load presets list :', err.message);
        await interaction.reply({ content: '❌ Impossible de charger la liste des presets.', flags: MessageFlags.Ephemeral });
      }
      break;
    }

    case 'tempvoice_conference': {
      config.conferenceMode = !config.conferenceMode;
      config.logs.push(config.conferenceMode ? 'Mode Conférence activé' : 'Mode Conférence désactivé');

      if (config.conferenceMode) {
        const shared = require('../../shared');
        const { addMutedUser } = require('../../data/tempVoiceMute.db');
        const botId = interaction.client.user.id;
        for (const [memberId, m] of channel.members) {
          if (memberId !== config.ownerId) {
            await m.voice.setMute(true, 'Mode Conférence activé').catch(() => {});
            if (shared.botMutedUsers) {
              shared.botMutedUsers.add(memberId);
            }
            addMutedUser(botId, interaction.guild.id, memberId, channel.id).catch(() => {});
          }
        }
      } else {
        const shared = require('../../shared');
        const { removeMutedUsersForChannel } = require('../../data/tempVoiceMute.db');
        for (const [memberId, m] of channel.members) {
          await m.voice.setMute(false).catch(() => {});
          if (shared.botMutedUsers) {
            shared.botMutedUsers.delete(memberId);
          }
        }
        removeMutedUsersForChannel(channel.id).catch(() => {});
      }

      await interaction.reply({ content: config.conferenceMode ? '📢 Mode Conférence activé (les membres arrivants seront muets).' : '📢 Mode Conférence désactivé.', flags: MessageFlags.Ephemeral });
      await refreshPanel(channel);
      break;
    }

    case 'tempvoice_camera': {
      config.allowVideo = config.allowVideo === false ? true : false;
      const allowVideo = config.allowVideo;

      try {
        await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
          Stream: allowVideo
        });
      } catch (err) {
        logger.error('[TempVoiceManager] Erreur mise à jour permission Caméra/Stream :', err.message);
      }

      config.logs.push(allowVideo ? "Caméra & Stream autorisés" : "Caméra & Stream désactivés");

      await interaction.reply({ 
        content: allowVideo ? '📹 **Caméra et Partage d\'écran autorisés** dans ce salon.' : '🚫 **Caméra et Partage d\'écran désactivés** dans ce salon.', 
        flags: MessageFlags.Ephemeral 
      });
      await refreshPanel(channel);
      break;
    }

    case 'tempvoice_logs': {
      const logsList = config.logs.slice(-15).join('\n') || 'Aucune activité enregistrée.';
      const embed = new EmbedBuilder()
        .setTitle('📜 Logs du Salon Temporaire')
        .setDescription(`\`\`\`\n${logsList}\n\`\`\``)
        .setColor('#5865F2');
      await interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      break;
    }
  }
}

/**
 * Gestionnaire pour la soumission des formulaires Modals
 */
async function handleVoiceModal(interaction, client) {
  const customId = interaction.customId;
  const channel = interaction.channel;

  if (!channel || channel.type !== ChannelType.GuildVoice || !shared.tempVoiceChannels.has(channel.id)) {
    return await interaction.reply({ content: '❌ Ce salon n\'est plus enregistré.', flags: MessageFlags.Ephemeral });
  }

  const config = shared.tempVoiceChannels.get(channel.id);
  const plan = config.plan || 'free';

  if (!isAuthorized(interaction.member, config)) {
    return await interaction.reply({ content: '❌ Seul le propriétaire du salon peut utiliser ces commandes.', flags: MessageFlags.Ephemeral });
  }

  if (customId.startsWith('modal_tempvoice_save_name_')) {
    const slot = parseInt(customId.split('_')[4], 10);
    const presetName = interaction.fields.getTextInputValue('preset_name_input');
    
    try {
      await saveUserPreset(interaction.guildId, interaction.user.id, slot, presetName, {
        channel_name: channel.name,
        user_limit: config.limit,
        locked: config.locked,
        hidden: config.hidden,
        bitrate: config.bitrate,
        rtc_region: config.rtcRegion,
        whitelist: config.whitelist
      });
      config.logs.push(`Preset "${presetName}" sauvegardé au slot ${slot}`);
      return await interaction.reply({ content: `💾 Votre preset **${presetName}** a été sauvegardé avec succès dans le **Slot ${slot}** !`, flags: MessageFlags.Ephemeral });
    } catch (err) {
      logger.error('[TempVoiceManager] Erreur saveUserPreset :', err.message);
      return await interaction.reply({ content: '❌ Impossible de sauvegarder votre preset.', flags: MessageFlags.Ephemeral });
    }
  }

  switch (customId) {
    case 'modal_tempvoice_rename': {
      const newName = interaction.fields.getTextInputValue('name_input');

      try {
        await channel.setName(newName);
        config.logs.push(`Salon renommé en "${newName}"`);
        await interaction.reply({ content: `✏️ Le salon a été renommé en \`${newName}\`.`, flags: MessageFlags.Ephemeral });
        await refreshPanel(channel);
      } catch (err) {
        await interaction.reply({ content: '❌ Une erreur est survenue lors du renommage.', flags: MessageFlags.Ephemeral });
      }
      break;
    }

    case 'modal_tempvoice_limit': {
      const limitInput = interaction.fields.getTextInputValue('limit_input');
      const limit = parseInt(limitInput, 10);

      if (isNaN(limit) || limit < 0 || limit > 99) {
        return await interaction.reply({ content: '❌ Veuillez saisir un nombre valide entre 0 et 99.', flags: MessageFlags.Ephemeral });
      }

      try {
        await channel.setUserLimit(limit);
        config.limit = limit;
        config.logs.push(`Limite configurée à ${limit} membres`);
        await interaction.reply({ content: `👥 Limite configurée à \`${limit === 0 ? 'illimitée' : limit}\` membres.`, flags: MessageFlags.Ephemeral });
        await refreshPanel(channel);
      } catch (err) {
        await interaction.reply({ content: '❌ Impossible de modifier la limite du salon.', flags: MessageFlags.Ephemeral });
      }
      break;
    }

    case 'modal_tempvoice_status': {
      const status = interaction.fields.getTextInputValue('status_input');
      config.status = status;
      config.logs.push(`Statut mis à jour: "${status}"`);
      await interaction.reply({ content: `📝 Statut vocal mis à jour : \`${status}\`.`, flags: MessageFlags.Ephemeral });
      await refreshPanel(channel);
      break;
    }
  }
}

/**
 * Gestionnaire pour les menus déroulants (UserSelect / StringSelect)
 */
async function handleVoiceSelectMenu(interaction, client) {
  const customId = interaction.customId;
  const channel = interaction.channel;

  if (!channel || channel.type !== ChannelType.GuildVoice || !shared.tempVoiceChannels.has(channel.id)) {
    return await interaction.reply({ content: '❌ Ce salon n\'est plus enregistré.', flags: MessageFlags.Ephemeral });
  }

  const config = shared.tempVoiceChannels.get(channel.id);
  const plan = config.plan || 'free';

  if (!isAuthorized(interaction.member, config)) {
    return await interaction.reply({ content: '❌ Seul le propriétaire du salon peut utiliser ces commandes.', flags: MessageFlags.Ephemeral });
  }

  if (interaction.isUserSelectMenu()) {
    const targetId = interaction.values[0];
    const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);

    if (!targetMember) {
      return await interaction.reply({ content: '❌ Membre introuvable.', flags: MessageFlags.Ephemeral });
    }

    switch (customId) {
      case 'tempvoice_select_kick': {
        if (!targetMember.voice.channel || targetMember.voice.channel.id !== channel.id) {
          return await interaction.reply({ content: '❌ Ce membre n\'est pas connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
        }
        try {
          // Chercher le salon générateur ("Join to Create") sur le serveur
          const creationKeywords = ['créer', 'create', 'creer', '➕', 'new vocal'];
          let generatorChan = interaction.guild.channels.cache.find(c => 
            c.type === ChannelType.GuildVoice && 
            c.id !== channel.id &&
            creationKeywords.some(kw => c.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').includes(kw))
          );

          if (generatorChan) {
            await targetMember.voice.setChannel(generatorChan);
            config.logs.push(`${targetMember.user.tag} renvoyé vers ${generatorChan.name}`);
            await interaction.reply({ content: `🚷 ${targetMember} a été renvoyé dans le salon de création **${generatorChan.name}**.`, flags: MessageFlags.Ephemeral });
          } else {
            await targetMember.voice.disconnect();
            config.logs.push(`${targetMember.user.tag} expulsé du vocal`);
            await interaction.reply({ content: `🚷 ${targetMember} a été expulsé du salon vocal.`, flags: MessageFlags.Ephemeral });
          }
          await refreshPanel(channel);
        } catch (e) {
          try {
            await targetMember.voice.disconnect();
            await interaction.reply({ content: `🚷 ${targetMember} a été expulsé du salon vocal.`, flags: MessageFlags.Ephemeral });
          } catch (err) {
            await interaction.reply({ content: '❌ Impossible d\'expulser ce membre.', flags: MessageFlags.Ephemeral });
          }
        }
        break;
      }

      case 'tempvoice_select_server_mute': {
        if (!targetMember.voice.channel || targetMember.voice.channel.id !== channel.id) {
          return await interaction.reply({ content: '❌ Ce membre n\'est pas connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
        }
        try {
          const isMuted = targetMember.voice.serverMute;
          const newMute = !isMuted;
          await targetMember.voice.setMute(newMute, `Par le propriétaire du salon temporaire`);
          config.logs.push(`${targetMember.user.tag} ${newMute ? 'rendu muet' : 'démuté'} par le serveur`);
          await interaction.reply({ content: `🔇 **${targetMember}** a été **${newMute ? 'rendu muet (Micro OFF)' : 'démuté (Micro ON)'}** sur le serveur.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de modifier l\'état du micro de ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_server_deaf': {
        if (!targetMember.voice.channel || targetMember.voice.channel.id !== channel.id) {
          return await interaction.reply({ content: '❌ Ce membre n\'est pas connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
        }
        try {
          const isDeaf = targetMember.voice.serverDeaf;
          const newDeaf = !isDeaf;
          await targetMember.voice.setDeaf(newDeaf, `Par le propriétaire du salon temporaire`);
          config.logs.push(`${targetMember.user.tag} ${newDeaf ? 'assourdi (mute casque)' : 'désassourdi'} par le serveur`);
          await interaction.reply({ content: `🎧 **${targetMember}** a été **${newDeaf ? 'assourdi (Mute Casque ON)' : 'désassourdi (Mute Casque OFF)'}** sur le serveur.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de modifier l\'état du casque de ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_ban': {
        try {
          config.blacklist.add(targetId);
          config.whitelist.delete(targetId);

          if (targetMember.voice.channel && targetMember.voice.channel.id === channel.id) {
            await targetMember.voice.disconnect();
          }

          await channel.permissionOverwrites.create(targetMember, {
            Connect: false
          });

          config.logs.push(`${targetMember.user.tag} banni du salon`);
          await interaction.reply({ content: `🚫 ${targetMember} a été banni du salon vocal.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de bannir ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_whitelist': {

        try {
          config.whitelist.add(targetId);
          config.blacklist.delete(targetId);
          // Si le membre était un invité temporaire, le promouvoir en whitelist manuelle voulue (définitive)
          if (config.temporaryGuests) {
            config.temporaryGuests.delete(targetId);
          }

          await channel.permissionOverwrites.create(targetMember, {
            Connect: true,
            Speak: true,
            ViewChannel: true
          });

          config.logs.push(`${targetMember.user.tag} ajouté à la whitelist`);
          await interaction.reply({ content: `➕ ${targetMember} a été ajouté à la liste des membres autorisés.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible d\'ajouter ce membre à la whitelist.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_transfer': {
        if (targetId === config.ownerId) {
          return await interaction.reply({ content: '❌ Vous êtes déjà le propriétaire de ce salon.', flags: MessageFlags.Ephemeral });
        }

        try {
          await channel.permissionOverwrites.create(targetMember, {
            ViewChannel: true,
            Connect: true,
            Speak: true,
            ManageChannels: true,
            ManageRoles: true
          });

          config.ownerId = targetId;
          config.whitelist.add(targetId);
          config.allowedSpeakers.add(targetId);

          config.logs.push(`Propriété transférée à ${targetMember.user.tag}`);
          await interaction.reply({ content: `👑 La propriété de ce salon a été transférée à ${targetMember}.`, ephemeral: false });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de transférer la propriété.', flags: MessageFlags.Ephemeral });
        }
        break;
      }
    }
    return;
  }

  if (interaction.isStringSelectMenu()) {
    const value = interaction.values[0];

    switch (customId) {
      case 'tempvoice_select_server_mute': {
        const targetMember = await interaction.guild.members.fetch(value).catch(() => null);
        if (!targetMember || !targetMember.voice.channel || targetMember.voice.channel.id !== channel.id) {
          return await interaction.reply({ content: '❌ Ce membre n\'est pas ou plus connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
        }
        try {
          const isMuted = targetMember.voice.serverMute;
          const newMute = !isMuted;
          await targetMember.voice.setMute(newMute, `Par le propriétaire du salon temporaire`);
          config.logs.push(`${targetMember.user.tag} ${newMute ? 'rendu muet' : 'démuté'} par le serveur`);
          await interaction.reply({ content: `🔇 **${targetMember}** a été **${newMute ? 'rendu muet (Micro OFF)' : 'démuté (Micro ON)'}** sur le serveur.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de modifier l\'état du micro de ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_server_deaf': {
        const targetMember = await interaction.guild.members.fetch(value).catch(() => null);
        if (!targetMember || !targetMember.voice.channel || targetMember.voice.channel.id !== channel.id) {
          return await interaction.reply({ content: '❌ Ce membre n\'est pas ou plus connecté dans votre salon vocal.', flags: MessageFlags.Ephemeral });
        }
        try {
          const isDeaf = targetMember.voice.serverDeaf;
          const newDeaf = !isDeaf;
          await targetMember.voice.setDeaf(newDeaf, `Par le propriétaire du salon temporaire`);
          config.logs.push(`${targetMember.user.tag} ${newDeaf ? 'assourdi (mute casque)' : 'désassourdi'} par le serveur`);
          await interaction.reply({ content: `🎧 **${targetMember}** a été **${newDeaf ? 'assourdi (Mute Casque ON)' : 'désassourdi (Mute Casque OFF)'}** sur le serveur.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (e) {
          await interaction.reply({ content: '❌ Impossible de modifier l\'état du casque de ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_save_slot': {
        const slot = value;
        
        const modal = new ModalBuilder()
          .setCustomId(`modal_tempvoice_save_name_${slot}`)
          .setTitle(`Nommer le Preset (Slot ${slot})`);
        
        const input = new TextInputBuilder()
          .setCustomId('preset_name_input')
          .setLabel('Entrez un nom descriptif (ex: Gaming, Chill)')
          .setStyle(TextInputStyle.Short)
          .setRequired(true)
          .setMaxLength(50);
        
        modal.addComponents(new ActionRowBuilder().addComponents(input));
        await interaction.showModal(modal);
        break;
      }

      case 'tempvoice_select_load_slot': {
        const slot = parseInt(value, 10);
        try {
          const preset = await getUserPreset(interaction.guildId, interaction.user.id, slot);
          if (!preset) {
            return await interaction.reply({ content: '❌ Ce preset n\'existe plus.', flags: MessageFlags.Ephemeral });
          }

          config.limit = preset.user_limit;
          config.locked = preset.locked === 1;
          config.hidden = preset.hidden === 1;
          config.bitrate = preset.bitrate;
          config.rtcRegion = preset.rtc_region;

          await channel.setUserLimit(preset.user_limit);
          await channel.setBitrate(preset.bitrate);
          await channel.setRTCRegion(preset.rtc_region === 'auto' ? null : preset.rtc_region);
          
          await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
            Connect: !config.locked,
            ViewChannel: !config.hidden
          });

          if (preset.channel_name) {
            await channel.setName(preset.channel_name);
          }

          if (preset.whitelist) {
            try {
              const wlArr = JSON.parse(preset.whitelist);
              if (Array.isArray(wlArr)) {
                config.whitelist = new Set([config.ownerId, ...wlArr]);
                for (const uId of wlArr) {
                  const m = await channel.guild.members.fetch(uId).catch(() => null);
                  if (m) {
                    await channel.permissionOverwrites.create(m, {
                      Connect: true,
                      Speak: true,
                      ViewChannel: true
                    }).catch(() => {});
                  }
                }
              }
            } catch (e) {}
          }

          config.logs.push(`Preset "${preset.preset_name || 'Slot ' + slot}" chargé`);
          
          await interaction.reply({ content: `📂 Le preset **${preset.preset_name || 'Slot ' + slot}** a été appliqué avec succès !`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (err) {
          logger.error('[TempVoiceManager] Erreur chargement preset :', err.message);
          await interaction.reply({ content: '❌ Impossible de charger ce preset.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_default_preset': {
        try {
          if (value === 'default_neutral') {
            await removeUserDefaultPreset(interaction.guildId, interaction.user.id);
            await interaction.reply({ content: '⚪ Vos préférences ont été réinitialisées. Aucun preset par défaut ne sera appliqué.', flags: MessageFlags.Ephemeral });
          } else if (value.startsWith('default_slot_')) {
            const slot = parseInt(value.split('_')[2], 10);
            await setUserDefaultPreset(interaction.guildId, interaction.user.id, slot);
            await interaction.reply({ content: `⭐ Le preset du **Slot ${slot}** a été défini par défaut. Il sera automatiquement chargé lors de votre prochaine connexion !`, flags: MessageFlags.Ephemeral });
          }
        } catch (err) {
          logger.error('[TempVoiceManager] Erreur selection preset par defaut :', err.message);
          await interaction.reply({ content: '❌ Impossible de configurer le preset par défaut.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_unwhitelist': {
        const targetId = value;
        config.whitelist.delete(targetId);
        config.allowedSpeakers.delete(targetId);

        try {
          await channel.permissionOverwrites.delete(targetId).catch(() => {});
          
          if (config.locked) {
            const m = channel.members.get(targetId);
            if (m) {
              await m.voice.disconnect().catch(() => {});
            }
          }

          const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);
          const tagStr = targetMember ? targetMember.user.tag : targetId;
          config.logs.push(`${tagStr} retiré de la Whitelist`);

          await interaction.reply({ content: `➖ **${targetMember ? targetMember : targetId}** a été retiré de la Whitelist.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (err) {
          logger.error('[TempVoiceManager] Erreur unwhitelist :', err.message);
          await interaction.reply({ content: '❌ Impossible de retirer ce membre de la Whitelist.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_unban': {
        const targetId = value;
        config.blacklist.delete(targetId);

        try {
          await channel.permissionOverwrites.delete(targetId).catch(() => {});
          const targetMember = await interaction.guild.members.fetch(targetId).catch(() => null);
          const tagStr = targetMember ? targetMember.user.tag : targetId;
          config.logs.push(`${tagStr} débanni du vocal`);

          await interaction.reply({ content: `🔓 **${targetMember ? targetMember : targetId}** a été débanni du salon vocal.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (err) {
          logger.error('[TempVoiceManager] Erreur unban vocal :', err.message);
          await interaction.reply({ content: '❌ Impossible de débannir ce membre.', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_bitrate': {
        const bitrate = parseInt(value, 10);
        try {
          await channel.setBitrate(bitrate);
          config.bitrate = bitrate;
          config.logs.push(`Bitrate configuré à ${bitrate / 1000} kbps`);
          await interaction.reply({ content: `🔊 Débit audio configuré à \`${bitrate / 1000} kbps\`.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (err) {
          await interaction.reply({ content: '❌ Impossible de configurer ce bitrate (Vérifiez les boosts de votre serveur).', flags: MessageFlags.Ephemeral });
        }
        break;
      }

      case 'tempvoice_select_region': {
        try {
          await channel.setRTCRegion(value === 'auto' ? null : value);
          config.rtcRegion = value;
          config.logs.push(`Région RTC configurée sur "${value}"`);
          await interaction.reply({ content: `🌐 Région RTC mise à jour sur \`${value === 'auto' ? 'Automatique' : value}\`.`, flags: MessageFlags.Ephemeral });
          await refreshPanel(channel);
        } catch (err) {
          await interaction.reply({ content: '❌ Impossible d\'ajuster la région RTC.', flags: MessageFlags.Ephemeral });
        }
        break;
      }
    }
  }
}

module.exports = {
  sendControlPanel,
  refreshPanel,
  isAuthorized,
  handleVoiceButton,
  handleVoiceModal,
  handleVoiceSelectMenu
};
