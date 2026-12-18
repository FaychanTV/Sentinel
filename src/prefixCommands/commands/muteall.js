// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +muteall
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');
const { hasCommandPermission } = require('../../utils/permissions');
const { canTargetMember } = require('../../utils/hierarchyCheck');

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

module.exports = {
  name: 'muteall',
  description: 'Rend muet (Serveur Mute) tous les membres du salon vocal de l\'auteur en respectant la hiérarchie',

  async execute(message, args, client) {
    const allowed = await hasCommandPermission(message.member, 'muteall');
    if (!allowed) {
      return message.reply("❌ Vous n'avez pas la permission d'exécuter la commande **`+muteall`**.");
    }

    const authorVoice = message.member.voice?.channel;
    if (!authorVoice) {
      return message.reply('❌ Vous devez être connecté dans un **salon vocal** pour utiliser cette commande.');
    }

    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !botMember.permissions.has(PermissionFlagsBits.MuteMembers)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Rendre les membres muets**).');
    }

    const membersInVoice = [...authorVoice.members.values()];
    const isOwner = (message.author.id === message.guild.ownerId);

    let mutedCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    const progressMsg = await message.reply(`🔇 Mute serveur en cours pour les membres de **${authorVoice.name}**...`);

    for (const member of membersInVoice) {
      // 1. Ne pas mute l'auteur de la commande
      if (member.id === message.author.id) continue;

      // 2. Ne pas mute les bots (optionnel mais propre)
      if (member.user.bot) continue;

      // 3. VÉRIFICATION DE LA HIÉRARCHIE (Protection contre le ciblage hiérarchique) :
      const targetCheck = await canTargetMember(message.member, member);
      if (!targetCheck.canTarget) {
        skippedCount++;
        continue;
      }

      // 4. Vérifier la hiérarchie du bot lui-même
      if (member.roles.highest.comparePositionTo(botMember.roles.highest) >= 0) {
        skippedCount++;
        continue;
      }

      // 5. Ignorer si déjà muet serveur
      if (member.voice?.serverMute) {
        continue;
      }

      try {
        await member.voice.setMute(true, `Commande +muteall exécutée par ${message.author.tag} (${message.author.id})`);
        mutedCount++;
      } catch (err) {
        failedCount++;
      }

      await sleep(150);
    }

    const summaryText = `🔇 **Résultat du mute vocal dans ${authorVoice.name} :**\n` +
                        `> • **${mutedCount}** membre(s) rendu(s) muet(s).\n` +
                        (skippedCount > 0 ? `> • **${skippedCount}** membre(s) ignoré(s) (rôle supérieur ou égal à l'auteur / hiérarchie).\n` : '') +
                        (failedCount > 0 ? `> • ⚠️ **${failedCount}** échec(s) technique(s).\n` : '');

    await progressMsg.edit(summaryText).catch(() => message.channel.send(summaryText));
  }
};
