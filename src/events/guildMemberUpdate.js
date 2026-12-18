const logger = require('../utils/logger');
const { addSubscription, getActiveSubscription } = require('../data/subscriptionsDb');

const MAIN_GUILD_ID = process.env.SERVER_ID;
const ROLE_PREMIUM = process.env.ROLE_PREMIUM;
const ROLE_GOLD = process.env.ROLE_GOLD;

const { syncMemberVoiceChannels } = require('../utils/roleVoiceSync');

function registerGuildMemberUpdateEvent(client) {
  client.on('guildMemberUpdate', async (oldMember, newMember) => {
    // 1. Support Onboarding / Screening Discord (Passage de pending: true à pending: false)
    if (oldMember.pending && !newMember.pending) {
      logger.info(`[GuildMemberUpdate] Le membre ${newMember.user.tag} a validé le règlement/screening Discord.`);
      if (!newMember.user.bot) {
        try {
          const { syncRolesFromSimilarGuild } = require('../services/similarGuildRoleSync.service');
          await syncRolesFromSimilarGuild(newMember);
        } catch (roleSyncErr) {
          logger.error(`[SimilarGuildRoleSync] Erreur de synchronisation pour ${newMember.user.tag} :`, roleSyncErr.message);
        }
      }
      try {
        const roleQueue = require('../utils/roleQueue');
        const { getGuildSettings } = require('../utils/guildSettingsCache');
        const template = await getGuildSettings(newMember.guild.id);
        const autoRoleSettings = template?.settings?.auto_role;

        if (!autoRoleSettings || autoRoleSettings.enabled !== false) {
          let roleName = 'Membre';
          let targetRole = null;

          if (autoRoleSettings?.default_role_id) {
            targetRole = newMember.guild.roles.cache.get(autoRoleSettings.default_role_id);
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
            targetRole = newMember.guild.roles.cache.find(r => r.name.toLowerCase() === roleName.toLowerCase());
          }

          if (targetRole) {
            await roleQueue.addRole(newMember, targetRole, 'Auto-Role Onboarding/Screening validé');
            logger.info(`[Auto-Role] Rôle "${targetRole.name}" attribué avec succès à ${newMember.user.tag} suite au screening.`);
          } else {
            logger.warn(`[Auto-Role] Rôle de membre "${roleName}" introuvable sur le serveur ${newMember.guild.name}.`);
          }

          // Synchronisation vocale post-attribution
          await syncMemberVoiceChannels(newMember).catch(() => {});
        }
      } catch (err) {
        logger.error(`[GuildMemberUpdate] Erreur lors de l'attribution de l'auto-rôle post-screening pour ${newMember.user.tag} :`, err.message);
      }
    }

    // 2. Détection de changements de rôles ou de pseudo pour la synchronisation vocale automatique
    const rolesChanged = oldMember.roles.cache.size !== newMember.roles.cache.size ||
      !oldMember.roles.cache.every(r => newMember.roles.cache.has(r.id));
    const nicknameChanged = oldMember.displayName !== newMember.displayName;

    if (rolesChanged || nicknameChanged) {
      logger.debug(`[GuildMemberUpdate] Changement détecté pour ${newMember.user.tag} (rôles: ${rolesChanged}, pseudo: ${nicknameChanged}). Synchronisation vocale...`);
      await syncMemberVoiceChannels(newMember);
    }

    // 3. Archivage local de l'utilisateur dans SITE/data/users/<id>/
    try {
      const { archiveDiscordUser } = require('../services/userArchiver.service');
      archiveDiscordUser(newMember, { guildId: newMember.guild.id, guildName: newMember.guild.name }).catch(() => {});
    } catch (_) {}
  });
}

module.exports = registerGuildMemberUpdateEvent;
