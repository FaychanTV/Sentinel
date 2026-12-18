/**
 * Gayr's Umbra — Usine à Embeds (EmbedFactory)
 * Permet de générer des Embeds unifiés avec la charte graphique du bot.
 */

'use strict';

const { EmbedBuilder } = require('discord.js');
const theme = require('./theme');

class EmbedFactory {
  /**
   * Crée un EmbedBuilder de base pré-configuré avec le footer et le timestamp.
   * @param {import('discord.js').Guild} [guild]
   * @returns {EmbedBuilder}
   */
  static createBaseEmbed(guild = null) {
    const embed = new EmbedBuilder()
      .setColor(theme.colors.primary)
      .setTimestamp();

    const footerText = guild ? `${guild.name} • ${theme.footer.text}` : theme.footer.text;
    const footerIcon = guild?.iconURL?.({ dynamic: true }) || null;

    embed.setFooter({ text: footerText, iconURL: footerIcon });
    return embed;
  }

  /**
   * Crée un embed de succès (Vert)
   * @param {string} title
   * @param {string} description
   * @param {import('discord.js').Guild} [guild]
   */
  static createSuccessEmbed(title, description, guild = null) {
    return this.createBaseEmbed(guild)
      .setColor(theme.colors.success)
      .setTitle(`${theme.emojis.success} ${title}`)
      .setDescription(description);
  }

  /**
   * Crée un embed d'erreur (Rouge)
   * @param {string} title
   * @param {string} description
   * @param {import('discord.js').Guild} [guild]
   */
  static createErrorEmbed(title, description, guild = null) {
    return this.createBaseEmbed(guild)
      .setColor(theme.colors.error)
      .setTitle(`${theme.emojis.error} ${title}`)
      .setDescription(description);
  }

  /**
   * Crée un embed d'avertissement (Orange/Jaune)
   * @param {string} title
   * @param {string} description
   * @param {import('discord.js').Guild} [guild]
   */
  static createWarningEmbed(title, description, guild = null) {
    return this.createBaseEmbed(guild)
      .setColor(theme.colors.warning)
      .setTitle(`${theme.emojis.warning} ${title}`)
      .setDescription(description);
  }

  /**
   * Crée un embed d'information (Bleu)
   * @param {string} title
   * @param {string} description
   * @param {import('discord.js').Guild} [guild]
   */
  static createInfoEmbed(title, description, guild = null) {
    return this.createBaseEmbed(guild)
      .setColor(theme.colors.info)
      .setTitle(`${theme.emojis.info} ${title}`)
      .setDescription(description);
  }

  /**
   * Crée un embed pour panneau officiel (Tickets, Sanctions, Modération)
   * @param {object} params
   * @param {string} params.title
   * @param {string} params.description
   * @param {Array<{name: string, value: string, inline?: boolean}>} [params.fields]
   * @param {string} [params.color]
   * @param {string} [params.thumbnail]
   * @param {string} [params.banner]
   * @param {import('discord.js').Guild} [params.guild]
   */
  static createPanelEmbed({ title, description, fields = [], color = theme.colors.primary, thumbnail = null, banner = null, guild = null }) {
    const embed = this.createBaseEmbed(guild)
      .setColor(color)
      .setTitle(title)
      .setDescription(description);

    if (fields && fields.length > 0) {
      embed.addFields(fields);
    }
    if (thumbnail) {
      embed.setThumbnail(thumbnail);
    }
    if (banner) {
      embed.setImage(banner);
    }

    return embed;
  }
}

module.exports = EmbedFactory;
