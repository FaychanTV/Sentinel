// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : !topstats / !serverstats
//  Génère la carte graphique des Top Statistiques du serveur (Image HD Canvas)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { AttachmentBuilder } = require('discord.js');
const { getServerTopStats } = require('../../features/stats/stats.service');
const { generateServerTopStatsCard } = require('../../features/stats/stats.canvas');

module.exports = {
  name: 'topstats',
  aliases: ['serverstats', 'topstat'],
  description: 'Génère une carte graphique haute définition des Top Statistiques du serveur (Messages & Vocal)',

  async execute(message, args, client) {
    if (!message.guild) return;

    const loadingMsg = await message.channel.send('⏳ *Génération des statistiques du serveur en cours...*').catch(() => null);

    try {
      // 1. Récupération des données
      const topData = await getServerTopStats(message.guild);

      if (!topData) {
        if (loadingMsg) await loadingMsg.delete().catch(() => {});
        return message.reply('❌ Impossible de récupérer les statistiques du serveur.');
      }

      // 2. Rendu Canvas de l'image
      const imageBuffer = await generateServerTopStatsCard(topData);
      const attachment = new AttachmentBuilder(imageBuffer, { name: `topstats-${message.guild.id}.png` });

      // 3. Envoi de l'image
      await message.reply({ files: [attachment] });

      if (loadingMsg) {
        await loadingMsg.delete().catch(() => {});
      }
    } catch (err) {
      console.error('[!topstats] Erreur lors de la génération de la carte :', err);
      if (loadingMsg) await loadingMsg.delete().catch(() => {});
      return message.reply(`❌ Une erreur est survenue lors de la création de la carte : **${err.message}**`);
    }
  }
};
