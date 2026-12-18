// ─────────────────────────────────────────────────────────────────────────────
//  COMMAND / PERMISSIONS — Gestionnaire de Niveaux Dynamiques & Hiérarchie
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');
const db = require('../data/db');
const { parseJsonArray } = require('../utils/permissions');

// Stockage en mémoire du niveau actif consulté par utilisateur (guildId:userId -> levelId)
const activeUserPermLevels = new Map();

/**
 * Récupère les niveaux de permissions dynamiques de la base de données.
 * Si aucun niveau custom n'existe mais que l'ancienne table `permissions` en contient,
 * procède à une migration transparente.
 * 
 * @param {string} guildId 
 * @returns {Promise<Array<object>>}
 */
async function getPermsFromDB(guildId) {
  if (!db) return [];
  try {
    const [rows] = await db.query(
      'SELECT level_id, level_name, priority, role_ids, allowed_commands, denied_commands FROM custom_permissions WHERE guild_id = ? ORDER BY priority DESC',
      [guildId]
    );

    if (rows && rows.length > 0) {
      return rows.map(r => ({
        level_id: r.level_id,
        level_name: r.level_name,
        priority: Number(r.priority) || 0,
        role_ids: parseJsonArray(r.role_ids),
        allowed_commands: parseJsonArray(r.allowed_commands),
        denied_commands: parseJsonArray(r.denied_commands)
      }));
    }

    // Migration transparente si l'ancienne table `permissions` contient des données
    const [legacyRows] = await db.query(
      'SELECT perm_id, description, roleid, commands FROM permissions WHERE guild_id = ?',
      [guildId]
    );

    if (legacyRows && legacyRows.length > 0) {
      const migrated = [];
      for (const leg of legacyRows) {
        // Ne migrer que les niveaux qui ont au moins un rôle ou une commande configurée
        const roleIds = leg.roleid ? [leg.roleid] : [];
        const allowedCmds = parseJsonArray(leg.commands);
        if (roleIds.length === 0 && allowedCmds.length === 0) continue;

        const numMatch = leg.perm_id.match(/\d+/);
        const prio = numMatch ? parseInt(numMatch[0], 10) * 10 : 10;
        const name = leg.description ? leg.description.substring(0, 50) : `Niveau ${leg.perm_id}`;

        await db.query(
          'INSERT INTO custom_permissions (guild_id, level_id, level_name, priority, role_ids, allowed_commands, denied_commands) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE level_name = VALUES(level_name), priority = VALUES(priority), role_ids = VALUES(role_ids), allowed_commands = VALUES(allowed_commands)',
          [guildId, leg.perm_id, name, prio, JSON.stringify(roleIds), JSON.stringify(allowedCmds), JSON.stringify([])]
        );

        migrated.push({
          level_id: leg.perm_id,
          level_name: name,
          priority: prio,
          role_ids: roleIds,
          allowed_commands: allowedCmds,
          denied_commands: []
        });
      }

      // CRUCIAL : Supprimer définitivement les lignes de l'ancienne table `permissions`
      // pour éviter qu'elles ne réapparaissent si l'utilisateur supprime son niveau !
      await db.query('DELETE FROM permissions WHERE guild_id = ?', [guildId]).catch(() => {});

      migrated.sort((a, b) => b.priority - a.priority);
      return migrated;
    }

    return [];
  } catch (e) {
    console.error('[Permissions DB] Erreur lecture custom_permissions :', e.message);
    return [];
  }
}

/**
 * Sauvegarde un niveau dans `custom_permissions`
 */
async function saveCustomPerm(guildId, level) {
  if (!db) return;
  await db.query(
    'INSERT INTO custom_permissions (guild_id, level_id, level_name, priority, role_ids, allowed_commands, denied_commands) VALUES (?, ?, ?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE level_name = VALUES(level_name), priority = VALUES(priority), role_ids = VALUES(role_ids), allowed_commands = VALUES(allowed_commands), denied_commands = VALUES(denied_commands)',
    [
      guildId,
      level.level_id,
      level.level_name,
      level.priority || 0,
      JSON.stringify(level.role_ids || []),
      JSON.stringify(level.allowed_commands || []),
      JSON.stringify(level.denied_commands || [])
    ]
  );
  // Nettoyer toute trace de l'ancien système pour éviter les conflits
  await db.query('DELETE FROM permissions WHERE guild_id = ?', [guildId]).catch(() => {});
}

/**
 * Supprime un niveau dans `custom_permissions` et dans l'ancienne table `permissions`
 */
async function deleteCustomPerm(guildId, levelId) {
  if (!db) return;
  await Promise.all([
    db.query('DELETE FROM custom_permissions WHERE guild_id = ? AND level_id = ?', [guildId, levelId]).catch(() => {}),
    db.query('DELETE FROM permissions WHERE guild_id = ? AND perm_id = ?', [guildId, levelId]).catch(() => {})
  ]);
  // Nettoyer également l'ancienne table pour garantir qu'aucun palier fantôme ne subsiste
  await db.query('DELETE FROM permissions WHERE guild_id = ?', [guildId]).catch(() => {});
}

/**
 * Génère le menu principal de gestion des permissions dynamiques
 */
function generateMainMenu(guild, levels = []) {
  const container = { type: 17, components: [] };

  container.components.push({
    type: 10,
    content:
      `🛡️ **PERMISSIONS DYNAMIQUES & PROTECTION HIÉRARCHIQUE**\n\n` +
      `Gérez des niveaux de droits sur-mesure avec priorité hiérarchique et héritage cumulatif.\n\n` +
      `• **⚡ Priorité numérique :** Un niveau supérieur hérite automatiquement de toutes les commandes des niveaux inférieurs.\n` +
      `• **🛡️ Protection contre le ciblage :** Un modérateur ne peut sanctionner (*kick, ban, mute, nick, drag...*) qu'un membre ayant une priorité **strictement inférieure** à la sienne.\n` +
      `• **👑 Propriétaire du serveur :** Possède une priorité absolue et un accès total (\`*\`).`
  });

  container.components.push({ type: 14, spacing: 2, divider: true });

  const rows = Array.isArray(levels) ? levels : [];

  if (rows.length > 0) {
    const options = rows.slice(0, 25).map(lvl => {
      const rolesNames = lvl.role_ids && lvl.role_ids.length
        ? lvl.role_ids.map(rId => {
            const r = guild.roles.cache.get(rId);
            return r ? `@${r.name}` : `ID:${rId}`;
          }).join(', ')
        : 'Aucun rôle';

      const cmdsSummary = (lvl.allowed_commands || []).includes('*')
        ? 'Toutes (*)'
        : (lvl.allowed_commands && lvl.allowed_commands.length ? `${lvl.allowed_commands.length} cmd(s)` : '0 cmd');

      return {
        label: `${lvl.level_name} (Priorité: ${lvl.priority})`.substring(0, 100),
        description: `Rôles: ${rolesNames.substring(0, 50)} | Cmds: ${cmdsSummary}`.substring(0, 100),
        value: lvl.level_id
      };
    });

    const selectRow = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('perm_select_level')
        .setPlaceholder('Choisir un niveau hiérarchique à configurer')
        .addOptions(options)
    );
    container.components.push(selectRow.toJSON());
  } else {
    container.components.push({
      type: 10,
      content: `*Aucun niveau dynamique n'est encore configuré sur ce serveur. Créez-en un ou initialisez le modèle recommandé.*`
    });
  }

  const actionButtons = [
    new ButtonBuilder().setCustomId('perm_btn_create').setLabel('Créer un Niveau').setStyle(ButtonStyle.Success).setEmoji('➕')
  ];

  if (rows.length === 0) {
    actionButtons.push(
      new ButtonBuilder().setCustomId('perm_btn_seed_default').setLabel('Modèle Standard (Auto)').setStyle(ButtonStyle.Primary).setEmoji('⚡')
    );
  }

  actionButtons.push(
    new ButtonBuilder().setCustomId('btn_config_help_permissions').setLabel('Aide').setStyle(ButtonStyle.Secondary).setEmoji('❓'),
    new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
  );

  const navRow = new ActionRowBuilder().addComponents(actionButtons);
  container.components.push(navRow.toJSON());

  return { content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Génère la vue détaillée d'un niveau spécifique
 */
function generateDetailView(guild, level) {
  const container = { type: 17, components: [] };

  container.components.push({
    type: 10,
    content: `**🔧 Configuration du Niveau : ${level.level_name}**`
  });

  container.components.push({ type: 14, spacing: 2, divider: true });

  let rolesFormatted = '*Aucun rôle associé (personne ne possède ce niveau pour le moment).*';
  if (level.role_ids && level.role_ids.length) {
    const roleTags = level.role_ids.map(rId => {
      const r = guild.roles.cache.get(rId);
      return r ? `<@&${r.id}>` : `\`${rId}\` *(supprimé)*`;
    });
    rolesFormatted = roleTags.length > 10
      ? roleTags.slice(0, 10).join(', ') + ` *...et ${roleTags.length - 10} autre(s)*`
      : roleTags.join(', ');
  }

  let allowedFormatted = '*Aucune commande directement autorisée à ce niveau.*';
  if (level.allowed_commands && level.allowed_commands.length) {
    if (level.allowed_commands.includes('*')) {
      allowedFormatted = '🌟 **Toutes les commandes (`*`)**';
    } else {
      const cmdsList = level.allowed_commands.map(c => `\`${c}\``);
      allowedFormatted = cmdsList.length > 15
        ? cmdsList.slice(0, 15).join(', ') + ` *...et ${cmdsList.length - 15} autre(s)*`
        : cmdsList.join(', ');
    }
  }

  let deniedFormatted = '*Aucun refus explicite.*';
  if (level.denied_commands && level.denied_commands.length) {
    const deniedList = level.denied_commands.map(c => `\`${c}\``);
    deniedFormatted = deniedList.length > 12
      ? deniedList.slice(0, 12).join(', ') + ` *...et ${deniedList.length - 12} autre(s)*`
      : deniedList.join(', ');
  }

  container.components.push({
    type: 10,
    content:
      `• **🏷️ Nom du Niveau :** **${level.level_name}**\n` +
      `• **⚡ Priorité Hiérarchique :** \`${level.priority}\` *(Hérite des droits de tous les niveaux ≤ ${level.priority})*\n\n` +
      `**👥 Rôles Associés :**\n${rolesFormatted}\n\n` +
      `**✅ Commandes Autorisées :**\n${allowedFormatted}\n\n` +
      `**⛔ Commandes Refusées (Explicites) :**\n${deniedFormatted}`
  });

  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('perm_edit_info').setLabel('Nom & Priorité').setStyle(ButtonStyle.Secondary).setEmoji('📝'),
    new ButtonBuilder().setCustomId('perm_edit_roles').setLabel('Rôles').setStyle(ButtonStyle.Primary).setEmoji('👥'),
    new ButtonBuilder().setCustomId('perm_edit_allowed').setLabel('Cmds Autorisées').setStyle(ButtonStyle.Success).setEmoji('✅'),
    new ButtonBuilder().setCustomId('perm_edit_denied').setLabel('Cmds Refusées').setStyle(ButtonStyle.Danger).setEmoji('⛔')
  );

  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('perm_delete_level').setLabel('Supprimer le niveau').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
    new ButtonBuilder().setCustomId('perm_back_main').setLabel('Retour Menu').setStyle(ButtonStyle.Secondary).setEmoji('↩️')
  );

  container.components.push(row1.toJSON());
  container.components.push(row2.toJSON());

  return { content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral };
}

/**
 * Gestionnaire d'interactions pour le système de permissions
 */
async function handlePermissionsInteraction(interaction) {
  const guild = interaction.guild;
  const user = interaction.user;
  const customId = interaction.customId;
  const key = `${guild.id}:${user.id}`;

  const { PermissionFlagsBits } = require('discord.js');
  const isAdmin = interaction.member?.id === guild?.ownerId || interaction.member?.permissions?.has(PermissionFlagsBits.Administrator);
  if (!isAdmin) {
    return await interaction.reply({
      content: '❌ **Permissions insuffisantes** : Vous devez être Administrateur pour gérer les permissions.',
      flags: MessageFlags.Ephemeral
    });
  }

  try {
    let levels = await getPermsFromDB(guild.id);

    // 1. Bouton Retour au menu principal
    if (customId === 'perm_back_main' || customId === 'perm_cancel_edit') {
      activeUserPermLevels.delete(key);
      const payload = generateMainMenu(guild, levels);
      return await interaction.update(payload);
    }

    // 2. Sélection d'un niveau depuis le menu déroulant
    if (customId === 'perm_select_level') {
      const selectedId = interaction.values[0];
      activeUserPermLevels.set(key, selectedId);
      const lvl = levels.find(l => l.level_id === selectedId);
      if (!lvl) {
        return await interaction.reply({ content: '❌ Niveau introuvable.', flags: MessageFlags.Ephemeral });
      }
      const detailPayload = generateDetailView(guild, lvl);
      return await interaction.update(detailPayload);
    }

    // 3. Bouton Créer un nouveau niveau (Modal)
    if (customId === 'perm_btn_create') {
      const modal = new ModalBuilder()
        .setCustomId('perm_modal_create')
        .setTitle('➕ Créer un Niveau Hiérarchique');

      const nameInput = new TextInputBuilder()
        .setCustomId('level_name')
        .setLabel('Nom du niveau (ex: Modérateur Chat)')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(80)
        .setRequired(true);

      const prioInput = new TextInputBuilder()
        .setCustomId('level_priority')
        .setLabel('Priorité hiérarchique (ex: 10, 50)')
        .setStyle(TextInputStyle.Short)
        .setMaxLength(5)
        .setPlaceholder('50')
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(nameInput),
        new ActionRowBuilder().addComponents(prioInput)
      );

      return await interaction.showModal(modal);
    }

    // 4. Soumission Modal Création
    if (customId === 'perm_modal_create') {
      const name = interaction.fields.getTextInputValue('level_name').trim();
      const prioRaw = interaction.fields.getTextInputValue('level_priority').trim();
      const prio = parseInt(prioRaw, 10) || 10;
      const levelId = `lvl_${Date.now()}`;

      const newLevel = {
        level_id: levelId,
        level_name: name,
        priority: prio,
        role_ids: [],
        allowed_commands: [],
        denied_commands: []
      };

      await saveCustomPerm(guild.id, newLevel);
      activeUserPermLevels.set(key, levelId);
      levels = await getPermsFromDB(guild.id);
      const detailPayload = generateDetailView(guild, newLevel);
      return await interaction.update(detailPayload);
    }

    // 5. Initialisation Modèle Standard (Auto)
    if (customId === 'perm_btn_seed_default') {
      const defaults = [
        {
          level_id: 'lvl_helper',
          level_name: 'Helper / Assistant Vocal',
          priority: 10,
          role_ids: [],
          allowed_commands: ['drag', 'find', 'stats'],
          denied_commands: []
        },
        {
          level_id: 'lvl_modo_chat',
          level_name: 'Modérateur Chat',
          priority: 25,
          role_ids: [],
          allowed_commands: ['clear', 'snipe', 'nick'],
          denied_commands: []
        },
        {
          level_id: 'lvl_modo_confirme',
          level_name: 'Modérateur Confirmé',
          priority: 50,
          role_ids: [],
          allowed_commands: ['muteall', 'moveall', 'lock', 'unlock', 'view', 'unview'],
          denied_commands: []
        },
        {
          level_id: 'lvl_responsable',
          level_name: 'Responsable Staff',
          priority: 75,
          role_ids: [],
          allowed_commands: ['lockall', 'unlockall', 'logs', 'say'],
          denied_commands: []
        },
        {
          level_id: 'lvl_admin',
          level_name: 'Administrateur',
          priority: 100,
          role_ids: [],
          allowed_commands: ['*'],
          denied_commands: []
        }
      ];

      for (const d of defaults) {
        await saveCustomPerm(guild.id, d);
      }

      levels = await getPermsFromDB(guild.id);
      const payload = generateMainMenu(guild, levels);
      return await interaction.update(payload);
    }

    // Récupération du niveau actuellement sélectionné
    const currentLevelId = activeUserPermLevels.get(key);
    const currentLevel = levels.find(l => l.level_id === currentLevelId);

    // 6. Demande de confirmation pour la suppression du niveau
    if (customId === 'perm_delete_level') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      const confirmRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId(`perm_confirm_del_${currentLevel.level_id}`).setLabel('Confirmer la suppression').setStyle(ButtonStyle.Danger).setEmoji('🗑️'),
        new ButtonBuilder().setCustomId('perm_cancel_edit').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
      );

      const container = { type: 17, components: [] };
      container.components.push({
        type: 10,
        content: `⚠️ **Confirmation de suppression**\n\nÊtes-vous certain de vouloir supprimer définitivement le niveau **${currentLevel.level_name}** (Priorité: \`${currentLevel.priority}\`) ?\n\n*Cette action est irréversible et révoquera les permissions associées à ses rôles.*`
      });
      container.components.push({ type: 14, spacing: 2, divider: true });
      container.components.push(confirmRow.toJSON());

      return await interaction.update({ content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral });
    }

    // 6b. Confirmation effective de la suppression
    if (customId.startsWith('perm_confirm_del_')) {
      const delId = customId.replace('perm_confirm_del_', '');
      await deleteCustomPerm(guild.id, delId);
      activeUserPermLevels.delete(key);
      levels = await getPermsFromDB(guild.id);
      const payload = generateMainMenu(guild, levels);
      return await interaction.update(payload);
    }

    // 7. Modification Nom & Priorité (Modal)
    if (customId === 'perm_edit_info') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      const safeLevelName = (currentLevel.level_name || 'Niveau').substring(0, 30);
      const modal = new ModalBuilder()
        .setCustomId(`perm_modal_edit_${currentLevel.level_id}`)
        .setTitle(`Modifier : ${safeLevelName}`);

      const nameInput = new TextInputBuilder()
        .setCustomId('edit_name')
        .setLabel('Nom du niveau')
        .setStyle(TextInputStyle.Short)
        .setValue(currentLevel.level_name || '')
        .setMaxLength(80)
        .setRequired(true);

      const prioInput = new TextInputBuilder()
        .setCustomId('edit_prio')
        .setLabel('Priorité hiérarchique')
        .setStyle(TextInputStyle.Short)
        .setValue(String(currentLevel.priority || 10))
        .setMaxLength(5)
        .setRequired(true);

      modal.addComponents(
        new ActionRowBuilder().addComponents(nameInput),
        new ActionRowBuilder().addComponents(prioInput)
      );

      return await interaction.showModal(modal);
    }

    // 8. Traitement Modal Modification Nom & Priorité
    if (customId.startsWith('perm_modal_edit_')) {
      const targetLvlId = customId.replace('perm_modal_edit_', '');
      const lvl = levels.find(l => l.level_id === targetLvlId);
      if (!lvl) {
        return await interaction.reply({ content: '❌ Niveau introuvable.', flags: MessageFlags.Ephemeral });
      }

      lvl.level_name = interaction.fields.getTextInputValue('edit_name').trim();
      lvl.priority = parseInt(interaction.fields.getTextInputValue('edit_prio').trim(), 10) || 10;

      await saveCustomPerm(guild.id, lvl);
      levels = await getPermsFromDB(guild.id);
      const updatedLvl = levels.find(l => l.level_id === targetLvlId) || lvl;
      const detailPayload = generateDetailView(guild, updatedLvl);
      return await interaction.update(detailPayload);
    }

    // 9. Modification des Rôles (Affichage du RoleSelectMenu)
    if (customId === 'perm_edit_roles') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      const roleRow = new ActionRowBuilder().addComponents(
        new RoleSelectMenuBuilder()
          .setCustomId('perm_select_roles_input')
          .setPlaceholder('Sélectionner un ou plusieurs rôles pour ce niveau')
          .setMinValues(0)
          .setMaxValues(10)
      );

      const backRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('perm_cancel_edit').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
      );

      const container = { type: 17, components: [] };
      container.components.push({
        type: 10,
        content: `**👥 Attribution des rôles pour le niveau : ${currentLevel.level_name}**\nSélectionnez les rôles associés à ce palier hiérarchique.`
      });
      container.components.push({ type: 14, spacing: 2, divider: true });
      container.components.push(roleRow.toJSON());
      container.components.push(backRow.toJSON());

      return await interaction.update({ content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral });
    }

    // 10. Sauvegarde des rôles sélectionnés
    if (customId === 'perm_select_roles_input') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      currentLevel.role_ids = interaction.values;
      await saveCustomPerm(guild.id, currentLevel);
      levels = await getPermsFromDB(guild.id);
      const updated = levels.find(l => l.level_id === currentLevel.level_id) || currentLevel;
      const detailPayload = generateDetailView(guild, updated);
      return await interaction.update(detailPayload);
    }

    // 11. Modification des Commandes Autorisées (StringSelectMenu)
    if (customId === 'perm_edit_allowed') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      const botCmds = Array.from(interaction.client.commands ? interaction.client.commands.keys() : []);
      // Ajout des commandes prefix
      const prefixCmds = ['clear', 'drag', 'find', 'lock', 'lockall', 'logs', 'moveall', 'muteall', 'nick', 'say', 'snipe', 'stats', 'topstats', 'view', 'unview', 'unlock', 'unlockall'];
      const allDistinctCmds = Array.from(new Set([...botCmds, ...prefixCmds])).sort();
      const allCmds = ['*', ...allDistinctCmds];

      const options = allCmds.slice(0, 25).map(c => ({
        label: c === '*' ? '🌟 Toutes les commandes (*)' : `/${c}`,
        value: c,
        default: currentLevel.allowed_commands.includes(c)
      }));

      const cmdRow = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('perm_select_allowed_input')
          .setPlaceholder('Sélectionner les commandes autorisées')
          .setMinValues(0)
          .setMaxValues(options.length)
          .addOptions(options)
      );

      const backRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('perm_cancel_edit').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
      );

      const container = { type: 17, components: [] };
      container.components.push({
        type: 10,
        content: `**✅ Commandes autorisées pour le niveau : ${currentLevel.level_name}**\n*Note : Ce niveau hérite aussi automatiquement des commandes des niveaux de priorité inférieure.*`
      });
      container.components.push({ type: 14, spacing: 2, divider: true });
      container.components.push(cmdRow.toJSON());
      container.components.push(backRow.toJSON());

      return await interaction.update({ content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral });
    }

    // 12. Sauvegarde des Commandes Autorisées
    if (customId === 'perm_select_allowed_input') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      currentLevel.allowed_commands = interaction.values;
      await saveCustomPerm(guild.id, currentLevel);
      levels = await getPermsFromDB(guild.id);
      const updated = levels.find(l => l.level_id === currentLevel.level_id) || currentLevel;
      const detailPayload = generateDetailView(guild, updated);
      return await interaction.update(detailPayload);
    }

    // 13. Modification des Commandes Refusées (StringSelectMenu)
    if (customId === 'perm_edit_denied') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      const botCmds = Array.from(interaction.client.commands ? interaction.client.commands.keys() : []);
      const prefixCmds = ['clear', 'drag', 'find', 'lock', 'lockall', 'logs', 'moveall', 'muteall', 'nick', 'say', 'snipe', 'stats', 'topstats', 'view', 'unview', 'unlock', 'unlockall'];
      const allDistinctCmds = Array.from(new Set([...botCmds, ...prefixCmds])).sort();

      const options = allDistinctCmds.slice(0, 25).map(c => ({
        label: `⛔ /${c} (Refus strict)`,
        value: c,
        default: currentLevel.denied_commands.includes(c)
      }));

      const cmdRow = new ActionRowBuilder().addComponents(
        new StringSelectMenuBuilder()
          .setCustomId('perm_select_denied_input')
          .setPlaceholder('Sélectionner les commandes explicitement refusées')
          .setMinValues(0)
          .setMaxValues(options.length)
          .addOptions(options)
      );

      const backRow = new ActionRowBuilder().addComponents(
        new ButtonBuilder().setCustomId('perm_cancel_edit').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
      );

      const container = { type: 17, components: [] };
      container.components.push({
        type: 10,
        content: `**⛔ Commandes refusées pour le niveau : ${currentLevel.level_name}**\n*Ces commandes seront strictement interdites pour ce palier, même si un niveau inférieur les autorise.*`
      });
      container.components.push({ type: 14, spacing: 2, divider: true });
      container.components.push(cmdRow.toJSON());
      container.components.push(backRow.toJSON());

      return await interaction.update({ content: '', embeds: [], components: [container], flags: 32768 | MessageFlags.Ephemeral });
    }

    // 14. Sauvegarde des Commandes Refusées
    if (customId === 'perm_select_denied_input') {
      if (!currentLevel) {
        return await interaction.reply({ content: '❌ Session expirée, réouvrez les permissions.', flags: MessageFlags.Ephemeral });
      }

      currentLevel.denied_commands = interaction.values;
      await saveCustomPerm(guild.id, currentLevel);
      levels = await getPermsFromDB(guild.id);
      const updated = levels.find(l => l.level_id === currentLevel.level_id) || currentLevel;
      const detailPayload = generateDetailView(guild, updated);
      return await interaction.update(detailPayload);
    }

  } catch (err) {
    console.error('[Permissions] Erreur interaction :', err);
    if (!interaction.replied && !interaction.deferred) {
      return await interaction.reply({ content: '❌ Une erreur est survenue lors de la gestion des permissions.', flags: MessageFlags.Ephemeral });
    }
  }
}

module.exports = {
  getPermsFromDB,
  generateMainMenu,
  handlePermissionsInteraction
};
