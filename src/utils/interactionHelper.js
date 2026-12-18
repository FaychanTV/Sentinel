/**
 * Gayr's Umbra — Helper de Sécurisation des Interactions Discord
 * Empêche les erreurs de timeout (3s) et gère automatiquement les 'replied' et 'deferred'.
 */

'use strict';

const { MessageFlags } = require('discord.js');
const EmbedFactory = require('./embedFactory');
const logger = require('./logger');

/**
 * Diffère la réponse d'une interaction en toute sécurité si elle n'a pas encore été répondue.
 * @param {import('discord.js').BaseInteraction} interaction
 * @param {boolean} [ephemeral=true]
 */
async function safeDefer(interaction, ephemeral = true) {
  if (!interaction.isRepliable()) return;
  if (interaction.replied || interaction.deferred) return;

  try {
    if (interaction.isButton() || interaction.isAnySelectMenu()) {
      // Pour les boutons ou sélecteurs, deferReply ou deferUpdate selon le besoin
      await interaction.deferReply({ flags: ephemeral ? MessageFlags.Ephemeral : undefined });
    } else if (interaction.isChatInputCommand()) {
      await interaction.deferReply({ flags: ephemeral ? MessageFlags.Ephemeral : undefined });
    }
  } catch (err) {
    logger.debug(`[InteractionHelper] Impossible de différer l'interaction : ${err.message}`);
  }
}

/**
 * Répond à une interaction en gérant automatiquement si elle est déjà différée, répondue ou non.
 * @param {import('discord.js').BaseInteraction} interaction
 * @param {object|string} payload
 */
async function safeReply(interaction, payload) {
  if (!interaction.isRepliable()) return;

  const responseOptions = typeof payload === 'string' ? { content: payload } : { ...payload };

  try {
    if (interaction.deferred) {
      return await interaction.editReply(responseOptions);
    } else if (interaction.replied) {
      return await interaction.followUp(responseOptions);
    } else {
      return await interaction.reply(responseOptions);
    }
  } catch (err) {
    logger.error(`[InteractionHelper] Échec de la réponse à l'interaction : ${err.message}`);
  }
}

/**
 * Répond avec un Embed d'erreur standardisé et éphémère.
 * @param {import('discord.js').BaseInteraction} interaction
 * @param {string} title
 * @param {string} description
 */
async function safeError(interaction, title, description) {
  const embed = EmbedFactory.createErrorEmbed(title, description, interaction.guild);
  return safeReply(interaction, {
    embeds: [embed],
    flags: MessageFlags.Ephemeral
  });
}

/**
 * Répond avec un Embed de succès standardisé.
 * @param {import('discord.js').BaseInteraction} interaction
 * @param {string} title
 * @param {string} description
 * @param {boolean} [ephemeral=true]
 */
async function safeSuccess(interaction, title, description, ephemeral = true) {
  const embed = EmbedFactory.createSuccessEmbed(title, description, interaction.guild);
  return safeReply(interaction, {
    embeds: [embed],
    flags: ephemeral ? MessageFlags.Ephemeral : undefined
  });
}

module.exports = {
  safeDefer,
  safeReply,
  safeError,
  safeSuccess
};
