// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : !s / !stats [@membre]
//  Génère la carte graphique des statistiques d'un membre (Image HD Canvas)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { AttachmentBuilder } = require('discord.js');
const { getUserStats } = require('../../features/stats/stats.service');
const { generateUserStatsCard } = require('../../features/stats/stats.canvas');

module.exports = {
  name: 'stats',
  aliases: ['s', 'stat'],
  description: 'Génère une carte graphique haute définition des statistiques d\'activité d\'un membre',

  async execute(message, args, client) {
    if (!message.guild) return;

    // Déterminer la cible : mention, ID ou l'auteur
    let targetUser = message.mentions.users.first();

    if (!targetUser && args[0]) {
      const rawId = args[0].replace(/[<@!>]/g, '');
      targetUser = await client.users.fetch(rawId).catch(() => null);
    }

    if (!targetUser) {
      targetUser = message.author;
    }

    const loadingMsg = await message.channel.send('⏳ *Génération de la carte de statistiques en cours...*').catch(() => null);

    try {
      // 1. Récupération des données
      const statsData = await getUserStats(message.guild, targetUser);

      if (!statsData) {
        if (loadingMsg) await loadingMsg.delete().catch(() => {});
        return message.reply('❌ Impossible de récupérer les statistiques pour ce membre.');
      }

      // 2. Rendu Canvas de l'image
      const imageBuffer = await generateUserStatsCard(statsData);
      const attachment = new AttachmentBuilder(imageBuffer, { name: `stats-${targetUser.id}.png` });

      // 3. Envoi du fichier image
      await message.reply({ files: [attachment] });

      if (loadingMsg) {
        await loadingMsg.delete().catch(() => {});
      }
    } catch (err) {
      console.error('[!stats] Erreur lors de la génération de la carte :', err);
      if (loadingMsg) await loadingMsg.delete().catch(() => {});
      return message.reply(`❌ Une erreur est survenue lors de la création de la carte : **${err.message}**`);
    }
  }
};
