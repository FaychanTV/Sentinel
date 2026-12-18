// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDES PREFIX : +lock / +unlock
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'lock',
  aliases: ['unlock'],
  description: 'Verrouille ou déverrouille l\'envoi de messages dans le salon pour @everyone',

  async execute(message, args, client, commandName) {
    // TODO: Insérer la vérification des permissions ici

    // Vérification des permissions Discord natives du bot
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !message.channel.permissionsFor(botMember).has(PermissionFlagsBits.ManageChannels)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Gérer les salons**) dans ce salon.');
    }

    const isUnlock = (commandName === 'unlock');
    const sendValue = isUnlock ? true : false;

    try {
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        SendMessages: sendValue
      }, {
        reason: `Action +${commandName} effectuée par ${message.author.tag} (${message.author.id})`
      });

      if (isUnlock) {
        return message.reply(`🔓 Le salon ${message.channel} a été **déverrouillé** : le rôle **@everyone** peut à nouveau envoyer des messages.`);
      } else {
        return message.reply(`🔒 Le salon ${message.channel} a été **verrouillé** : l'envoi de messages est interdit au rôle **@everyone**.`);
      }

    } catch (err) {
      console.error(`[+${commandName}] Erreur :`, err);
      return message.reply('❌ Une erreur est survenue lors de la modification des permissions du salon.');
    }
  }
};
