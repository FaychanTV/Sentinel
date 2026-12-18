// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ANTI-NUKE V2 & AUTO-HEAL (WEBSOCKET AUDIT LOG STREAM)
//  Remplace les requêtes REST intensives par Events.GuildAuditLogEntryCreate
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events, AuditLogEvent, PermissionFlagsBits, ChannelType, EmbedBuilder } = require('discord.js');
const logger = require('../../utils/logger');
const { getAntiRaidConfig, isWhitelisted, recordAntiRaidSanction } = require('../../data/antiraid.db');
const { sendSystemLog } = require('../../utils/systemLogger');
const shared = require('../../shared');

// Snapshots en mémoire des salons et rôles pour l'Auto-Heal
const channelSnapshots = new Map(); // channelId -> snapshot
const roleSnapshots = new Map();    // roleId -> snapshot

// Suivi des actions en fenêtre glissante (guildId:executorId:actionType -> Array<number>)
const actionTracker = new Map();

// Dédoublonnage des entrées audit log
const processedAuditEntries = new Set();

/**
 * Enregistre un instantané d'un salon pour restauration en cas de suppression
 */
function snapshotChannel(channel) {
  if (!channel || !channel.guild) return;

  // EXCLUSIONS CRITIQUES : Ne jamais snapshot les salons vocaux temporaires ni les tickets
  if (shared.tempVoiceChannels && shared.tempVoiceChannels.has(channel.id)) return;
  if (channel.name && channel.name.startsWith('ticket-')) return;

  channelSnapshots.set(channel.id, {
    id: channel.id,
    guildId: channel.guild.id,
    name: channel.name,
    type: channel.type,
    parentId: channel.parentId,
    position: channel.position,
    topic: channel.topic || null,
    nsfw: channel.nsfw || false,
    rateLimitPerUser: channel.rateLimitPerUser || 0,
    bitrate: channel.bitrate,
    userLimit: channel.userLimit,
    permissionOverwrites: channel.permissionOverwrites?.cache?.map(o => ({
      id: o.id,
      type: o.type,
      allow: o.allow.bitfield.toString(),
      deny: o.deny.bitfield.toString()
    })) || []
  });
}

/**
 * Enregistre un instantané d'un rôle pour restauration
 */
function snapshotRole(role) {
  if (!role || !role.guild || role.id === role.guild.id) return;
  roleSnapshots.set(role.id, {
    id: role.id,
    guildId: role.guild.id,
    name: role.name,
    color: role.color,
    hoist: role.hoist,
    position: role.position,
    permissions: role.permissions.bitfield.toString(),
    mentionable: role.mentionable
  });
}

/**
 * Initialise les snapshots au démarrage du bot pour tous les serveurs
 */
function initSnapshots(client) {
  for (const guild of client.guilds.cache.values()) {
    initSnapshotsForGuild(guild);
  }
}

/**
 * Initialise ou rafraîchit les snapshots pour un serveur spécifique
 */
function initSnapshotsForGuild(guild) {
  if (!guild || !guild.channels) return;
  for (const channel of guild.channels.cache.values()) {
    snapshotChannel(channel);
  }
  for (const role of guild.roles.cache.values()) {
    snapshotRole(role);
  }
}

/**
 * Retire un salon des snapshots (utilisé lors de la fermeture normale de tickets)
 */
function removeChannelSnapshot(channelId) {
  channelSnapshots.delete(channelId);
}

/**
 * Traite une action critique détectée via WebSocket Audit Log
 */
async function handleCriticalAction(entry, guild, client, actionType, targetName = '') {
  if (!entry || !entry.executorId || !guild) return;

  // Dédoublonnage d'ID d'entrée audit log
  if (processedAuditEntries.has(entry.id)) return;
  processedAuditEntries.add(entry.id);
  if (processedAuditEntries.size > 2000) {
    const first = processedAuditEntries.values().next().value;
    processedAuditEntries.delete(first);
  }

  const executorId = entry.executorId;
  const botId = client?.user?.id;

  // 1. IMMUNITÉ DU BOT & MULTI-INSTANCES : Ignorer les actions effectuées par le bot lui-même
  if (executorId === botId || executorId === client?.user?.id) return;

  // 2. VERROU DU SYSTÈME DE TEMPLATES : Pause de l'Anti-Nuke pendant la reconstruction
  if (shared.rebuildingGuilds && shared.rebuildingGuilds.has(guild.id)) {
    logger.debug(`[AntiNukeV2] Action ignorée car le serveur ${guild.name} est en cours de reconstruction template.`);
    return;
  }

  const config = await getAntiRaidConfig(botId, guild.id);
  if (!config.enabled || !config.antinuke_enabled) return;

  const executorMember = await guild.members.fetch(executorId).catch(() => null);
  if (executorMember && await isWhitelisted(executorMember, config, 'antinuke')) {
    return; // Auteur autorisé
  }

  const now = Date.now();
  const trackerKey = `${guild.id}:${executorId}:${actionType}`;

  if (!actionTracker.has(trackerKey)) {
    actionTracker.set(trackerKey, []);
  }

  // Fenêtre glissante dynamique configurée par le serveur (défaut: 10 secondes)
  const windowSec = config.antinuke_window_sec || 10;
  const windowMs = windowSec * 1000;
  const timestamps = actionTracker.get(trackerKey).filter(t => now - t < windowMs);
  timestamps.push(now);
  actionTracker.set(trackerKey, timestamps);

  // Détermination du seuil (limite individualisée par action ou seuil global)
  let threshold = config.antinuke_max_actions || 3;
  const limits = config.antinuke_limits || {};

  if (actionType === 'Suppression de Salon' && limits.channels_delete > 0) {
    threshold = limits.channels_delete;
  } else if (actionType === 'Création de Salon' && limits.channels_create > 0) {
    threshold = limits.channels_create;
  } else if (actionType === 'Suppression de Rôle' && limits.roles_delete > 0) {
    threshold = limits.roles_delete;
  } else if (actionType === 'Création de Rôle' && limits.roles_create > 0) {
    threshold = limits.roles_create;
  } else if (actionType === 'Bannissement de Membre' && limits.bans > 0) {
    threshold = limits.bans;
  } else if (actionType === 'Expulsion de Membre' && limits.kicks > 0) {
    threshold = limits.kicks;
  } else if (actionType === 'Suppression d\'Emoji/Sticker' && limits.emojis_delete > 0) {
    threshold = limits.emojis_delete;
  }

  if (timestamps.length >= threshold) {
    actionTracker.delete(trackerKey);

    const action = config.antinuke_action || 'strip_roles';
    const executorTag = entry.executor?.tag || executorMember?.user?.tag || executorId;

    logger.security(`🚨 [AntiNukeV2] Dépassement de seuil pour ${executorTag} sur ${guild.name} (Action: ${actionType}, Seuil: ${timestamps.length}/${threshold} en ${windowSec}s) !`);

    // 1. Application de la sanction anti-nuke
    let sanctionApplied = '';
    if (action === 'ban' && guild.members.me?.permissions.has(PermissionFlagsBits.BanMembers)) {
      await guild.members.ban(executorId, {
        reason: `Sentinel Anti-Nuke : Seuil critique dépassé (${actionType})`,
        deleteMessageSeconds: 86400
      }).catch(e => logger.error(`[AntiNuke] Échec du ban :`, e.message));
      sanctionApplied = 'Bannissement définitif (Ban)';
    } else if (action === 'kick' && executorMember && executorMember.kickable) {
      await executorMember.kick(`Sentinel Anti-Nuke : Seuil critique dépassé (${actionType})`)
        .catch(e => logger.error(`[AntiNuke] Échec du kick :`, e.message));
      sanctionApplied = 'Expulsion immédiate (Kick)';
    } else {
      // 'strip_roles' par défaut
      if (executorMember) {
        const safeRoles = executorMember.roles.cache.filter(r => r.id === guild.id || !r.editable);
        await executorMember.roles.set(safeRoles, `Sentinel Anti-Nuke : Révocation des rôles (${actionType})`)
          .catch(e => logger.error(`[AntiNuke] Échec strip_roles :`, e.message));
        sanctionApplied = 'Révocation immédiate de tous les rôles administratifs (Demote)';
        logger.security(`🛡️ [AntiNukeV2] Strip roles appliqué à ${executorTag} (${executorId}) sur ${guild.name}.`);
      }
    }

    // 2. Centralisation de la sanction dans MySQL guild_sanctions
    await recordAntiRaidSanction({
      client,
      guild,
      targetId: executorId,
      targetTag: executorTag,
      type: action === 'strip_roles' ? 'strip_roles' : action,
      reason: `Anti-Nuke V2 : ${actionType} excessif (${timestamps.length}/${threshold} en ${windowSec}s)`
    });

    // 3. Journalisation d'alerte dans alert_channel_id ou système
    const alertData = {
      title: '🚨 ATTAQUE ANTI-NUKE DÉTECTÉE & NEUTRALISÉE',
      description:
        `• **Auteur malveillant :** <@${executorId}> (\`${executorTag}\`)\n` +
        `• **Action détectée :** ${actionType} excessif (\`${timestamps.length}/${threshold}\` en \`${windowSec}s\`)\n` +
        `• **Cible récente :** \`${targetName}\`\n` +
        `• **Contre-mesure appliquée :** **${sanctionApplied}**`,
      color: '#ED4245'
    };

    if (config.alert_channel_id) {
      const alertChan = guild.channels.cache.get(config.alert_channel_id);
      if (alertChan && alertChan.isTextBased()) {
        const embed = new EmbedBuilder()
          .setTitle(alertData.title)
          .setDescription(alertData.description)
          .setColor(alertData.color || '#ED4245')
          .setTimestamp();
        await alertChan.send({ embeds: [embed] }).catch(() => {});
      }
    }
    await sendSystemLog(guild, 'security', alertData).catch(() => {});
  }
}

/**
 * Enregistre les écouteurs Anti-Nuke V2 et Auto-Heal sur l'instance du client Discord
 * 
 * @param {import('discord.js').Client} client 
 */
function registerAntiNukeV2(client) {
  // Snapshot initial des serveurs dès qu'ils sont prêts
  client.on(Events.ClientReady, () => {
    initSnapshots(client);
  });

  // Maintien à jour des snapshots lors des créations/modifications
  client.on(Events.ChannelCreate, (channel) => snapshotChannel(channel));
  client.on(Events.ChannelUpdate, (_, newCh) => snapshotChannel(newCh));
  client.on(Events.RoleCreate, (role) => snapshotRole(role));
  client.on(Events.RoleUpdate, (_, newRole) => snapshotRole(newRole));

  // ── AUTO-HEAL : Restauration automatique d'un salon supprimé ────────────────
  client.on(Events.ChannelDelete, async (channel) => {
    const guild = channel.guild;
    if (!guild) return;

    // A. Ignorer si reconstruction template en cours
    if (shared.rebuildingGuilds && shared.rebuildingGuilds.has(guild.id)) return;

    // B. Ignorer si c'est un salon vocal temporaire
    if (shared.tempVoiceChannels && shared.tempVoiceChannels.has(channel.id)) {
      channelSnapshots.delete(channel.id);
      return;
    }

    // C. Ignorer si c'est un ticket (par nom ou vérification MySQL)
    if (channel.name && channel.name.startsWith('ticket-')) {
      channelSnapshots.delete(channel.id);
      return;
    }
    try {
      const { getTicket } = require('../../data/tickets.db');
      const ticketData = await getTicket(channel.id);
      if (ticketData) {
        channelSnapshots.delete(channel.id);
        return; // Ticket en fermeture ou supprimé normalement
      }
    } catch (_) {}

    const botId = client.user?.id;
    const config = await getAntiRaidConfig(botId, guild.id);

    if (config.enabled && config.antinuke_enabled && config.auto_restore_channels) {
      const snap = channelSnapshots.get(channel.id);
      if (snap) {
        try {
          const created = await guild.channels.create({
            name: snap.name,
            type: snap.type,
            parent: snap.parentId,
            position: snap.position,
            topic: snap.topic,
            nsfw: snap.nsfw,
            rateLimitPerUser: snap.rateLimitPerUser,
            bitrate: snap.bitrate,
            userLimit: snap.userLimit,
            permissionOverwrites: snap.permissionOverwrites?.map(o => ({
              id: o.id,
              allow: BigInt(o.allow),
              deny: BigInt(o.deny)
            })) || [],
            reason: 'Sentinel Anti-Nuke : Auto-Heal restauration automatique'
          });

          snapshotChannel(created);
          logger.security(`🛡️ [AutoHeal] Salon #${snap.name} (${created.id}) restauré automatiquement sur ${guild.name}.`);
        } catch (err) {
          logger.error(`[AutoHeal] Impossible de restaurer le salon #${snap.name} :`, err.message);
        }
      }
    }
  });

  // ── AUTO-HEAL : Restauration automatique d'un rôle supprimé ─────────────────
  client.on(Events.RoleDelete, async (role) => {
    const guild = role.guild;
    if (!guild) return;

    // A. Ignorer si reconstruction template en cours
    if (shared.rebuildingGuilds && shared.rebuildingGuilds.has(guild.id)) return;

    const botId = client.user?.id;
    const config = await getAntiRaidConfig(botId, guild.id);

    if (config.enabled && config.antinuke_enabled && config.auto_restore_roles) {
      const snap = roleSnapshots.get(role.id);
      if (snap) {
        try {
          const created = await guild.roles.create({
            name: snap.name,
            color: snap.color,
            hoist: snap.hoist,
            position: snap.position,
            permissions: BigInt(snap.permissions),
            mentionable: snap.mentionable,
            reason: 'Sentinel Anti-Nuke : Auto-Heal restauration de rôle'
          });

          snapshotRole(created);
          logger.security(`🛡️ [AutoHeal] Rôle @${snap.name} (${created.id}) restauré automatiquement sur ${guild.name}.`);
        } catch (err) {
          logger.error(`[AutoHeal] Impossible de restaurer le rôle @${snap.name} :`, err.message);
        }
      }
    }
  });

  // ── STREAM WEBSOCKET AUDIT LOGS (0 APPEL HTTP REST) ─────────────────────────
  if (Events.GuildAuditLogEntryCreate) {
    client.on(Events.GuildAuditLogEntryCreate, async (auditEntry, guild) => {
      try {
        if (!auditEntry || auditEntry.executorId === client.user?.id) return;

        const { action, target, targetId } = auditEntry;

        switch (action) {
          case AuditLogEvent.ChannelDelete:
            await handleCriticalAction(auditEntry, guild, client, 'Suppression de Salon', target?.name || targetId);
            break;

          case AuditLogEvent.ChannelCreate:
            await handleCriticalAction(auditEntry, guild, client, 'Création de Salon', target?.name || targetId);
            break;

          case AuditLogEvent.RoleDelete:
            await handleCriticalAction(auditEntry, guild, client, 'Suppression de Rôle', target?.name || targetId);
            break;

          case AuditLogEvent.RoleCreate:
            await handleCriticalAction(auditEntry, guild, client, 'Création de Rôle', target?.name || targetId);
            break;

          case AuditLogEvent.MemberBanAdd:
            await handleCriticalAction(auditEntry, guild, client, 'Bannissement de Membre', target?.tag || targetId);
            break;

          case AuditLogEvent.MemberKick:
            await handleCriticalAction(auditEntry, guild, client, 'Expulsion de Membre', target?.tag || targetId);
            break;

          case AuditLogEvent.WebhookCreate: {
            const config = await getAntiRaidConfig(client.user?.id, guild.id);
            if (!config.enabled || !config.antinuke_enabled) break;
            if (config.antinuke_block_webhooks === 0) break;
            const executor = await guild.members.fetch(auditEntry.executorId).catch(() => null);
            if (executor && await isWhitelisted(executor, config, 'antinuke')) break;

            // Auto-suppression immédiate du webhook pirate
            if (targetId) {
              try {
                const webhooks = await guild.fetchWebhooks().catch(() => null);
                const badWebhook = webhooks?.get(targetId);
                if (badWebhook) {
                  await badWebhook.delete('Sentinel Anti-Nuke : Webhook non autorisé').catch(() => {});
                  logger.security(`🛡️ [AntiNukeV2] Webhook non autorisé #${target?.name || targetId} supprimé sur ${guild.name}.`);
                }
              } catch (_) {}
            }
            await handleCriticalAction(auditEntry, guild, client, 'Création de Webhook', target?.name || targetId);
            break;
          }

          case AuditLogEvent.BotAdd: {
            const config = await getAntiRaidConfig(client.user?.id, guild.id);
            if (!config.enabled || !config.antinuke_enabled) break;
            if (config.antinuke_block_bots === 0) break;
            const executor = await guild.members.fetch(auditEntry.executorId).catch(() => null);
            if (executor && await isWhitelisted(executor, config, 'antinuke')) break;

            // Auto-ban immédiat du bot introduit sans autorisation
            if (targetId) {
              const addedBot = await guild.members.fetch(targetId).catch(() => null);
              if (addedBot && addedBot.bannable) {
                await addedBot.ban({ reason: 'Sentinel Anti-Nuke : Bot non autorisé' }).catch(() => {});
                logger.security(`🛡️ [AntiNukeV2] Bot non autorisé <@${targetId}> banni immédiatement sur ${guild.name}.`);
              }
            }
            await handleCriticalAction(auditEntry, guild, client, 'Ajout de Bot non autorisé', target?.tag || targetId);
            break;
          }

          case AuditLogEvent.EmojiDelete:
          case AuditLogEvent.StickerDelete: {
            const config = await getAntiRaidConfig(client.user?.id, guild.id);
            if (!config.enabled || !config.antinuke_enabled || !config.antinuke_protect_emojis) break;
            await handleCriticalAction(auditEntry, guild, client, 'Suppression d\'Emoji/Sticker', target?.name || targetId);
            break;
          }

          case AuditLogEvent.GuildUpdate: {
            const config = await getAntiRaidConfig(client.user?.id, guild.id);
            if (!config.enabled || !config.antinuke_enabled || !config.antinuke_protect_guild_update) break;
            await handleCriticalAction(auditEntry, guild, client, 'Modification Serveur', guild.name);
            break;
          }

          case AuditLogEvent.MemberRoleUpdate: {
            const config = await getAntiRaidConfig(client.user?.id, guild.id);
            if (!config.enabled || !config.antinuke_enabled || !config.antinuke_protect_member_roles) break;
            const executor = await guild.members.fetch(auditEntry.executorId).catch(() => null);
            if (executor && await isWhitelisted(executor, config, 'antinuke')) break;

            const addedChanges = (auditEntry.changes || []).filter(c => c.key === '$add' && Array.isArray(c.new));
            const dangerousPerms = [
              PermissionFlagsBits.Administrator,
              PermissionFlagsBits.ManageGuild,
              PermissionFlagsBits.ManageRoles,
              PermissionFlagsBits.ManageChannels,
              PermissionFlagsBits.BanMembers,
              PermissionFlagsBits.KickMembers,
              PermissionFlagsBits.ManageWebhooks
            ];

            const dangerousRoleIds = [];
            for (const change of addedChanges) {
              for (const roleObj of change.new) {
                const role = guild.roles.cache.get(roleObj.id);
                if (role && dangerousPerms.some(p => role.permissions.has(p))) {
                  dangerousRoleIds.push(role.id);
                }
              }
            }

            if (dangerousRoleIds.length > 0 && targetId) {
              const targetMember = await guild.members.fetch(targetId).catch(() => null);
              if (targetMember) {
                await targetMember.roles.remove(dangerousRoleIds, 'Sentinel Anti-Nuke : Attribution de rôle sensible non autorisée').catch(() => {});
              }
              logger.security(`🛡️ [AntiNukeV2] Attribution de rôle(s) sensible(s) bloquée par ${auditEntry.executor?.tag || auditEntry.executorId} sur ${guild.name}.`);
              await handleCriticalAction(auditEntry, guild, client, 'Attribution Rôle Sensible', target?.tag || targetId);
            }
            break;
          }

          default:
            break;
        }
      } catch (err) {
        logger.error('[AntiNukeV2] Erreur traitement GuildAuditLogEntryCreate :', err);
      }
    });
  }
}

module.exports = {
  registerAntiNukeV2,
  snapshotChannel,
  snapshotRole,
  initSnapshots,
  initSnapshotsForGuild,
  removeChannelSnapshot
};
