// ─────────────────────────────────────────────────────────────────────────────
//  SNIPE MANAGER — Gestionnaire en mémoire des messages supprimés
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

/**
 * Map stockant le dernier message supprimé par salon
 * Clé : channelId (string)
 * Valeur : { content, author: { tag, id, avatarURL }, createdAt, attachments, embeds }
 */
const snipes = new Map();

/**
 * Enregistre un message supprimé dans le cache snipe.
 * @param {Message} message - Instance du message Discord supprimé
 */
function setSnipe(message) {
  if (!message || !message.channelId) return;

  // Ignorer si message partiel sans auteur (ex: message très ancien non mis en cache)
  const author = message.author ? {
    tag: message.author.tag || message.author.username,
    id: message.author.id,
    displayAvatarURL: message.author.displayAvatarURL({ dynamic: true })
  } : null;

  const attachments = message.attachments ? [...message.attachments.values()].map(a => a.url) : [];

  snipes.set(message.channelId, {
    content: message.content || null,
    author,
    createdAt: message.createdTimestamp || Date.now(),
    deletedAt: Date.now(),
    attachments
  });
}

/**
 * Récupère le dernier message supprimé pour un salon donné.
 * @param {string} channelId - ID du salon
 * @returns {Object|null}
 */
function getSnipe(channelId) {
  return snipes.get(channelId) || null;
}

/**
 * Supprime l'entrée snipe d'un salon donné.
 * @param {string} channelId - ID du salon
 */
function clearSnipe(channelId) {
  snipes.delete(channelId);
}

module.exports = {
  setSnipe,
  getSnipe,
  clearSnipe
};
