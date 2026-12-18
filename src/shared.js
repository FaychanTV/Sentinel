// src/shared.js
// Exporte les états globaux en mémoire (Maps, Sets) partagés entre plusieurs fichiers pour éviter les dépendances circulaires.

module.exports = {
  tempVoiceChannels: new Map(), // ID salon vocal -> ID utilisateur créateur
  ticketPendingForms: new Map(), // Session Map pour la création de tickets avec formulaires
  botMutedUsers: new Set(), // ID utilisateur muté par le bot (ex: Mode Conférence)
  rebuildingGuilds: new Set(), // IDs de serveurs en cours de reconstruction template (pause Anti-Nuke / Auto-Heal)
  pendingTemplateImports: new Map() // Clé: `${guildId}:${userId}` -> { collector, interaction, importedData, filename, mode }
};
