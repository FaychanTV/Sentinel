// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +nick [@membre] [nouveau pseudo]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { hasCommandPermission } = require('../../utils/permissions');
const { canTargetMember } = require('../../utils/hierarchyCheck');

module.exports = {
  name: 'nick',
  description: 'Change le surnom d\'un membre sur le serveur',

  async execute(message, args, client) {
    const allowed = await hasCommandPermission(message.member, 'nick');
    if (!allowed) {
      return message.reply("❌ Vous n'avez pas la permission d'exécuter la commande **`+nick`**.");
    }

    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.ManageNicknames)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Gérer les pseudonymes**).');
    }

    if (args.length < 1) {
      return message.reply('❌ Utilisation : `+nick @Membre [nouveau pseudo]` (ou `+nick @Membre reset` pour réinitialiser)');
    }

    const targetQuery = args[0];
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

    // Vérification de la hiérarchie du bot
    if (botMember.roles.highest.comparePositionTo(targetMember.roles.highest) <= 0) {
      return message.reply('❌ Impossible de modifier le surnom de ce membre car son rôle le plus élevé est **supérieur ou égal au mien**.');
    }

    let newNickname = args.slice(1).join(' ').trim();
    if (!newNickname || newNickname.toLowerCase() === 'reset') {
      newNickname = null; // Réinitialisation au pseudo de base
    } else if (newNickname.length > 32) {
      return message.reply('❌ Le pseudonyme ne peut pas dépasser **32 caractères**.');
    }

    try {
      const oldNick = targetMember.displayName;
      await targetMember.setNickname(newNickname, `Commande +nick exécutée par ${message.author.tag} (${message.author.id})`);

      if (newNickname) {
        return message.reply(`✅ Le surnom de **${targetMember.user.tag}** a été changé de \`${oldNick}\` à **\`${newNickname}\`**.`);
      } else {
        return message.reply(`✅ Le surnom de **${targetMember.user.tag}** a été **réinitialisé** (nom d'origine : \`${targetMember.user.username}\`).`);
      }

    } catch (err) {
      console.error('[+nick] Erreur :', err);
      return message.reply(`❌ Impossible de modifier le surnom : ${err.message}`);
    }
  }
};
