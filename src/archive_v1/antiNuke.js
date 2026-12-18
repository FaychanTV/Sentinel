const { Events, AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const { checkLimitExceeded, getAntiNukeSettings, isBypassed } = require('../utils/antiNukeTracker');
const { sendSystemLog } = require('../utils/systemLogger');
const logger = require('../utils/logger');

// Dédoublonnage global en mémoire des Audit Log IDs traités (sécurité multi-instances SEC-08)
const processedAuditLogIds = new Set();

function isAuditLogAlreadyProcessed(entryId) {
  if (!entryId) return false;
  if (processedAuditLogIds.has(entryId)) {
    return true; // Déjà traité par une autre instance de bot active
  }
  processedAuditLogIds.add(entryId);
  if (processedAuditLogIds.size > 1000) {
    const firstVal = processedAuditLogIds.values().next().value;
    processedAuditLogIds.delete(firstVal);
  }
  return false;
}

/**
 * Récupère l'exécuteur d'une action récente dans les Audit Logs avec dédoublonnage multi-instances.
 * 
 * @param {Guild} guild 
 * @param {number} auditLogType 
 * @param {string} targetId 
 * @returns {Promise<User|null>}
 */
async function getExecutorFromAuditLog(guild, auditLogType, targetId = null) {
  if (!guild.members?.me?.permissions?.has(PermissionFlagsBits.ViewAuditLog)) {
    logger.warn(`[AntiNuke] Impossible de lire les Audit Logs pour le serveur ${guild.name} (Permission manquante)`);
    return null;
  }

  try {
    const auditLogs = await guild.fetchAuditLogs({ limit: 5, type: auditLogType });
    const entries = [...auditLogs.entries.values()];
    
    // Trouver l'entrée correspondante (la plus récente, dans les 10 dernières secondes)
    const matchedEntry = entries.find(entry => {
      const isRecent = (Date.now() - entry.createdTimestamp) < 10000;
      if (!isRecent) return false;
      if (targetId && entry.target?.id !== targetId) return false;
      return true;
    });

    if (!matchedEntry) return null;

    // Sécurité SEC-08 : Dédoublonnage multi-instances pour éviter les doubles comptages
    if (isAuditLogAlreadyProcessed(matchedEntry.id)) {
      return null;
    }

    return matchedEntry.executor;
  } catch (err) {
    logger.error(`[AntiNuke] Erreur lors de la récupération des logs d'audit (${auditLogType}) :`, err.message);
  }
  return null;
}

module.exports = (client) => {
  // ── BRANCHEMENT DU MOTEUR WEBSOCKET ANTI-NUKE V2 & AUTO-HEAL ───────────────
  try {
    const { registerAntiNukeV2 } = require('../features/antiraid/antiNukeV2.service');
    registerAntiNukeV2(client);
  } catch (err) {
    logger.error('[AntiNuke] Erreur initialisation AntiNukeV2 :', err);
  }

  // 1. Détection des Bans excessifs
  client.on(Events.GuildBanAdd, async (ban) => {
    const guild = ban.guild;
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.MemberBanAdd, ban.user.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'bans');
    }
  });

  // 2. Détection des Kicks excessifs
  client.on(Events.GuildMemberRemove, async (member) => {
    const guild = member.guild;
    // On cherche si un kick récent cible ce membre spécifique
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.MemberKick, member.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'kicks');
    }
  });

  // 3. Détection des créations excessives de salons
  client.on(Events.ChannelCreate, async (channel) => {
    const guild = channel.guild;
    if (!guild) return;
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.ChannelCreate, channel.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'channels_create');
    }
  });

  // 4. Détection des suppressions excessives de salons
  client.on(Events.ChannelDelete, async (channel) => {
    const guild = channel.guild;
    if (!guild) return;
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.ChannelDelete, channel.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'channels_delete');
    }
  });

  // 5. Détection des créations excessives de rôles
  client.on(Events.GuildRoleCreate, async (role) => {
    const guild = role.guild;
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.RoleCreate, role.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'roles_create');
    }
  });

  // 6. Détection des suppressions excessives de rôles
  client.on(Events.GuildRoleDelete, async (role) => {
    const guild = role.guild;
    const executor = await getExecutorFromAuditLog(guild, AuditLogEvent.RoleDelete, role.id);
    if (executor) {
      await checkLimitExceeded(guild, executor, 'roles_delete');
    }
  });

  // 7. Détection d'invitation de Bots non autorisés
  client.on(Events.GuildMemberAdd, async (member) => {
    if (!member.user.bot) return;

    const guild = member.guild;
    const settings = await getAntiNukeSettings(guild.id);
    
    // Si le blocage de bots est activé
    if (settings.enabled && settings.limits.bots) {
      const inviter = await getExecutorFromAuditLog(guild, AuditLogEvent.BotAdd, member.id);
      if (inviter) {
        const inviterMember = await guild.members.fetch(inviter.id).catch(() => null);
        
        // Si l'inviteur n'est pas whitelisté
        if (inviterMember && !isBypassed(guild, inviterMember, settings)) {
          logger.warn(`🚨 [AntiNuke] Bot non autorisé invité par ${inviter.tag}. Sanction en cours...`);
          
          let botBanned = false;
          let inviterPunished = false;
          let punishmentApplied = 'Aucune (Permissions insuffisantes)';

          // Banning the newly invited bot
          if (member.bannable) {
            await member.ban({ reason: 'Bouclier Anti-Nuke : Bot non autorisé' }).catch(() => null);
            botBanned = true;
          }

          // Punishing the inviter
          const reasonText = `Bouclier Anti-Nuke : Invitation de bot non autorisé (${member.user.tag})`;
          try {
            if (settings.action === 'ban') {
              if (inviterMember.bannable) {
                await inviterMember.ban({ reason: reasonText });
                punishmentApplied = '🚫 Banni définitivement';
                inviterPunished = true;
              }
            } else if (settings.action === 'kick') {
              if (inviterMember.kickable) {
                await inviterMember.kick(reasonText);
                punishmentApplied = '🚪 Expulsé du serveur';
                inviterPunished = true;
              }
            } else {
              // Demote
              const botHighestRole = guild.members.me.roles.highest;
              const rolesToRemove = inviterMember.roles.cache.filter(role => 
                role.id !== guild.roles.everyone.id && 
                role.comparePositionTo(botHighestRole) < 0 &&
                !role.managed
              );

              if (rolesToRemove.size > 0) {
                await inviterMember.roles.remove(rolesToRemove, reasonText);
                punishmentApplied = `🛡️ Rôles retirés (${rolesToRemove.size} rôles)`;
                inviterPunished = true;
              } else {
                punishmentApplied = '⚠️ Aucun rôle à retirer';
              }
            }
          } catch (punishErr) {
            logger.error(`[AntiNuke] Erreur lors de la punition de l'inviteur de bot :`, punishErr.message);
            punishmentApplied = `❌ Erreur : ${punishErr.message}`;
          }

          // Envoi du log système
          await sendSystemLog(guild, 'log_serveur', {
            title: '🛡️ Anti-Nuke : Bot bloqué',
            color: '#e74c3c',
            description: `⚠️ **Tentative d'intrusion** : Un bot non autorisé a été introduit sur le serveur.\n\n` +
                        `👤 **Inviteur :** ${inviter} (${inviter.tag})\n` +
                        `🤖 **Bot invité :** ${member.user} (${member.user.tag})\n` +
                        `🛡️ **Statut du Bot :** ${botBanned ? '🚫 Banni immédiatement' : '⚠️ Non banni (Droits insuffisants)'}\n` +
                        `⚡ **Sanction inviteur :** **${punishmentApplied}**\n` +
                        `🆔 **ID Inviteur :** \`${inviter.id}\``
          });

          // Alerte DM propriétaire
          try {
            const owner = await guild.members.fetch(guild.ownerId);
            if (owner) {
              await owner.send({
                embeds: [
                  new EmbedBuilder()
                    .setTitle(`🚨 ALERTE SÉCURITÉ — Bot Intercepté sur ${guild.name}`)
                    .setDescription(`Un bot non autorisé a été invité par l'un de vos membres et a été intercepté par le système Anti-Nuke.`)
                    .setColor('#ED4245')
                    .addFields(
                      { name: '👤 Inviteur', value: `${inviter.tag} (\`${inviter.id}\`)`, inline: true },
                      { name: '🤖 Bot Invité', value: `${member.user.tag} (\`${member.id}\`)`, inline: true },
                      { name: '🛡️ Sanction Inviteur', value: `**${punishmentApplied}**`, inline: true }
                    )
                    .setFooter({ text: 'Gary\'s Umbra • Bouclier Anti-Nuke' })
                    .setTimestamp()
                ]
              });
            }
          } catch (dmErr) {
            logger.warn(`[AntiNuke] Impossible de DM l'owner pour bot bloqué :`, dmErr.message);
          }
        }
      }
    }
  });

  // 8. Détection Anti-Lien (Blocage de tous les liens ou par préfixes/liens spécifiques)
  const { checkAndFilterMessageLinks } = require('../utils/antiLink');
  client.on(Events.MessageCreate, async (message) => {
    await checkAndFilterMessageLinks(message, false);
  });
};
