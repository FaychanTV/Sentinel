// ─────────────────────────────────────────────────────────────────────────────
//  MODÉRATION — Menus Contextuels Utilisateur (Clic Droit -> Applications)
//  - Rendre muet (Timeout)
//  - Bannir
//  - Modération (Panneau complet Components V2 : Sanctions, Gestion, Notes, Auto-Warn)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ContextMenuCommandBuilder,
  ApplicationCommandType,
  PermissionFlagsBits,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  MessageFlags
} = require('discord.js');

const db = require('../data/db');
const router = require('../core/router');
const { sendSystemLog } = require('../utils/systemLogger');
const { canTargetMember } = require('../utils/hierarchyCheck');

const MAX_TIMEOUT_MS = 28 * 24 * 60 * 60 * 1000; // 28 jours max Discord
const FOURTEEN_DAYS_MS = 14 * 24 * 60 * 60 * 1000;
const AUTO_WARN_THRESHOLD = 3;
const AUTO_WARN_TIMEOUT_MS = 60 * 60 * 1000; // 1 heure
const QUARANTINE_ROLE_NAME = 'Quarantaine';

/**
 * Convertit une chaîne de durée (ex: 10m, 1h, 2d, 1w) en millisecondes.
 */
function parseDurationToMs(str) {
  if (!str) return null;
  const match = str.trim().toLowerCase().match(/^(\d+)\s*([smdhw])$/);
  if (!match) return null;

  const value = parseInt(match[1], 10);
  if (value <= 0) return null;

  switch (match[2]) {
    case 's': return value * 1000;
    case 'm': return value * 60 * 1000;
    case 'h': return value * 60 * 60 * 1000;
    case 'd': return value * 24 * 60 * 60 * 1000;
    case 'w': return value * 7 * 24 * 60 * 60 * 1000;
    default: return null;
  }
}

function hasAnyModPerm(member) {
  if (!member || !member.permissions) return false;
  return (
    member.permissions.has(PermissionFlagsBits.Administrator) ||
    member.permissions.has(PermissionFlagsBits.ModerateMembers) ||
    member.permissions.has(PermissionFlagsBits.KickMembers) ||
    member.permissions.has(PermissionFlagsBits.BanMembers) ||
    member.permissions.has(PermissionFlagsBits.ManageMessages) ||
    member.permissions.has(PermissionFlagsBits.ManageNicknames) ||
    member.permissions.has(PermissionFlagsBits.ManageRoles) ||
    member.permissions.has(PermissionFlagsBits.MoveMembers) ||
    member.permissions.has(PermissionFlagsBits.MuteMembers)
  );
}

async function validateModerationTarget(interaction, targetId, requiredPerm = null) {
  const guild = interaction.guild;
  const moderator = interaction.member;

  if (!guild || !moderator) {
    return { ok: false, error: '❌ Cette action ne peut être utilisée que sur un serveur.' };
  }

  if (requiredPerm) {
    const hasPerm =
      moderator.permissions.has(PermissionFlagsBits.Administrator) ||
      moderator.permissions.has(requiredPerm);
    if (!hasPerm) {
      return { ok: false, error: '❌ **Permission refusée** : Vous n\'avez pas la permission requise pour cette action.' };
    }
  } else if (!hasAnyModPerm(moderator)) {
    return { ok: false, error: '❌ **Permission refusée** : Vous devez être modérateur pour utiliser cette action.' };
  }

  if (targetId === moderator.id) {
    return { ok: false, error: '❌ Vous ne pouvez pas vous modérer vous-même.' };
  }

  const targetMember = await guild.members.fetch(targetId).catch(() => null);
  if (targetMember) {
    if (targetMember.user.bot && targetMember.id === interaction.client.user.id) {
      return { ok: false, error: '❌ Vous ne pouvez pas modérer le bot lui-même.' };
    }
    const targetCheck = await canTargetMember(moderator, targetMember);
    if (!targetCheck.canTarget) {
      return { ok: false, error: `❌ **Hiérarchie insuffisante** : ${targetCheck.reason}` };
    }
  }

  return { ok: true, guild, moderator, targetMember };
}

async function insertSanction(client, guildId, targetId, targetTag, moderator, type, reason, duration = null, proof = null) {
  if (!db) return;
  const botId = client?.user?.id || process.env.CLIENT_ID || '';
  await db.query(
    'INSERT INTO guild_sanctions (bot_id, guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration, proof) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    [botId, guildId, targetId, targetTag, moderator.id, moderator.user.tag, type, reason, duration, proof || null]
  );
}

async function sendSanctionDM(targetUserOrMember, guild, title, color, details) {
  if (!targetUserOrMember) return false;
  const embed = new EmbedBuilder()
    .setColor(color)
    .setTitle(title)
    .setDescription(details)
    .setFooter({ text: guild.name, iconURL: guild.iconURL() })
    .setTimestamp();
  try {
    await targetUserOrMember.send({ embeds: [embed] });
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Construit le panneau de modération Components V2 pour une cible donnée.
 */
async function buildModerationPanelPayload(guild, moderator, targetUser, targetMember) {
  let sanctionCount = 0;
  let warnCount = 0;
  let notesCount = 0;

  if (db) {
    try {
      const [[sRow]] = await db.query(
        'SELECT COUNT(*) as total, SUM(CASE WHEN type = "WARN" THEN 1 ELSE 0 END) as warns FROM guild_sanctions WHERE guild_id = ? AND target_id = ?',
        [guild.id, targetUser.id]
      );
      sanctionCount = Number(sRow?.total || 0);
      warnCount = Number(sRow?.warns || 0);

      const [[nRow]] = await db.query(
        'SELECT COUNT(*) as total FROM guild_staff_notes WHERE guild_id = ? AND target_id = ?',
        [guild.id, targetUser.id]
      );
      notesCount = Number(nRow?.total || 0);
    } catch (_) {}
  }

  const isMuted = Boolean(
    targetMember?.communicationDisabledUntilTimestamp &&
    targetMember.communicationDisabledUntilTimestamp > Date.now()
  );
  const muteStatus = isMuted
    ? `🔇 Muet jusqu'au <t:${Math.floor(targetMember.communicationDisabledUntilTimestamp / 1000)}:f>`
    : '🔊 Non muet';

  const quarantineRole = guild.roles.cache.find(r => r.name.toLowerCase() === QUARANTINE_ROLE_NAME.toLowerCase());
  const inQuarantine = Boolean(quarantineRole && targetMember?.roles.cache.has(quarantineRole.id));
  const voiceChannel = targetMember?.voice?.channel;
  const voiceStatus = voiceChannel
    ? `🎙️ <#${voiceChannel.id}> (${targetMember.voice.serverMute ? 'Muet vocal' : 'Actif'})`
    : 'Déconnecté';

  const headerText =
    `## 🛡️ Panneau de Modération — ${targetMember?.displayName || targetUser.username}\n` +
    `👤 **Cible :** <@${targetUser.id}> (\`${targetUser.tag}\` • \`${targetUser.id}\`)\n` +
    `📅 **Compte créé :** <t:${Math.floor(targetUser.createdTimestamp / 1000)}:R>` +
    (targetMember?.joinedTimestamp ? ` • 📥 **Rejoint :** <t:${Math.floor(targetMember.joinedTimestamp / 1000)}:R>` : ' • ⚠️ *Absent du serveur*') + '\n' +
    `🔕 **Timeout :** ${muteStatus} • 🚧 **Quarantaine :** ${inQuarantine ? 'Oui' : 'Non'}\n` +
    `🎧 **Vocal :** ${voiceStatus}\n` +
    `📜 **Sanctions :** \`${sanctionCount}\` (dont \`${warnCount}\` warn(s)) • 📝 **Notes staff :** \`${notesCount}\``;

  // Rangée 1 : [Warn] [Timeout] [Unmute] [Kick] [Ban]
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:warn:${targetUser.id}`)
      .setLabel('Warn')
      .setEmoji('⚠️')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:mute:${targetUser.id}`)
      .setLabel('Timeout')
      .setEmoji('🔇')
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(!targetMember),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:unmute:${targetUser.id}`)
      .setLabel('Unmute')
      .setEmoji('🔊')
      .setStyle(ButtonStyle.Success)
      .setDisabled(!targetMember || !isMuted),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:kick:${targetUser.id}`)
      .setLabel('Kick')
      .setEmoji('👢')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(!targetMember),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:ban:${targetUser.id}`)
      .setLabel('Ban')
      .setEmoji('⛔')
      .setStyle(ButtonStyle.Danger)
  );

  // Rangée 2 : [Historique] [Notes] [Purge] [Actualiser]
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:history:${targetUser.id}`)
      .setLabel('Historique')
      .setEmoji('📜')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:notes:${targetUser.id}`)
      .setLabel('Notes')
      .setEmoji('📝')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:purge:${targetUser.id}`)
      .setLabel('Purge')
      .setEmoji('🧹')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`mod_ctx:btn:refresh:${targetUser.id}`)
      .setLabel('Actualiser')
      .setEmoji('🔄')
      .setStyle(ButtonStyle.Secondary)
  );

  // Rangée 3 : [▼ Autres sanctions : softban, tempban, unban, retirer un warn]
  const row3 = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`mod_ctx:select_sanction:${targetUser.id}`)
      .setPlaceholder('Autres sanctions : softban, tempban, unban, retirer un warn')
      .addOptions(
        {
          label: 'Softban',
          description: 'Ban puis déban immédiat (expulse en effaçant 7j de messages)',
          value: 'softban',
          emoji: '🧹'
        },
        {
          label: 'Tempban',
          description: 'Bannissement temporaire avec déban automatique en base',
          value: 'tempban',
          emoji: '⏳'
        },
        {
          label: 'Unban',
          description: 'Débannir cet utilisateur du serveur',
          value: 'unban',
          emoji: '🔓'
        },
        {
          label: 'Retirer un warn précis',
          description: 'Choisir un avertissement spécifique à supprimer',
          value: 'remove_warn',
          emoji: '🗑️'
        }
      )
  );

  // Rangée 4 : [▼ Gestion : pseudo, rôles, vocal, quarantaine]
  const row4 = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`mod_ctx:select_manage:${targetUser.id}`)
      .setPlaceholder('Gestion : pseudo, rôles, vocal, quarantaine')
      .addOptions(
        {
          label: 'Pseudo (Changer / Réinitialiser)',
          description: 'Modifier le surnom ou le réinitialiser (laisser vide)',
          value: 'nickname',
          emoji: '✏️'
        },
        {
          label: 'Rôles (Ajouter / Retirer)',
          description: 'Sélectionner un rôle à ajouter ou retirer au membre',
          value: 'roles',
          emoji: '🏷️'
        },
        {
          label: 'Quarantaine (Activer / Retirer)',
          description: `Basculer le rôle "${QUARANTINE_ROLE_NAME}" sur le membre`,
          value: 'quarantine',
          emoji: '🚧'
        },
        {
          label: 'Vocal : Déconnecter',
          description: 'Expulser le membre de son salon vocal actuel',
          value: 'voice_disconnect',
          emoji: '🔌'
        },
        {
          label: 'Vocal : Rendre muet / Démuter',
          description: 'Basculer le mute serveur en vocal sur le membre',
          value: 'voice_mute',
          emoji: '🎙️'
        }
      )
  );

  const container = new ContainerBuilder()
    .setAccentColor(0x5865F2)
    .addTextDisplayComponents(new TextDisplayBuilder().setContent(headerText))
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
    .addActionRowComponents(row1, row2)
    .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
    .addActionRowComponents(row3, row4);

  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral
  };
}

/**
 * Construit et ouvre la modale correspondant à l'action demandée.
 */
async function showActionModal(interaction, action, targetId, targetLabel) {
  const shortTarget = (targetLabel || targetId).slice(0, 20);

  const reasonField = (label = 'Motif', placeholder = 'Raison de la sanction...', required = true) =>
    new TextInputBuilder()
      .setCustomId('reason_input')
      .setLabel(label)
      .setStyle(TextInputStyle.Paragraph)
      .setPlaceholder(placeholder)
      .setRequired(required);

  const proofField = () =>
    new TextInputBuilder()
      .setCustomId('proof_input')
      .setLabel('Preuve (lien, capture, contexte - optionnel)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: https://... ou référence message')
      .setRequired(false);

  if (action === 'warn') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:warn:${targetId}`)
      .setTitle(`⚠️ Warn : ${shortTarget}`);
    modal.addComponents(
      new ActionRowBuilder().addComponents(reasonField('Motif de l\'avertissement')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'mute') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:mute:${targetId}`)
      .setTitle(`🔇 Timeout : ${shortTarget}`);
    const durationInput = new TextInputBuilder()
      .setCustomId('duration_input')
      .setLabel('Durée (ex: 10m, 1h, 2d, max 28d)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 10m, 2h, 1d')
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder().addComponents(durationInput),
      new ActionRowBuilder().addComponents(reasonField('Motif du timeout')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'unmute') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:unmute:${targetId}`)
      .setTitle(`🔊 Unmute : ${shortTarget}`);
    modal.addComponents(
      new ActionRowBuilder().addComponents(
        reasonField('Motif du retrait de timeout', 'Fin de sanction / Décision du staff')
      )
    );
    return interaction.showModal(modal);
  }

  if (action === 'kick') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:kick:${targetId}`)
      .setTitle(`👢 Kick : ${shortTarget}`);
    modal.addComponents(
      new ActionRowBuilder().addComponents(reasonField('Motif de l\'expulsion')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'ban') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:ban:${targetId}`)
      .setTitle(`⛔ Bannir : ${shortTarget}`);
    const durationInput = new TextInputBuilder()
      .setCustomId('duration_input')
      .setLabel('Durée (-1 = définitif, sinon ex: 7d)')
      .setStyle(TextInputStyle.Short)
      .setValue('-1')
      .setPlaceholder('-1 = Définitif, sinon ex: 7d, 24h')
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder().addComponents(durationInput),
      new ActionRowBuilder().addComponents(reasonField('Motif du bannissement')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'softban') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:softban:${targetId}`)
      .setTitle(`🧹 Softban : ${shortTarget}`);
    modal.addComponents(
      new ActionRowBuilder().addComponents(reasonField('Motif du softban (ban + déban 7j msgs)')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'tempban') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:tempban:${targetId}`)
      .setTitle(`⏳ Tempban : ${shortTarget}`);
    const durationInput = new TextInputBuilder()
      .setCustomId('duration_input')
      .setLabel('Durée du tempban (ex: 1h, 3d, 1w)')
      .setStyle(TextInputStyle.Short)
      .setPlaceholder('Ex: 12h, 3d, 1w')
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder().addComponents(durationInput),
      new ActionRowBuilder().addComponents(reasonField('Motif du tempban')),
      new ActionRowBuilder().addComponents(proofField())
    );
    return interaction.showModal(modal);
  }

  if (action === 'unban') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:unban:${targetId}`)
      .setTitle(`🔓 Débannir : ${shortTarget}`);
    modal.addComponents(
      new ActionRowBuilder().addComponents(reasonField('Motif du débannissement', 'Appel accepté / Erreur'))
    );
    return interaction.showModal(modal);
  }

  if (action === 'purge') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:purge:${targetId}`)
      .setTitle(`🧹 Purge : ${shortTarget}`);
    const countInput = new TextInputBuilder()
      .setCustomId('count_input')
      .setLabel('Messages récents à analyser (1 à 100)')
      .setStyle(TextInputStyle.Short)
      .setValue('50')
      .setRequired(true);
    modal.addComponents(
      new ActionRowBuilder().addComponents(countInput),
      new ActionRowBuilder().addComponents(reasonField('Motif de la purge', 'Spam / Flood', false))
    );
    return interaction.showModal(modal);
  }

  if (action === 'nickname') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:nickname:${targetId}`)
      .setTitle(`✏️ Pseudo : ${shortTarget}`);
    const nickInput = new TextInputBuilder()
      .setCustomId('nick_input')
      .setLabel('Nouveau pseudo (laisser vide = réinitialiser)')
      .setStyle(TextInputStyle.Short)
      .setRequired(false);
    modal.addComponents(new ActionRowBuilder().addComponents(nickInput));
    return interaction.showModal(modal);
  }

  if (action === 'note_add') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:note_add:${targetId}`)
      .setTitle(`📝 Note staff : ${shortTarget}`);
    const noteInput = new TextInputBuilder()
      .setCustomId('note_input')
      .setLabel('Contenu de la note (visible staff uniquement)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(noteInput));
    return interaction.showModal(modal);
  }

  if (action === 'note_del') {
    const modal = new ModalBuilder()
      .setCustomId(`mod_ctx:modal:note_del:${targetId}`)
      .setTitle(`🗑️ Supprimer note : ${shortTarget}`);
    const idInput = new TextInputBuilder()
      .setCustomId('note_id_input')
      .setLabel('ID numérique de la note à supprimer (ex: 4)')
      .setStyle(TextInputStyle.Short)
      .setRequired(true);
    modal.addComponents(new ActionRowBuilder().addComponents(idInput));
    return interaction.showModal(modal);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. MENUS CONTEXTUELS UTILISATEUR (Clic Droit -> Applications)
// ─────────────────────────────────────────────────────────────────────────────

const timeoutContextMenu = {
  data: new ContextMenuCommandBuilder()
    .setName('Rendre muet (Timeout)')
    .setType(ApplicationCommandType.User)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setDMPermission(false),

  async execute(interaction) {
    const check = await validateModerationTarget(interaction, interaction.targetUser.id, PermissionFlagsBits.ModerateMembers);
    if (!check.ok) return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });
    if (!check.targetMember) return interaction.reply({ content: '❌ Membre absent du serveur.', flags: MessageFlags.Ephemeral });
    if (!check.targetMember.moderatable) {
      return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour rendre muet ce membre.', flags: MessageFlags.Ephemeral });
    }
    return showActionModal(interaction, 'mute', interaction.targetUser.id, check.targetMember.displayName);
  }
};

const banContextMenu = {
  data: new ContextMenuCommandBuilder()
    .setName('Bannir')
    .setType(ApplicationCommandType.User)
    .setDefaultMemberPermissions(PermissionFlagsBits.BanMembers)
    .setDMPermission(false),

  async execute(interaction) {
    const check = await validateModerationTarget(interaction, interaction.targetUser.id, PermissionFlagsBits.BanMembers);
    if (!check.ok) return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });
    if (check.targetMember && !check.targetMember.bannable) {
      return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour bannir ce membre.', flags: MessageFlags.Ephemeral });
    }
    return showActionModal(interaction, 'ban', interaction.targetUser.id, check.targetMember?.displayName || interaction.targetUser.username);
  }
};

const moderationContextMenu = {
  data: new ContextMenuCommandBuilder()
    .setName('Modération')
    .setType(ApplicationCommandType.User)
    .setDefaultMemberPermissions(PermissionFlagsBits.ModerateMembers)
    .setDMPermission(false),

  async execute(interaction) {
    const check = await validateModerationTarget(interaction, interaction.targetUser.id, null);
    if (!check.ok) return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });

    const payload = await buildModerationPanelPayload(
      interaction.guild,
      interaction.member,
      interaction.targetUser,
      check.targetMember
    );
    return interaction.reply(payload);
  }
};

// ─────────────────────────────────────────────────────────────────────────────
// 2. GESTIONNAIRES BOUTONS, SELECTS & MODALES (ComponentRouter)
// ─────────────────────────────────────────────────────────────────────────────

const PERM_BY_ACTION = {
  warn: PermissionFlagsBits.ModerateMembers,
  mute: PermissionFlagsBits.ModerateMembers,
  unmute: PermissionFlagsBits.ModerateMembers,
  kick: PermissionFlagsBits.KickMembers,
  ban: PermissionFlagsBits.BanMembers,
  softban: PermissionFlagsBits.BanMembers,
  tempban: PermissionFlagsBits.BanMembers,
  unban: PermissionFlagsBits.BanMembers,
  remove_warn: PermissionFlagsBits.ModerateMembers,
  purge: PermissionFlagsBits.ManageMessages,
  nickname: PermissionFlagsBits.ManageNicknames,
  roles: PermissionFlagsBits.ManageRoles,
  quarantine: PermissionFlagsBits.ManageRoles,
  voice_disconnect: PermissionFlagsBits.MoveMembers,
  voice_mute: PermissionFlagsBits.MuteMembers,
  history: null,
  notes: null,
  note_add: null,
  note_del: null,
  refresh: null
};

router.register('mod_ctx:btn', { type: 'button' }, async (interaction, client, context) => {
  const action = context.args[0];
  const targetId = context.args[1];
  if (!action || !targetId) return;

  const check = await validateModerationTarget(interaction, targetId, PERM_BY_ACTION[action] ?? null);
  if (!check.ok) {
    return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });
  }

  // Actualiser le panneau Components V2
  if (action === 'refresh') {
    const targetUser = check.targetMember?.user || await client.users.fetch(targetId).catch(() => null);
    if (!targetUser) {
      return interaction.reply({ content: '❌ Utilisateur introuvable.', flags: MessageFlags.Ephemeral });
    }
    const payload = await buildModerationPanelPayload(interaction.guild, interaction.member, targetUser, check.targetMember);
    return interaction.update({ components: payload.components });
  }

  // Historique des sanctions
  if (action === 'history') {
    if (!db) return interaction.reply({ content: '❌ Base de données indisponible.', flags: MessageFlags.Ephemeral });

    const [rows] = await db.query(
      'SELECT * FROM guild_sanctions WHERE guild_id = ? AND target_id = ? ORDER BY created_at DESC LIMIT 15',
      [interaction.guildId, targetId]
    );

    const lines = !rows?.length
      ? [`Aucune sanction enregistrée pour <@${targetId}> (\`${targetId}\`).`]
      : rows.map(row => {
          const dateStr = new Date(row.created_at).toLocaleDateString('fr-FR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
          });
          const dur = row.duration ? ` • **Durée :** \`${row.duration}\`` : '';
          const proof = row.proof ? `\n• **Preuve :** ${row.proof}` : '';
          return `**#${row.id} | [${row.type}]**\n• **Motif :** ${row.reason}${dur}${proof}\n• **Modérateur :** <@${row.moderator_id}> • **Date :** ${dateStr}`;
        });

    const container = new ContainerBuilder()
      .setAccentColor(0x5865F2)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## 📜 Historique des Sanctions — <@${targetId}>\n\n${lines.join('\n\n').slice(0, 3800)}`)
      );

    return interaction.reply({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  }

  // Notes staff
  if (action === 'notes') {
    if (!db) return interaction.reply({ content: '❌ Base de données indisponible.', flags: MessageFlags.Ephemeral });

    const [rows] = await db.query(
      'SELECT * FROM guild_staff_notes WHERE guild_id = ? AND target_id = ? ORDER BY created_at DESC LIMIT 15',
      [interaction.guildId, targetId]
    );

    const lines = !rows?.length
      ? [`Aucune note staff enregistrée pour <@${targetId}>.`]
      : rows.map(row => {
          const dateStr = new Date(row.created_at).toLocaleDateString('fr-FR', {
            day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
          });
          return `**#${row.id}** par <@${row.author_id}> (${dateStr})\n> ${row.note}`;
        });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`mod_ctx:btn:note_add:${targetId}`)
        .setLabel('Ajouter une note')
        .setEmoji('➕')
        .setStyle(ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId(`mod_ctx:btn:note_del:${targetId}`)
        .setLabel('Supprimer une note')
        .setEmoji('🗑️')
        .setStyle(ButtonStyle.Danger)
        .setDisabled(!rows?.length)
    );

    const container = new ContainerBuilder()
      .setAccentColor(0x5865F2)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## 📝 Notes Staff (Privées) — <@${targetId}>\n\n${lines.join('\n\n').slice(0, 3600)}`)
      )
      .addSeparatorComponents(new SeparatorBuilder().setSpacing(SeparatorSpacingSize.Small).setDivider(true))
      .addActionRowComponents(row);

    return interaction.reply({ components: [container], flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral });
  }

  if ((action === 'mute' || action === 'unmute' || action === 'kick') && !check.targetMember) {
    return interaction.reply({ content: '❌ Ce membre n\'est plus présent sur le serveur.', flags: MessageFlags.Ephemeral });
  }
  if ((action === 'mute' || action === 'unmute') && !check.targetMember.moderatable) {
    return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour modifier le timeout.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'kick' && !check.targetMember.kickable) {
    return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour expulser ce membre.', flags: MessageFlags.Ephemeral });
  }
  if (action === 'ban' && check.targetMember && !check.targetMember.bannable) {
    return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour bannir ce membre.', flags: MessageFlags.Ephemeral });
  }

  return showActionModal(interaction, action, targetId, check.targetMember?.displayName || targetId);
});

// Select 1 : Autres sanctions (softban, tempban, unban, remove_warn)
router.register('mod_ctx:select_sanction', { type: 'select' }, async (interaction, client, context) => {
  const targetId = context.args[0];
  const action = interaction.values?.[0];
  if (!targetId || !action) return;

  const check = await validateModerationTarget(interaction, targetId, PERM_BY_ACTION[action] ?? null);
  if (!check.ok) {
    return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });
  }

  if (action === 'remove_warn') {
    if (!db) return interaction.reply({ content: '❌ Base de données indisponible.', flags: MessageFlags.Ephemeral });

    const [warns] = await db.query(
      'SELECT id, reason, moderator_tag, created_at FROM guild_sanctions WHERE guild_id = ? AND target_id = ? AND type = "WARN" ORDER BY created_at DESC LIMIT 25',
      [interaction.guildId, targetId]
    );

    if (!warns || warns.length === 0) {
      return interaction.reply({ content: `ℹ️ <@${targetId}> n'a aucun avertissement à retirer.`, flags: MessageFlags.Ephemeral });
    }

    const select = new StringSelectMenuBuilder()
      .setCustomId(`mod_ctx:select_remove_warn:${targetId}`)
      .setPlaceholder('Choisissez l\'avertissement à supprimer...')
      .addOptions(
        warns.map(w => ({
          label: `Warn #${w.id} — ${(w.reason || 'Sans motif').slice(0, 75)}`,
          description: `Par ${w.moderator_tag || 'Staff'} le ${new Date(w.created_at).toLocaleDateString('fr-FR')}`.slice(0, 100),
          value: String(w.id),
          emoji: '🗑️'
        }))
      );

    return interaction.reply({
      content: `Sélectionnez le warn de <@${targetId}> à retirer :`,
      components: [new ActionRowBuilder().addComponents(select)],
      flags: MessageFlags.Ephemeral
    });
  }

  if (action === 'softban' && check.targetMember && !check.targetMember.bannable) {
    return interaction.reply({ content: '❌ **Permission du bot insuffisante** pour softban ce membre.', flags: MessageFlags.Ephemeral });
  }

  return showActionModal(interaction, action, targetId, check.targetMember?.displayName || targetId);
});

// Confirmation du retrait d'un warn précis
router.register('mod_ctx:select_remove_warn', { type: 'select' }, async (interaction, client, context) => {
  const targetId = context.args[0];
  const warnId = interaction.values?.[0];
  if (!targetId || !warnId) return;

  const check = await validateModerationTarget(interaction, targetId, PermissionFlagsBits.ModerateMembers);
  if (!check.ok) return interaction.update({ content: check.error, components: [] });

  const [[warnRow]] = await db.query(
    'SELECT * FROM guild_sanctions WHERE id = ? AND guild_id = ? AND target_id = ? AND type = "WARN"',
    [warnId, interaction.guildId, targetId]
  );

  if (!warnRow) {
    return interaction.update({ content: `❌ Warn #${warnId} introuvable ou déjà supprimé.`, components: [] });
  }

  await db.query('DELETE FROM guild_sanctions WHERE id = ?', [warnId]);

  await sendSystemLog(interaction.guild, 'log_moderation', {
    title: '🗑️ Modération : Retrait d\'un Warn',
    color: '#57F287',
    description:
      `👤 **Cible :** <@${targetId}> (\`${targetId}\`)\n` +
      `🆔 **Warn retiré :** #${warnId} (*${warnRow.reason}*)\n` +
      `🛡️ **Modérateur :** ${interaction.user} (\`${interaction.user.tag}\`)`
  });

  return interaction.update({
    content: `✅ Le warn **#${warnId}** (*${warnRow.reason}*) de <@${targetId}> a bien été supprimé.`,
    components: []
  });
});

// Select 2 : Gestion du membre (pseudo, rôles, vocal, quarantaine)
router.register('mod_ctx:select_manage', { type: 'select' }, async (interaction, client, context) => {
  const targetId = context.args[0];
  const action = interaction.values?.[0];
  if (!targetId || !action) return;

  const check = await validateModerationTarget(interaction, targetId, PERM_BY_ACTION[action] ?? null);
  if (!check.ok) return interaction.reply({ content: check.error, flags: MessageFlags.Ephemeral });

  const { guild, moderator, targetMember } = check;
  if (!targetMember) {
    return interaction.reply({ content: '❌ Ce membre n\'est plus présent sur le serveur.', flags: MessageFlags.Ephemeral });
  }

  if (action === 'nickname') {
    return showActionModal(interaction, 'nickname', targetId, targetMember.displayName);
  }

  if (action === 'roles') {
    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId(`mod_ctx:select_role:${targetId}`)
      .setPlaceholder('Sélectionner un rôle à ajouter ou retirer...')
      .setMinValues(1)
      .setMaxValues(1);

    return interaction.reply({
      content: `🏷️ Choisissez un rôle à **ajouter ou retirer** pour **${targetMember.displayName}** :`,
      components: [new ActionRowBuilder().addComponents(roleSelect)],
      flags: MessageFlags.Ephemeral
    });
  }

  if (action === 'quarantine') {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    let qRole = guild.roles.cache.find(r => r.name.toLowerCase() === QUARANTINE_ROLE_NAME.toLowerCase());
    if (!qRole) {
      qRole = await guild.roles.create({
        name: QUARANTINE_ROLE_NAME,
        color: 0x2B2D31,
        reason: 'Création automatique du rôle Quarantaine (Modération)'
      });
      for (const ch of guild.channels.cache.values()) {
        if (ch.permissionOverwrites) {
          await ch.permissionOverwrites.edit(qRole, {
            SendMessages: false,
            AddReactions: false,
            Speak: false,
            Connect: false
          }).catch(() => {});
        }
      }
    }

    const botHighest = guild.members.me?.roles?.highest?.position ?? 0;
    if (qRole.position >= botHighest) {
      return interaction.editReply({ content: `❌ Le rôle **${qRole.name}** est au-dessus du rôle du bot.` });
    }

    const hasRole = targetMember.roles.cache.has(qRole.id);
    if (hasRole) {
      await targetMember.roles.remove(qRole, `Retrait quarantaine par ${moderator.user.tag}`);
      await sendSystemLog(guild, 'log_moderation', {
        title: '🔓 Quarantaine Retirée',
        color: '#57F287',
        description: `👤 **Cible :** ${targetMember} (\`${targetMember.id}\`)\n🛡️ **Modérateur :** ${interaction.user}`
      });
      return interaction.editReply({ content: `✅ **${targetMember.displayName}** a été retiré de la quarantaine.` });
    } else {
      await targetMember.roles.add(qRole, `Mise en quarantaine par ${moderator.user.tag}`);
      await sendSanctionDM(
        targetMember,
        guild,
        '🚧 Mise en Quarantaine',
        '#E67E22',
        `Vous avez été placé en quarantaine sur **${guild.name}** par **${interaction.user.tag}**.`
      );
      await sendSystemLog(guild, 'log_moderation', {
        title: '🚧 Mise en Quarantaine',
        color: '#E67E22',
        description: `👤 **Cible :** ${targetMember} (\`${targetMember.id}\`)\n🛡️ **Modérateur :** ${interaction.user}`
      });
      return interaction.editReply({ content: `✅ **${targetMember.displayName}** a été placé en **quarantaine** (<@&${qRole.id}>).` });
    }
  }

  if (action === 'voice_disconnect') {
    if (!targetMember.voice?.channel) {
      return interaction.reply({ content: 'ℹ️ Ce membre n\'est dans aucun salon vocal.', flags: MessageFlags.Ephemeral });
    }
    const chName = targetMember.voice.channel.name;
    await targetMember.voice.disconnect(`Déconnecté par ${moderator.user.tag}`);
    await sendSystemLog(guild, 'log_moderation', {
      title: '🔌 Déconnexion Vocale',
      color: '#E67E22',
      description: `👤 **Cible :** ${targetMember} (\`${targetMember.id}\`)\n🎧 **Salon :** ${chName}\n🛡️ **Modérateur :** ${interaction.user}`
    });
    return interaction.reply({ content: `✅ **${targetMember.displayName}** a été déconnecté de **${chName}**.`, flags: MessageFlags.Ephemeral });
  }

  if (action === 'voice_mute') {
    if (!targetMember.voice?.channel) {
      return interaction.reply({ content: 'ℹ️ Ce membre doit être dans un salon vocal pour modifier son mute vocal.', flags: MessageFlags.Ephemeral });
    }
    const nextMute = !targetMember.voice.serverMute;
    await targetMember.voice.setMute(nextMute, `Mute vocal par ${moderator.user.tag}`);
    await sendSystemLog(guild, 'log_moderation', {
      title: nextMute ? '🔇 Mute Vocal Serveur' : '🔊 Unmute Vocal Serveur',
      color: nextMute ? '#FEE75C' : '#57F287',
      description: `👤 **Cible :** ${targetMember} (\`${targetMember.id}\`)\n🛡️ **Modérateur :** ${interaction.user}`
    });
    return interaction.reply({
      content: nextMute
        ? `🔇 **${targetMember.displayName}** est maintenant muet en vocal.`
        : `🔊 **${targetMember.displayName}** n'est plus muet en vocal.`,
      flags: MessageFlags.Ephemeral
    });
  }
});

// Toggle d'un rôle sélectionné via RoleSelectMenu
router.register('mod_ctx:select_role', { type: 'select' }, async (interaction, client, context) => {
  const targetId = context.args[0];
  const roleId = interaction.values?.[0];
  if (!targetId || !roleId) return;

  const check = await validateModerationTarget(interaction, targetId, PermissionFlagsBits.ManageRoles);
  if (!check.ok) return interaction.update({ content: check.error, components: [] });

  const { guild, moderator, targetMember } = check;
  if (!targetMember) return interaction.update({ content: '❌ Membre absent du serveur.', components: [] });

  const role = guild.roles.cache.get(roleId);
  if (!role || role.managed || role.id === guild.id) {
    return interaction.update({ content: '❌ Ce rôle ne peut pas être attribué manuellement.', components: [] });
  }

  const botHighest = guild.members.me?.roles?.highest?.position ?? 0;
  const modHighest = moderator.roles?.highest?.position ?? 0;
  if (role.position >= botHighest) {
    return interaction.update({ content: `❌ Le rôle **${role.name}** est supérieur ou égal au rôle du bot.`, components: [] });
  }
  if (moderator.id !== guild.ownerId && !moderator.permissions.has(PermissionFlagsBits.Administrator) && role.position >= modHighest) {
    return interaction.update({ content: `❌ Le rôle **${role.name}** est supérieur ou égal à votre propre rôle.`, components: [] });
  }

  const hasRole = targetMember.roles.cache.has(role.id);
  if (hasRole) {
    await targetMember.roles.remove(role, `Retiré par ${moderator.user.tag}`);
    return interaction.update({ content: `✅ Le rôle **${role.name}** a été **retiré** à **${targetMember.displayName}**.`, components: [] });
  } else {
    await targetMember.roles.add(role, `Ajouté par ${moderator.user.tag}`);
    return interaction.update({ content: `✅ Le rôle **${role.name}** a été **ajouté** à **${targetMember.displayName}**.`, components: [] });
  }
});

// Soumission de toutes les modales
router.register('mod_ctx:modal', { type: 'modal', defer: 'reply-ephemeral' }, async (interaction, client, context) => {
  const action = context.args[0];
  const targetId = context.args[1];
  if (!action || !targetId) return;

  const check = await validateModerationTarget(interaction, targetId, PERM_BY_ACTION[action] ?? null);
  if (!check.ok) return interaction.editReply({ content: check.error });

  const { guild, moderator, targetMember } = check;
  const targetUser = targetMember?.user || await client.users.fetch(targetId).catch(() => null);
  const targetTag = targetUser?.tag || targetId;

  const getField = (id) => {
    try { return interaction.fields.getTextInputValue(id).trim(); } catch (_) { return ''; }
  };

  // ── NICKNAME ────────────────────────────────────────────────────────────────
  if (action === 'nickname') {
    if (!targetMember) return interaction.editReply({ content: '❌ Membre introuvable.' });
    if (!targetMember.manageable) return interaction.editReply({ content: '❌ **Permission du bot insuffisante** pour modifier son pseudo.' });

    const newNick = getField('nick_input');
    await targetMember.setNickname(newNick || null, `Modifié par ${moderator.user.tag}`);
    await sendSystemLog(guild, 'log_moderation', {
      title: '✏️ Changement de Pseudo',
      color: '#5865F2',
      description: `👤 **Cible :** ${targetMember} (\`${targetId}\`)\n🏷️ **Nouveau pseudo :** ${newNick || '*Réinitialisé*'}\n🛡️ **Modérateur :** ${interaction.user}`
    });
    return interaction.editReply({
      content: newNick
        ? `✅ Pseudo de <@${targetId}> changé en **${newNick}**.`
        : `✅ Pseudo de <@${targetId}> réinitialisé.`
    });
  }

  // ── NOTE ADD / DEL ──────────────────────────────────────────────────────────
  if (action === 'note_add') {
    if (!db) return interaction.editReply({ content: '❌ Base de données indisponible.' });
    const note = getField('note_input');
    const botId = client.user?.id || '';
    await db.query(
      'INSERT INTO guild_staff_notes (bot_id, guild_id, target_id, author_id, author_tag, note) VALUES (?, ?, ?, ?, ?, ?)',
      [botId, guild.id, targetId, moderator.id, moderator.user.tag, note]
    );
    return interaction.editReply({ content: `✅ Note staff ajoutée pour <@${targetId}>.` });
  }

  if (action === 'note_del') {
    if (!db) return interaction.editReply({ content: '❌ Base de données indisponible.' });
    const noteId = parseInt(getField('note_id_input'), 10);
    if (!noteId) return interaction.editReply({ content: '❌ ID de note invalide.' });
    const [res] = await db.query(
      'DELETE FROM guild_staff_notes WHERE id = ? AND guild_id = ? AND target_id = ?',
      [noteId, guild.id, targetId]
    );
    if (!res?.affectedRows) return interaction.editReply({ content: `❌ Note #${noteId} introuvable.` });
    return interaction.editReply({ content: `✅ Note #${noteId} supprimée.` });
  }

  // ── PURGE (< 14 jours) ──────────────────────────────────────────────────────
  if (action === 'purge') {
    const count = Math.min(100, Math.max(1, parseInt(getField('count_input'), 10) || 50));
    const reason = getField('reason_input') || 'Purge modération';

    const fetched = await interaction.channel.messages.fetch({ limit: count });
    const now = Date.now();
    const toDelete = fetched.filter(m => m.author.id === targetId && (now - m.createdTimestamp) < FOURTEEN_DAYS_MS);

    if (toDelete.size === 0) {
      return interaction.editReply({ content: `ℹ️ Aucun message de <@${targetId}> datant de moins de 14 jours trouvé dans les ${count} derniers messages.` });
    }

    const deleted = await interaction.channel.bulkDelete(toDelete, true);
    await sendSystemLog(guild, 'log_moderation', {
      title: '🧹 Purge de Messages',
      color: '#5865F2',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\`)\n💬 **Salon :** ${interaction.channel}\n🗑️ **Supprimés :** ${deleted.size}\n📝 **Motif :** ${reason}\n🛡️ **Modérateur :** ${interaction.user}`
    });
    return interaction.editReply({ content: `✅ **${deleted.size} message(s)** de <@${targetId}> supprimé(s) dans ${interaction.channel}.` });
  }

  const reason = getField('reason_input') || 'Aucun motif précisé';
  const proof = getField('proof_input') || null;
  const proofLine = proof ? `\n• **Preuve :** ${proof}` : '';
  const logProofLine = proof ? `\n📎 **Preuve :** ${proof}` : '';

  // ── WARN + AUTO-SANCTION (3 warns = timeout 1h) ─────────────────────────────
  if (action === 'warn') {
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'WARN', reason, null, proof);

    await sendSanctionDM(
      targetMember || targetUser,
      guild,
      '⚠️ Avertissement Reçu',
      '#FEE75C',
      `Vous avez reçu un avertissement sur **${guild.name}**.\n\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await sendSystemLog(guild, 'log_moderation', {
      title: '⚠️ Sanction : Avertissement (Warn)',
      color: '#FEE75C',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });

    let autoMsg = '';
    if (db) {
      const [[wRow]] = await db.query(
        'SELECT COUNT(*) as warns FROM guild_sanctions WHERE guild_id = ? AND target_id = ? AND type = "WARN"',
        [guild.id, targetId]
      );
      const warnCount = Number(wRow?.warns || 0);
      if (warnCount > 0 && warnCount % AUTO_WARN_THRESHOLD === 0 && targetMember?.moderatable) {
        await targetMember.timeout(AUTO_WARN_TIMEOUT_MS, `Sanction automatique : ${warnCount} avertissements`);
        await insertSanction(client, guild.id, targetId, targetTag, moderator, 'MUTE', `Sanction automatique (${warnCount} warns)`, '1h', null);
        await sendSanctionDM(
          targetMember,
          guild,
          '🔇 Sanction Automatique (Timeout 1h)',
          '#ED4245',
          `Vous avez atteint **${warnCount} avertissements** sur **${guild.name}**.\nVous avez automatiquement reçu un timeout de **1 heure**.`
        );
        await sendSystemLog(guild, 'log_moderation', {
          title: '🤖 Sanction Automatique : Timeout 1h',
          color: '#ED4245',
          description: `👤 **Cible :** ${targetMember} (\`${targetTag}\`)\n📊 **Palier :** ${warnCount} avertissements atteints\n⏱️ **Durée :** \`1h\``
        });
        autoMsg = `\n🤖 **Sanction automatique déclenchée :** ${warnCount} warns atteints → Timeout **1h** appliqué.`;
      }
    }

    return interaction.editReply({ content: `✅ **Avertissement appliqué** à <@${targetId}> pour : *${reason}*${autoMsg}` });
  }

  // ── TIMEOUT / MUTE ──────────────────────────────────────────────────────────
  if (action === 'mute') {
    const durationStr = getField('duration_input');
    const durationMs = parseDurationToMs(durationStr);
    if (!durationMs) return interaction.editReply({ content: '❌ **Format de durée invalide** (ex: `10m`, `2h`, `1d`, `1w`).' });
    if (durationMs > MAX_TIMEOUT_MS) return interaction.editReply({ content: '❌ **Durée trop longue** : max **28 jours**.' });
    if (!targetMember?.moderatable) return interaction.editReply({ content: '❌ Membre introuvable ou rôle trop élevé.' });

    await targetMember.timeout(durationMs, `[Par ${moderator.user.tag}] ${reason}`);
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'MUTE', reason, durationStr, proof);

    await sendSanctionDM(
      targetMember,
      guild,
      '🔇 Exclusion Temporaire (Timeout)',
      '#FEE75C',
      `Vous avez été rendu muet sur **${guild.name}**.\n\n• **Durée :** \`${durationStr}\`\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await sendSystemLog(guild, 'log_moderation', {
      title: '🔇 Sanction : Mute (Timeout)',
      color: '#FEE75C',
      description: `👤 **Cible :** ${targetMember} (\`${targetTag}\` - \`${targetId}\`)\n⏱️ **Durée :** \`${durationStr}\`\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });

    return interaction.editReply({ content: `✅ **<@${targetId}> rendu muet** pendant **${durationStr}** pour : *${reason}*` });
  }

  // ── UNMUTE ──────────────────────────────────────────────────────────────────
  if (action === 'unmute') {
    if (!targetMember?.moderatable) return interaction.editReply({ content: '❌ Membre introuvable ou rôle trop élevé.' });
    await targetMember.timeout(null, `[Unmute par ${moderator.user.tag}] ${reason}`);
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'UNMUTE', reason, null, null);
    await sendSystemLog(guild, 'log_moderation', {
      title: '🔊 Fin de Timeout (Unmute)',
      color: '#57F287',
      description: `👤 **Cible :** ${targetMember} (\`${targetTag}\`)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}`
    });
    return interaction.editReply({ content: `✅ Timeout retiré pour **<@${targetId}>** (*${reason}*).` });
  }

  // ── KICK ────────────────────────────────────────────────────────────────────
  if (action === 'kick') {
    if (!targetMember?.kickable) return interaction.editReply({ content: '❌ Membre introuvable ou rôle trop élevé.' });

    await sendSanctionDM(
      targetMember,
      guild,
      '👢 Expulsion du Serveur',
      '#E67E22',
      `Vous avez été expulsé de **${guild.name}**.\n\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await targetMember.kick(`[Par ${moderator.user.tag}] ${reason}`);
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'KICK', reason, null, proof);
    await sendSystemLog(guild, 'log_moderation', {
      title: '👢 Sanction : Expulsion (Kick)',
      color: '#E67E22',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });
    return interaction.editReply({ content: `✅ **<@${targetId}> expulsé** pour : *${reason}*` });
  }

  // ── SOFTBAN (Ban 7j de messages + Déban immédiat) ───────────────────────────
  if (action === 'softban') {
    if (targetMember && !targetMember.bannable) return interaction.editReply({ content: '❌ Permission du bot insuffisante.' });

    await sendSanctionDM(
      targetMember || targetUser,
      guild,
      '🧹 Softban du Serveur',
      '#E67E22',
      `Vous avez été expulsé (softban) de **${guild.name}** avec suppression de vos messages récents.\n\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await guild.members.ban(targetId, { deleteMessageSeconds: 7 * 24 * 60 * 60, reason: `[Softban par ${moderator.user.tag}] ${reason}` });
    await guild.members.unban(targetId, `Fin immédiate du softban par ${moderator.user.tag}`);
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'SOFTBAN', reason, null, proof);

    await sendSystemLog(guild, 'log_moderation', {
      title: '🧹 Sanction : Softban',
      color: '#E67E22',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });
    return interaction.editReply({ content: `✅ **<@${targetId}> softban** (messages récents supprimés et utilisateur débanni).` });
  }

  // ── TEMPBAN (Stocké en base + déban auto) ───────────────────────────────────
  if (action === 'tempban') {
    const durationStr = getField('duration_input');
    const durationMs = parseDurationToMs(durationStr);
    if (!durationMs) return interaction.editReply({ content: '❌ **Format de durée invalide** (ex: `12h`, `3d`, `1w`).' });
    if (targetMember && !targetMember.bannable) return interaction.editReply({ content: '❌ Permission du bot insuffisante.' });

    const expiresAt = Date.now() + durationMs;

    await sendSanctionDM(
      targetMember || targetUser,
      guild,
      '⏳ Bannissement Temporaire (Tempban)',
      '#ED4245',
      `Vous avez été banni temporairement de **${guild.name}**.\n\n• **Durée :** \`${durationStr}\`\n• **Expiration :** <t:${Math.floor(expiresAt / 1000)}:f>\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await guild.members.ban(targetId, { reason: `[Tempban ${durationStr} par ${moderator.user.tag}] ${reason}` });
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'TEMPBAN', reason, durationStr, proof);

    if (db) {
      await db.query(
        'INSERT INTO guild_tempbans (bot_id, guild_id, target_id, target_tag, moderator_id, reason, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [client.user?.id || '', guild.id, targetId, targetTag, moderator.id, reason, expiresAt]
      );
    }

    await sendSystemLog(guild, 'log_moderation', {
      title: '⏳ Sanction : Tempban',
      color: '#ED4245',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n⏱️ **Durée :** \`${durationStr}\` (fin <t:${Math.floor(expiresAt / 1000)}:R>)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });
    return interaction.editReply({
      content: `✅ **<@${targetId}> banni temporairement** pour **${durationStr}** (déban auto <t:${Math.floor(expiresAt / 1000)}:R>).`
    });
  }

  // ── BAN (Définitif ou Tempban si durée fournie) ─────────────────────────────
  if (action === 'ban') {
    const rawDuration = getField('duration_input') || '-1';
    const isDef = rawDuration === '-1' || rawDuration.toLowerCase() === 'def';
    const durationMs = isDef ? null : parseDurationToMs(rawDuration);

    if (!isDef && !durationMs) {
      return interaction.editReply({ content: '❌ Durée invalide : mettez `-1` pour définitif, ou ex: `7d`, `24h`.' });
    }
    if (targetMember && !targetMember.bannable) return interaction.editReply({ content: '❌ Permission du bot insuffisante.' });

    const durationLabel = isDef ? 'Définitif' : rawDuration;
    await sendSanctionDM(
      targetMember || targetUser,
      guild,
      '⛔ Bannissement du Serveur',
      '#ED4245',
      `Vous avez été banni de **${guild.name}**.\n\n• **Durée :** \`${durationLabel}\`\n• **Motif :** ${reason}${proofLine}\n• **Modérateur :** ${interaction.user.tag}`
    );

    await guild.members.ban(targetId, { reason: `[Par ${moderator.user.tag}] ${reason}` });
    await insertSanction(client, guild.id, targetId, targetTag, moderator, isDef ? 'BAN' : 'TEMPBAN', reason, durationLabel, proof);

    if (!isDef && db) {
      await db.query(
        'INSERT INTO guild_tempbans (bot_id, guild_id, target_id, target_tag, moderator_id, reason, expires_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [client.user?.id || '', guild.id, targetId, targetTag, moderator.id, reason, Date.now() + durationMs]
      );
    }

    await sendSystemLog(guild, 'log_moderation', {
      title: '⛔ Sanction : Bannissement (Ban)',
      color: '#ED4245',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n⏱️ **Durée :** \`${durationLabel}\`\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}${logProofLine}`
    });
    return interaction.editReply({ content: `✅ **<@${targetId}> banni** (${durationLabel}) pour : *${reason}*` });
  }

  // ── UNBAN ───────────────────────────────────────────────────────────────────
  if (action === 'unban') {
    try {
      await guild.members.unban(targetId, `[Unban par ${moderator.user.tag}] ${reason}`);
    } catch (err) {
      return interaction.editReply({ content: `❌ Impossible de débannir <@${targetId}> : ${err.message}` });
    }

    if (db) {
      await db.query('UPDATE guild_tempbans SET unbanned = 1 WHERE guild_id = ? AND target_id = ? AND unbanned = 0', [guild.id, targetId]).catch(() => {});
    }
    await insertSanction(client, guild.id, targetId, targetTag, moderator, 'UNBAN', reason, null, null);
    await sendSystemLog(guild, 'log_moderation', {
      title: '🔓 Débannissement (Unban)',
      color: '#57F287',
      description: `👤 **Cible :** <@${targetId}> (\`${targetTag}\` - \`${targetId}\`)\n🛡️ **Modérateur :** ${interaction.user}\n📝 **Motif :** ${reason}`
    });
    return interaction.editReply({ content: `✅ **<@${targetId}> débanni** (*${reason}*).` });
  }
});

module.exports = {
  timeoutContextMenu,
  banContextMenu,
  moderationContextMenu
};
