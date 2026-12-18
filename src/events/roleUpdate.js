// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT ROLE_UPDATE — Protection contre l'Élévation de Privilèges
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events, AuditLogEvent, PermissionFlagsBits, PermissionsBitField } = require('discord.js');
const { getAntiRaidConfig, isWhitelisted, recordAntiRaidSanction } = require('../data/antiraid.db');
const { sendSystemLog } = require('../utils/systemLogger');
const logger = require('../utils/logger');

// Permissions sensibles à haute surveillance
const SENSITIVE_PERMISSIONS = [
  { flag: PermissionFlagsBits.Administrator, name: 'ADMINISTRATOR' },
  { flag: PermissionFlagsBits.ManageGuild, name: 'MANAGE_GUILD' },
  { flag: PermissionFlagsBits.ManageRoles, name: 'MANAGE_ROLES' },
  { flag: PermissionFlagsBits.ManageChannels, name: 'MANAGE_CHANNELS' },
  { flag: PermissionFlagsBits.BanMembers, name: 'BAN_MEMBERS' },
  { flag: PermissionFlagsBits.KickMembers, name: 'KICK_MEMBERS' },
  { flag: PermissionFlagsBits.ManageWebhooks, name: 'MANAGE_WEBHOOKS' }
];

// Cache anti-boucle pour ne pas re-déclencher l'anti-nuke lors de la restauration automatique
const revertingRoles = new Set();

module.exports = (client) => {
  client.on(Events.GuildRoleUpdate, async (oldRole, newRole) => {
    const guild = newRole.guild;
    if (!guild) return;

    // Si nous sommes déjà en train de rétablir ce rôle, ignorer
    if (revertingRoles.has(newRole.id)) {
      revertingRoles.delete(newRole.id);
      return;
    }

    // Vérifier si des permissions sensibles ont été ajoutées
    const addedSensitivePerms = [];
    for (const { flag, name } of SENSITIVE_PERMISSIONS) {
      if (!oldRole.permissions.has(flag) && newRole.permissions.has(flag)) {
        addedSensitivePerms.push(name);
      }
    }

    if (addedSensitivePerms.length === 0) return;

    try {
      const config = await getAntiRaidConfig(client.user?.id, guild.id);
      if (!config || !config.enabled || !config.antinuke_enabled) return;

      // 1. Récupérer l'auteur de la modification dans les Audit Logs
      if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

      const auditLogs = await guild.fetchAuditLogs({ limit: 5, type: AuditLogEvent.RoleUpdate }).catch(() => null);
      if (!auditLogs) return;

      const now = Date.now();
      const entry = auditLogs.entries.find(e =>
        e.target?.id === newRole.id &&
        (now - e.createdTimestamp) < 10000
      );

      if (!entry || !entry.executor) return;
      const executor = entry.executor;
      if (executor.id === client.user.id) return; // Le bot lui-même

      // 2. Vérifier si l'auteur est whitelisté ou propriétaire
      const executorMember = await guild.members.fetch(executor.id).catch(() => null);
      if (!executorMember) return;
      if (await isWhitelisted(executorMember, config, 'antinuke')) {
        logger.debug(`[RoleUpdate] Élévation de privilèges autorisée pour ${newRole.name} par ${executor.tag}`);
        return;
      }

      logger.warn(`🚨 [RoleUpdate] Élévation de privilèges suspecte détectée sur le rôle "${newRole.name}" par ${executor.tag} (Permissions: ${addedSensitivePerms.join(', ')})`);

      // 3. Réinitialiser immédiatement le rôle à ses anciennes permissions
      revertingRoles.add(newRole.id);
      setTimeout(() => revertingRoles.delete(newRole.id), 6000);
      let reverted = false;
      try {
        await newRole.setPermissions(
          oldRole.permissions,
          `Bouclier Anti-Nuke : Révocation élévation de privilèges non autorisée par ${executor.tag}`
        );
        reverted = true;
        logger.security(`[RoleUpdate] Permissions du rôle "${newRole.name}" restaurées avec succès.`);
      } catch (revErr) {
        logger.error(`[RoleUpdate] Impossible de restaurer les permissions du rôle :`, revErr.message);
      }

      // 4. Sanctionner l'exécuteur (Strip roles par défaut ou action configurée)
      const action = config.antinuke_action || 'strip_roles';
      if (action === 'ban' && guild.members.me.permissions.has(PermissionFlagsBits.BanMembers)) {
        await guild.members.ban(executor.id, { reason: 'Sentinel Anti-Nuke : Élévation de privilèges non autorisée' }).catch(() => {});
      } else if (action === 'kick' && executorMember.kickable) {
        await executorMember.kick('Sentinel Anti-Nuke : Élévation de privilèges non autorisée').catch(() => {});
      } else {
        const safeRoles = executorMember.roles.cache.filter(r => r.id === guild.id || !r.editable);
        await executorMember.roles.set(safeRoles, 'Sentinel Anti-Nuke : Révocation des rôles (Élévation de privilèges)').catch(() => {});
      }

      await recordAntiRaidSanction({
        client,
        guild,
        targetId: executor.id,
        targetTag: executor.tag,
        type: action === 'strip_roles' ? 'strip_roles' : action,
        reason: `Anti-Nuke V2 : Élévation de privilèges non autorisée sur ${newRole.name}`
      });

      // 5. Envoi du log de sécurité dans log_serveur
      await sendSystemLog(guild, 'log_serveur', {
        title: '🛡️ Anti-Nuke : Élévation de Privilèges Révoquée',
        color: '#e74c3c',
        thumbnail: { url: executor.displayAvatarURL({ dynamic: true }) },
        description: `⚠️ **Tentative d'élévation de permissions bloquée** : Un membre a tenté d'octroyer des privilèges sensibles à un rôle.\n\n` +
                    `• **Auteur de l'action :** ${executor} (\`${executor.tag}\` - \`${executor.id}\`)\n` +
                    `• **Rôle ciblé :** ${newRole} (\`${newRole.name}\` - \`${newRole.id}\`)\n` +
                    `• **Permissions sensibles ajoutées :** \`${addedSensitivePerms.join('`, `')}\`\n` +
                    `• **Restauration :** ${reverted ? '✅ Permissions immédiatement remises à l\'état initial' : '❌ Échec de la réinitialisation'}\n` +
                    `• **Sanction auteur :** \`${action.toUpperCase()}\``
      });

    } catch (err) {
      logger.error('[RoleUpdate] Erreur lors du traitement de sécurité :', err);
    }
  });
};
