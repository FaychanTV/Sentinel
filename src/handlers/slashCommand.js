const { MessageFlags } = require('discord.js');
const db = require('../data/db');
const logger = require('../utils/logger');
const { hasCommandPermission } = require('../utils/permissions');

module.exports = async (interaction, client) => {
  const { commandName } = interaction;
  const command = client.commands.get(commandName);

  if (!command) {
    console.warn(`⚠️ Commande slash introuvable : /${commandName}`);
    return;
  }

  // 1. Vérification des permissions par serveur
  try {
    const allowed = await hasCommandPermission(interaction.member, commandName);

    if (!allowed) {
      return interaction.reply({
        content: `❌ Vous n'avez pas la permission d'exécuter la commande **\`/${commandName}\`**.`,
        flags: MessageFlags.Ephemeral
      });
    }

    // 2. Exécuter la commande
    await command.execute(interaction, client);

  } catch (error) {
    logger.error(`[SlashCommand] Erreur dans la commande /${commandName}:`, error);
    const reply = { content: '❌ Une erreur est survenue lors de l\'exécution.', flags: MessageFlags.Ephemeral };
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(reply);
    } else {
      await interaction.reply(reply);
    }
  }
};
