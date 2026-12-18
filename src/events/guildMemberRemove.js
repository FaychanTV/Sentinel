const { Events, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const logger = require('../utils/logger');
const { createLeaveBanner } = require('../utils/canvasGenerator');
const { getGuildSettings } = require('../utils/guildSettingsCache');

/**
 * Enregistre l'événement guildMemberRemove pour l'envoi d'un message de départ avec bannière Canvas.
 */
function registerGuildMemberRemove(client) {
  client.on(Events.GuildMemberRemove, async (member) => {
    logger.debug(`[GuildMemberRemove] Un membre est parti : ${member.user.tag} du serveur ${member.guild.name}`);

    try {
      const { findChannelByBehavior } = require('../utils/channelResolver');
      const channel = await findChannelByBehavior(member.guild, 'leave_channel');
      if (channel) {
        if (channel.isTextBased()) {
          // Génération de la bannière dynamique de départ
          const bannerBuffer = await createLeaveBanner(member);
          const attachment = new AttachmentBuilder(bannerBuffer, { name: 'leave-banner.png' });

          const container = { type: 17, components: [] };
          
          const logoEmoji = member.guild.emojis.cache.find(
            e => e.name.toLowerCase().includes('umbra') || e.name.toLowerCase().includes('logo')
          );
          const emojiPrefix = logoEmoji ? `<:${logoEmoji.name}:${logoEmoji.id}>` : '👋';

          // En-tête avec le nom du serveur
          container.components.push({
            type: 10,
            content: `${emojiPrefix} **【 D É P A R T   D E   ${member.guild.name.toUpperCase()} 】**`
          });
          
          // Barre de séparation sous l'en-tête (Divider)
          container.components.push({ type: 14, spacing: 2, divider: true });

          // Message de départ avec le nom du serveur
          container.components.push({
            type: 10,
            content: `**${member.user.username}** a quitté **${member.guild.name}**.\n` +
                     `Nous lui souhaitons une bonne continuation dans ses futures aventures.`
          });

          // Barre de séparation entre le texte et la bannière
          container.components.push({ type: 14, spacing: 2, divider: true });

          // Ajout du composant Galerie de Médias (type 12) imbriqué directement dans le conteneur
          container.components.push({
            type: 12,
            items: [
              {
                media: {
                  url: 'attachment://leave-banner.png'
                }
              }
            ]
          });

          await channel.send({
            components: [container],
            files: [attachment],
            flags: 32768
          });
          logger.info(`[Leave] Message de départ (Components V2 + Canvas) envoyé pour ${member.user.tag}`);
        } else {
          logger.warn('[Leave] Salon de départ configuré mais non-textuel.');
        }
      }

        // Nettoyage des salons vocaux du membre qui a quitté
        const { syncMemberVoiceChannels } = require('../utils/roleVoiceSync');
        await syncMemberVoiceChannels(member).catch(() => {});
      } catch (leaveErr) {
        logger.error(`[Leave] Erreur lors de l'envoi du message de départ :`, leaveErr.message);
      }

    // Log de départ dans la catégorie MEMBERS
    try {
      const { sendGuildLog } = require('../utils/systemLogger');
      await sendGuildLog(client, member.guild, 'MEMBERS', {
        title: '🚪 Membre Parti du Serveur',
        color: '#ED4245',
        thumbnail: { url: member.user?.displayAvatarURL({ dynamic: true }) },
        targetId: member.id,
        description:
          `• **Membre :** ${member.user?.tag || member.id} (<@${member.id}>)\n` +
          `• **ID Membre :** \`${member.id}\`\n` +
          `• **Total membres restant :** \`${member.guild.memberCount}\``,
        footer: { text: `Départ • ${member.user?.tag || member.id}` }
      });
    } catch (logErr) {
      logger.error('[GuildMemberRemove] Erreur log membres :', logErr.message);
    }
  });
}

module.exports = registerGuildMemberRemove;
