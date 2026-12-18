// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +snipe
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { EmbedBuilder } = require('discord.js');
const { getSnipe } = require('../snipeManager');

module.exports = {
  name: 'snipe',
  description: 'Affiche le contenu, l\'auteur et l\'heure du dernier message supprimé dans le salon actuel',

  async execute(message, args, client) {
    // TODO: Insérer la vérification des permissions ici

    try {
      const data = getSnipe(message.channel.id);

      if (!data) {
        return message.reply('❌ **Aucun message récemment supprimé** n\'a été trouvé dans ce salon.');
      }

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setAuthor({
          name: data.author ? `${data.author.tag} (${data.author.id})` : 'Utilisateur inconnu',
          iconURL: data.author?.displayAvatarURL
        })
        .setDescription(data.content || '*[Message sans contenu texte]*')
        .addFields(
          {
            name: '⏱️ Supprimé',
            value: `<t:${Math.floor(data.deletedAt / 1000)}:R> *(envoyé <t:${Math.floor(data.createdAt / 1000)}:R>)*`,
            inline: true
          }
        )
        .setFooter({ text: `Salon : #${message.channel.name}` })
        .setTimestamp(data.deletedAt);

      if (data.attachments && data.attachments.length > 0) {
        embed.setImage(data.attachments[0]);
        if (data.attachments.length > 1) {
          embed.addFields({
            name: '📎 Fichiers joints',
            value: data.attachments.map((url, idx) => `[Fichier ${idx + 1}](${url})`).join(' • ')
          });
        }
      }

      await message.reply({ embeds: [embed] });

    } catch (err) {
      console.error('[+snipe] Erreur :', err);
      await message.reply('❌ Une erreur est survenue lors de la récupération du message supprimé.');
    }
  }
};
