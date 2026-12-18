module.exports = async (interaction, client) => {
  const customId = interaction.customId;

  // Boutons de navigation rapide depuis les aides / embeds
  if (customId.startsWith('btn_help_nav_')) {
    if (customId === 'btn_help_nav_config') {
      const botConfigModule = require('../commands/botconfig');
      return await botConfigModule.botconfig.execute(interaction);
    }
    if (customId === 'btn_help_nav_template') {
      const templateModule = require('../commands/template');
      const payload = await templateModule.generateTemplateHubPayload(interaction.guild, interaction.user.id);
      return await interaction.reply(payload);
    }
  }

  // Boutons du système de permissions
  if (customId.startsWith('perm_')) {
    const { handlePermissionsInteraction } = require('../commands/permissions');
    return await handlePermissionsInteraction(interaction);
  }


  // Bouton de configuration du Honeypot Anti-Hack
  if (customId === 'btn_setup_honeypot') {
    const { handleHoneypotButton } = require('../features/honeypot/honeypot.service');
    return await handleHoneypotButton(interaction);
  }

  // 5. Boutons de configuration générale du bot & Panneaux d'Auto-Role / Règlement / Role Menus
  if (
    customId.startsWith('btn_config_') ||
    customId === 'btn_config_main_menu' ||
    customId.startsWith('btn_canvas_') ||
    customId.startsWith('btn_autorole_panel_') ||
    customId.startsWith('btn_reglement_') ||
    customId.startsWith('btn_rolemenu_')
  ) {
    const botConfigModule = require('../commands/botconfig');
    return await botConfigModule.handleBotConfigButtons(interaction);
  }

  // 5b. Boutons des Panneaux Interactifs / Règlements publics
  if (customId.startsWith('autorole_btn_') || customId.startsWith('reglement_btn_')) {
    const { handleInteractiveButton } = require('../features/autoroles/interactiveAutoroles.service');
    return await handleInteractiveButton(interaction);
  }

  // Boutons de recrutement et grades
  if (customId.startsWith('recrutement_') || customId.startsWith('grade_')) {
    const recrutementModule = require('../commands/recrutement');
    return await recrutementModule.handleRecrutementButtons(interaction, client);
  }

  // Boutons du panneau de sanctions
  if (customId.startsWith('btn_sanction_')) {
    const { handleSanctionButton } = require('../utils/sanctionManager');
    return await handleSanctionButton(interaction);
  }

  // 6. Boutons de gestion des salons vocaux temporaires
  if (customId.startsWith('tempvoice_')) {
    const { handleVoiceButton } = require('../utils/tempVoiceManager');
    return await handleVoiceButton(interaction, client);
  }

  console.log(`🔘 Bouton cliqué non géré : ${customId}`);
};
