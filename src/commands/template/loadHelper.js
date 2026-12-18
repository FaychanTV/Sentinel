// ─────────────────────────────────────────────────────────────────────────────
//  COMMAND / TEMPLATE : LOAD HELPER V2
//  Moteur de reconstruction avancé (4 modes, Auto-Backup, Anti-Nuke lock, Throttled Progress)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ChannelType,
  PermissionFlagsBits,
  MessageFlags,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle
} = require('discord.js');
const db = require('../../data/db');
const logger = require('../../utils/logger');
const shared = require('../../shared');
const { applyTemplateStructureToGuildSettings } = require('../../utils/guildSettingsCache');
const { generateGuildTemplateJson } = require('./exportHelper');

const PERM_MAPPING = {};
for (const [key, value] of Object.entries(PermissionFlagsBits)) {
  const screamingSnake = key.replace(/([A-Z]+)/g, '_$1').toUpperCase().replace(/^_+/, '');
  PERM_MAPPING[screamingSnake] = value;
}

function getPermissionsBitfield(permsArray) {
  let bitfield = 0n;
  if (!permsArray || !Array.isArray(permsArray)) return bitfield;
  for (const perm of permsArray) {
    const bit = PERM_MAPPING[perm.toUpperCase()];
    if (bit) {
      bitfield |= bit;
    }
  }
  return bitfield;
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function makeProgressBar(current, total, length = 12) {
  const percent = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
  const filled = Math.round(length * percent);
  const empty = length - filled;
  const bar = '█'.repeat(filled) + '░'.repeat(empty);
  return `[\`${bar}\`] **${Math.round(percent * 100)}%**`;
}

class ProgressTracker {
  constructor(interaction, templateName, mode) {
    this.interaction = interaction;
    this.templateName = templateName;
    this.mode = mode;
    this.lastEdit = 0;
    this.current = 0;
    this.total = 100;
    this.stage = 'Initialisation...';
  }

  async update(current, total, stage) {
    this.current = current;
    this.total = total;
    this.stage = stage;
    const now = Date.now();
    if (now - this.lastEdit > 1800) {
      this.lastEdit = now;
      await this.render();
    }
  }

  async render(isFinal = false, successNotice = null) {
    const modeLabels = {
      'full': '💥 Mode Complet (Wipe & Load)',
      'merge': '🔄 Mode Fusion (Sans destruction)',
      'roles_only': '🎭 Mode Rôles uniquement',
      'channels_only': '📁 Mode Salons uniquement'
    };

    const container = { type: 17, components: [] };
    container.components.push({
      type: 10,
      content:
        `### ${isFinal ? '✅ Déploiement du Template Terminé !' : `🏗️ Déploiement : ${this.templateName}`}\n\n` +
        `• **Mode sélectionné :** \`${modeLabels[this.mode] || this.mode}\`\n` +
        `• **Progression :** ${makeProgressBar(this.current, this.total)}\n` +
        `• **Action en cours :** ${this.stage}\n\n` +
        (successNotice ? `> ${successNotice}\n\n` : '') +
        `*Le bouclier Anti-Nuke est temporairement suspendu pour éviter les faux positifs.*`
    });

    if (isFinal) {
      container.components.push({ type: 14, spacing: 1, divider: true });
      const row = new ActionRowBuilder().addComponents(
        new ButtonBuilder()
          .setCustomId('template:return_hub')
          .setLabel('Hub Templates')
          .setEmoji('🏛️')
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId('btn_config_main_menu')
          .setLabel('Menu Principal')
          .setEmoji('⬅️')
          .setStyle(ButtonStyle.Secondary)
      );
      container.components.push(row.toJSON());
    }

    try {
      if (this.interaction.deferred || this.interaction.replied) {
        await this.interaction.editReply({
          components: [container],
          flags: 32768 | MessageFlags.Ephemeral
        }).catch(async () => {
          const embed = new EmbedBuilder()
            .setColor(isFinal ? '#00B894' : '#6C5CE7')
            .setTitle(isFinal ? '✅ Déploiement du Template Terminé !' : `🏗️ Déploiement : ${this.templateName}`)
            .setDescription(
              `• **Mode sélectionné :** \`${modeLabels[this.mode] || this.mode}\`\n` +
              `• **Progression :** ${makeProgressBar(this.current, this.total)}\n` +
              `• **Action en cours :** ${this.stage}\n\n` +
              (successNotice ? `> ${successNotice}\n` : '')
            )
            .setFooter({ text: 'Sentinel • Système de Templates V2' })
            .setTimestamp();
          await this.interaction.editReply({ embeds: [embed], components: [] }).catch(() => {});
        });
      }
    } catch (_) {}
  }
}

/**
 * Mappe les permissions overrides vers la nouvelle structure de rôles
 */
function buildChannelPermissionOverwrites(rawOverrides, rolesMap, guild) {
  if (!rawOverrides || typeof rawOverrides !== 'object') return [];
  const overwrites = [];

  for (const [targetName, perms] of Object.entries(rawOverrides)) {
    let targetId = null;
    if (targetName === 'everyone' || targetName === '@everyone') {
      targetId = guild.roles.everyone.id;
    } else {
      const lower = targetName.toLowerCase();
      const cleanTarget = lower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
      const roleObj = rolesMap.get(lower) || 
        rolesMap.get(cleanTarget) ||
        guild.roles.cache.find(r => {
          const rLower = r.name.toLowerCase();
          const rClean = rLower.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
          return rLower === lower || rLower.includes(lower) || rClean === cleanTarget || rClean.includes(cleanTarget);
        });
      targetId = roleObj?.id;
    }

    if (!targetId) continue;

    let allowBit = 0n;
    let denyBit = 0n;

    if (Array.isArray(perms)) {
      // Format simple [permName, bool]
      const [permName, allow] = perms;
      const bit = PERM_MAPPING[permName?.toUpperCase()];
      if (bit) {
        if (allow) allowBit |= bit;
        else denyBit |= bit;
      }
    } else if (typeof perms === 'object' && perms !== null) {
      if (perms.allowBitfield) allowBit = BigInt(perms.allowBitfield);
      else if (Array.isArray(perms.allow)) allowBit = getPermissionsBitfield(perms.allow);

      if (perms.denyBitfield) denyBit = BigInt(perms.denyBitfield);
      else if (Array.isArray(perms.deny)) denyBit = getPermissionsBitfield(perms.deny);
    }

    if (allowBit > 0n || denyBit > 0n) {
      overwrites.push({
        id: targetId,
        allow: allowBit,
        deny: denyBit
      });
    }
  }

  return overwrites;
}

/**
 * Exécute le chargement d'un template avec les 4 modes et l'auto-backup
 * 
 * @param {import('discord.js').Interaction} interaction 
 * @param {Object|string} templateData - Contenu JSON ou ID
 * @param {('full'|'merge'|'roles_only'|'channels_only')} [mode='merge']
 */
async function executeLoad(interaction, templateData, mode = 'merge') {
  const guild = interaction.guild;
  const botId = interaction.client?.user?.id || '';

  const sendNotice = async (msg) => {
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply({ content: msg, embeds: [], components: [] }).catch(() => {});
    }
    return await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
  };

  // ── SÉCURITÉ ADMINISTRATEUR ───────────────────────────────────────────────
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
    return await sendNotice('❌ **Permissions insuffisantes** : Vous devez posséder la permission `ADMINISTRATEUR` pour déployer un template.');
  }

  const botMember = guild.members.me || await guild.members.fetchMe().catch(() => null);
  if (!botMember?.permissions?.has(PermissionFlagsBits.Administrator)) {
    return await sendNotice('❌ **Permissions du bot insuffisantes** : Le bot doit posséder la permission `ADMINISTRATEUR` pour gérer salons et rôles.');
  }

  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral }).catch(() => {});
  }

  // ── CHARGEMENT DU CONTENU DU TEMPLATE ──────────────────────────────────────
  let parsedContent = null;
  let templateName = 'Template';

  if (typeof templateData === 'object' && templateData !== null) {
    parsedContent = templateData;
    templateName = parsedContent.serverName || parsedContent.name || 'Template';
  } else if (typeof templateData === 'string' && templateData.startsWith('official:')) {
    const filename = templateData.replace('official:', '');
    const fs = require('fs');
    const path = require('path');
    const filepath = path.join(__dirname, '..', '..', '..', 'json', 'templates', filename);
    if (!fs.existsSync(filepath)) {
      return await sendNotice('❌ Fichier de template officiel introuvable.');
    }
    try {
      parsedContent = JSON.parse(fs.readFileSync(filepath, 'utf8'));
      templateName = filename.replace('.json', '');
    } catch (parseErr) {
      return await sendNotice(`❌ Fichier JSON officiel corrompu : ${parseErr.message}`);
    }
  } else if (templateData === 'rollback') {
    // Restauration du dernier backup
    try {
      const [bRows] = await db.query(
        'SELECT backup_content FROM guild_template_backups WHERE (bot_id = ? OR bot_id = "") AND guild_id = ? ORDER BY created_at DESC LIMIT 1',
        [botId, guild.id]
      );
      if (!bRows || bRows.length === 0) {
        return await sendNotice('❌ Aucun backup de secours disponible pour ce serveur.');
      }
      parsedContent = JSON.parse(bRows[0].backup_content);
      templateName = `Backup de Secours (${guild.name})`;
    } catch (err) {
      logger.error('[Template Load] Erreur lecture backup :', err.message);
      return await sendNotice(`❌ Erreur d'accès à la base de données de backup : ${err.message}`);
    }
  } else {
    // Template utilisateur depuis MySQL
    try {
      const templateId = parseInt(templateData, 10);
      const [rows] = await db.query(
        'SELECT template_name, content FROM user_templates WHERE template_id = ? AND user_id = ?',
        [templateId, interaction.user.id]
      );
      if (!rows || rows.length === 0) {
        return await sendNotice('❌ Template personnel introuvable dans la base de données.');
      }
      parsedContent = JSON.parse(rows[0].content);
      templateName = rows[0].template_name;
    } catch (err) {
      logger.error('[Template Load] Erreur lecture template :', err.message);
      return await sendNotice(`❌ Erreur d'accès au template personnel : ${err.message}`);
    }
  }

  if (!parsedContent) {
    return await sendNotice('❌ Structure de template invalide ou vide.');
  }

  // ── VERROU ANTI-RAID V2 OBLIGATOIRE ───────────────────────────────────────
  shared.rebuildingGuilds.add(guild.id);
  logger.security(`[Template Load] Verrou Anti-Nuke activé sur ${guild.name} (${guild.id}) pour déploiement en mode ${mode}.`);

  const tracker = new ProgressTracker(interaction, templateName, mode);
  await tracker.render();

  try {
    // ── AUTO-BACKUP SYSTÉMATIQUE AVANT MODIFICATION ──────────────────────────
    if (templateData !== 'rollback') {
      try {
        await tracker.update(5, 100, 'Sauvegarde automatique de secours du serveur (Auto-Backup)...');
        const currentBackup = await generateGuildTemplateJson(guild);
        const backupStr = JSON.stringify(currentBackup);
        if (db) {
          await db.query(
            'INSERT INTO guild_template_backups (bot_id, guild_id, backup_content, created_by) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE backup_content = VALUES(backup_content), created_by = VALUES(created_by), created_at = CURRENT_TIMESTAMP',
            [botId, guild.id, backupStr, interaction.user.id]
          );
          logger.info(`[AutoBackup] Snapshot de secours enregistré pour ${guild.name} (${guild.id}).`);
        }
      } catch (backupErr) {
        logger.error(`[AutoBackup] Erreur lors de la sauvegarde avant template :`, backupErr.message);
      }
    }

    const rolesToProcess = parsedContent.roles || [];
    const categoriesToProcess = parsedContent.categories || [];
    const flatChannels = parsedContent.channels || [];

    // Définir le total d'opérations estimées
    let totalOps = rolesToProcess.length + categoriesToProcess.length;
    if (mode === 'full') totalOps += 20; // Supression
    let currentOps = 10;

    // ── 1. SUPPRESSION EN MODE FULL (WIPE & LOAD) ───────────────────────────
    if (mode === 'full') {
      await tracker.update(currentOps, totalOps, 'Nettoyage des salons et rôles existants...');
      const keepChannelId = interaction.channelId;

      // Supprimer les salons existants sauf le salon de suivi
      const existingChannels = await guild.channels.fetch();
      for (const [_, ch] of existingChannels) {
        if (!ch) continue;
        if (ch.id === keepChannelId) continue; // Conserver temporairement le salon de commande
        if (ch.type === ChannelType.GuildCategory) continue; // Les catégories seront supprimées après
        await ch.delete('Nettoyage Mode Full Template').catch(() => {});
        await sleep(150);
      }

      // Supprimer les catégories
      for (const [_, ch] of existingChannels) {
        if (ch && ch.type === ChannelType.GuildCategory) {
          await ch.delete('Nettoyage Mode Full Template').catch(() => {});
          await sleep(150);
        }
      }

      // Supprimer les rôles inférieurs au bot
      const existingRoles = await guild.roles.fetch();
      for (const [_, r] of existingRoles) {
        if (r.id === guild.roles.everyone.id) continue;
        if (r.managed) continue;
        if (r.position >= botMember.roles.highest.position) continue;
        await r.delete('Nettoyage Mode Full Template').catch(() => {});
        await sleep(150);
      }
      currentOps += 15;
    }

    // ── 2. CRÉATION / SYNCHRONISATION DES RÔLES ──────────────────────────────
    const createdRoles = new Map(); // roleName.toLowerCase() -> Role

    if (mode !== 'channels_only') {
      await guild.roles.fetch();

      for (let i = 0; i < rolesToProcess.length; i++) {
        const rData = rolesToProcess[i];
        if (!rData.name || rData.name === '@everyone' || rData.key === 'everyone') continue;

        currentOps++;
        await tracker.update(
          currentOps,
          totalOps,
          `Configuration des rôles (${i + 1}/${rolesToProcess.length}) : @${rData.name}...`
        );

        const lowerName = rData.name.toLowerCase();
        let targetRole = guild.roles.cache.find(r => r.name.toLowerCase() === lowerName && !r.managed);

        let perms = 0n;
        if (rData.permissionsBitfield) perms = BigInt(rData.permissionsBitfield);
        else if (Array.isArray(rData.permissions)) perms = getPermissionsBitfield(rData.permissions);

        const rolePayload = {
          name: rData.name,
          color: rData.color || '#000000',
          hoist: Boolean(rData.hoist),
          mentionable: Boolean(rData.mentionable),
          permissions: perms,
          reason: `Déploiement template [${mode}] par ${interaction.user.tag}`
        };

        if (targetRole) {
          if (mode === 'merge') {
            await targetRole.edit(rolePayload).catch(() => {});
          }
          createdRoles.set(lowerName, targetRole);
        } else {
          try {
            targetRole = await guild.roles.create(rolePayload);
            createdRoles.set(lowerName, targetRole);
          } catch (roleErr) {
            logger.warn(`[Template Load] Impossible de créer le rôle @${rData.name} :`, roleErr.message);
          }
        }
        await sleep(200);
      }
    }

    // ── 3. CRÉATION / SYNCHRONISATION DES CATÉGORIES ET SALONS ────────────────
    if (mode !== 'roles_only') {
      const createdCategories = new Map(); // catName.toLowerCase() -> CategoryChannel

      // Récupérer rôles frais
      await guild.roles.fetch();
      for (const [_, r] of guild.roles.cache) {
        createdRoles.set(r.name.toLowerCase(), r);
      }
      for (const rData of rolesToProcess) {
        if (rData.key && rData.name) {
          const matched = guild.roles.cache.find(r => r.name.toLowerCase() === rData.name.toLowerCase());
          if (matched) {
            createdRoles.set(rData.key.toLowerCase(), matched);
          }
        }
      }

      for (let i = 0; i < categoriesToProcess.length; i++) {
        const catData = categoriesToProcess[i];
        currentOps++;
        await tracker.update(
          currentOps,
          totalOps,
          `Création de la catégorie (${i + 1}/${categoriesToProcess.length}) : ${catData.name}...`
        );

        let targetCat = null;
        if (catData.name !== '💬 SANS CATÉGORIE') {
          const lowerCatName = catData.name.toLowerCase();
          if (mode === 'merge') {
            targetCat = guild.channels.cache.find(c => c.type === ChannelType.GuildCategory && c.name.toLowerCase() === lowerCatName);
          }

          if (!targetCat) {
            const catOverwrites = buildChannelPermissionOverwrites(catData.permissions_override || catData.permissionOverwrites, createdRoles, guild);
            try {
              targetCat = await guild.channels.create({
                name: catData.name,
                type: ChannelType.GuildCategory,
                permissionOverwrites: catOverwrites,
                reason: `Déploiement template [${mode}] par ${interaction.user.tag}`
              });
            } catch (catErr) {
              logger.warn(`[Template Load] Impossible de créer la catégorie ${catData.name} :`, catErr.message);
            }
          }
          if (targetCat) createdCategories.set(lowerCatName, targetCat);
          await sleep(250);
        }

        // Créer les salons enfants de cette catégorie
        const catChannels = catData.channels || [];
        for (let j = 0; j < catChannels.length; j++) {
          const cData = catChannels[j];
          await tracker.update(
            currentOps,
            totalOps,
            `Création du salon (#${cData.name}) dans [${catData.name}]...`
          );

          let channelType = ChannelType.GuildText;
          if (cData.type === 'voice') channelType = ChannelType.GuildVoice;
          else if (cData.type === 'announcement') channelType = ChannelType.GuildAnnouncement;
          else if (cData.type === 'stage') channelType = ChannelType.GuildStageVoice;

          const lowerChanName = cData.name.toLowerCase();
          let existingChan = null;

          if (mode === 'merge') {
            existingChan = guild.channels.cache.find(c => c.name.toLowerCase() === lowerChanName && c.type === channelType);
          }

          if (!existingChan) {
            const chanOverwrites = buildChannelPermissionOverwrites(
              cData.permissions_override || cData.permissionOverwrites,
              createdRoles,
              guild
            );

            const isVoice = channelType === ChannelType.GuildVoice;
            const createOpts = {
              name: cData.name,
              type: channelType,
              parent: targetCat ? targetCat.id : null,
              permissionOverwrites: chanOverwrites,
              reason: `Déploiement template [${mode}] par ${interaction.user.tag}`
            };

            if (!isVoice) {
              if (cData.description || cData.topic) {
                createOpts.topic = cData.description || cData.topic;
              }
              if (cData.nsfw) {
                createOpts.nsfw = Boolean(cData.nsfw);
              }
              if (cData.slowmode || cData.rateLimitPerUser) {
                createOpts.rateLimitPerUser = cData.slowmode || cData.rateLimitPerUser;
              }
            } else {
              if (cData.bitrate) createOpts.bitrate = Math.min(cData.bitrate, guild.maximumBitrate || 96000);
              if (cData.userLimit) createOpts.userLimit = cData.userLimit;
            }

            try {
              await guild.channels.create(createOpts);
            } catch (chanErr) {
              logger.warn(`[Template Load] Impossible de créer le salon #${cData.name} :`, chanErr.message);
            }
            await sleep(250);
          }
        }
      }
    }

    // ── 4. MISE À JOUR DE LA CONFIGURATION (SANS ÉCRASER LES SETTINGS DU BOT) ─
    await applyTemplateStructureToGuildSettings(guild.id, parsedContent, botId);

    // ── 5. FINALISATION & SYNCHRONISATIONS ────────────────────────────────────
    try {
      const { syncGuildVoiceChannels } = require('../../utils/roleVoiceSync');
      await syncGuildVoiceChannels(guild).catch(() => {});
    } catch (_) {}

    await tracker.render(true, `Le template a été déployé avec succès sur **${guild.name}**.`);

    // Si on est en mode complet et que le salon temporaire initial existe encore, envoyer le récapitulatif
    if (mode === 'full') {
      try {
        const generalChan = guild.channels.cache.find(c => c.type === ChannelType.GuildText && (c.name.includes('general') || c.name.includes('général')));
        if (generalChan && generalChan.id !== interaction.channelId) {
          const finalEmbed = new EmbedBuilder()
            .setColor('#00B894')
            .setTitle('🏛️ Reconstruction du Serveur Terminée')
            .setDescription(`Le template **${templateName}** a été appliqué avec succès. L'ensemble des salons et rôles sont désormais prêts et sécurisés.`)
            .setTimestamp();
          await generalChan.send({ embeds: [finalEmbed] });
          const oldChan = guild.channels.cache.get(interaction.channelId);
          if (oldChan && oldChan.deletable) {
            await oldChan.delete('Nettoyage du salon temporaire de déploiement template').catch(() => {});
          }
        }
      } catch (_) {}
    }

    logger.info(`[Template Load] Déploiement terminé avec succès pour ${guild.name} (${guild.id}).`);

  } catch (err) {
    logger.error(`[Template Load] Erreur critique lors du déploiement :`, err);
    try {
      await interaction.followUp({
        content: `❌ **Erreur lors du déploiement :** ${err.message}`,
        flags: MessageFlags.Ephemeral
      });
    } catch (_) {}
  } finally {
    // ── DÉVERROUILLAGE ANTI-NUKE V2 & ACTUALISATION SNAPSHOTS RAM ─────────────
    shared.rebuildingGuilds.delete(guild.id);
    try {
      const { initSnapshotsForGuild } = require('../../features/antiraid/antiNukeV2.service');
      if (typeof initSnapshotsForGuild === 'function') {
        initSnapshotsForGuild(guild);
        logger.security(`[AutoHeal] Snapshots RAM actualisés après déploiement template sur ${guild.name}.`);
      }
    } catch (snapErr) {
      logger.error('[AutoHeal] Erreur rafraîchissement snapshots post-template :', snapErr.message);
    }
  }
}

module.exports = {
  executeLoad
};
