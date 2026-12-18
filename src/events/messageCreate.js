// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT MESSAGE_CREATE — Gestion des Commandes avec Préfixe & Mentions
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events, EmbedBuilder } = require('discord.js');
const config = require('../config');
const logger = require('../utils/logger');
const { getGuildSettings } = require('../utils/guildSettingsCache');
const { hasCommandPermission } = require('../utils/permissions');

/**
 * Convertit un payload V2 (type: 17) en Embed classique + ActionRows (type: 1)
 * pour les messages texte ordinaires qui n'acceptent pas le type 17 en top-level.
 */
function convertV2PayloadForTextMessage(options) {
  if (!options || typeof options !== 'object') return options;

  const payload = { ...options };
  delete payload.flags; // Les messages texte ne gèrent pas le flag ephemeral

  if (Array.isArray(payload.components) && payload.components.length > 0) {
    const firstComp = payload.components[0];
    if (firstComp && firstComp.type === 17) {
      const actionRows = [];
      let embedDescription = '';

      for (const comp of firstComp.components || []) {
        if (comp.type === 10 && comp.content) {
          embedDescription += (embedDescription ? '\n\n' : '') + comp.content;
        } else if (comp.type === 1) {
          actionRows.push(comp);
        }
      }

      const embed = new EmbedBuilder()
        .setColor('#2b2d31')
        .setDescription(embedDescription || '*Aucun contenu*');

      payload.embeds = [embed];
      payload.components = actionRows;
    }
  }

  return payload;
}

/**
 * Enrobe un Message Discord classique sous forme de wrapper compatible avec une Interaction Slash.
 */
function createMessageInteractionWrapper(message, commandName, args) {
  let initialReplyMsg = null;
  let isDeferred = false;
  let isReplied = false;

  const optionsWrapper = {
    data: args.map((arg, idx) => ({ name: `arg${idx + 1}`, value: arg })),
    getInteger(name) {
      const val = parseInt(args[0], 10);
      return isNaN(val) ? null : val;
    },
    getBoolean(name) {
      if (!args[0]) return null;
      const low = args[0].toLowerCase();
      if (['true', '1', 'oui', 'yes', 'y', 'vrai'].includes(low)) return true;
      if (['false', '0', 'non', 'no', 'n', 'faux'].includes(low)) return false;
      return null;
    },
    getString(name) {
      return args.join(' ') || null;
    },
    getUser(name) {
      return message.mentions.users.first() || null;
    },
    getMember(name) {
      return message.mentions.members.first() || null;
    },
    getAttachment(name) {
      return message.attachments.first() || null;
    },
    getSubcommand() {
      return args[0] ? args[0].toLowerCase() : null;
    }
  };

  return {
    isChatInputCommand: () => true,
    isButton: () => false,
    isModalSubmit: () => false,
    isAnySelectMenu: () => false,

    id: message.id,
    commandName,
    guild: message.guild,
    channel: message.channel,
    member: message.member,
    user: message.author,
    client: message.client,
    options: optionsWrapper,

    get replied() { return isReplied; },
    get deferred() { return isDeferred; },

    async reply(options) {
      isReplied = true;
      const payload = convertV2PayloadForTextMessage(options);
      initialReplyMsg = await message.reply(payload).catch(() => message.channel.send(payload));
      return initialReplyMsg;
    },

    async deferReply(options) {
      isDeferred = true;
      initialReplyMsg = await message.channel.send('⏳ *Traitement en cours...*');
      return initialReplyMsg;
    },

    async editReply(options) {
      const payload = convertV2PayloadForTextMessage(options);
      if (initialReplyMsg) {
        return await initialReplyMsg.edit(payload).catch(() => message.channel.send(payload));
      }
      isReplied = true;
      return await message.reply(payload);
    },

    async followUp(options) {
      const payload = convertV2PayloadForTextMessage(options);
      return await message.channel.send(payload);
    }
  };
}

function registerMessageCreateEvent(client) {
  client.on(Events.MessageCreate, async (message) => {
    // Ignorer les bots et les messages privés (DM)
    if (message.author.bot || !message.guild) return;

    // ── SURVEILLANCE HONEYPOT (Pot de miel anti-hack) ────────────────────────
    try {
      const { handleHoneypotMessage } = require('../features/honeypot/honeypot.service');
      const isHoneypotTriggered = await handleHoneypotMessage(message);
      if (isHoneypotTriggered) return; // Pirate neutralisé, arrêt immédiat du traitement
    } catch (honeypotErr) {
      console.error('[Honeypot Error]', honeypotErr);
    }

    // ── SURVEILLANCE ANTI-MASS-MENTION (Pings de masse) ────────────────────────
    try {
      const { handleMassMention } = require('../features/antiMassMention');
      const isMassMentionTriggered = await handleMassMention(message);
      if (isMassMentionTriggered) return; // Pings de masse neutralisés
    } catch (massMentionErr) {
      console.error('[AntiMassMention Error]', massMentionErr);
    }

    // ── SURVEILLANCE ANTI-LIEN (Liens interdits / invitations) ───────────────
    try {
      const { checkAndFilterMessageLinks } = require('../utils/antiLink');
      const isLinkTriggered = await checkAndFilterMessageLinks(message, false);
      if (isLinkTriggered) return; // Lien supprimé, arrêt immédiat du traitement
    } catch (linkErr) {
      console.error('[AntiLink Error]', linkErr);
    }

    // ── SURVEILLANCE ANTI-SPAM COMPORTEMENTAL V2 (Vélocité, Multi-Salons, Similarité) ─
    try {
      const { handleChatSpam } = require('../features/antiraid/chatAndVoiceSpam.service');
      const isChatSpamTriggered = await handleChatSpam(message);
      if (isChatSpamTriggered) return; // Spammeur neutralisé
    } catch (chatSpamErr) {
      console.error('[AntiSpam V2 Error]', chatSpamErr);
    }

    // ── Compteur Stat Channels : messages 24h ─────────────────────────────────
    try {
      const { incrementMessageCount } = require('../utils/statChannelsManager');
      incrementMessageCount(message.guild.id);
    } catch (_) { /* non-bloquant */ }

    // ── Suivi des Statistiques Quotidiennes (Cartes HD) ──────────────────────
    try {
      const { recordMessageActivity } = require('../features/stats/stats.service');
      recordMessageActivity(message.guild.id, message.author.id, message.channel.id);
    } catch (_) { /* non-bloquant */ }

    // Récupérer le préfixe configuré pour le serveur
    const settings = await getGuildSettings(message.guild.id);
    const prefix = settings?.prefix || config.prefix || '*';

    // 1. Réponse si le bot est mentionné
    const botMention = `<@${client.user.id}>`;
    const botMentionNick = `<@!${client.user.id}>`;
    const cleanContent = message.content.trim();

    if (cleanContent === botMention || cleanContent === botMentionNick) {
      return message.reply({
        content: `👋 **Bonjour ${message.author} !**\n` +
                 `> Le préfixe configuré sur ce serveur est **\`${prefix}\`**.\n` +
                 `> Tapez **\`${prefix}help\`** ou **\`/help\`** pour voir toutes les commandes.`
      }).catch(() => {});
    }

    // 2. Traitement des commandes avec préfixe ('+', '!' ou préfixe configuré)
    const { handlePrefixCommand } = require('../prefixCommands');

    if (cleanContent.startsWith('+')) {
      const handled = await handlePrefixCommand(message, '+');
      if (handled) return;
    }

    if (cleanContent.startsWith('!')) {
      const handled = await handlePrefixCommand(message, '!');
      if (handled) return;
    }

    // Traitement avec le préfixe configuré du serveur s'il est différent de '+' et '!'
    if (prefix !== '+' && prefix !== '!' && cleanContent.startsWith(prefix)) {
      const handled = await handlePrefixCommand(message, prefix);
      if (handled) return;
    }

    // 3. Fallback sur les anciennes commandes slash wrapper si applicable
    if (!cleanContent.startsWith(prefix)) return;

    // Extraction du nom de commande et des arguments
    const args = cleanContent.slice(prefix.length).trim().split(/ +/);
    const commandName = args.shift()?.toLowerCase();
    if (!commandName) return;

    // Recherche de la commande dans la collection
    const command = client.commands.get(commandName);
    if (!command) return;

    // Vérification des permissions
    try {
      const allowed = await hasCommandPermission(message.member, commandName);
      if (!allowed) {
        return message.reply(`❌ Vous n'avez pas la permission d'exécuter la commande **\`${prefix}${commandName}\`**.`);
      }

      logger.logAction('PREFIX_COMMAND', `Utilisateur ${message.author.tag} (ID: ${message.author.id}) a exécuté ${prefix}${commandName} dans #${message.channel.name} (${message.guild.name})`);

      // Enrobage du message et exécution de la commande
      const mockInteraction = createMessageInteractionWrapper(message, commandName, args);
      await command.execute(mockInteraction, client);

    } catch (err) {
      logger.error(`[MessageCommand] Erreur lors de l'exécution de ${prefix}${commandName} :`, err);
    }
  });
}

module.exports = registerMessageCreateEvent;
module.exports.convertV2PayloadForTextMessage = convertV2PayloadForTextMessage;
