// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +find [@membre ou ID]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { EmbedBuilder } = require('discord.js');

module.exports = {
  name: 'find',
  description: 'Cherche un membre en vocal et renvoie le salon et un lien pour le rejoindre',

  async execute(message, args, client) {
    // TODO: Insérer la vérification des permissions ici

    const targetQuery = args[0];
    if (!targetQuery) {
      return message.reply('❌ Veuillez mentionner un membre ou fournir son ID.\n> Exemple : `+find @User` ou `+find 123456789012345678`');
    }

    // Extraction de l'ID à partir d'une mention ou d'un ID brut
    const targetId = targetQuery.replace(/[<@!>]/g, '');

    let member = message.mentions.members.first();
    if (!member) {
      member = message.guild.members.cache.get(targetId) || await message.guild.members.fetch(targetId).catch(() => null);
    }

    if (!member) {
      return message.reply(`❌ Membre introuvable sur ce serveur avec l'identifiant ou la mention \`${targetQuery}\`.`);
    }

    const voiceChannel = member.voice?.channel;
    if (!voiceChannel) {
      return message.reply(`ℹ️ **${member.user.tag}** n'est actuellement connecté dans **aucun salon vocal** sur ce serveur.`);
    }

    // Construction du lien direct pour rejoindre le salon vocal
    const joinUrl = `https://discord.com/channels/${message.guild.id}/${voiceChannel.id}`;
    const membersCount = voiceChannel.members.size;

    const embed = new EmbedBuilder()
      .setColor('#57F287')
      .setTitle(`🔊 Localisation Vocale — ${member.user.tag}`)
      .setThumbnail(member.user.displayAvatarURL({ dynamic: true }))
      .addFields(
        { name: '👤 Membre', value: `${member} (\`${member.id}\`)`, inline: true },
        { name: '🎙️ Salon vocal', value: `**${voiceChannel.name}**`, inline: true },
        { name: '👥 Personnes présentes', value: `\`${membersCount}\` membre(s)`, inline: true },
        { name: '🔗 Lien direct', value: `[👉 Cliquez ici pour rejoindre le salon](${joinUrl})`, inline: false }
      )
      .setFooter({ text: `Demandé par ${message.author.tag}` })
      .setTimestamp();

    await message.reply({ embeds: [embed] });
  }
};
