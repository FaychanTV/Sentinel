// ─────────────────────────────────────────────────────────────────────────────
//  COMPONENT ROUTER — Routeur centralisé pour boutons, menus et modales
//  Supporte le format structuré : feature:action[:target...]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { MessageFlags, PermissionFlagsBits } = require('discord.js');
const logger = require('../../utils/logger');
const { safeError } = require('../../utils/interactionHelper');

class ComponentRouter {
  constructor() {
    this.routes = [];
  }

  /**
   * Enregistre une route de composant.
   *
   * @param {string|RegExp|Function} pattern - Préfixe (ex: 'ticket:create'), RegExp ou prédicat
   * @param {Object} options - Options de configuration de la route
   * @param {('button'|'select'|'modal'|'any')} [options.type='any'] - Type d'interaction attendu
   * @param {('update'|'reply'|'reply-ephemeral'|false)} [options.defer=false] - Defer automatique anti-timeout
   * @param {BigInt|string|Function} [options.permission=null] - Permission requise (ex: Administrator)
   * @param {Function} handler - Fonction d'exécution (interaction, client, context)
   */
  register(pattern, options, handler) {
    if (typeof options === 'function') {
      handler = options;
      options = {};
    }

    this.routes.push({
      pattern,
      type: options.type || 'any',
      defer: options.defer || false,
      permission: options.permission || null,
      handler
    });
  }

  /**
   * Tente de traiter une interaction de composant (bouton, select, modal).
   * Renvoie true si la route a été trouvée et exécutée, false sinon (fallback).
   *
   * @param {Interaction} interaction 
   * @param {Client} client 
   * @returns {Promise<boolean>}
   */
  async handle(interaction, client) {
    const customId = interaction.customId;
    if (!customId) return false;

    // Déterminer le type d'interaction
    let interactionType = 'any';
    if (interaction.isButton()) interactionType = 'button';
    else if (interaction.isAnySelectMenu()) interactionType = 'select';
    else if (interaction.isModalSubmit()) interactionType = 'modal';

    for (const route of this.routes) {
      if (route.type !== 'any' && route.type !== interactionType) {
        continue;
      }

      let match = false;
      let context = { customId, feature: '', action: '', target: '', args: [] };

      if (typeof route.pattern === 'string') {
        if (customId === route.pattern || customId.startsWith(route.pattern + ':') || customId.startsWith(route.pattern)) {
          match = true;
          // Parsing canonique feature:action[:target...]
          const parts = customId.split(':');
          context.feature = parts[0] || '';
          context.action = parts[1] || '';
          context.target = parts.slice(2).join(':');
          context.args = parts.slice(2);
        }
      } else if (route.pattern instanceof RegExp) {
        const regexMatch = customId.match(route.pattern);
        if (regexMatch) {
          match = true;
          context.match = regexMatch;
          context.args = regexMatch.slice(1);
        }
      } else if (typeof route.pattern === 'function') {
        if (route.pattern(customId, interaction)) {
          match = true;
          const parts = customId.split(':');
          context.feature = parts[0] || '';
          context.action = parts[1] || '';
          context.target = parts.slice(2).join(':');
          context.args = parts.slice(2);
        }
      }

      if (!match) continue;

      // ── 1. VÉRIFICATION CENTRALISÉE DES PERMISSIONS ─────────────────────────
      if (route.permission) {
        let isAuthorized = false;

        if (typeof route.permission === 'function') {
          try {
            isAuthorized = await route.permission(interaction);
          } catch (permErr) {
            logger.error(`[ComponentRouter] Erreur guard de permission :`, permErr);
            isAuthorized = false;
          }
        } else if (interaction.member && interaction.member.permissions) {
          // Si l'utilisateur a Administrator Discord, il a toujours tous les droits
          if (interaction.member.permissions.has(PermissionFlagsBits.Administrator)) {
            isAuthorized = true;
          } else if (typeof route.permission === 'bigint') {
            isAuthorized = interaction.member.permissions.has(route.permission);
          }
        }

        if (!isAuthorized) {
          logger.warn(`[ComponentRouter] Accès refusé à ${interaction.user.tag} pour "${customId}" (permission manquante)`);
          const msg = '❌ Vous ne possédez pas les permissions requises pour effectuer cette action.';
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
          } else {
            await interaction.followUp({ content: msg, flags: MessageFlags.Ephemeral }).catch(() => {});
          }
          return true; // L'interaction a été consommée
        }
      }

      // ── 2. ACQUITTEMENT PRÉVENTIF ANTI-TIMEOUT (ANTI-10062) ──────────────────
      if (route.defer && !interaction.deferred && !interaction.replied) {
        try {
          if (route.defer === 'reply-ephemeral') {
            await interaction.deferReply({ flags: MessageFlags.Ephemeral });
          } else if (route.defer === 'reply') {
            await interaction.deferReply();
          } else if (route.defer === 'update') {
            await interaction.deferUpdate();
          }
        } catch (deferErr) {
          if (deferErr.code !== 10062 && deferErr.code !== 40060) {
            logger.warn(`[ComponentRouter] Warning lors du defer pour "${customId}" :`, deferErr.message);
          }
        }
      }

      // ── 3. EXÉCUTION DU HANDLER ─────────────────────────────────────────────
      try {
        await route.handler(interaction, client, context);
      } catch (handlerErr) {
        logger.error(`[ComponentRouter] Erreur lors de l'exécution de "${customId}" :`, handlerErr);
        await safeError(
          interaction,
          'Erreur Technique',
          'Une erreur inattendue est survenue lors de l\'exécution de cette action.'
        );
      }

      return true; // Match trouvé et traité
    }

    // Aucun match dans le nouveau routeur -> déléguer aux anciens handlers
    return false;
  }
}

module.exports = ComponentRouter;
