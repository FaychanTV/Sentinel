// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDES PREFIX : +lockall / +unlockall
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits, ChannelType } = require('discord.js');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

module.exports = {
  name: 'lockall',
  aliases: ['unlockall'],
  description: 'Verrouille ou déverrouille l\'envoi de messages dans TOUS les salons textuels du serveur pour @everyone',

  async execute(message, args, client, commandName) {
    // TODO: Insérer la vérification des permissions ici

    // Vérification des permissions Discord natives du bot
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageChannels)) {
      return message.reply('❌ Je ne possède pas la permission Discord globale requise (**Gérer les salons**).');
    }

    const isUnlock = (commandName === 'unlockall');
    const sendValue = isUnlock ? true : false;
    const actionLabel = isUnlock ? 'déverrouillage' : 'verrouillage';

    // Récupérer tous les salons textuels éligibles du serveur
    const textChannels = message.guild.channels.cache.filter(c => 
      c.type === ChannelType.GuildText && 
      c.permissionsFor(botMember)?.has(PermissionFlagsBits.ManageChannels)
    );

    if (textChannels.size === 0) {
      return message.reply('❌ Aucun salon textuel modifiable n\'a été trouvé sur ce serveur.');
    }

    const progressMsg = await message.reply(`⏳ Début du **${actionLabel}** de **${textChannels.size}** salon(s) textuel(s)...`);

    let modifiedCount = 0;
    let failedCount = 0;

    for (const [, channel] of textChannels) {
      try {
        await channel.permissionOverwrites.edit(message.guild.roles.everyone, {
          SendMessages: sendValue
        }, {
          reason: `Action +${commandName} exécutée par ${message.author.tag} (${message.author.id})`
        });
        modifiedCount++;
      } catch (err) {
        failedCount++;
      }

      // Temporisation préventive pour respecter le rate-limit de l'API Discord
      await sleep(200);
    }

    const resultEmoji = isUnlock ? '🔓' : '🔒';
    const statusText = `${resultEmoji} Opération de **${actionLabel}** terminée :\n` +
                       `> • **${modifiedCount}** salon(s) modifié(s) avec succès.\n` +
                       (failedCount > 0 ? `> • ⚠️ **${failedCount}** salon(s) n'ont pas pu être modifiés.\n` : '') +
                       `> • Rôle ciblé : **@everyone**`;

    await progressMsg.edit(statusText).catch(() => message.channel.send(statusText));
  }
};
