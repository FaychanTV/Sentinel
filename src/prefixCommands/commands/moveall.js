// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +moveall [ID ou mention du salon cible]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits, ChannelType } = require('discord.js');
const { hasCommandPermission } = require('../../utils/permissions');
const { canTargetMember } = require('../../utils/hierarchyCheck');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

module.exports = {
  name: 'moveall',
  description: 'Déplace tous les membres présents dans votre salon vocal vers un salon vocal cible',

  async execute(message, args, client) {
    const allowed = await hasCommandPermission(message.member, 'moveall');
    if (!allowed) {
      return message.reply("❌ Vous n'avez pas la permission d'exécuter la commande **`+moveall`**.");
    }

    const authorVoice = message.member.voice?.channel;
    if (!authorVoice) {
      return message.reply('❌ Vous devez être connecté dans un **salon vocal** pour déplacer les membres.');
    }

    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.MoveMembers)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Déplacer des membres**).');
    }

    const targetQuery = args[0];
    if (!targetQuery) {
      return message.reply('❌ Veuillez spécifier l\'ID ou la mention du salon vocal cible.\n> Exemple : `+moveall 123456789012345678`');
    }

    const targetId = targetQuery.replace(/[<#>]/g, '');
    const targetChannel = message.guild.channels.cache.get(targetId) || await message.guild.channels.fetch(targetId).catch(() => null);

    if (!targetChannel) {
      return message.reply(`❌ Salon cible introuvable avec l'identifiant \`${targetQuery}\`.`);
    }

    if (!targetChannel.isVoiceBased()) {
      return message.reply(`❌ Le salon **${targetChannel.name}** n'est pas un salon vocal.`);
    }

    if (targetChannel.id === authorVoice.id) {
      return message.reply('❌ Le salon vocal cible est identique à votre salon vocal actuel.');
    }

    const membersToMove = [...authorVoice.members.values()];
    if (membersToMove.length === 0) {
      return message.reply('❌ Il n\'y a aucun membre à déplacer dans votre salon vocal.');
    }

    const statusMsg = await message.reply(`⏳ Déplacement de **${membersToMove.length}** membre(s) vers **${targetChannel.name}**...`);

    let movedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const member of membersToMove) {
      // Ne pas déplacer les membres ayant une priorité égale ou supérieure (sauf soi-même)
      if (member.id !== message.author.id && !member.user.bot) {
        const targetCheck = await canTargetMember(message.member, member);
        if (!targetCheck.canTarget) {
          skippedCount++;
          continue;
        }
      }

      try {
        await member.voice.setChannel(targetChannel, `Commande +moveall exécutée par ${message.author.tag} (${message.author.id})`);
        movedCount++;
      } catch (err) {
        failedCount++;
      }
      // Temporisation anti-rate-limit
      await sleep(150);
    }

    const finalText = `✅ **${movedCount}** membre(s) ont été déplacés de **${authorVoice.name}** vers **${targetChannel.name}**.` +
                      (failedCount > 0 ? `\n⚠️ *${failedCount} membre(s) n'ont pas pu être déplacés (permissions ou déconnexion).*` : '');

    await statusMsg.edit(finalText).catch(() => message.channel.send(finalText));
  }
};
