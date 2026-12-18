// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT MESSAGE_DELETE — Enregistrement pour le système de Snipe
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events } = require('discord.js');
const { setSnipe } = require('../prefixCommands/snipeManager');

/**
 * Enregistre l'écouteur d'événement messageDelete.
 * @param {Client} client - L'instance du client Discord
 */
function registerMessageDeleteEvent(client) {
  client.on(Events.MessageDelete, async (message) => {
    try {
      // Ignorer les messages de bots si souhaité ou sans salon
      if (!message || !message.channelId) return;
      if (message.author?.bot) return;

      setSnipe(message);
    } catch (err) {
      // Erreur silencieuse pour ne pas perturber l'anti-crash
    }
  });
}

module.exports = registerMessageDeleteEvent;
