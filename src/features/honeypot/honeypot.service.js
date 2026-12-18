// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : HONEYPOT (Pot de miel anti-hack / token-grab)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ChannelType,
  PermissionFlagsBits,
  EmbedBuilder,
  MessageFlags
} = require('discord.js');

// Cache local en mémoire pour le fonctionnement ultra-rapide
const honeypotCache = new Map();

/**
 * Génère l'Embed officiel d'avertissement du bot dans le salon piège.
 * @returns {EmbedBuilder}
 */
function getHoneypotWarningEmbed() {
  return new EmbedBuilder()
    .setTitle('🍯 Salon de Sécurité Automatisé — Sentinel Honeypot')
    .setColor('#ED4245')
    .setDescription(
      `⛔ **ATTENTION : NE PAS ÉCRIRE DANS CE SALON !**\n\n` +
      `Ce salon est un **piège de sécurité automatisé (Honeypot)** destiné à neutraliser les bots de spam, selfbots et comptes compromis (token-grabbers).\n\n` +
      `🚨 **TOUT message envoyé dans ce salon entraînera automatiquement :**\n` +
      `• La suppression immédiate et instantanée de votre message.\n` +
      `• L'envoi d'un message d'alerte en Message Privé.\n` +
      `• Votre **expulsion immédiate (Kick)** de ce serveur.\n\n` +
      `*Si vous êtes un membre légitime, veuillez ignorer ce salon et ne jamais y poster de message.*`
    )
    .setFooter({ text: 'Sentinel Security • Protection Active Anti-Hack' })
    .setTimestamp();
}

/**
 * Purge automatiquement tous les messages indésirables du salon piège (Auto-Clear).
 * Garantit que seul l'embed officiel d'avertissement du bot subsiste.
 * @param {TextChannel} channel
 * @param {Client} client
 */
async function autoClearHoneypotChannel(channel, client) {
  if (!channel || typeof channel.messages?.fetch !== 'function') return;

  try {
    const botId = client?.user?.id;
    const messages = await channel.messages.fetch({ limit: 100 }).catch(() => null);
    if (!messages) return;

    let warningFound = false;
    const toDelete = [];

    for (const [, msg] of messages) {
      const isBotWarning =
        botId &&
        msg.author.id === botId &&
        msg.embeds.length > 0 &&
        msg.embeds[0]?.title?.includes('Sentinel Honeypot');

      if (isBotWarning && !warningFound) {
        // Conserver le message officiel le plus récent
        warningFound = true;
      } else {
        // Supprimer tout autre message
        toDelete.push(msg);
      }
    }

    // Suppression en bloc ou unitaire des messages à purger
    if (toDelete.length > 0) {
      if (toDelete.length === 1) {
        await toDelete[0].delete().catch(() => {});
      } else {
        await channel.bulkDelete(toDelete, true).catch(async () => {
          for (const m of toDelete) {
            await m.delete().catch(() => {});
          }
        });
      }
    }

    // Si le message d'avertissement officiel du bot est manquant, le reposter
    if (!warningFound) {
      await channel.send({ embeds: [getHoneypotWarningEmbed()] }).catch(() => {});
    }
  } catch (err) {
    console.warn(`[Honeypot Auto-Clear] Erreur de purge sur #${channel.name} : ${err.message}`);
  }
}

/**
 * Lance l'auto-clear sur tous les salons pièges de tous les serveurs du bot.
 * @param {Client} client
 */
async function autoClearAllHoneypots(client) {
  if (!client || !client.guilds) return;
  for (const guild of client.guilds.cache.values()) {
    try {
      const channelId = await getHoneypotChannelId(guild.id);
      let channel = channelId ? guild.channels.cache.get(channelId) : null;
      if (!channel) {
        channel = guild.channels.cache.find(c => c.name === 'salon-piege' && c.type === ChannelType.GuildText);
      }
      if (channel) {
        await autoClearHoneypotChannel(channel, client);
      }
    } catch (_) {}
  }
}

/**
 * Récupère l'ID du salon honeypot pour un serveur donné (depuis la DB ou le cache).
 * @param {string} guildId
 * @returns {Promise<string|null>}
 */
async function getHoneypotChannelId(guildId, botId = '') {
  // 1. Lecture rapide en cache mémoire local
  if (honeypotCache.has(guildId)) {
    return honeypotCache.get(guildId);
  }

  // 2. Priorité absolue : Table MySQL guild_channels_config (Cache L1)
  try {
    const { getGuildChannelsConfig } = require('../../data/channels.db');
    const config = await getGuildChannelsConfig(botId, guildId);
    if (config && config.honeypot_channel_id) {
      honeypotCache.set(guildId, config.honeypot_channel_id);
      return config.honeypot_channel_id;
    }
  } catch (_) {}

  // 3. Fallback secondaire : guildSettingsCache
  try {
    const { getGuildSettings } = require('../../utils/guildSettingsCache');
    const settings = await getGuildSettings(guildId);
    if (settings && settings.honeypot_channel_id) {
      honeypotCache.set(guildId, settings.honeypot_channel_id);
      return settings.honeypot_channel_id;
    }
  } catch (err) {
    console.error('[Honeypot DB] Erreur lors de la récupération de la configuration :', err.message);
  }

  return null;
}

/**
 * Sauvegarde l'ID du salon honeypot en mémoire ET en base de données MariaDB persistante.
 * @param {string} guildId
 * @param {string} channelId
 */
async function saveHoneypotChannelId(guildId, channelId, botId = '') {
  // 1. Mise à jour immédiate du cache local
  honeypotCache.set(guildId, channelId);

  // 2. Sauvegarde dans guild_channels_config (MySQL L1)
  try {
    const { updateGuildChannelsConfig } = require('../../data/channels.db');
    await updateGuildChannelsConfig(botId, guildId, { honeypot_channel_id: channelId });
  } catch (_) {}

  // 3. Sauvegarde de secours dans guildSettingsCache
  try {
    const { getGuildSettings, saveGuildSettings } = require('../../utils/guildSettingsCache');
    const settings = (await getGuildSettings(guildId)) || {};
    settings.honeypot_channel_id = channelId;
    await saveGuildSettings(guildId, settings);
    console.log(`[Honeypot DB] Salon piège ${channelId} sauvegardé en base de données pour la guilde ${guildId}.`);
  } catch (err) {
    console.error('[Honeypot DB] Erreur lors de la sauvegarde en base de données :', err.message);
  }
}

/**
 * PARTIE 2 : Gestionnaire du bouton 'btn_setup_honeypot'
 * Crée le salon textuel piège tout en haut du serveur (position 0, sans catégorie).
 * @param {ButtonInteraction} interaction
 */
async function handleHoneypotButton(interaction) {
  // TODO: Check permissions (ex: système de permissions personnalisé)

  const guild = interaction.guild;
  if (!guild) return;

  // Vérification des permissions Discord natives du bot
  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
    return interaction.reply({
      content: '❌ Je ne possède pas la permission Discord requise (**Gérer les salons**) pour créer le salon piège.',
      flags: MessageFlags.Ephemeral
    });
  }

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    // 1. Création du salon piège selon les critères EXACTS demandés :
    // - Nom : "salon-piege"
    // - Type : GuildText
    // - Position : 0 (Tout en haut de la liste des salons)
    // - Catégorie (parent) : null (hors de toute catégorie)
    // - Permissions : @everyone DOIT avoir ViewChannel: true et SendMessages: true
    const honeypotChannel = await guild.channels.create({
      name: 'salon-piege',
      type: ChannelType.GuildText,
      position: 0,
      parent: null,
      topic: '🍯 Salon de sécurité automatisé. Ne pas poster de message ni déplacer ce salon.',
      permissionOverwrites: [
        {
          id: guild.roles.everyone.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ReadMessageHistory
          ]
        },
        {
          id: botMember.id,
          allow: [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
            PermissionFlagsBits.ManageMessages,
            PermissionFlagsBits.ManageChannels
          ]
        }
      ],
      reason: `Configuration du Honeypot anti-hack par ${interaction.user.tag} (${interaction.user.id})`
    });

    // Forcer la position à 0 pour garantir qu'il reste en tout premier salon visible par les bots spammeurs
    await honeypotChannel.setPosition(0).catch(() => { });

    // 2. Poster le message officiel d'avertissement et auto-clear le salon
    await autoClearHoneypotChannel(honeypotChannel, interaction.client);

    // 3. Enregistrement en base de données MariaDB persistante
    // TODO: Sauvegarder l'ID du salon créé en base de données
    await saveHoneypotChannelId(guild.id, honeypotChannel.id);

    const embedConfirm = new EmbedBuilder()
      .setTitle('🍯 Honeypot Anti-Hack Activé')
      .setColor('#57F287')
      .setDescription(
        `Le salon piège a été créé avec succès : ${honeypotChannel} (\`${honeypotChannel.id}\`).\n\n` +
        `⚠️ **Consignes importantes :**\n` +
        `• **Ne déplacez pas ce salon** : il doit impérativement rester tout en haut de votre serveur (Position 0) sans catégorie.\n` +
        `• **Ne modifiez pas ses permissions** : les bots de raid ciblent toujours le premier salon où \`@everyone\` peut écrire.\n` +
        `• **Auto-Clear activé** : le salon est automatiquement purgé et ne conserve que l'avertissement officiel.\n` +
        `• **Tout message** posté par un utilisateur dans ce salon déclenchera instantanément son expulsion (Kick).`
      )
      .setFooter({ text: 'Système de protection active Sentinel' })
      .setTimestamp();

    return interaction.editReply({ embeds: [embedConfirm] });

  } catch (err) {
    console.error('[Honeypot Setup] Erreur lors de la création du salon :', err);
    return interaction.editReply({
      content: `❌ Une erreur est survenue lors de la création du salon piège : ${err.message}`
    });
  }
}

/**
 * Génère ou récupère un lien d'invitation adaptatif propre au serveur où a eu lieu l'expulsion.
 * @param {Guild} guild
 * @returns {Promise<string>} Lien d'invitation Discord vers ce serveur
 */
async function getAdaptiveGuildInvite(guild) {
  if (!guild) return process.env.SUPPORT_URL || 'https://discord.gg/52XxmwqBD6';

  try {
    // 1. Chercher si des invitations existantes temporaires existent déjà sur le serveur
    const existingInvites = await guild.invites.fetch().catch(() => null);
    if (existingInvites && (existingInvites.size > 0 || existingInvites.length > 0)) {
      const invitesArray = Array.from(existingInvites.values ? existingInvites.values() : existingInvites);
      const temporaryInvite = invitesArray.find(inv => inv.maxAge > 0 && inv.maxAge <= 86400 && inv.maxUses === 1);
      if (temporaryInvite) return temporaryInvite.url;
    }

    // 2. Générer une nouvelle invitation temporaire à usage unique (SEC-07 : maxAge 24h, maxUses 1)
    const channelsArray = guild.channels?.cache ? Array.from(guild.channels.cache.values()) : [];
    const targetChannel =
      guild.rulesChannel ||
      guild.systemChannel ||
      channelsArray.find(c =>
        c.isTextBased?.() &&
        c.name !== 'salon-piege' &&
        c.permissionsFor?.(guild.roles?.everyone)?.has?.(PermissionFlagsBits.ViewChannel)
      ) ||
      channelsArray.find(c => c.isTextBased?.() && c.name !== 'salon-piege');

    if (targetChannel && typeof targetChannel.createInvite === 'function') {
      const newInvite = await targetChannel.createInvite({
        maxAge: 86400, // 24 heures maximum
        maxUses: 1,     // Usage unique
        reason: 'Invitation temporaire de réintégration Honeypot Sentinel'
      }).catch(() => null);

      if (newInvite) return newInvite.url;
    }
  } catch (err) {
    console.warn(`[Honeypot] Impossible de générer une invitation adaptative pour ${guild.name} : ${err.message}`);
  }

  // Fallback de secours par défaut si les permissions manquent
  return process.env.SUPPORT_URL || 'https://discord.gg/52XxmwqBD6';
}

/**
 * PARTIE 3 : Gestionnaire de l'événement messageCreate
 * Surveille le salon piège et expulse tout utilisateur postant n'importe quel message.
 * Fonctionne en continu, même après redémarrage du bot et même si le membre revient.
 * Déclenche un auto-clear instantané pour maintenir le salon 100% propre.
 * @param {Message} message
 * @returns {Promise<boolean>} true si un pirate a été neutralisé
 */
async function handleHoneypotMessage(message) {
  // 1. CIBLAGE : ignorer les messages hors guilde ou provenant d'un bot (y compris le bot lui-même)
  if (!message.guild || message.author?.bot) return false;

  // Immunité du propriétaire et des administrateurs du serveur
  if (message.member) {
    if (message.member.id === message.guild.ownerId || message.member.permissions?.has(PermissionFlagsBits.Administrator)) {
      return false;
    }
  }

  // SEC-07 : Exige obligatoirement une confirmation explicite via la base de données
  const honeypotChannelId = await getHoneypotChannelId(message.guild.id);
  if (!honeypotChannelId || message.channel.id !== honeypotChannelId) {
    return false;
  }

  // 2. DÉTECTION : Prend en compte TOUT type de message envoyé dans ce salon
  const author = message.author;
  const serverInviteLink = await getAdaptiveGuildInvite(message.guild);
  const supportLink = process.env.SUPPORT_URL || 'https://discord.gg/52XxmwqBD6';

  // 3. ACTION 1 : Supprime instantanément le message
  try {
    await message.delete().catch(() => { });
  } catch (delError) {
    console.warn(`[Honeypot] Impossible de supprimer le message dans #${message.channel.name} : ${delError.message}`);
  }

  // 4. ACTION 2 : Envoie un Message Privé à l'auteur (try/catch obligatoire) avec lien adaptatif vers son serveur
  const dmMessage =
    `⚠️ **Alerte de Sécurité — ${message.guild.name}**\n\n` +
    `Ton compte a publié un message dans le salon piège interdit (**Honeypot**).\n` +
    `Par sécurité pour le serveur, tu as été immédiatement expulsé.\n\n` +
    `Si ton compte a été piraté, sécurise-le immédiatement en changeant ton mot de passe Discord.\n` +
    `Une fois sécurisé, tu peux réintégrer le serveur via ce lien : ${serverInviteLink}\n` +
    (supportLink !== serverInviteLink ? `\nBesoin d'aide supplémentaire ? Serveur Support Sentinel : ${supportLink}` : '');

  try {
    await author.send(dmMessage);
  } catch (dmError) {
    console.warn(`[Honeypot] Impossible d'envoyer le MP à l'utilisateur ${author.tag} (${author.id}) : MPs bloqués.`);
  }

  // 5. ACTION 3 : Expulse (Kick) l'utilisateur du serveur (après la tentative de MP)
  // Récupération GARANTIE du membre même s'il vient tout juste de rejoindre le serveur
  let member = message.member;
  if (!member && message.guild) {
    member = await message.guild.members.fetch(author.id).catch(() => null);
  }

  if (member && member.kickable) {
    try {
      await member.kick('Honeypot Anti-Hack : Message publié dans le salon piège');
      console.log(`[Honeypot] 🛡️ Utilisateur ${author.tag} (${author.id}) expulsé avec succès du serveur ${message.guild.name}.`);
    } catch (kickError) {
      console.error(`[Honeypot] Échec de l'expulsion de ${author.tag} : ${kickError.message}`);
    }
  } else {
    console.warn(`[Honeypot] Impossible d'expulser ${author.tag} (${author.id}) : membre non expulsable (hiérarchie de rôles ou propriétaire du serveur).`);
  }

  // 5.5 Envoi de l'alerte de sécurité via le moteur de logs centralisé V2
  try {
    const { sendGuildLog } = require('../../utils/systemLogger');
    await sendGuildLog(message.client, message.guild, 'SECURITY', {
      title: '🍯 Piège Honeypot Déclenché — Compte Neutralisé',
      color: '#ED4245',
      thumbnail: { url: author.displayAvatarURL({ dynamic: true }) },
      targetId: author.id,
      description:
        `• **Compte intercepté :** ${author} (\`${author.tag}\`)\n` +
        `• **ID Compte :** \`${author.id}\`\n` +
        `• **Salon Piège :** ${message.channel} (\`#${message.channel.name}\`)\n` +
        `• **Action appliquée :** \`EXPULSION (KICK) & PURGE INSTANTANÉE\`\n\n` +
        `*Le compte a posté dans le salon Honeypot anti-token-grabber. Le message a été supprimé et l'utilisateur a reçu la procédure de réintégration sécurisée en MP.*`,
      footer: { text: `Honeypot • ${author.tag}` }
    });
  } catch (logErr) {
    console.error('[Honeypot] Erreur log sécurité :', logErr.message);
  }

  // 6. AUTO-CLEAR INSTANTANÉ : Nettoyer tout résidu ou messages parasites
  await autoClearHoneypotChannel(message.channel, message.client);

  return true;
}

module.exports = {
  getHoneypotChannelId,
  saveHoneypotChannelId,
  handleHoneypotButton,
  handleHoneypotMessage,
  autoClearHoneypotChannel,
  autoClearAllHoneypots,
  getHoneypotWarningEmbed,
  getAdaptiveGuildInvite
};
