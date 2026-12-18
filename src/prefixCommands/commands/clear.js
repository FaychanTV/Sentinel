// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +clear [nombre]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { PermissionFlagsBits } = require('discord.js');

module.exports = {
  name: 'clear',
  description: 'Supprime le nombre de messages spécifié dans le salon actuel (max 100)',

  async execute(message, args, client) {
    // TODO: Insérer la vérification des permissions ici

    // Vérification des permissions Discord natives du bot
    const botMember = message.guild.members.me || await message.guild.members.fetchMe().catch(() => null);
    if (!botMember || !message.channel.permissionsFor(botMember).has(PermissionFlagsBits.ManageMessages)) {
      return message.reply('❌ Je ne possède pas la permission Discord requise (**Gérer les messages**) dans ce salon.');
    }

    const countRaw = args[0];
    const amount = parseInt(countRaw, 10);

    if (isNaN(amount) || amount < 1 || amount > 100) {
      return message.reply('❌ Veuillez spécifier un nombre valide de messages à supprimer compris entre **1** et **100**.\n> Exemple : `+clear 25`');
    }

    try {
      // Supprimer d'abord le message de commande (+clear ...) pour ne pas le compter dans les messages à effacer
      await message.delete().catch(() => {});

      // bulkDelete avec filtre automatique des messages datant de plus de 14 jours (deuxième paramètre: true)
      const deleted = await message.channel.bulkDelete(amount, true);

      // Envoi du log de modération centralisé V2
      try {
        const { sendGuildLog } = require('../../utils/systemLogger');
        await sendGuildLog(client, message.guild, 'MODERATION', {
          title: '🧹 Purge de Messages (+clear)',
          color: '#E67E22',
          thumbnail: { url: message.author.displayAvatarURL({ dynamic: true }) },
          targetId: message.author.id,
          description:
            `• **Modérateur :** ${message.author} (\`${message.author.tag}\`)\n` +
            `• **ID Modérateur :** \`${message.author.id}\`\n` +
            `• **Salon purgé :** ${message.channel} (\`#${message.channel.name}\`)\n` +
            `• **Messages supprimés :** \`${deleted.size}\`\n` +
            `• **Nombre demandé :** \`${amount}\``,
          footer: { text: `Clear • ${message.author.tag}` }
        });
      } catch (_) {}

      const confirmMsg = await message.channel.send(`🧹 **${deleted.size}** message(s) supprimé(s) avec succès.`);
      
      // Auto-suppression du message de confirmation après 4 secondes
      setTimeout(() => {
        confirmMsg.delete().catch(() => {});
      }, 4000);

    } catch (err) {
      console.error('[+clear] Erreur :', err);
      return message.channel.send('❌ Une erreur est survenue lors de la suppression des messages (les messages de plus de 14 jours ne peuvent pas être supprimés en masse).');
    }
  }
};
