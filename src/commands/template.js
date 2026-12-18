// ─────────────────────────────────────────────────────────────────────────────
//  COMMAND / TEMPLATE : MODULE DE TEMPLATES V2
//  Hub interactif, ComponentRouter, Importation par message, Auto-Backup
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');
const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  PermissionFlagsBits,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  AttachmentBuilder
} = require('discord.js');

const db = require('../data/db');
const router = require('../core/router');
const logger = require('../utils/logger');
const theme = require('../utils/theme');
const shared = require('../shared');
const { resolveSubscriptionLevel } = require('../utils/subscriptionResolver');
const { generateGuildTemplateJson, executeExport } = require('./template/exportHelper');
const { executeLoad } = require('./template/loadHelper');

const TEMPLATES_DIR = path.join(__dirname, '..', '..', 'json', 'templates');

// ─── HELPERS ────────────────────────────────────────────────────────────────

function getOfficialTemplateFiles() {
  try {
    if (!fs.existsSync(TEMPLATES_DIR)) return [];
    return fs.readdirSync(TEMPLATES_DIR).filter(f => f.toLowerCase().endsWith('.json'));
  } catch (err) {
    logger.warn('[Template V2] Erreur lecture dossier officiel :', err.message);
    return [];
  }
}

function extractTemplateStats(data) {
  let rolesCount = Array.isArray(data.roles) ? data.roles.length : (data.metadata?.rolesCount || 0);
  let categoriesCount = 0;
  let textChannelsCount = 0;
  let voiceChannelsCount = 0;

  if (Array.isArray(data.categories)) {
    categoriesCount = data.categories.length;
    for (const cat of data.categories) {
      if (Array.isArray(cat.channels)) {
        for (const ch of cat.channels) {
          const type = (typeof ch.type === 'string') ? ch.type.toLowerCase() : ch.type;
          if (type === 'voice' || type === 'stage' || type === 2 || type === 13) {
            voiceChannelsCount++;
          } else {
            textChannelsCount++;
          }
        }
      }
    }
  } else if (Array.isArray(data.channels)) {
    for (const ch of data.channels) {
      const type = (typeof ch.type === 'string') ? ch.type.toLowerCase() : ch.type;
      if (type === 'category' || type === 4) {
        categoriesCount++;
      } else if (type === 'voice' || type === 'stage' || type === 2 || type === 13) {
        voiceChannelsCount++;
      } else {
        textChannelsCount++;
      }
    }
  }

  if (data.metadata) {
    if (data.metadata.categoriesCount !== undefined) categoriesCount = data.metadata.categoriesCount;
    if (data.metadata.textChannelsCount !== undefined) textChannelsCount = data.metadata.textChannelsCount;
    if (data.metadata.voiceChannelsCount !== undefined) voiceChannelsCount = data.metadata.voiceChannelsCount;
    if (data.metadata.rolesCount !== undefined) rolesCount = data.metadata.rolesCount;
  }

  return { rolesCount, categoriesCount, textChannelsCount, voiceChannelsCount };
}

const MODE_DETAILS = {
  merge: {
    label: 'Mode Fusion (Recommandé)',
    desc: 'Ajoute les rôles, catégories et salons manquants sans supprimer aucun élément existant.',
    emoji: '🔄'
  },
  full: {
    label: 'Mode Complet (Wipe & Load)',
    desc: 'Supprime l\'ensemble des salons et rôles existants pour reconstruire l\'arborescence à zéro.',
    emoji: '💥'
  },
  roles_only: {
    label: 'Rôles uniquement',
    desc: 'Crée et applique uniquement les permissions des rôles sans modifier aucun salon.',
    emoji: '🎭'
  },
  channels_only: {
    label: 'Catégories & Salons uniquement',
    desc: 'Crée uniquement les catégories et salons en liant les permissions aux rôles existants.',
    emoji: '📁'
  }
};

// ─── HELPERS DISCORD COMPONENTS V2 ──────────────────────────────────────────

const FLAG_COMPONENTS_V2 = 32768;

function buildV2Payload(contentBlocks, actionRows = []) {
  const container = { type: 17, components: [] };
  for (let i = 0; i < contentBlocks.length; i++) {
    if (i > 0) {
      container.components.push({ type: 14, spacing: 1, divider: true });
    }
    container.components.push({ type: 10, content: contentBlocks[i] });
  }
  for (const row of actionRows) {
    if (!row) continue;
    container.components.push(typeof row.toJSON === 'function' ? row.toJSON() : row);
  }
  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

// ─── GÉNÉRATEUR DU HUB PRINCIPAL (LAYOUT V2) ────────────────────────────────

async function generateTemplateHubPayload(guild, userId) {
  const client = guild?.client;
  const botId = client?.user?.id || process.env.CLIENT_ID || '';

  // 1. Quota de templates
  const maxSlots = 10;

  // 2. Templates personnels de l'utilisateur
  let userTemplates = [];
  try {
    if (db) {
      const [rows] = await db.query(
        'SELECT template_id, template_name, created_at FROM user_templates WHERE user_id = ? ORDER BY created_at DESC',
        [userId]
      );
      userTemplates = rows || [];
    }
  } catch (err) {
    logger.warn('[Template V2] Erreur lecture user_templates :', err.message);
  }
  const usedSlots = userTemplates.length;

  // 3. Dernier Auto-Backup du serveur actuel
  let lastBackup = null;
  try {
    if (db && guild?.id) {
      const [bRows] = await db.query(
        'SELECT created_at, created_by FROM guild_template_backups WHERE (bot_id = ? OR bot_id = "") AND guild_id = ? ORDER BY created_at DESC LIMIT 1',
        [botId, guild.id]
      );
      if (bRows && bRows.length > 0) {
        lastBackup = bRows[0];
      }
    }
  } catch (bErr) {
    logger.warn('[Template V2] Erreur lecture guild_template_backups :', bErr.message);
  }

  const backupStatus = lastBackup
    ? `Dernier snapshot disponible : <t:${Math.floor(new Date(lastBackup.created_at).getTime() / 1000)}:R> (<t:${Math.floor(new Date(lastBackup.created_at).getTime() / 1000)}:f>)`
    : `*Aucun snapshot de secours disponible pour ce serveur.*`;

  // 4. Options du SelectMenu (Officiels + Persos)
  const selectOptions = [];

  // Templates officiels
  const officialFiles = getOfficialTemplateFiles();
  for (const file of officialFiles.slice(0, 10)) {
    const cleanName = file.replace(/\.json$/i, '').replace(/_/g, ' ');
    selectOptions.push({
      label: `[Officiel] ${cleanName}`.slice(0, 100),
      value: `official:${file}`,
      description: 'Template officiel pré-inclus Sentinel'.slice(0, 100),
      emoji: '🏛️'
    });
  }

  // Templates utilisateurs
  for (const t of userTemplates.slice(0, 15)) {
    const dateStr = new Date(t.created_at).toLocaleDateString('fr-FR');
    selectOptions.push({
      label: `[Perso] ${t.template_name}`.slice(0, 100),
      value: `user:${t.template_id}`,
      description: `ID: ${t.template_id} • Enregistré le ${dateStr}`.slice(0, 100),
      emoji: '📁'
    });
  }

  const rows = [];

  if (selectOptions.length > 0) {
    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId('template:select_source')
      .setPlaceholder('Sélectionnez un template à prévisualiser ou déployer...')
      .addOptions(selectOptions);

    rows.push(new ActionRowBuilder().addComponents(selectMenu));
  }

  // Ligne 1 : Actions principales
  const actionRow1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:save_modal')
      .setLabel('Sauvegarder')
      .setEmoji('💾')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('template:import_prompt')
      .setLabel('Importer un JSON')
      .setEmoji('📥')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId('template:rollback_backup')
      .setLabel('Restaurer Backup')
      .setEmoji('⏪')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!lastBackup),
    new ButtonBuilder()
      .setCustomId('template:download_current')
      .setLabel('Exporter')
      .setEmoji('📤')
      .setStyle(ButtonStyle.Secondary)
  );

  // Ligne 2 : Navigation et support
  const actionRow2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:refresh')
      .setLabel('Actualiser')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Menu Principal')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_help_templates')
      .setLabel('Aide')
      .setEmoji('❓')
      .setStyle(ButtonStyle.Secondary)
  );

  rows.push(actionRow1);
  rows.push(actionRow2);

  const headerContent =
    `🏛️ **GESTIONNAIRE DE TEMPLATES & BACKUPS V2 — ${guild.name.toUpperCase()}**\n\n` +
    `Hub centralisé de gestion structurelle du serveur. Sauvegardez, prévisualisez, importez et déployez des architectures Discord complètes sans jamais modifier vos réglages internes (tickets, antiraid, vocaux temporaires).\n\n` +
    `• **👤 Templates Personnels :** \`${usedSlots} / ${maxSlots} slots\` utilisés\n` +
    `• **🛡️ Auto-Backup du Serveur :** ${backupStatus}\n` +
    `• **🔒 Sécurité Anti-Nuke V2 :** Le verrou automatique \`rebuildingGuilds\` protège vos déploiements contre les faux positifs.`;

  const instructionContent =
    `### 📋 Instructions d'utilisation\n` +
    `1. **Sélectionnez un template** dans le menu déroulant ci-dessus pour ouvrir l'aperçu détaillé.\n` +
    `2. **Choisissez le mode de déploiement** (Fusion sécurisée, Wipe complet, Rôles ou Salons).\n` +
    `3. Cliquez sur **Importer un JSON** pour envoyer un template directement par message dans le salon.\n` +
    `4. En cas de besoin, le bouton **Restaurer Backup** permet un retour arrière instantané en 1 clic.`;

  return buildV2Payload([headerContent, instructionContent], rows);
}

// ─── GÉNÉRATEUR DE L'ÉCRAN D'APERÇU (LAYOUT V2) ────────────────────────────

async function generateTemplatePreviewPayload(sourceType, sourceId, mode = 'merge', userId, client, guild) {
  let parsedContent = null;
  let templateTitle = '';
  let isUserTemplate = false;

  if (sourceType === 'official') {
    const filePath = path.join(TEMPLATES_DIR, sourceId);
    if (!fs.existsSync(filePath)) {
      throw new Error('Fichier template officiel introuvable.');
    }
    parsedContent = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    templateTitle = sourceId.replace(/\.json$/i, '');
  } else {
    isUserTemplate = true;
    const [rows] = await db.query(
      'SELECT template_name, content FROM user_templates WHERE template_id = ? AND user_id = ?',
      [sourceId, userId]
    );
    if (!rows || rows.length === 0) {
      throw new Error('Template personnel introuvable.');
    }
    parsedContent = JSON.parse(rows[0].content);
    templateTitle = rows[0].template_name;
  }

  const stats = extractTemplateStats(parsedContent);
  const currentModeInfo = MODE_DETAILS[mode] || MODE_DETAILS.merge;

  const headerContent =
    `### 🔍 Aperçu du Template : ${templateTitle}\n\n` +
    `Vérifiez les caractéristiques du template ci-dessous avant de valider le déploiement sur **${guild.name}**.\n` +
    `*Un Auto-Backup de secours sera obligatoirement réalisé avant le début des modifications.*\n\n` +
    `**📊 Structure Détectée :**\n` +
    `• 🎭 Rôles : **${stats.rolesCount}**\n` +
    `• 📁 Catégories : **${stats.categoriesCount}**\n` +
    `• 💬 Salons textuels : **${stats.textChannelsCount}**\n` +
    `• 🔊 Salons vocaux : **${stats.voiceChannelsCount}**\n\n` +
    `**⚙️ Mode Sélectionné : ${currentModeInfo.label}**\n` +
    `${currentModeInfo.desc}\n\n` +
    `${mode === 'full' ? '⚠️ **Attention : Le mode Complet va supprimer l\'ensemble des salons existants pour reconstruire à zéro !**' : '✅ **Mode sécurisé : Aucune suppression ne sera effectuée.**'}`;

  // Menu déroulant de choix du mode
  const modeSelectMenu = new StringSelectMenuBuilder()
    .setCustomId(`template:select_mode:${sourceType}:${sourceId}`)
    .setPlaceholder('Changer le mode de déploiement...')
    .addOptions(
      Object.entries(MODE_DETAILS).map(([key, info]) => ({
        label: info.label,
        value: key,
        description: info.desc.slice(0, 100),
        emoji: info.emoji,
        default: key === mode
      }))
    );

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`template:confirm_load:${sourceType}:${sourceId}:${mode}`)
      .setLabel(mode === 'full' ? '💥 Déployer (Effacer & Reconstruire)' : '🚀 Déployer le Template')
      .setEmoji(mode === 'full' ? '⚠️' : '🚀')
      .setStyle(mode === 'full' ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`template:download_json:${sourceType}:${sourceId}`)
      .setLabel('Télécharger .json')
      .setEmoji('📥')
      .setStyle(ButtonStyle.Secondary)
  );

  if (isUserTemplate) {
    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId(`template:delete:${sourceId}`)
        .setLabel('Supprimer')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Danger)
    );
  }

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:back_main')
      .setLabel('Retour au Hub')
      .setEmoji('🏛️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Menu Principal')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary)
  );

  const rows = [
    new ActionRowBuilder().addComponents(modeSelectMenu),
    actionRow,
    navRow
  ];

  return buildV2Payload([headerContent], rows);
}

// ─── GÉNÉRATEUR DE L'APERÇU DU TEMPLATE IMPORTÉ VIA MESSAGE (LAYOUT V2) ─────

function generateImportedPreviewPayload(parsedData, filename, mode = 'merge') {
  const stats = extractTemplateStats(parsedData);
  const currentModeInfo = MODE_DETAILS[mode] || MODE_DETAILS.merge;

  const headerContent =
    `### 🔍 Aperçu du Template Importé — ${filename}\n\n` +
    `Le fichier **${filename}** a été importé et validé avec succès.\n` +
    `Choisissez le mode de déploiement souhaité ou enregistrez ce template dans votre profil.\n\n` +
    `**📊 Structure Détectée :**\n` +
    `• 🎭 Rôles : **${stats.rolesCount}**\n` +
    `• 📁 Catégories : **${stats.categoriesCount}**\n` +
    `• 💬 Salons textuels : **${stats.textChannelsCount}**\n` +
    `• 🔊 Salons vocaux : **${stats.voiceChannelsCount}**\n\n` +
    `**⚙️ Mode de Déploiement : ${currentModeInfo.label}**\n` +
    `${currentModeInfo.desc}\n\n` +
    `${mode === 'full' ? '⚠️ **Attention : Le mode Complet va supprimer l\'ensemble des salons existants !**' : '✅ **Mode sécurisé : Aucune suppression ne sera effectuée.**'}\n\n` +
    `🛡️ *Un Auto-Backup de secours sera obligatoirement généré avant toute modification sur le serveur.*`;

  const modeSelectMenu = new StringSelectMenuBuilder()
    .setCustomId('template:select_mode:imported')
    .setPlaceholder('Changer le mode de déploiement...')
    .addOptions(
      Object.entries(MODE_DETAILS).map(([key, info]) => ({
        label: info.label,
        value: key,
        description: info.desc.slice(0, 100),
        emoji: info.emoji,
        default: key === mode
      }))
    );

  const actionRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:apply_imported')
      .setLabel(mode === 'full' ? '💥 Appliquer (Effacer & Reconstruire)' : '🚀 Appliquer maintenant sur le serveur')
      .setEmoji(mode === 'full' ? '⚠️' : '🚀')
      .setStyle(mode === 'full' ? ButtonStyle.Danger : ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId('template:save_imported')
      .setLabel('Enregistrer dans mes Templates')
      .setEmoji('💾')
      .setStyle(ButtonStyle.Primary)
  );

  const navRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:back_main')
      .setLabel('Retour au Hub')
      .setEmoji('🏛️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Menu Principal')
      .setEmoji('⬅️')
      .setStyle(ButtonStyle.Secondary)
  );

  const rows = [
    new ActionRowBuilder().addComponents(modeSelectMenu),
    actionRow,
    navRow
  ];

  return buildV2Payload([headerContent], rows);
}

// ─── GESTION DE L'IMPORT DE FICHIER VIA SLASH COMMAND ───────────────────────

async function handleTemplateFileImport(interaction, attachment) {
  const userId = interaction.user.id;

  if (!attachment.name.toLowerCase().endsWith('.json')) {
    return interaction.reply({
      content: '❌ **Erreur** : Le fichier importé doit obligatoirement être au format `.json`.',
      flags: MessageFlags.Ephemeral
    });
  }

  try {
    const response = await fetch(attachment.url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const fileContent = await response.text();

    let parsedContent;
    try {
      parsedContent = JSON.parse(fileContent);
    } catch (_) {
      return interaction.reply({
        content: '❌ **JSON invalide** : Le fichier importé n\'est pas un JSON valide ou est corrompu.',
        flags: MessageFlags.Ephemeral
      });
    }

    const contentString = JSON.stringify(parsedContent);

    const limit = 10;

    // Mise à jour si template avec même nom
    let existingRows = [];
    try {
      const [rows] = await db.query(
        'SELECT template_id FROM user_templates WHERE user_id = ? AND template_name = ?',
        [userId, attachment.name]
      );
      existingRows = rows || [];
    } catch (_) {}

    if (existingRows.length > 0) {
      const existingId = existingRows[0].template_id;
      await db.query(
        'UPDATE user_templates SET content = ? WHERE user_id = ? AND template_id = ?',
        [contentString, userId, existingId]
      );

      const embed = new EmbedBuilder()
        .setColor(theme.colors.success || '#00B894')
        .setTitle('✅ Template Mis à Jour')
        .setDescription(`Le template existant **${attachment.name}** a été écrasé avec succès.\n\n• **ID unique** : \`${existingId}\``);

      return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
    }

    let count = 0;
    try {
      const [countRows] = await db.query(
        'SELECT COUNT(*) AS count FROM user_templates WHERE user_id = ?',
        [userId]
      );
      count = countRows?.[0]?.count || 0;
    } catch (_) {}

    if (count >= limit) {
      return interaction.reply({
        content: `❌ **Limite de templates atteinte** : Vous possédez déjà ${count}/${limit} templates sauvegardés.`,
        flags: MessageFlags.Ephemeral
      });
    }

    let nextId = 1;
    try {
      const [idRows] = await db.query(
        'SELECT COALESCE(MAX(template_id), 0) + 1 AS nextId FROM user_templates WHERE user_id = ?',
        [userId]
      );
      nextId = idRows?.[0]?.nextId || 1;
    } catch (_) {}

    const botId = interaction.client?.user?.id || process.env.CLIENT_ID || '';

    try {
      await db.query(
        'INSERT INTO user_templates (bot_id, user_id, template_id, template_name, content) VALUES (?, ?, ?, ?, ?)',
        [botId, userId, nextId, attachment.name, contentString]
      );
    } catch (insertErr) {
      if (insertErr.code === 'ER_BAD_FIELD_ERROR' || insertErr.message?.includes('bot_id')) {
        await db.query(
          'INSERT INTO user_templates (user_id, template_id, template_name, content) VALUES (?, ?, ?, ?)',
          [userId, nextId, attachment.name, contentString]
        );
      } else {
        throw insertErr;
      }
    }

    const embed = new EmbedBuilder()
      .setColor(theme.colors.success || '#00B894')
      .setTitle('✅ Template Importé avec Succès')
      .setDescription(
        `Le fichier template a été enregistré sous votre profil.\n\n` +
        `• **Nom du template** : \`${attachment.name}\`\n` +
        `• **ID unique (Template ID)** : \`${nextId}\``
      );

    return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });

  } catch (error) {
    logger.error('[Template Import File] Erreur :', error.message);
    return interaction.reply({
      content: '❌ Impossible de lire ou d\'enregistrer le fichier template importé.',
      flags: MessageFlags.Ephemeral
    });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  ENREGISTREMENT DES ROUTES SUR COMPONENT ROUTER (V2)
// ─────────────────────────────────────────────────────────────────────────────

// 1. Navigation : Retour au Hub & Rafraîchissement
router.register('template:return_hub', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  try {
    const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
    shared.pendingTemplateImports?.delete(sessionKey);
    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Router] Erreur return_hub :', err);
    await interaction.editReply({ content: `❌ Impossible d'ouvrir le hub : ${err.message}` });
  }
});

router.register('template:back_main', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  try {
    const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
    shared.pendingTemplateImports?.delete(sessionKey);
    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Router] Erreur back_main :', err);
    await interaction.editReply({ content: `❌ Impossible de retourner au menu : ${err.message}` });
  }
});

router.register('template:refresh', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  try {
    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Router] Erreur refresh :', err);
    await interaction.editReply({ content: `❌ Erreur d'actualisation : ${err.message}` });
  }
});

// 2. Sélection d'une source (Officiel ou Perso) -> Afficher la Preview
router.register('template:select_source', {
  type: 'select',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const selected = interaction.values[0];
  if (!selected) return;

  const [sourceType, ...rest] = selected.split(':');
  const sourceId = rest.join(':');

  try {
    const payload = await generateTemplatePreviewPayload(
      sourceType,
      sourceId,
      'merge',
      interaction.user.id,
      interaction.client,
      interaction.guild
    );
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Router] Erreur preview :', err.message);
    const errContent = `❌ **Impossible d'afficher l'aperçu** : ${err.message}`;
    const errRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply(buildV2Payload([errContent], [errRow]));
  }
});

// 3. Changement du mode de déploiement dans la Preview (Officiel, Perso ou Importé)
router.register('template:select_mode', {
  type: 'select',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction, client, context) => {
  const selectedMode = interaction.values[0] || 'merge';

  if (context.args[0] === 'imported') {
    const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
    const session = shared.pendingTemplateImports?.get(sessionKey);
    if (!session || !session.importedData) {
      const expiredRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
      );
      return await interaction.editReply(buildV2Payload([
        '❌ **Session expirée** : Aucune donnée de template importé trouvée.'
      ], [expiredRow]));
    }
    session.mode = selectedMode;
    const payload = generateImportedPreviewPayload(session.importedData, session.filename, selectedMode);
    return await interaction.editReply(payload);
  }

  const [sourceType, ...rest] = context.args;
  const sourceId = rest.join(':');

  try {
    const payload = await generateTemplatePreviewPayload(
      sourceType,
      sourceId,
      selectedMode,
      interaction.user.id,
      client,
      interaction.guild
    );
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Router] Erreur changement mode :', err.message);
    await interaction.editReply({ content: `❌ Erreur : ${err.message}` });
  }
});

// 4. Confirmation du déploiement (Templates Officiels ou Persos)
router.register('template:confirm_load', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction, client, context) => {
  const [sourceType, sourceId, mode] = context.args;
  const templateTarget = sourceType === 'official' ? `official:${sourceId}` : sourceId;
  try {
    await executeLoad(interaction, templateTarget, mode || 'merge');
  } catch (err) {
    logger.error('[Template Router] Erreur confirm_load :', err);
    await interaction.editReply({ content: `❌ Erreur lors du déploiement : ${err.message}` });
  }
});

// 5. Restauration du dernier Auto-Backup (Rollback 1-clic)
router.register('template:rollback_backup', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  try {
    await executeLoad(interaction, 'rollback', 'full');
  } catch (err) {
    logger.error('[Template Router] Erreur rollback :', err);
    await interaction.editReply({ content: `❌ Erreur lors de la restauration : ${err.message}` });
  }
});

// 6. Ouverture de la modale de sauvegarde
router.register('template:save_modal', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: false
}, async (interaction) => {
  try {
    const limit = 10;

    let count = 0;
    try {
      if (db) {
        const [countRows] = await db.query(
          'SELECT COUNT(*) AS count FROM user_templates WHERE user_id = ?',
          [interaction.user.id]
        );
        count = countRows?.[0]?.count || 0;
      }
    } catch (dbErr) {
      logger.warn('[Template Save Modal] Erreur vérification quota BDD :', dbErr.message);
    }

    if (count >= limit) {
      return await interaction.reply({
        content: `❌ **Limite atteinte** : Vous possédez déjà **${count}/${limit}** templates sauvegardés.`,
        flags: MessageFlags.Ephemeral
      });
    }

    const modal = new ModalBuilder()
      .setCustomId('template:modal:save')
      .setTitle('💾 Sauvegarder ce serveur en Template');

    const nameInput = new TextInputBuilder()
      .setCustomId('template_name_input')
      .setLabel('Nom du template')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: Mon Serveur Communautaire')
      .setRequired(true)
      .setMaxLength(80);

    modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
    await interaction.showModal(modal);
  } catch (err) {
    logger.error('[Template Router] Erreur ouverture modale sauvegarde :', err);
    if (!interaction.replied && !interaction.deferred) {
      await interaction.reply({ content: `❌ Impossible d'ouvrir le formulaire : ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  }
});

// 7. Traitement de la modale de sauvegarde
router.register('template:modal:save', {
  type: 'modal',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  const templateName = interaction.fields.getTextInputValue('template_name_input').trim();
  const userId = interaction.user.id;
  const botId = interaction.client?.user?.id || process.env.CLIENT_ID || '';

  try {
    const templateJson = await generateGuildTemplateJson(interaction.guild);
    const jsonString = JSON.stringify(templateJson, null, 2);

    let nextId = 1;
    try {
      const [idRows] = await db.query(
        'SELECT COALESCE(MAX(template_id), 0) + 1 AS nextId FROM user_templates WHERE user_id = ?',
        [userId]
      );
      nextId = idRows?.[0]?.nextId || 1;
    } catch (_) {}

    try {
      await db.query(
        'INSERT INTO user_templates (bot_id, user_id, template_id, template_name, content) VALUES (?, ?, ?, ?, ?)',
        [botId, userId, nextId, templateName, jsonString]
      );
    } catch (insertErr) {
      if (insertErr.code === 'ER_BAD_FIELD_ERROR' || insertErr.message?.includes('bot_id')) {
        await db.query(
          'INSERT INTO user_templates (user_id, template_id, template_name, content) VALUES (?, ?, ?, ?)',
          [userId, nextId, templateName, jsonString]
        );
      } else {
        throw insertErr;
      }
    }

    const successContent =
      `### ✅ Template Sauvegardé avec Succès\n\n` +
      `La structure complète de **${interaction.guild.name}** a été enregistrée dans vos templates personnels.\n\n` +
      `• **Nom :** \`${templateName}\`\n` +
      `• **ID Unique :** \`${nextId}\`\n` +
      `• **Éléments sérialisés :** \`${templateJson.metadata.rolesCount}\` rôles, \`${templateJson.metadata.categoriesCount}\` catégories, \`${templateJson.metadata.textChannelsCount + templateJson.metadata.voiceChannelsCount}\` salons.`;

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('template:back_main')
        .setLabel('Ouvrir le Hub')
        .setEmoji('🏛️')
        .setStyle(ButtonStyle.Primary),
      new ButtonBuilder()
        .setCustomId('btn_config_main_menu')
        .setLabel('Menu Principal')
        .setEmoji('⬅️')
        .setStyle(ButtonStyle.Secondary)
    );

    await interaction.editReply(buildV2Payload([successContent], [row]));
  } catch (err) {
    logger.error('[Template Save Modal] Erreur :', err);
    const errContent = `❌ **Erreur de sauvegarde** : ${err.message}`;
    const errRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply(buildV2Payload([errContent], [errRow]));
  }
});

// 8. Téléchargement d'un template au format .json
router.register('template:download_json', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction, client, context) => {
  try {
    const [sourceType, ...rest] = context.args;
    const sourceId = rest.join(':');

    let contentString = '';
    let filename = 'template.json';

    if (sourceType === 'official') {
      const filePath = path.join(TEMPLATES_DIR, sourceId);
      if (!fs.existsSync(filePath)) {
        return await interaction.editReply({ content: '❌ Fichier officiel introuvable.' });
      }
      contentString = fs.readFileSync(filePath, 'utf8');
      filename = sourceId.endsWith('.json') ? sourceId : `${sourceId}.json`;
    } else {
      const [rows] = await db.query(
        'SELECT template_name, content FROM user_templates WHERE template_id = ? AND user_id = ?',
        [sourceId, interaction.user.id]
      );
      if (!rows || rows.length === 0) {
        return await interaction.editReply({ content: '❌ Template personnel introuvable.' });
      }
      contentString = rows[0].content;
      filename = `${rows[0].template_name.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`;
    }

    const attachment = new AttachmentBuilder(Buffer.from(contentString, 'utf8'), { name: filename });
    await interaction.editReply({
      content: `📄 Voici le fichier de configuration du template **${filename}** :`,
      files: [attachment]
    });
  } catch (err) {
    logger.error('[Template Router] Erreur download_json :', err);
    await interaction.editReply({ content: `❌ Erreur de téléchargement : ${err.message}` });
  }
});

// 9. Suppression d'un template personnel
router.register('template:delete', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction, client, context) => {
  const templateId = parseInt(context.args[0], 10);
  try {
    await db.query(
      'DELETE FROM user_templates WHERE template_id = ? AND user_id = ?',
      [templateId, interaction.user.id]
    );

    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    await interaction.editReply(payload);
  } catch (err) {
    logger.error('[Template Delete] Erreur :', err);
    const errContent = `❌ **Erreur de suppression** : ${err.message}`;
    const errRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
    );
    await interaction.editReply(buildV2Payload([errContent], [errRow]));
  }
});

// 10. Téléchargement direct de l'état actuel du serveur
router.register('template:download_current', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'reply-ephemeral'
}, async (interaction) => {
  try {
    await executeExport(interaction);
  } catch (err) {
    logger.error('[Template Router] Erreur download_current :', err);
    await interaction.editReply({ content: `❌ Erreur lors de l'exportation : ${err.message}` });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
//  IMPORTATION DE FICHIER JSON PAR MESSAGE (MessageCollector)
// ─────────────────────────────────────────────────────────────────────────────

// A. Déclenchement de l'invite d'importation
router.register('template:import_prompt', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sessionKey = `${interaction.guildId}:${interaction.user.id}`;

  // Nettoyer toute session précédente éventuelle
  if (shared.pendingTemplateImports?.has(sessionKey)) {
    const prev = shared.pendingTemplateImports.get(sessionKey);
    if (prev?.collector && !prev.collector.ended) {
      prev.collector.stop('cancelled');
    }
    shared.pendingTemplateImports.delete(sessionKey);
  }

  const promptContent =
    `### 📤 Importation de Template JSON\n\n` +
    `Veuillez déposer votre fichier \`.json\` seul dans un message directement dans ce salon (vous avez **60 secondes**).\n\n` +
    `*Votre message contenant le fichier sera automatiquement détecté et supprimé du salon dès sa réception pour garder le salon propre.*`;

  const cancelRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('template:import_cancel')
      .setLabel('Annuler l\'importation')
      .setEmoji('❌')
      .setStyle(ButtonStyle.Danger),
    new ButtonBuilder()
      .setCustomId('template:back_main')
      .setLabel('Retour au Hub')
      .setEmoji('🏛️')
      .setStyle(ButtonStyle.Secondary)
  );

  await interaction.editReply(buildV2Payload([promptContent], [cancelRow]));

  const channel = interaction.channel;
  if (!channel) return;

  const filter = (m) => m.author.id === interaction.user.id && m.attachments.size > 0;
  const collector = channel.createMessageCollector({
    filter,
    time: 60000,
    max: 1
  });

  const sessionObj = {
    collector,
    interaction,
    importedData: null,
    filename: 'template.json',
    mode: 'merge'
  };
  shared.pendingTemplateImports.set(sessionKey, sessionObj);

  collector.on('collect', async (collectedMessage) => {
    try {
      const attachment = collectedMessage.attachments.first();
      if (!attachment) return;

      // Suppression immédiate du message de l'utilisateur pour garder le salon propre
      await collectedMessage.delete().catch(() => {});

      const isJsonExt = attachment.name?.toLowerCase().endsWith('.json');
      const isJsonMime = attachment.contentType?.toLowerCase().includes('application/json');

      const fallbackRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Menu Principal').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
      );

      if (!isJsonExt && !isJsonMime) {
        collector.stop('invalid_file');
        shared.pendingTemplateImports.delete(sessionKey);
        return await interaction.editReply(buildV2Payload([
          '❌ **Fichier rejeté** : La pièce jointe doit obligatoirement être un fichier au format `.json`.'
        ], [fallbackRow]));
      }

      if (attachment.size > 5 * 1024 * 1024) {
        collector.stop('too_large');
        shared.pendingTemplateImports.delete(sessionKey);
        return await interaction.editReply(buildV2Payload([
          '❌ **Fichier trop volumineux** : La taille maximale autorisée est de 5 Mo.'
        ], [fallbackRow]));
      }

      const res = await fetch(attachment.url);
      if (!res.ok) throw new Error(`Échec du téléchargement (HTTP ${res.status})`);
      const textContent = await res.text();

      let parsed;
      try {
        parsed = JSON.parse(textContent);
      } catch (jsonErr) {
        collector.stop('malformed');
        shared.pendingTemplateImports.delete(sessionKey);
        return await interaction.editReply(buildV2Payload([
          `❌ **JSON malformé ou corrompu** : ${jsonErr.message}`
        ], [fallbackRow]));
      }

      const hasRoles = Array.isArray(parsed.roles);
      const hasCategories = Array.isArray(parsed.categories);
      const hasChannels = Array.isArray(parsed.channels);

      if (!hasRoles && !hasCategories && !hasChannels) {
        collector.stop('invalid_structure');
        shared.pendingTemplateImports.delete(sessionKey);
        return await interaction.editReply(buildV2Payload([
          '❌ **Structure invalide** : Le fichier JSON doit au minimum contenir au moins un tableau `roles`, `categories` ou `channels`.'
        ], [fallbackRow]));
      }

      sessionObj.importedData = parsed;
      sessionObj.filename = attachment.name;
      sessionObj.mode = 'merge';

      collector.stop('success');

      const previewPayload = generateImportedPreviewPayload(parsed, attachment.name, 'merge');
      await interaction.editReply(previewPayload);

    } catch (err) {
      logger.error('[Template Import Collector] Erreur :', err);
      collector.stop('error');
      shared.pendingTemplateImports.delete(sessionKey);
      const errRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
      );
      await interaction.editReply(buildV2Payload([
        `❌ **Erreur technique lors de l'importation** : ${err.message}`
      ], [errRow]));
    }
  });

  collector.on('end', async (collected, reason) => {
    if (reason === 'time') {
      shared.pendingTemplateImports.delete(sessionKey);
      const timeoutRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary),
        new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Menu Principal').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
      );
      await interaction.editReply(buildV2Payload([
        '⏰ **Délai expiré** : Aucun fichier `.json` n\'a été reçu dans le temps imparti (60 secondes).'
      ], [timeoutRow])).catch(() => {});
    }
  });
});

// B. Annulation manuelle de l'importation
router.register('template:import_cancel', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
  if (shared.pendingTemplateImports?.has(sessionKey)) {
    const s = shared.pendingTemplateImports.get(sessionKey);
    if (s?.collector && !s.collector.ended) {
      s.collector.stop('cancelled');
    }
    shared.pendingTemplateImports.delete(sessionKey);
  }

  const cancelRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Menu Principal').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
  );

  await interaction.editReply(buildV2Payload([
    '❌ **Importation annulée** : L\'écoute du fichier JSON a été interrompue.'
  ], [cancelRow]));
});

// C. Déploiement direct du JSON importé
router.register('template:apply_imported', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
  const session = shared.pendingTemplateImports?.get(sessionKey);
  const backRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
  );

  if (!session || !session.importedData) {
    return await interaction.editReply(buildV2Payload([
      '❌ **Session expirée** : Aucune donnée de template importé trouvée. Veuillez relancer l\'importation.'
    ], [backRow]));
  }

  const dataToLoad = session.importedData;
  const modeToUse = session.mode || 'merge';
  shared.pendingTemplateImports.delete(sessionKey);

  try {
    await executeLoad(interaction, dataToLoad, modeToUse);
  } catch (err) {
    logger.error('[Template Router] Erreur apply_imported :', err);
    await interaction.editReply(buildV2Payload([
      `❌ **Erreur lors du déploiement** : ${err.message}`
    ], [backRow]));
  }
});

// D. Sauvegarde du JSON importé dans user_templates (MySQL)
router.register('template:save_imported', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const sessionKey = `${interaction.guildId}:${interaction.user.id}`;
  const session = shared.pendingTemplateImports?.get(sessionKey);
  const backRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Secondary)
  );

  if (!session || !session.importedData) {
    return await interaction.editReply(buildV2Payload([
      '❌ **Session expirée** : Aucune donnée de template importé trouvée.'
    ], [backRow]));
  }

  const limit = 10;

  let count = 0;
  try {
    if (db) {
      const [countRows] = await db.query(
        'SELECT COUNT(*) AS count FROM user_templates WHERE user_id = ?',
        [interaction.user.id]
      );
      count = countRows?.[0]?.count || 0;
    }
  } catch (_) {}

  if (count >= limit) {
    return await interaction.editReply(buildV2Payload([
      `❌ **Limite atteinte** : Vous possédez déjà **${count}/${limit}** templates sauvegardés.`
    ], [backRow]));
  }

  let nextId = 1;
  try {
    if (db) {
      const [idRows] = await db.query(
        'SELECT COALESCE(MAX(template_id), 0) + 1 AS nextId FROM user_templates WHERE user_id = ?',
        [interaction.user.id]
      );
      nextId = idRows?.[0]?.nextId || 1;
    }
  } catch (_) {}

  const botId = interaction.client?.user?.id || process.env.CLIENT_ID || '';
  const contentString = JSON.stringify(session.importedData);
  const templateName = session.filename || `template_${Date.now()}.json`;

  try {
    if (db) {
      try {
        await db.query(
          'INSERT INTO user_templates (bot_id, user_id, template_id, template_name, content) VALUES (?, ?, ?, ?, ?)',
          [botId, interaction.user.id, nextId, templateName, contentString]
        );
      } catch (insertErr) {
        if (insertErr.code === 'ER_BAD_FIELD_ERROR' || insertErr.message?.includes('bot_id')) {
          await db.query(
            'INSERT INTO user_templates (user_id, template_id, template_name, content) VALUES (?, ?, ?, ?)',
            [interaction.user.id, nextId, templateName, contentString]
          );
        } else {
          throw insertErr;
        }
      }
    }

    const savedContent =
      `### ✅ Template Enregistré dans Vos Sauvegardes\n\n` +
      `Le fichier **${templateName}** a été sauvegardé avec succès dans votre base de templates personnels.\n\n` +
      `• **ID Unique :** \`${nextId}\`\n` +
      `• **Slots utilisés :** \`${count + 1} / ${limit}\``;

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('template:back_main').setLabel('Retour au Hub').setEmoji('🏛️').setStyle(ButtonStyle.Primary),
      new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Menu Principal').setEmoji('⬅️').setStyle(ButtonStyle.Secondary)
    );

    await interaction.editReply(buildV2Payload([savedContent], [navRow]));
  } catch (saveErr) {
    logger.error('[Template Save Imported] Erreur :', saveErr);
    await interaction.editReply(buildV2Payload([
      `❌ **Erreur lors de l'enregistrement en base de données** : ${saveErr.message}`
    ], [backRow]));
  }
});

// ─── ADAPTATEUR DE COMPATIBILITÉ POUR ANCIENS APPELS ─────────────────────────

async function handleTemplateActions(interaction, action, extraParam = null) {
  try {
    if (action === 'export' || action === 'download') {
      return await executeExport(interaction);
    }
    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply(payload);
    }
    return await interaction.reply(payload);
  } catch (err) {
    logger.error('[Template Adapter] Erreur handleTemplateActions :', err);
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply({ content: `❌ Erreur : ${err.message}` });
    }
    return await interaction.reply({ content: `❌ Erreur : ${err.message}`, flags: MessageFlags.Ephemeral });
  }
}

// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE SLASH /TEMPLATE
// ─────────────────────────────────────────────────────────────────────────────

const template = {
  data: new SlashCommandBuilder()
    .setName('template')
    .setDescription('📁 Gestionnaire et moteur de templates de serveur V2')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .addSubcommand(sub =>
      sub.setName('hub')
        .setDescription('📁 Ouvrir le hub interactif de gestion des templates')
    )
    .addSubcommand(sub =>
      sub.setName('save')
        .setDescription('💾 Sauvegarder la structure actuelle du serveur en template')
    )
    .addSubcommand(sub =>
      sub.setName('download')
        .setDescription('📤 Télécharger la structure actuelle du serveur au format fichier .json')
    )
    .addSubcommand(sub =>
      sub.setName('import')
        .setDescription('📥 Importer un fichier template .json directement')
        .addAttachmentOption(opt =>
          opt.setName('fichier')
            .setDescription('Fichier template au format .json')
            .setRequired(true)
        )
    ),

  async execute(interaction) {
    const isOwner = interaction.guild && interaction.member?.id === interaction.guild.ownerId;
    const hasAdmin = Boolean(interaction.member?.permissions?.has?.(PermissionFlagsBits.Administrator));

    if (!isOwner && !hasAdmin) {
      return interaction.reply({
        content: '❌ **Permissions insuffisantes** : Vous devez posséder la permission `ADMINISTRATEUR` pour gérer les templates.',
        flags: MessageFlags.Ephemeral
      });
    }

    let subcommand = null;
    try {
      subcommand = interaction.options?.getSubcommand?.(false);
    } catch (_) {
      subcommand = null;
    }

    if (subcommand === 'download') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      return await executeExport(interaction);
    }

    if (subcommand === 'import') {
      const attachment = interaction.options.getAttachment('fichier');
      if (!attachment) {
        return await interaction.reply({
          content: '❌ Veuillez joindre un fichier `.json` à importer.',
          flags: MessageFlags.Ephemeral
        });
      }
      return await handleTemplateFileImport(interaction, attachment);
    }

    if (subcommand === 'save') {
      const limit = 10;

      let count = 0;
      try {
        if (db) {
          const [countRows] = await db.query(
            'SELECT COUNT(*) AS count FROM user_templates WHERE user_id = ?',
            [interaction.user.id]
          );
          count = countRows?.[0]?.count || 0;
        }
      } catch (_) {}

      if (count >= limit) {
        return interaction.reply({
          content: `❌ **Limite atteinte** : Vous possédez déjà **${count}/${limit}** templates sauvegardés.`,
          flags: MessageFlags.Ephemeral
        });
      }

      const modal = new ModalBuilder()
        .setCustomId('template:modal:save')
        .setTitle('💾 Sauvegarder ce serveur en Template');

      const nameInput = new TextInputBuilder()
        .setCustomId('template_name_input')
        .setLabel('Nom du template')
        .setStyle(TextInputStyle.Short)
        .setPlaceholder('Ex: Mon Serveur Communautaire')
        .setRequired(true)
        .setMaxLength(80);

      modal.addComponents(new ActionRowBuilder().addComponents(nameInput));
      return await interaction.showModal(modal);
    }

    // Par défaut (sans sous-commande ou subcommand === 'hub') : afficher le Hub
    const payload = await generateTemplateHubPayload(interaction.guild, interaction.user.id);
    return await interaction.reply(payload);
  }
};

module.exports = {
  template,
  generateTemplateHubPayload,
  generateTemplatePreviewPayload,
  generateImportedPreviewPayload,
  handleTemplateFileImport,
  handleTemplateActions
};
