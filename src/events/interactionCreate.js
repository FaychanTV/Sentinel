// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT INTERACTION_CREATE — Dispatcher d'interactions & Journalisation
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { MessageFlags } = require('discord.js');
const slashCommandHandler = require('../handlers/slashCommand');
const buttonHandler       = require('../handlers/button');
const modalHandler        = require('../handlers/modal');
const selectMenuHandler   = require('../handlers/selectMenu');
const componentRouter     = require('../core/router');
const logger              = require('../utils/logger');
const { safeError }       = require('../utils/interactionHelper');

// Anti-Spam en mémoire vive (RAM)
const interactionCooldowns = new Map();
const COOLDOWN_DURATION    = 1500; // 1.5s

function formatUser(user) {
  return `${user.tag} (ID: ${user.id})`;
}

function formatLocation(interaction) {
  const guildName = interaction.guild ? interaction.guild.name : 'DM (Message Privé)';
  const channelName = interaction.channel ? `#${interaction.channel.name}` : 'N/A';
  return `dans ${channelName} sur "${guildName}"`;
}

function getCommandOptions(options) {
  if (!options?.data?.length) return 'aucun argument';
  return options.data.map(opt => `${opt.name}="${opt.value}"`).join(', ');
}

function getModalFields(interaction) {
  try {
    const fields = [];
    interaction.fields.fields.forEach((field, key) => {
      fields.push(`${key}="${field.value}"`);
    });
    return fields.length ? fields.join(', ') : 'aucun champ';
  } catch (_) {
    return 'aucun champ';
  }
}

function registerInteractionCreateEvent(client) {
  client.on('interactionCreate', async (interaction) => {
    const start = Date.now();
    const userStr = formatUser(interaction.user);
    const locStr  = formatLocation(interaction);

    // Rate-limiting anti-spam global (Commandes Slash, Context Menus, Boutons, Modales, Select Menus)
    if (interaction.isChatInputCommand() || interaction.isButton() || interaction.isModalSubmit() || interaction.isAnySelectMenu() || interaction.isContextMenuCommand()) {
      const userId = interaction.user.id;
      const lastInteraction = interactionCooldowns.get(userId);
      if (lastInteraction) {
        const expirationTime = lastInteraction + COOLDOWN_DURATION;
        if (start < expirationTime) {
          const timeLeft = ((expirationTime - start) / 1000).toFixed(1);
          logger.logAction('ANTI_SPAM', `Utilisateur ${userStr} bloqué par l'anti-spam (${timeLeft}s restantes) ${locStr}`);
          try {
            return await interaction.reply({
              content: `⚠️ **Anti-Spam** : Veuillez patienter encore **${timeLeft}s** avant de relancer une action.`,
              flags: MessageFlags.Ephemeral
            });
          } catch (_) {
            try {
              return await interaction.followUp({
                content: `⚠️ **Anti-Spam** : Veuillez ralentir, cadence trop rapide.`,
                flags: MessageFlags.Ephemeral
              });
            } catch (_) {}
          }
          return;
        }
      }
      interactionCooldowns.set(userId, start);
      setTimeout(() => {
        if (interactionCooldowns.get(userId) === start) {
          interactionCooldowns.delete(userId);
        }
      }, COOLDOWN_DURATION);
    }

    try {
      // 1. Commandes Slash
      if (interaction.isChatInputCommand()) {
        const { commandName } = interaction;
        const optsStr = getCommandOptions(interaction.options);
        logger.logAction('COMMAND', `Utilisateur ${userStr} a lancé /${commandName} [args: ${optsStr}] ${locStr}`);

        await slashCommandHandler(interaction, client);

        const duration = Date.now() - start;
        logger.logAction('COMMAND_SUCCESS', `Commande /${commandName} exécutée avec succès pour ${userStr} en ${duration}ms`);
      }
      // 1.5 Commandes Menu Contextuel (User & Message Context Menus)
      else if (interaction.isContextMenuCommand()) {
        const { commandName } = interaction;
        const targetType = interaction.isUserContextMenuCommand() ? 'UTILISATEUR' : 'MESSAGE';
        const targetDesc = interaction.isUserContextMenuCommand()
          ? formatUser(interaction.targetUser)
          : `Message ID: ${interaction.targetId}`;
        logger.logAction('CONTEXT_MENU', `Utilisateur ${userStr} a exécuté le menu contextuel "${commandName}" sur [${targetType}: ${targetDesc}] ${locStr}`);

        const command = client.commands.get(commandName);
        if (command && command.execute) {
          await command.execute(interaction, client);
        } else {
          logger.warn(`⚠️ Commande menu contextuel introuvable : "${commandName}"`);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({
              content: '❌ Cette action contextuelle est temporairement indisponible.',
              flags: MessageFlags.Ephemeral
            }).catch(() => {});
          }
        }

        const duration = Date.now() - start;
        logger.logAction('CONTEXT_MENU_SUCCESS', `Menu contextuel "${commandName}" exécuté avec succès pour ${userStr} en ${duration}ms`);
      }
      // 2. Boutons
      else if (interaction.isButton()) {
        const customId = interaction.customId;
        logger.logAction('BUTTON', `Utilisateur ${userStr} a cliqué sur le bouton "${customId}" ${locStr}`);

        // Routeur centralisé moderne en priorité
        const handled = await componentRouter.handle(interaction, client);
        if (!handled) {
          // Fallback sur le routeur historique pour les modules non encore migrés
          await buttonHandler(interaction, client);
        }

        const duration = Date.now() - start;
        logger.logAction('BUTTON_SUCCESS', `Bouton "${customId}" traité pour ${userStr} en ${duration}ms`);
      }
      // 3. Modaux (Formulaires)
      else if (interaction.isModalSubmit()) {
        const customId = interaction.customId;
        const fieldsStr = getModalFields(interaction);
        logger.logAction('MODAL', `Utilisateur ${userStr} a soumis la modale "${customId}" [champs: ${fieldsStr}] ${locStr}`);

        // Routeur centralisé moderne en priorité
        const handled = await componentRouter.handle(interaction, client);
        if (!handled) {
          // Fallback sur le routeur historique pour les modules non encore migrés
          await modalHandler(interaction, client);
        }

        const duration = Date.now() - start;
        logger.logAction('MODAL_SUCCESS', `Modale "${customId}" traitée pour ${userStr} en ${duration}ms`);
      }
      // 4. Menus Déroulants (Select Menus)
      else if (interaction.isAnySelectMenu()) {
        const customId = interaction.customId;
        const valuesStr = interaction.values ? interaction.values.join(', ') : 'aucune';
        logger.logAction('SELECT_MENU', `Utilisateur ${userStr} a sélectionné [${valuesStr}] dans le menu "${customId}" ${locStr}`);

        // Routeur centralisé moderne en priorité
        const handled = await componentRouter.handle(interaction, client);
        if (!handled) {
          // Fallback sur le routeur historique pour les modules non encore migrés
          await selectMenuHandler(interaction, client);
        }

        const duration = Date.now() - start;
        logger.logAction('SELECT_MENU_SUCCESS', `Menu "${customId}" traité pour ${userStr} en ${duration}ms`);
      }
    } catch (error) {
      const targetName = interaction.commandName || interaction.customId || 'inconnu';
      logger.error(`[INTERACTION_ERROR] Erreur lors du traitement de "${targetName}" par ${userStr} ${locStr} :`, error);
      logger.logAction('INTERACTION_ERROR', `Échec de "${targetName}" par ${userStr} ${locStr} - Message: ${error.message}`);

      await safeError(
        interaction,
        'Erreur Interne',
        'Une erreur inattendue est survenue lors du traitement de cette action. Veuillez réessayer ultérieurement.'
      );
    }
  });
}

module.exports = registerInteractionCreateEvent;
