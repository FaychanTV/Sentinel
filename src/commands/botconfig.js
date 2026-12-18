const {
  SlashCommandBuilder,
  MessageFlags,
  PermissionFlagsBits
} = require('discord.js');
const botconfigModule = require('./botconfig/index');

module.exports = {
  botconfig: {
    data: new SlashCommandBuilder()
      .setName('botconfig')
      .setDescription('⚙️ Accéder au panneau d\'administration centralisé du bot')
      .setDefaultMemberPermissions(PermissionFlagsBits.Administrator),

    async execute(interaction) {
      const isOwner = interaction.guild && interaction.member.id === interaction.guild.ownerId;
      const hasAdmin = Boolean(interaction.member?.permissions?.has?.(PermissionFlagsBits.Administrator));

      if (!isOwner && !hasAdmin) {
        return interaction.reply({
          content: '❌ **Permissions insuffisantes** : Vous devez posséder la permission `Administrateur` (déro admin) pour configurer le bot.',
          flags: MessageFlags.Ephemeral
        });
      }

      const payload = await botconfigModule.generateHubPayload(interaction.guild);
      await interaction.reply(payload);
    }
  },

  handleBotConfigButtons: botconfigModule.handleBotConfigButtons,
  handleBotConfigSelects: botconfigModule.handleBotConfigSelects,
  handleBotConfigModal: botconfigModule.handleBotConfigModal,

  generateHubPayload: botconfigModule.generateHubPayload,
  generateAdminCategoryPayload: botconfigModule.generateAdminCategoryPayload,
  generateGeneralCategoryPayload: botconfigModule.generateGeneralCategoryPayload,
  generateGeneralPayload: botconfigModule.generateGeneralPayload,
  generateLogsPayload: botconfigModule.generateLogsPayload,
  generateTemplatesPayload: botconfigModule.generateTemplatesPayload,
  generateAntiNukePayload: botconfigModule.generateAntiNukePayload,
  generateRecruitmentPayload: botconfigModule.generateRecruitmentPayload,
  generateGradeManagementPayload: botconfigModule.generateGradeManagementPayload,
  generateCanvasPayload: botconfigModule.generateCanvasPayload,
  generateSanctionPanelConfigPayload: botconfigModule.generateSanctionPanelConfigPayload,
  generateBotConfigHelpPayload: botconfigModule.generateBotConfigHelpPayload,
  generateReglementPayload: botconfigModule.generateReglementPayload,
  generateRoleMenusPayload: botconfigModule.generateRoleMenusPayload,
  generateInteractivePanelsPayload: botconfigModule.generateInteractivePanelsPayload,
  generateStatChannelsPayload: botconfigModule.generateStatChannelsPayload,
  generateMassRolePayload: botconfigModule.generateMassRolePayload,
  generateHoneypotPayload: botconfigModule.generateHoneypotPayload
};