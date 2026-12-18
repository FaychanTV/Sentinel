const { ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const EmbedFactory = require('../embedFactory');
const theme = require('../theme');

/**
 * Génère le payload du Panneau de Sanctions
 */
function generateSanctionPanelPayload() {
  const embed = EmbedFactory.createPanelEmbed({
    title: '🛡️ Panneau de Gestion des Sanctions',
    description:
      '### ⚖️ Centre de Modération & Discipline\n' +
      'Sélectionnez l\'une des actions ci-dessous pour infliger une sanction disciplinaire ou consulter les registres du serveur.\n\n' +
      '• ⚠️ **Warn** : Attribuer un avertissement officiel au membre\n' +
      '• 🔇 **Mute** : Mettre un membre en exclusion temporaire (Timeout)\n' +
      '• ⛔ **Ban** : Bannir un membre temporairement ou définitivement\n' +
      '• 📜 **Liste** : Consulter l\'historique des sanctions appliquées',
    color: theme.colors.primary
  });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('btn_sanction_warn').setLabel('Warn').setStyle(ButtonStyle?.Warning ?? 2).setEmoji('⚠️'),
    new ButtonBuilder().setCustomId('btn_sanction_mute').setLabel('Mute').setStyle(ButtonStyle?.Secondary ?? 2).setEmoji('🔇'),
    new ButtonBuilder().setCustomId('btn_sanction_ban').setLabel('Ban').setStyle(ButtonStyle?.Danger ?? 4).setEmoji('⛔'),
    new ButtonBuilder().setCustomId('btn_sanction_list').setLabel('Liste des Sanctions').setStyle(ButtonStyle?.Primary ?? 1).setEmoji('📜')
  );

  return { embeds: [embed], components: [row] };
}

module.exports = {
  generateSanctionPanelPayload
};
