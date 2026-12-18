// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +drag [@membre ou ID]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { hasCommandPermission } = require('../../utils/permissions');
const { canTargetMember } = require('../../utils/hierarchyCheck');

module.exports = {
  name: 'drag',
  description: 'Déplace instantanément un membre vocal vers votre salon vocal actuel',

  async execute(message, args, client) {
    const allowed = await hasCommandPermission(message.member, 'drag');
    if (!allowed) {
      return message.reply("❌ Vous n'avez pas la permission d'exécuter la commande **`+drag`**.");
    }

    // Vérification que l'auteur est connecté dans un salon vocal
    const authorVoice = message.member.voice?.channel;
    if (!authorVoice) {
      return message.reply('❌ Vous devez être connecté dans un **salon vocal** pour pouvoir y déplacer un membre.');
    }

    // Vérification des permissions Discord natives du bot
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.MoveMembers)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Déplacer des membres**).');
    }

    const targetQuery = args[0];
    if (!targetQuery) {
      return message.reply('❌ Veuillez mentionner un membre ou spécifier son ID.\n> Exemple : `+drag @Membre` ou `+drag 123456789012345678`');
    }

    const targetId = targetQuery.replace(/[<@!>]/g, '');
    let targetMember = message.mentions.members.first();
    if (!targetMember) {
      targetMember = message.guild.members.cache.get(targetId) || await message.guild.members.fetch(targetId).catch(() => null);
    }

    if (!targetMember) {
      return message.reply(`❌ Membre introuvable avec l'identifiant \`${targetQuery}\`.`);
    }

    // Vérification de la hiérarchie Sentinel (Protection contre le ciblage hiérarchique)
    const targetCheck = await canTargetMember(message.member, targetMember);
    if (!targetCheck.canTarget) {
      return message.reply(`❌ **Hiérarchie insuffisante** : ${targetCheck.reason}`);
    }

    if (!targetMember.voice?.channel) {
      return message.reply(`❌ **${targetMember.user.tag}** n'est actuellement connecté dans **aucun salon vocal**.`);
    }

    if (targetMember.voice.channel.id === authorVoice.id) {
      return message.reply(`ℹ️ **${targetMember.user.tag}** est déjà présent dans votre salon vocal (**${authorVoice.name}**).`);
    }

    const oldChannelName = targetMember.voice.channel.name;

    try {
      await targetMember.voice.setChannel(authorVoice, `Commande +drag exécutée par ${message.author.tag} (${message.author.id})`);
      return message.reply(`✅ **${targetMember.user.tag}** a été déplacé de **${oldChannelName}** vers votre salon **${authorVoice.name}**.`);
    } catch (err) {
      console.error('[+drag] Erreur :', err);
      return message.reply(`❌ Impossible de déplacer **${targetMember.user.tag}** (vérifiez les permissions du salon cible ou la hiérarchie).`);
    }
  }
};
