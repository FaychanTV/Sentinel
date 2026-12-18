const { Events, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const logger = require('../utils/logger');
const db = require('../data/db');
const { createWelcomeBanner } = require('../utils/canvasGenerator');
const { getGuildSettings } = require('../utils/guildSettingsCache');

/**
 * Enregistre l'événement guildMemberAdd pour l'attribution automatique de rôle (Auto-Role)
 * et l'envoi du message de bienvenue avec bannière Canvas.
 */
function registerGuildMemberAdd(client) {
  client.on(Events.GuildMemberAdd, async (member) => {
    logger.debug(`[GuildMemberAdd] Nouveau membre arrivé : ${member.user.tag} sur le serveur ${member.guild.name}`);

    // ── PROTECTION ACTIVE ANTI-RAID & CAPTCHA (V2) ───────────────────────────
    try {
      const { handleJoinProtection } = require('../features/antiraid/joinProtection.service');
      const intercepted = await handleJoinProtection(member, client);
      if (intercepted) {
        // Le membre a été intercepté (Kick, Ban, Quarantaine ou Captcha en attente)
        // On interrompt immédiatement le flux (pas de bannière de bienvenue ni d'auto-role)
        return;
      }
    } catch (antiRaidErr) {
      logger.error('[AntiRaid] Erreur lors de la protection des arrivées :', antiRaidErr);
    }

    if (!member.user.bot && !member.pending) {
      try {
        const { syncRolesFromSimilarGuild } = require('../services/similarGuildRoleSync.service');
        await syncRolesFromSimilarGuild(member, client);
      } catch (roleSyncErr) {
        logger.error(`[SimilarGuildRoleSync] Erreur de synchronisation pour ${member.user.tag} :`, roleSyncErr.message);
      }
    }

    // ── Compteur Stat Channels : arrivées 24h ─────────────────────────────────
    try {
      const { incrementArrivalCount } = require('../utils/statChannelsManager');
      incrementArrivalCount(member.guild.id);
    } catch (_) { /* non-bloquant */ }

    // ── Archivage local de l'utilisateur dans SITE/data/users/<id>/ ─────────────
    try {
      const { archiveDiscordUser } = require('../services/userArchiver.service');
      archiveDiscordUser(member, { guildId: member.guild.id, guildName: member.guild.name }).catch(() => {});
    } catch (_) {}

    // 1. Attribution du Rôle Automatique (Auto-Role)
    try {
      const roleQueue = require('../utils/roleQueue');
      const { syncMemberVoiceChannels } = require('../utils/roleVoiceSync');
      const template = await getGuildSettings(member.guild.id);
      const autoRoleSettings = template?.settings?.auto_role;

      if (autoRoleSettings && autoRoleSettings.enabled === false) {
        logger.info(`[Auto-Role] Auto-role désactivé par configuration pour ${member.guild.name}.`);
        return;
      }

      // ── A. CAS PARTICULIER : GESTION DES BOTS ──────────────────────────────
      if (member.user.bot) {
        let botRole = null;

        // 1. Recherche par bot_role_id direct
        if (autoRoleSettings?.bot_role_id) {
          botRole = member.guild.roles.cache.get(autoRoleSettings.bot_role_id);
        }

        // 2. Recherche par clé de rôle (ex: 'default_bot')
        if (!botRole) {
          const defaultBotKey = autoRoleSettings?.default_bot_role_key || 'default_bot';
          const botRoleConfig = template?.roles?.find(
            r => r.key === defaultBotKey || r.default_bot === true
          );
          if (botRoleConfig) {
            botRole = member.guild.roles.cache.find(r => r.name.toLowerCase() === botRoleConfig.name.toLowerCase());
          }
        }

        // 3. Recherche de repli par nom de rôle ("Bot" ou "Bots")
        if (!botRole) {
          botRole = member.guild.roles.cache.find(r => ['bot', 'bots'].includes(r.name.toLowerCase()));
        }

        if (botRole) {
          await roleQueue.addRole(member, botRole, 'Auto-Role Bot à l\'arrivée');
          logger.info(`[Auto-Role Bot] Rôle "${botRole.name}" mis en file d'attente pour le bot ${member.user.tag}`);
        } else {
          logger.debug(`[Auto-Role Bot] Aucun rôle dédié aux bots configuré pour ${member.guild.name}.`);
        }

        // Synchronisation vocale pour le bot si nécessaire
        await syncMemberVoiceChannels(member).catch(() => {});
        return; // Ne pas exécuter la logique d'auto-role des membres humains
      }

      // ── B. CAS DES MEMBRES HUMAINS : SUPPORT ONBOARDING / SCREENING DISCORD ──
      if (member.pending) {
        logger.info(`[Auto-Role] ${member.user.tag} est en attente de validation du règlement/screening (pending: true). Attribution du rôle différée.`);
        return; // L'attribution sera effectuée lors de l'événement guildMemberUpdate dès acceptation du règlement
      }

      // ── C. ATTRIBUTION DU RÔLE MEMBRE CLASSIQUE ─────────────────────────────
      let roleName = 'Membre'; // Valeur par défaut demandée
      let targetRole = null;

      if (autoRoleSettings?.default_role_id) {
        targetRole = member.guild.roles.cache.get(autoRoleSettings.default_role_id);
      }

      if (!targetRole && template) {
        const defaultRoleKey = autoRoleSettings?.default_role_key || 'default_membre';
        const defaultRole = template.roles?.find(
          r => r.key === defaultRoleKey || r.default_membre === true
        );
        if (defaultRole) {
          roleName = defaultRole.name;
        }
      }

      if (!targetRole) {
        targetRole = member.guild.roles.cache.find(r => r.name.toLowerCase() === roleName.toLowerCase());
      }

      if (targetRole) {
        await roleQueue.addRole(member, targetRole, 'Auto-Role d\'Arrivée');
        logger.info(`[Auto-Role] Rôle "${targetRole.name}" mis en file d'attente pour ${member.user.tag}`);
      } else {
        logger.warn(`[Auto-Role] Rôle de membre "${roleName}" introuvable sur le serveur.`);
      }

      // Synchronisation immédiate des salons vocaux selon les rôles du membre
      await syncMemberVoiceChannels(member).catch(() => {});
    } catch (error) {
      logger.error(`[Auto-Role] Erreur lors de l'attribution du rôle à ${member.user.tag} :`, error.message);
    }

    // 2. Message de Bienvenue Personnalisé (Components V2 + Bannière Canvas)
    try {
      const { findChannelByBehavior } = require('../utils/channelResolver');
      const channel = await findChannelByBehavior(member.guild, 'welcome_channel');
      if (channel) {
        if (channel.isTextBased()) {
          // Génération de la bannière Canvas
          let attachment = null;
          try {
            const bannerBuffer = await createWelcomeBanner(member);
            attachment = new AttachmentBuilder(bannerBuffer, { name: 'welcome-banner.png' });
          } catch (canvasErr) {
            logger.error('[Welcome] Erreur génération Canvas :', canvasErr.message);
          }

          const container = { type: 17, components: [] };
          
          // Recherche d'un émoji personnalisé pour le logo du serveur
          const logoEmoji = member.guild.emojis.cache.find(
            e => e.name.toLowerCase().includes('umbra') || e.name.toLowerCase().includes('logo')
          );
          const emojiPrefix = logoEmoji ? `<:${logoEmoji.name}:${logoEmoji.id}>` : '🌌';
          const guildNameUpper = member.guild.name.toUpperCase();

          // En-tête avec le nom du serveur
          container.components.push({
            type: 10,
            content: `${emojiPrefix} **【 ${guildNameUpper} 】**`
          });
          
          // Barre de séparation sous l'en-tête (Divider)
          container.components.push({ type: 14, spacing: 2, divider: true });

          // Message et mention avec le nom du serveur
          container.components.push({
            type: 10,
            content: `Bienvenue à toi sur ${member.guild.name}, ${member} !\n` +
                     `Prenez place et installez-vous confortablement. Que l'ombre vous guide.`
          });

          // Barre de séparation et média Canvas si disponible
          if (attachment) {
            container.components.push({ type: 14, spacing: 2, divider: true });
            container.components.push({
              type: 12,
              items: [
                {
                  media: {
                    url: 'attachment://welcome-banner.png'
                  }
                }
              ]
            });
          }

          const sendOptions = {
            components: [container],
            flags: 32768
          };
          if (attachment) {
            sendOptions.files = [attachment];
          }

          await channel.send(sendOptions);
          logger.info(`[Welcome] Message de bienvenue avec bannière Canvas envoyé pour ${member.user.tag}`);
        } else {
          logger.warn('[Welcome] Salon de bienvenue configuré mais non-textuel.');
        }
      }
      } catch (welcomeErr) {
        logger.error(`[Welcome] Erreur lors de l'envoi du message de bienvenue :`, welcomeErr.message);
      }

    // 3. Log d'arrivée dans la catégorie MEMBERS
    try {
      const { sendGuildLog } = require('../utils/systemLogger');
      const accountCreatedAt = Math.floor(member.user.createdTimestamp / 1000);
      await sendGuildLog(client, member.guild, 'MEMBERS', {
        title: '📥 Nouveau Membre Rejoint',
        color: '#57F287',
        thumbnail: { url: member.user.displayAvatarURL({ dynamic: true }) },
        targetId: member.id,
        description:
          `• **Membre :** ${member} (\`${member.user.tag}\`)\n` +
          `• **ID Membre :** \`${member.id}\`\n` +
          `• **Compte créé le :** <t:${accountCreatedAt}:f> (<t:${accountCreatedAt}:R>)\n` +
          `• **Total membres :** \`${member.guild.memberCount}\``,
        footer: { text: `Arrivée • ${member.user.tag}` }
      });
    } catch (logErr) {
      logger.error('[GuildMemberAdd] Erreur log membres :', logErr.message);
    }
  });
}

module.exports = registerGuildMemberAdd;
