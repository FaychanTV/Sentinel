// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +say [mention du salon] [texte...]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'say',
  description: 'Envoie un message dans un salon spécifié et supprime la commande d\'origine',

  async execute(message, args, client) {
    // TODO: Insérer la vérification des permissions ici

    if (args.length === 0) {
      return message.reply('❌ Utilisation : `+say [#salon] [texte...]` ou `+say [texte...]`');
    }

    let targetChannel = message.channel;
    let textContent = '';

    // Vérifier si le premier argument est une mention de salon ou un ID de salon
    const firstArg = args[0];
    const channelMatch = firstArg.match(/^<#(\d+)>$/) || firstArg.match(/^(\d{17,20})$/);

    if (channelMatch) {
      const channelId = channelMatch[1];
      const foundChannel = message.guild.channels.cache.get(channelId);

      if (foundChannel && foundChannel.isTextBased()) {
        targetChannel = foundChannel;
        textContent = args.slice(1).join(' ');
      } else {
        textContent = args.join(' ');
      }
    } else {
      textContent = args.join(' ');
    }

    if (!textContent || textContent.trim().length === 0) {
      return message.reply('❌ Veuillez entrer le texte que le bot doit envoyer.');
    }

    // Vérification des permissions du bot dans le salon cible
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !targetChannel.permissionsFor(botMember)?.has(PermissionFlagsBits.SendMessages)) {
      return message.reply(`❌ Je ne possède pas la permission d'envoyer des messages dans ${targetChannel}.`);
    }

    try {
      // 1. Envoyer le texte dans le salon cible
      await targetChannel.send({
        content: textContent,
        allowedMentions: { parse: ['users', 'roles', 'everyone'] }
      });

      // 2. Supprimer le message d'origine de l'auteur
      if (message.channel.permissionsFor(botMember)?.has(PermissionFlagsBits.ManageMessages)) {
        await message.delete().catch(() => {});
      }

    } catch (err) {
      console.error('[+say] Erreur :', err);
      return message.reply('❌ Une erreur est survenue lors de l\'envoi du message.');
    }
  }
};
