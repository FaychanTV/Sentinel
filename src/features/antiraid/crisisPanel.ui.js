// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : PANNEAU DE CRISE & COMMANDES D'URGENCE (CRISIS PANEL)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  PermissionFlagsBits,
  MessageFlags,
  ChannelType
} = require('discord.js');
const router = require('../../core/router');
const logger = require('../../utils/logger');
const { getAntiRaidConfig, updateAntiRaidConfig, recordAntiRaidSanction, getAntiRaidState, setAntiRaidState, deleteAntiRaidState } = require('../../data/antiraid.db');

// Stockage des comptes identifiés dans la vague de raid en cours (guildId -> Set d'IDs)
const raidWaveAccounts = new Map();

// Sauvegarde des permissions des salons textuels avant confinement (guildId -> Map(channelId -> overwriteData))
const savedLockdownPermissions = new Map();

/**
 * Enregistre un compte comme faisant partie de la vague de raid
 */
function recordRaidWaveAccount(guildId, userId) {
  if (!raidWaveAccounts.has(guildId)) {
    raidWaveAccounts.set(guildId, new Set());
  }
  const set = raidWaveAccounts.get(guildId);
  set.add(userId);

  // Nettoyage automatique des comptes de la vague après 1 heure
  setTimeout(() => {
    set.delete(userId);
    if (set.size === 0) raidWaveAccounts.delete(guildId);
  }, 60 * 60 * 1000);
}

/**
 * Génère le payload d'alerte et le Panneau de Crise
 * 
 * @param {import('discord.js').Guild} guild 
 * @param {Object} details 
 * @returns {Object} Payload Discord
 */
function generateCrisisPanelPayload(guild, details = {}) {
  const count = details.count || (raidWaveAccounts.get(guild.id)?.size || 0);
  const timeWindow = details.timeWindow || 10;
  const reason = details.reason || 'Afflux anormal et massif de nouvelles arrivées simultanées';

  const embed = new EmbedBuilder()
    .setColor('#ED4245')
    .setTitle('🚨 ALERTE MAXIMALE — VAGUE DE RAID DÉTECTÉE')
    .setDescription(
      `Sentinel a détecté une activité critique et coordonnée sur **${guild.name}** !\n\n` +
      `• **📊 Débit détecté :** \`${count} arrivées\` en moins de \`${timeWindow} secondes\`\n` +
      `• **⚠️ Motif d'alerte :** ${reason}\n` +
      `• **🕒 Horodatage :** <t:${Math.floor(Date.now() / 1000)}:T> (<t:${Math.floor(Date.now() / 1000)}:R>)\n\n` +
      `🛡️ **CONTRÔLE D'URGENCE DU SERVEUR :**\n` +
      `Utilisez les boutons ci-dessous pour déployer les contre-mesures actives :`
    )
    .addFields(
      {
        name: '🔨 Vague de Bans',
        value: 'Bannit instantanément tous les comptes suspects récents et purge leurs messages.',
        inline: true
      },
      {
        name: '⏸️ Pause Invitations',
        value: 'Bloque toutes les invitations pour stopper net l\'afflux de nouveaux membres.',
        inline: true
      },
      {
        name: '🔐 Captcha Strict',
        value: 'Force la vérification Captcha obligatoire pour 100% des nouveaux membres (1h).',
        inline: true
      },
      {
        name: '🔒 Confinement (Lockdown)',
        value: 'Interdit l\'envoi de messages à @everyone et active le slowmode de crise.',
        inline: true
      },
      {
        name: '🔓 Déconfinement',
        value: 'Restaure exactement les permissions des salons d\'avant le confinement.',
        inline: true
      }
    )
    .setFooter({ text: 'Sentinel Active Defense • Panneau de Crise Administrateur' })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('antiraid:ban_wave')
      .setLabel('Bannir la Vague')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔨'),
    new ButtonBuilder()
      .setCustomId('antiraid:toggle_invites')
      .setLabel('Pause Invitations')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('⏸️'),
    new ButtonBuilder()
      .setCustomId('antiraid:force_captcha')
      .setLabel('Forcer Captcha (1h)')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('🔐'),
    new ButtonBuilder()
      .setCustomId('antiraid:lockdown')
      .setLabel('Confinement (Lockdown)')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🔒'),
    new ButtonBuilder()
      .setCustomId('antiraid:unlock')
      .setLabel('Déconfinement')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🔓')
  );

  return {
    embeds: [embed],
    components: [row]
  };
}

// ── ENREGISTREMENT DANS COMPONENT ROUTER ──────────────────────────────────────

// 1. Bouton : Bannir la vague de raid
router.register('antiraid:ban_wave', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const guild = interaction.guild;
  const accounts = raidWaveAccounts.get(guild.id);

  if (!accounts || accounts.size === 0) {
    return await interaction.editReply({
      content: 'ℹ️ Aucun compte actif n\'est actuellement consigné dans la vague de raid récente.'
    });
  }

  let banned = 0;
  let failed = 0;

  for (const userId of Array.from(accounts)) {
    try {
      await guild.members.ban(userId, {
        reason: `Sentinel Anti-Raid : Banni via le Panneau de Crise par ${interaction.user.tag}`,
        deleteMessageSeconds: 86400 // Purge 24h
      });
      await recordAntiRaidSanction({
        client: interaction.client,
        guild,
        targetId: userId,
        type: 'ban',
        reason: `Sentinel Anti-Raid : Banni via le Panneau de Crise par ${interaction.user.tag}`
      });
      banned++;
    } catch (_) {
      failed++;
    }
  }

  raidWaveAccounts.delete(guild.id);
  logger.security(`[CrisisPanel] 🔨 Vague de bans exécutée par ${interaction.user.tag} sur ${guild.name} : ${banned} bannis, ${failed} échecs.`);

  return await interaction.editReply({
    content: `✅ **Vague de Bans exécutée avec succès !**\n• **${banned}** compte(s) banni(s) avec purge des messages 24h.\n• ${failed > 0 ? `⚠️ ${failed} échec(s) de bannissement.` : '0 échec.'}`
  });
});

// 2. Bouton : Mettre en pause ou réactiver les invitations
router.register('antiraid:toggle_invites', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const guild = interaction.guild;
  try {
    const isCurrentlyDisabled = guild.features?.includes('INVITES_DISABLED');
    const newState = !isCurrentlyDisabled;

    if (typeof guild.disableInvites === 'function') {
      await guild.disableInvites(newState);
    } else if (typeof guild.edit === 'function' && guild.features) {
      await guild.edit({
        features: newState
          ? Array.from(new Set([...guild.features, 'INVITES_DISABLED']))
          : guild.features.filter(f => f !== 'INVITES_DISABLED')
      });
    } else {
      return await interaction.editReply({
        content: '⚠️ La gestion native de pause des invitations n\'est pas supportée sur ce serveur Discord.'
      });
    }

    logger.security(`[CrisisPanel] Invitations ${newState ? 'suspendues' : 'réactivées'} par ${interaction.user.tag} sur ${guild.name}.`);
    return await interaction.editReply({
      content: `✅ **Invitations serveur ${newState ? 'mises en pause ⏸️' : 'réactivées ▶️'} avec succès !**`
    });
  } catch (err) {
    logger.error('[CrisisPanel] Erreur pause invitations :', err);
    return await interaction.editReply({
      content: `❌ Impossible de modifier le statut des invitations : ${err.message}`
    });
  }
});

// 3. Bouton : Forcer le Captcha pendant 1 heure
router.register('antiraid:force_captcha', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const guild = interaction.guild;
  const botId = interaction.client?.user?.id;

  await updateAntiRaidConfig(botId, guild.id, { captcha_mode: 'always' });

  // Reprogrammer le retour automatique en 'smart' après 1h
  setTimeout(async () => {
    await updateAntiRaidConfig(botId, guild.id, { captcha_mode: 'smart' });
    logger.security(`[CrisisPanel] Fin du forçage Captcha sur ${guild.name} (retour en mode 'smart').`);
  }, 60 * 60 * 1000);

  logger.security(`[CrisisPanel] Captcha forcé en mode 'always' (1h) par ${interaction.user.tag} sur ${guild.name}.`);

  return await interaction.editReply({
    content: '✅ **Mode Captcha forcé sur `ALWAYS` pour une durée de 1 heure.** Tous les nouveaux arrivants devront impérativement valider le code visuel.'
  });
});

// 4. Bouton : Confinement (Lockdown)
router.register('antiraid:lockdown', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const guild = interaction.guild;
  const botId = interaction.client?.user?.id;
  const config = await getAntiRaidConfig(botId, guild.id);

  const slowmode = config.emergency_slowmode_sec || 15;
  const everyoneRole = guild.roles.everyone;

  if (!savedLockdownPermissions.has(guild.id)) {
    savedLockdownPermissions.set(guild.id, new Map());
  }
  const backupMap = savedLockdownPermissions.get(guild.id);

  let lockedCount = 0;
  const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText);

  const serializableBackup = {};
  for (const [, channel] of textChannels) {
    try {
      const currentOverwrite = channel.permissionOverwrites.cache.get(everyoneRole.id);
      const allowBit = currentOverwrite?.allow?.bitfield || 0n;
      const denyBit = currentOverwrite?.deny?.bitfield || 0n;
      const rateLimit = channel.rateLimitPerUser || 0;

      backupMap.set(channel.id, {
        allow: allowBit,
        deny: denyBit,
        rateLimitPerUser: rateLimit
      });
      serializableBackup[channel.id] = {
        allow: allowBit.toString(),
        deny: denyBit.toString(),
        rateLimitPerUser: rateLimit
      };

      // Verrouiller SendMessages et appliquer le slowmode d'urgence
      await channel.permissionOverwrites.edit(everyoneRole, {
        SendMessages: false
      }, { reason: `Sentinel Anti-Raid : Confinement d'urgence par ${interaction.user.tag}` });

      if (slowmode > 0 && channel.rateLimitPerUser < slowmode) {
        await channel.setRateLimitPerUser(slowmode, 'Sentinel Anti-Raid : Slowmode d\'urgence');
      }

      lockedCount++;
    } catch (_) {}
  }

  await setAntiRaidState(interaction.client?.user?.id, guild.id, 'lockdown_backup', serializableBackup);

  logger.security(`[CrisisPanel] 🔒 Confinement activé sur ${guild.name} (${lockedCount} salons verrouillés) par ${interaction.user.tag}.`);

  return await interaction.editReply({
    content: `🔒 **Confinement d'urgence activé sur ${lockedCount} salon(s) textuel(s) !**\nL'envoi de messages est bloqué pour @everyone et le slowmode (${slowmode}s) est appliqué.`
  });
});

// 5. Bouton : Déconfinement (Unlock)
router.register('antiraid:unlock', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const guild = interaction.guild;
  let backupMap = savedLockdownPermissions.get(guild.id);

  // Fallback persistant depuis MySQL si le bot a redémarré pendant le confinement
  if (!backupMap) {
    const persisted = await getAntiRaidState(interaction.client?.user?.id, guild.id, 'lockdown_backup');
    if (persisted && typeof persisted === 'object') {
      backupMap = new Map();
      for (const [chId, data] of Object.entries(persisted)) {
        backupMap.set(chId, {
          allow: BigInt(data.allow || '0'),
          deny: BigInt(data.deny || '0'),
          rateLimitPerUser: Number(data.rateLimitPerUser || 0)
        });
      }
    }
  }

  const everyoneRole = guild.roles.everyone;
  let restoredCount = 0;

  const textChannels = guild.channels.cache.filter(c => c.type === ChannelType.GuildText);

  for (const [, channel] of textChannels) {
    try {
      const backup = backupMap?.get(channel.id);

      if (backup) {
        // Restaurer les permissions exactes d'origine
        await channel.permissionOverwrites.edit(everyoneRole, {
          SendMessages: (backup.deny & PermissionFlagsBits.SendMessages) ? false : ((backup.allow & PermissionFlagsBits.SendMessages) ? true : null)
        }, { reason: `Sentinel Anti-Raid : Fin de confinement par ${interaction.user.tag}` });

        await channel.setRateLimitPerUser(backup.rateLimitPerUser || 0, 'Sentinel Anti-Raid : Fin de confinement');
      } else {
        // Fallback propre
        await channel.permissionOverwrites.edit(everyoneRole, {
          SendMessages: null
        }).catch(() => {});
      }

      restoredCount++;
    } catch (_) {}
  }

  savedLockdownPermissions.delete(guild.id);
  await deleteAntiRaidState(interaction.client?.user?.id, guild.id, 'lockdown_backup');
  logger.security(`[CrisisPanel] 🔓 Confinement levé sur ${guild.name} (${restoredCount} salons restaurés) par ${interaction.user.tag}.`);

  return await interaction.editReply({
    content: `🔓 **Déconfinement terminé avec succès !** Les permissions et slowmodes d'origine ont été restaurés sur **${restoredCount}** salon(s).`
  });
});

module.exports = {
  generateCrisisPanelPayload,
  recordRaidWaveAccount,
  raidWaveAccounts
};
