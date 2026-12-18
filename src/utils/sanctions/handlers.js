const {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');

const db = require('../../data/db');
const logger = require('../logger');
const { sendSystemLog } = require('../systemLogger');
const { canTargetMember } = require('../hierarchyCheck');

/**
 * Extraction d'un ID d'utilisateur depuis un texte de mention ou d'ID brut
 */
function extractUserId(rawInput) {
  if (!rawInput) return null;
  const cleaned = rawInput.trim();
  const mentionMatch = cleaned.match(/^<@!?(\d{17,19})>$/);
  if (mentionMatch) return mentionMatch[1];
  if (/^\d{17,19}$/.test(cleaned)) return cleaned;
  return null;
}

/**
 * Conversion d'une chaîne de durée (ex: 10m, 1h, 2d, 30s) en millisecondes
 */
function parseDurationToMs(str) {
  if (!str) return null;
  const s = str.trim().toLowerCase();
  const match = s.match(/^(\d+)\s*([smdhw])$/);
  if (!match) return null;

  const value = parseInt(match[1], 10);
  const unit = match[2];

  switch (unit) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    case 'w': return value * 7 * 24 * 60 * 60 * 1000;
    default: return null;
  }
}

/**
 * Gestion du clic sur les boutons du panneau de sanctions
 */
async function handleSanctionButton(interaction) {
  const customId = interaction.customId;

  // 1. Bouton WARN
  if (customId === 'btn_sanction_warn') {
    const modal = new ModalBuilder()
      .setCustomId('modal_sanction_warn')
      .setTitle('⚠️ Appliquer un Avertissement (Warn)');

    const targetInput = new TextInputBuilder()
      .setCustomId('target_input')
      .setLabel('Utilisateur (ID ou Mention)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 123456789012345678 ou @User')
      .setRequired(true);

    const reasonInput = new TextInputBuilder()
      .setCustomId('reason_input')
      .setLabel('Motif de la sanction')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Non-respect du règlement, spam')
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(reasonInput)
    );

    return await interaction.showModal(modal);
  }

  // 2. Bouton MUTE
  if (customId === 'btn_sanction_mute') {
    const modal = new ModalBuilder()
      .setCustomId('modal_sanction_mute')
      .setTitle('🔇 Rendre Muet (Mute)');

    const targetInput = new TextInputBuilder()
      .setCustomId('target_input')
      .setLabel('Utilisateur (ID ou Mention)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 123456789012345678 ou @User')
      .setRequired(true);

    const durationInput = new TextInputBuilder()
      .setCustomId('duration_input')
      .setLabel('Durée (ex: 10m, 1h, 2d)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 10m, 2h, 1d')
      .setRequired(true);

    const reasonInput = new TextInputBuilder()
      .setCustomId('reason_input')
      .setLabel('Motif du mute')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Provocation répétée')
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(durationInput),
      new ActionRowBuilder().addComponents(reasonInput)
    );

    return await interaction.showModal(modal);
  }

  // 3. Bouton BAN
  if (customId === 'btn_sanction_ban') {
    const modal = new ModalBuilder()
      .setCustomId('modal_sanction_ban')
      .setTitle('⛔ Bannir un Membre (Ban)');

    const targetInput = new TextInputBuilder()
      .setCustomId('target_input')
      .setLabel('Utilisateur (ID ou Mention)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 123456789012345678 ou @User')
      .setRequired(true);

    const durationInput = new TextInputBuilder()
      .setCustomId('duration_input')
      .setLabel('Durée (-1 pour définitif, sinon ex: 7d)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('-1 = Ban def, sinon ex: 7d, 24h')
      .setRequired(true);

    const reasonInput = new TextInputBuilder()
      .setCustomId('reason_input')
      .setLabel('Motif du ban')
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder('Ex: Raid, insultes graves')
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(durationInput),
      new ActionRowBuilder().addComponents(reasonInput)
    );

    return await interaction.showModal(modal);
  }

  // 4. Bouton LISTE DES SANCTIONS
  if (customId === 'btn_sanction_list') {
    const modal = new ModalBuilder()
      .setCustomId('modal_sanction_list')
      .setTitle('📜 Liste des Sanctions');

    const targetInput = new TextInputBuilder()
      .setCustomId('target_input')
      .setLabel('ID ou Mention (Optionnel)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Laissez vide pour voir toutes les sanctions du serveur')
      .setRequired(false);

    modal.addComponents(new ActionRowBuilder().addComponents(targetInput));

    return await interaction.showModal(modal);
  }
}

/**
 * Traitement de la soumission des modales de sanctions
 */
async function handleSanctionModalSubmit(interaction) {
  const customId = interaction.customId;
  const guild = interaction.guild;
  const moderator = interaction.member;

  if (!db) {
    return interaction.reply({ content: '❌ Base de données indisponible.', flags: MessageFlags.Ephemeral });
  }

  const isMod = moderator.permissions.has(PermissionFlagsBits.ModerateMembers) ||
    moderator.permissions.has(PermissionFlagsBits.KickMembers) ||
    moderator.permissions.has(PermissionFlagsBits.BanMembers) ||
    moderator.permissions.has(PermissionFlagsBits.Administrator);

  if (!isMod) {
    return interaction.reply({
      content: '❌ **Permission refusée** : Vous devez être modérateur pour utiliser le panneau de sanctions.',
      flags: MessageFlags.Ephemeral
    });
  }

  // A. SOUMISSION LISTE SANCTIONS
  if (customId === 'modal_sanction_list') {
    const rawTarget = interaction.fields.getTextInputValue('target_input');
    const targetId = extractUserId(rawTarget);

    try {
      let rows;
      if (targetId) {
        [rows] = await db.query(
          'SELECT * FROM guild_sanctions WHERE guild_id = ? AND target_id = ? ORDER BY created_at DESC LIMIT 15',
          [guild.id, targetId]
        );
      } else {
        [rows] = await db.query(
          'SELECT * FROM guild_sanctions WHERE guild_id = ? ORDER BY created_at DESC LIMIT 15',
          [guild.id]
        );
      }

      const embed = new EmbedBuilder()
        .setColor('#5865F2')
        .setTitle(`📜 Historique des Sanctions — ${guild.name}`)
        .setFooter({ text: `Demandé par ${interaction.user.tag}`, iconURL: interaction.user.displayAvatarURL({ dynamic: true }) })
        .setTimestamp();

      if (!rows || rows.length === 0) {
        embed.setDescription(
          targetId
            ? `Aucune sanction enregistrée pour l'utilisateur \`${targetId}\`.`
            : `Aucune sanction enregistrée sur ce serveur.`
        );
      } else {
        let contentStr = "";
        rows.forEach((row) => {
          const dateStr = new Date(row.created_at).toLocaleDateString('fr-FR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
          });
          const dur = row.duration ? ` • **Durée :** \`${row.duration}\`` : '';
          contentStr += `**#${row.id} | [${row.type}]** <@${row.target_id}> (\`${row.target_id}\`)\n` +
            `• **Motif :** ${row.reason}${dur}\n` +
            `• **Modérateur :** <@${row.moderator_id}>\n` +
            `• **Date :** ${dateStr}\n\n`;
        });
        embed.setDescription(contentStr.trim());
      }

      return await interaction.reply({
        embeds: [embed],
        flags: MessageFlags.Ephemeral
      });
    } catch (err) {
      logger.error('[SanctionManager] Erreur lors de la lecture des sanctions :', err.message);
      return await interaction.reply({ content: '❌ Erreur lors de la récupération des sanctions.', flags: MessageFlags.Ephemeral });
    }
  }

  // B. TRAITEMENT WARN / MUTE / BAN
  const rawTarget = interaction.fields.getTextInputValue('target_input');
  const reason = interaction.fields.getTextInputValue('reason_input');
  const targetId = extractUserId(rawTarget);

  if (!targetId) {
    return interaction.reply({
      content: '❌ **Utilisateur invalide** : Veuillez fournir une mention valide ou un ID à 17-19 chiffres.',
      flags: MessageFlags.Ephemeral
    });
  }

  let targetMember = null;
  try {
    targetMember = await guild.members.fetch(targetId).catch(() => null);
  } catch (_) { }

  if (targetMember) {
    const targetCheck = await canTargetMember(moderator, targetMember);
    if (!targetCheck.canTarget) {
      return interaction.reply({
        content: `❌ **Hiérarchie insuffisante** : ${targetCheck.reason}`,
        flags: MessageFlags.Ephemeral
      });
    }
  }

  // 1. ACTION WARN
  if (customId === 'modal_sanction_warn') {
    try {
      const targetTag = targetMember ? targetMember.user.tag : targetId;

      await db.query(
        'INSERT INTO guild_sanctions (guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?, NULL)',
        [guild.id, targetId, targetTag, moderator.id, moderator.user.tag, 'WARN', reason]
      );

      if (targetMember) {
        const dmEmbed = new EmbedBuilder()
          .setColor('#FEE75C')
          .setTitle('⚠️ Avertissement Reçu')
          .setDescription(
            `Vous avez reçu un avertissement sur le serveur **${guild.name}**.\n\n` +
            `• **Motif :** ${reason}\n` +
            `• **Modérateur :** ${interaction.user.tag}`
          )
          .setFooter({ text: guild.name, iconURL: guild.iconURL() })
          .setTimestamp();
        await targetMember.send({ embeds: [dmEmbed] }).catch(() => null);
      }

      await sendSystemLog(guild, 'log_moderation', {
        title: '⚠️ Sanction : Avertissement (Warn)',
        color: '#FEE75C',
        description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n` +
          `🛡️ **Modérateur :** ${interaction.user} (\`${interaction.user.tag}\`)\n` +
          `📝 **Motif :** ${reason}`
      });

      const container = { type: 17, components: [] };
      container.components.push({ type: 10, content: `✅ **Avertissement appliqué avec succès** à <@${targetId}> pour : *${reason}*` });
      return await interaction.reply({ components: [container], flags: 32768 | MessageFlags.Ephemeral });

    } catch (err) {
      logger.error('[SanctionManager] Erreur Warn :', err.message);
      return await interaction.reply({ content: '❌ Impossible d\'enregistrer l\'avertissement.', flags: MessageFlags.Ephemeral });
    }
  }

  // 2. ACTION MUTE
  if (customId === 'modal_sanction_mute') {
    const durationStr = interaction.fields.getTextInputValue('duration_input');
    const durationMs = parseDurationToMs(durationStr);

    if (!durationMs) {
      return interaction.reply({
        content: '❌ **Format de durée invalide** : Utilisez un format comme `10m` (10 minutes), `2h` (2 heures) ou `1d` (1 jour).',
        flags: MessageFlags.Ephemeral
      });
    }

    if (!targetMember) {
      return interaction.reply({
        content: '❌ **Membre introuvable** : L\'utilisateur doit être présent sur le serveur pour être rendu muet.',
        flags: MessageFlags.Ephemeral
      });
    }

    if (!targetMember.moderatable) {
      return interaction.reply({
        content: '❌ **Permission du bot insuffisante** : Le bot ne peut pas rendre muet cet utilisateur (rôle trop élevé).',
        flags: MessageFlags.Ephemeral
      });
    }

    try {
      await targetMember.timeout(durationMs, reason);

      await db.query(
        'INSERT INTO guild_sanctions (guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [guild.id, targetId, targetMember.user.tag, moderator.id, moderator.user.tag, 'MUTE', reason, durationStr]
      );

      const dmEmbed = new EmbedBuilder()
        .setColor('#FEE75C')
        .setTitle('🔇 Exclusion Temporaire (Mute)')
        .setDescription(
          `Vous avez été rendu muet sur le serveur **${guild.name}**.\n\n` +
          `• **Durée :** \`${durationStr}\`\n` +
          `• **Motif :** ${reason}\n` +
          `• **Modérateur :** ${interaction.user.tag}`
        )
        .setFooter({ text: guild.name, iconURL: guild.iconURL() })
        .setTimestamp();
      await targetMember.send({ embeds: [dmEmbed] }).catch(() => null);

      await sendSystemLog(guild, 'log_moderation', {
        title: '🔇 Sanction : Mute (Timeout)',
        color: '#FEE75C',
        description: `👤 **Cible :** ${targetMember} (\`${targetMember.user.tag}\` - \`${targetMember.id}\`)\n` +
          `⏱️ **Durée :** \`${durationStr}\`\n` +
          `🛡️ **Modérateur :** ${interaction.user} (\`${interaction.user.tag}\`)\n` +
          `📝 **Motif :** ${reason}`
      });

      const container = { type: 17, components: [] };
      container.components.push({ type: 10, content: `✅ **<@${targetId}> a été rendu muet** pendant **${durationStr}** pour : *${reason}*` });
      return await interaction.reply({ components: [container], flags: 32768 | MessageFlags.Ephemeral });

    } catch (err) {
      logger.error('[SanctionManager] Erreur Mute :', err.message);
      return await interaction.reply({ content: '❌ Erreur lors de l\'application du mute.', flags: MessageFlags.Ephemeral });
    }
  }

  // 3. ACTION BAN
  if (customId === 'modal_sanction_ban') {
    const rawDuration = interaction.fields.getTextInputValue('duration_input').trim();
    const isDefinitive = (rawDuration === '-1' || rawDuration.toLowerCase() === 'def');
    const durationLabel = isDefinitive ? 'Définitif' : rawDuration;

    if (!moderator.permissions.has(PermissionFlagsBits.BanMembers) && !moderator.permissions.has(PermissionFlagsBits.Administrator)) {
      return interaction.reply({
        content: '❌ **Permission refusée** : Vous devez posséder la permission `Bannir des membres` pour exécuter cette action.',
        flags: MessageFlags.Ephemeral
      });
    }

    try {
      const targetTag = targetMember ? targetMember.user.tag : targetId;

      if (targetMember && !targetMember.bannable) {
        return interaction.reply({
          content: '❌ **Permission du bot insuffisante** : Le bot ne peut pas bannir cet utilisateur.',
          flags: MessageFlags.Ephemeral
        });
      }

      if (targetMember) {
        const dmEmbed = new EmbedBuilder()
          .setColor('#ED4245')
          .setTitle('⛔ Bannissement du Serveur')
          .setDescription(
            `Vous avez été banni du serveur **${guild.name}**.\n\n` +
            `• **Durée :** \`${durationLabel}\`\n` +
            `• **Motif :** ${reason}\n` +
            `• **Modérateur :** ${interaction.user.tag}`
          )
          .setFooter({ text: guild.name, iconURL: guild.iconURL() })
          .setTimestamp();
        await targetMember.send({ embeds: [dmEmbed] }).catch(() => null);
      }

      await guild.members.ban(targetId, { reason: `[Par ${moderator.user.tag}] ${reason}` });

      await db.query(
        'INSERT INTO guild_sanctions (guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [guild.id, targetId, targetTag, moderator.id, moderator.user.tag, 'BAN', reason, durationLabel]
      );

      await sendSystemLog(guild, 'log_moderation', {
        title: '⛔ Sanction : Bannissement (Ban)',
        color: '#ED4245',
        description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n` +
          `⏱️ **Durée :** \`${durationLabel}\`\n` +
          `🛡️ **Modérateur :** ${interaction.user} (\`${interaction.user.tag}\`)\n` +
          `📝 **Motif :** ${reason}`
      });

      const container = { type: 17, components: [] };
      container.components.push({ type: 10, content: `✅ **<@${targetId}> a été banni** (${durationLabel}) pour : *${reason}*` });
      return await interaction.reply({ components: [container], flags: 32768 | MessageFlags.Ephemeral });

    } catch (err) {
      logger.error('[SanctionManager] Erreur Ban :', err.message);
      return await interaction.reply({ content: `❌ Impossible de bannir l'utilisateur : ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  }
}

module.exports = {
  handleSanctionButton,
  handleSanctionModalSubmit
};
