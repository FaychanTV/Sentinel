const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags,
  PermissionFlagsBits,
  StringSelectMenuBuilder
} = require('discord.js');

const { getGuildSettings } = require('../../utils/guildSettingsCache');
const { getGuildGrades } = require('../../data/grades.db');
const { assignGrade } = require('../../services/grade.service');
const logger = require('../../utils/logger');

async function handleRecrutementButtons(interaction, client) {
  const customId = interaction.customId;
  const guild = interaction.guild;
  const member = interaction.member;

  let template = await getGuildSettings(guild.id) || { settings: {} };
  const settings = template.settings || {};
  const recruitment = settings.recruitment || {};

  // 1. Clic sur Postuler
  if (customId === 'recrutement_btn_apply') {
    const modal = new ModalBuilder()
      .setCustomId('modal_recrutement_apply')
      .setTitle('Candidature Staff');

    const ageInput = new TextInputBuilder()
      .setCustomId('age')
      .setLabel('Quel âge avez-vous ?')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(3);

    const motivationsInput = new TextInputBuilder()
      .setCustomId('motivations')
      .setLabel('Vos motivations')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);

    const experiencesInput = new TextInputBuilder()
      .setCustomId('experiences')
      .setLabel('Vos expériences (serveurs, rôles)')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);

    const dispoInput = new TextInputBuilder()
      .setCustomId('dispo')
      .setLabel('Vos disponibilités de présence')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(100);

    modal.addComponents(
      new ActionRowBuilder().addComponents(ageInput),
      new ActionRowBuilder().addComponents(motivationsInput),
      new ActionRowBuilder().addComponents(experiencesInput),
      new ActionRowBuilder().addComponents(dispoInput)
    );

    return await interaction.showModal(modal);
  }

  // 2. Clic sur Demande de Grade
  if (customId === 'recrutement_btn_upgrade') {
    const modal = new ModalBuilder()
      .setCustomId('modal_recrutement_upgrade')
      .setTitle('Demande de Grade / Promotion');

    const curInput = new TextInputBuilder()
      .setCustomId('current_grade')
      .setLabel('Votre grade actuel')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(50);

    const targetInput = new TextInputBuilder()
      .setCustomId('target_grade')
      .setLabel('Grade ou promotion demandé')
      .setStyle(TextInputStyle.Short)
      .setRequired(true)
      .setMaxLength(50);

    const reasonInput = new TextInputBuilder()
      .setCustomId('reasons')
      .setLabel('Pourquoi devrions-nous vous promouvoir ?')
      .setStyle(TextInputStyle.Paragraph)
      .setRequired(true)
      .setMaxLength(1000);

    modal.addComponents(
      new ActionRowBuilder().addComponents(curInput),
      new ActionRowBuilder().addComponents(targetInput),
      new ActionRowBuilder().addComponents(reasonInput)
    );

    return await interaction.showModal(modal);
  }

  // 3. Clic sur Retrait des Rôles
  if (customId === 'recrutement_btn_reset') {
    const confirmContainer = { type: 17, components: [] };
    confirmContainer.components.push({ type: 10, content: "⚠️ **Confirmation de retrait de vos rôles**" });
    confirmContainer.components.push({ type: 14, spacing: 1, divider: true });
    confirmContainer.components.push({ type: 10, content: "Êtes-vous sûr de vouloir retirer TOUS vos rôles actuels ? Le rôle de membre de base sera conservé." });
    confirmContainer.components.push({ type: 14, spacing: 2 });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('recrutement_reset_confirm').setLabel('Confirmer le retrait').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('recrutement_reset_cancel').setLabel('Annuler').setStyle(ButtonStyle.Secondary)
    );
    confirmContainer.components.push(row.toJSON());

    return await interaction.reply({ components: [confirmContainer], flags: MessageFlags.Ephemeral });
  }

  // Confirmation du retrait
  if (customId === 'recrutement_reset_confirm') {
    const defaultRoleKey = settings.auto_role?.default_role_key || 'default_membre';
    const roleConfig = template.roles?.find(r => r.key === defaultRoleKey);
    const memberRoleName = roleConfig ? roleConfig.name : 'Membre';

    const memberRole = guild.roles.cache.find(r => r.name.toLowerCase() === memberRoleName.toLowerCase());

    const rolesToRemove = member.roles.cache.filter(r => {
      if (r.id === guild.id || r.managed) return false;
      if (memberRole && r.id === memberRole.id) return false;
      if (r.position >= guild.members.me.roles.highest.position) return false;
      return true;
    });

    try {
      if (rolesToRemove.size > 0) {
        const roleQueue = require('../../utils/roleQueue');
        await roleQueue.removeRoles(member, rolesToRemove, 'Retrait volontaire de tous les rôles (Espace Recrutement)');
      }
      return await interaction.update({
        components: [{ type: 17, components: [{ type: 10, content: "✅ **Retrait effectué** : Vos rôles ont été supprimés avec succès (rôle Membre conservé)." }] }]
      });
    } catch (err) {
      logger.error('[Recrutement] Erreur retrait rôles :', err.message);
      return await interaction.update({
        components: [{ type: 17, components: [{ type: 10, content: `❌ **Erreur** : Impossible de retirer vos rôles (${err.message}).` }] }]
      });
    }
  }

  // Annulation
  if (customId === 'recrutement_reset_cancel') {
    return await interaction.update({
      components: [{ type: 17, components: [{ type: 10, content: "❌ Retrait annulé." }] }]
    });
  }

  // ACTIONS DES GESTIONNAIRES DE RECRUTEMENT (STAFF)
  const isStaff = member.permissions.has(PermissionFlagsBits.Administrator) || 
                  (recruitment.staff_roles && recruitment.staff_roles.some(id => member.roles.cache.has(id)));

  if (!isStaff) {
    return await interaction.reply({
      content: "❌ Vous n'avez pas la permission de gérer les recrutements.",
      flags: MessageFlags.Ephemeral
    });
  }

  // Décision sur candidature
  if (customId.startsWith('recrutement_accept_') || customId.startsWith('recrutement_deny_')) {
    const isAccept = customId.startsWith('recrutement_accept_');
    const targetUserId = customId.replace(isAccept ? 'recrutement_accept_' : 'recrutement_deny_', '');
    const targetMember = await guild.members.fetch(targetUserId).catch(() => null);

    if (!targetMember) {
      return await interaction.reply({ content: "❌ Impossible de trouver ce membre sur le serveur.", flags: MessageFlags.Ephemeral });
    }

    if (!isAccept) {
      try {
        await targetMember.send(`❌ Votre candidature staff sur **${guild.name}** a été refusée par l'équipe de recrutement.`);
      } catch (_) {}

      return await interaction.update({
        components: [{ type: 17, components: [{ type: 10, content: `❌ Candidature de **${targetMember.user.tag}** refusée par ${interaction.user}.` }] }]
      });
    }

    const grades = await getGuildGrades(guild.id);

    if (grades.length === 0) {
      const selectMenu = new StringSelectMenuBuilder()
        .setCustomId(`recrutement_select_role_assign_${targetUserId}`)
        .setPlaceholder('Sélectionner un rôle à assigner (aucun grade configuré)...');
      
      const roles = guild.roles.cache.filter(r => r.id !== guild.id && !r.managed && r.position < guild.members.me.roles.highest.position);
      selectMenu.addOptions(
        roles.map(r => ({ label: r.name, value: r.id })).slice(0, 25)
      );

      const row = new ActionRowBuilder().addComponents(selectMenu);
      return await interaction.reply({
        content: "💡 **Aucun grade configuré dans /botconfig.** Veuillez sélectionner directement un rôle à attribuer :",
        components: [row],
        flags: MessageFlags.Ephemeral
      });
    }

    const selectMenu = new StringSelectMenuBuilder()
      .setCustomId(`recrutement_select_grade_assign_${targetUserId}`)
      .setPlaceholder('Choisir le grade MariaDB à attribuer...');

    selectMenu.addOptions(
      grades.slice(0, 25).map(g => {
        const mRole = g.master_role_id ? guild.roles.cache.get(g.master_role_id)?.name : null;
        const secCount = g.role_ids.filter(id => id !== g.master_role_id).length;
        return {
          label: `Grade : ${g.name}`.slice(0, 25),
          value: g.grade_key,
          description: `👑 ${mRole || 'Principal'} | 🎭 +${secCount} rôle(s)`
        };
      })
    );

    const row = new ActionRowBuilder().addComponents(selectMenu);
    return await interaction.reply({
      content: `Sélectionnez le grade à attribuer à **${targetMember.user.tag}** :`,
      components: [row],
      flags: MessageFlags.Ephemeral
    });
  }

  // Décision sur promotion
  if (customId.startsWith('grade_accept_') || customId.startsWith('grade_deny_')) {
    const isAccept = customId.startsWith('grade_accept_');
    let targetUserId, targetGrade;
    
    if (isAccept) {
      const parts = customId.replace('grade_accept_', '').split('_');
      targetUserId = parts[0];
      targetGrade = parts.slice(1).join('_');
    } else {
      targetUserId = customId.replace('grade_deny_', '');
    }

    const targetMember = await guild.members.fetch(targetUserId).catch(() => null);

    if (!targetMember) {
      return await interaction.reply({ content: "❌ Impossible de trouver ce membre sur le serveur.", flags: MessageFlags.Ephemeral });
    }

    if (!isAccept) {
      try {
        await targetMember.send(`❌ Votre demande de promotion sur **${guild.name}** a été refusée.`);
      } catch (_) {}

      return await interaction.update({
        components: [{ type: 17, components: [{ type: 10, content: `❌ Demande de promotion de **${targetMember.user.tag}** refusée par ${interaction.user}.` }] }]
      });
    }

    const assignResult = await assignGrade(guild, targetMember, targetGrade, {
      exclusive: false,
      notify: true,
      customMessage: `🎉 Félicitations ! Votre demande de promotion pour le grade **${targetGrade.toUpperCase()}** sur **${guild.name}** a été validée !`,
      reason: `Promotion staff accordée par ${interaction.user.tag}`
    });

    if (!assignResult.success) {
      return await interaction.reply({ content: `❌ Impossible d'attribuer la promotion : ${assignResult.error}`, flags: MessageFlags.Ephemeral });
    }

    return await interaction.update({
      components: [{ type: 17, components: [{ type: 10, content: `✅ Promotion accordée à **${targetMember.user.tag}** pour le grade **${assignResult.grade.name}** (\`${assignResult.grade.grade_key}\`) par ${interaction.user}.` }] }]
    });
  }
}

module.exports = {
  handleRecrutementButtons
};
