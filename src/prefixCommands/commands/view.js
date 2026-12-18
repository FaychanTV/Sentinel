// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDES PREFIX : +view / +unview
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'view',
  aliases: ['unview'],
  description: 'Modifie la visibilité du salon actuel pour le rôle @everyone (cacher/afficher)',

  async execute(message, args, client, commandName) {
    // TODO: Insérer la vérification des permissions ici

    // Vérification des permissions Discord natives du bot
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !message.channel.permissionsFor(botMember).has(PermissionFlagsBits.ManageChannels)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Gérer les salons**) dans ce salon.');
    }

    const isUnview = (commandName === 'unview');
    // view = cacher le salon au rôle @everyone (ViewChannel: false)
    // unview = afficher le salon au rôle @everyone (ViewChannel: true)
    const viewValue = isUnview ? true : false;

    try {
      await message.channel.permissionOverwrites.edit(message.guild.roles.everyone, {
        ViewChannel: viewValue
      }, {
        reason: `Action +${commandName} effectuée par ${message.author.tag} (${message.author.id})`
      });

      if (isUnview) {
        return message.reply(`👁️ Le salon ${message.channel} est désormais **visible** pour le rôle **@everyone**.`);
      } else {
        return message.reply(`🔒 Le salon ${message.channel} a été **masqué** (caché) pour le rôle **@everyone**.`);
      }

    } catch (err) {
      console.error(`[+${commandName}] Erreur :`, err);
      return message.reply('❌ Une erreur est survenue lors de la modification des permissions du salon.');
    }
  }
};
