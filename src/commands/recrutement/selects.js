const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const { getGuildSettings } = require('../../utils/guildSettingsCache');
const { assignGrade } = require('../../services/grade.service');
const logger = require('../../utils/logger');

async function handleRecrutementSelects(interaction) {
  const customId = interaction.customId;
  const guild = interaction.guild;
  const member = interaction.member;

  let template = await getGuildSettings(guild.id) || { settings: {} };
  const settings = template.settings || {};
  const recruitment = settings.recruitment || {};
  
  const isStaff = member.permissions.has(PermissionFlagsBits.Administrator) || 
                  (recruitment.staff_roles && recruitment.staff_roles.some(id => member.roles.cache.has(id)));

  if (!isStaff) {
    return await interaction.reply({ content: "❌ Permissions de recrutement insuffisantes.", flags: MessageFlags.Ephemeral });
  }

  // 1. Attribution par grade SQL configuré via assignGrade
  if (customId.startsWith('recrutement_select_grade_assign_')) {
    const targetUserId = customId.replace('recrutement_select_grade_assign_', '');
    const selectedGrade = interaction.values[0];

    const targetMember = await guild.members.fetch(targetUserId).catch(() => null);
    if (!targetMember) {
      return await interaction.reply({ content: "❌ Membre introuvable.", flags: MessageFlags.Ephemeral });
    }

    const result = await assignGrade(guild, targetMember, selectedGrade, {
      exclusive: false,
      notify: true,
      customMessage: `🎉 Félicitations ! Votre candidature sur **${guild.name}** a été acceptée pour le grade **${selectedGrade.toUpperCase()}** !`,
      reason: `Candidature staff validée par ${interaction.user.tag}`
    });

    if (!result.success) {
      return await interaction.reply({ content: `❌ Erreur lors de l'attribution : ${result.error}`, flags: MessageFlags.Ephemeral });
    }

    const roleNames = result.addedRoles.map(r => `@${r.name}`).join(', ') || 'Aucun rôle additionnel';
    await interaction.update({
      content: `✅ Candidature acceptée pour le grade **${result.grade.name}** (\`${result.grade.grade_key}\`) par ${interaction.user} (Rôles attribués : ${roleNames}).`,
      components: []
    });
  }

  // 2. Attribution par rôle direct
  if (customId.startsWith('recrutement_select_role_assign_')) {
    const targetUserId = customId.replace('recrutement_select_role_assign_', '');
    const roleId = interaction.values[0];

    const targetMember = await guild.members.fetch(targetUserId).catch(() => null);
    if (!targetMember) {
      return await interaction.reply({ content: "❌ Membre introuvable.", flags: MessageFlags.Ephemeral });
    }

    const role = guild.roles.cache.get(roleId);
    if (!role) {
      return await interaction.reply({ content: "❌ Rôle introuvable.", flags: MessageFlags.Ephemeral });
    }

    try {
      await targetMember.roles.add(role);
      
      try {
        await targetMember.send(`🎉 Félicitations ! Votre candidature sur **${guild.name}** a été acceptée pour le rôle **${role.name}** !`);
      } catch (_) {}

      await interaction.update({ content: `✅ Candidature acceptée pour le rôle **${role.name}** par ${interaction.user}.`, components: [] });
    } catch (err) {
      logger.error('[Recrutement] Erreur attribution rôle direct :', err.message);
      await interaction.reply({ content: `❌ Erreur lors de l'attribution : ${err.message}`, flags: MessageFlags.Ephemeral });
    }
  }
}

module.exports = {
  handleRecrutementSelects
};
