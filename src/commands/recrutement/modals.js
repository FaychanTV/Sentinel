const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags } = require('discord.js');
const { getGuildSettings } = require('../../utils/guildSettingsCache');
const { findChannelByBehavior } = require('../../utils/channelResolver');
const logger = require('../../utils/logger');

async function handleRecrutementModals(interaction) {
  const customId = interaction.customId;
  const guild = interaction.guild;
  const user = interaction.user;

  const template = await getGuildSettings(guild.id) || { settings: {} };
  
  const reviewChannel = await findChannelByBehavior(guild, 'recruitment_channel');

  if (!reviewChannel) {
    return await interaction.reply({
      content: "❌ **Erreur de configuration** : Aucun salon avec le comportement `recruitment_channel` n'a été configuré sur le serveur pour examiner les demandes.",
      flags: MessageFlags.Ephemeral
    });
  }

  // 1. Soumission d'une candidature
  if (customId === 'modal_recrutement_apply') {
    const age = interaction.fields.getTextInputValue('age');
    const motivations = interaction.fields.getTextInputValue('motivations');
    const experiences = interaction.fields.getTextInputValue('experiences');
    const dispo = interaction.fields.getTextInputValue('dispo');

    const reviewContainer = { type: 17, components: [] };
    reviewContainer.components.push({ type: 10, content: `📩 **Nouvelle Candidature Staff : ${user.tag}**` });
    reviewContainer.components.push({ type: 14, spacing: 1, divider: true });
    reviewContainer.components.push({ type: 10, content: 
      `👤 **Candidat :** ${user} (\`${user.id}\`)\n` +
      `🔞 **Âge :** \`${age} ans\`\n` +
      `📅 **Disponibilités :** \`${dispo}\`\n\n` +
      `💡 **Motivations :**\n> ${motivations.replace(/\n/g, '\n> ')}\n\n` +
      `💼 **Expériences :**\n> ${experiences.replace(/\n/g, '\n> ')}`
    });
    reviewContainer.components.push({ type: 14, spacing: 2 });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`recrutement_accept_${user.id}`).setLabel('Accepter').setStyle(ButtonStyle.Success).setEmoji('✅'),
      new ButtonBuilder().setCustomId(`recrutement_deny_${user.id}`).setLabel('Refuser').setStyle(ButtonStyle.Danger).setEmoji('❌')
    );
    reviewContainer.components.push(row.toJSON());

    try {
      await reviewChannel.send({ components: [reviewContainer] });
      return await interaction.reply({
        content: "✅ **Candidature transmise** : Vos réponses ont été envoyées aux gestionnaires du recrutement. Vous recevrez un MP en cas de réponse.",
        flags: MessageFlags.Ephemeral
      });
    } catch (err) {
      logger.error('[Recrutement] Impossible d\'envoyer la candidature dans le salon d\'avis :', err.message);
      return await interaction.reply({
        content: "❌ **Erreur d'expédition** : Impossible de transmettre votre candidature dans le salon interne des recrutements.",
        flags: MessageFlags.Ephemeral
      });
    }
  }

  // 2. Soumission d'une demande de promotion
  if (customId === 'modal_recrutement_upgrade') {
    const currentGrade = interaction.fields.getTextInputValue('current_grade');
    const targetGrade = interaction.fields.getTextInputValue('target_grade');
    const reasons = interaction.fields.getTextInputValue('reasons');

    const reviewContainer = { type: 17, components: [] };
    reviewContainer.components.push({ type: 10, content: `📈 **Demande d'Évolution de Grade : ${user.tag}**` });
    reviewContainer.components.push({ type: 14, spacing: 1, divider: true });
    reviewContainer.components.push({ type: 10, content: 
      `👤 **Membre :** ${user} (\`${user.id}\`)\n` +
      `📉 **Grade Actuel :** \`${currentGrade}\`\n` +
      `📈 **Grade Demandé :** \`${targetGrade}\`\n\n` +
      `📝 **Raisons :**\n> ${reasons.replace(/\n/g, '\n> ')}`
    });
    reviewContainer.components.push({ type: 14, spacing: 2 });

    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId(`grade_accept_${user.id}_${targetGrade.replace(/\s+/g, '_')}`).setLabel('Accepter la Promotion').setStyle(ButtonStyle.Success).setEmoji('✅'),
      new ButtonBuilder().setCustomId(`grade_deny_${user.id}`).setLabel('Refuser la Promotion').setStyle(ButtonStyle.Danger).setEmoji('❌')
    );
    reviewContainer.components.push(row.toJSON());

    try {
      await reviewChannel.send({ components: [reviewContainer] });
      return await interaction.reply({
        content: "✅ **Demande transmise** : Votre demande de promotion a été envoyée aux administrateurs. Vous serez informé en MP de leur décision.",
        flags: MessageFlags.Ephemeral
      });
    } catch (err) {
      logger.error('[Recrutement] Impossible d\'envoyer la demande de grade :', err.message);
      return await interaction.reply({
        content: "❌ **Erreur d'expédition** : Impossible de transmettre votre demande.",
        flags: MessageFlags.Ephemeral
      });
    }
  }
}

module.exports = {
  handleRecrutementModals
};
