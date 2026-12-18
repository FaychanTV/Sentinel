// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT MESSAGE_UPDATE — Surveillance de Sécurité sur les Messages Modifiés
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events } = require('discord.js');
const { getAntiRaidConfig, isWhitelisted } = require('../data/antiraid.db');
const { handleHoneypotMessage } = require('../features/honeypot/honeypot.service');
const { handleMassMention } = require('../features/antiMassMention');
const { checkAndFilterMessageLinks } = require('../utils/antiLink');
const { handleChatSpam } = require('../features/antiraid/chatAndVoiceSpam.service');
const logger = require('../utils/logger');

module.exports = (client) => {
  client.on(Events.MessageUpdate, async (oldMessage, newMessage) => {
    try {
      // Ignorer les messages de bots ou privés
      if (newMessage.author?.bot || !newMessage.guild) return;

      // Si le message est partiel, tenter de le récupérer
      if (newMessage.partial) {
        newMessage = await newMessage.fetch().catch(() => null);
        if (!newMessage) return;
      }

      // Si le contenu textuel n'a pas changé (ex: chargement automatique d'un embed Discord ou pin)
      if (oldMessage && oldMessage.content === newMessage.content) return;

      const config = await getAntiRaidConfig(client.user?.id, newMessage.guild.id);
      if (!config || !config.enabled) return;

      // Ignorer si l'auteur est whitelisté ou propriétaire
      if (await isWhitelisted(newMessage.member, config)) return;

      // 1. SURVEILLANCE HONEYPOT SUR MESSAGE MODIFIÉ
      try {
        const honeypotTriggered = await handleHoneypotMessage(newMessage);
        if (honeypotTriggered) return;
      } catch (err) {
        logger.error('[MessageUpdate] Erreur Honeypot :', err.message);
      }

      // 2. SURVEILLANCE ANTI-MASS-MENTION SUR ÉDITION
      try {
        const massMentionTriggered = await handleMassMention(newMessage);
        if (massMentionTriggered) return;
      } catch (err) {
        logger.error('[MessageUpdate] Erreur AntiMassMention :', err.message);
      }

      // 3. SURVEILLANCE ANTI-LIEN SUR ÉDITION
      try {
        const linkTriggered = await checkAndFilterMessageLinks(newMessage, true);
        if (linkTriggered) return;
      } catch (err) {
        logger.error('[MessageUpdate] Erreur AntiLink :', err.message);
      }

      // 4. SURVEILLANCE ANTI-SPAM COMPORTEMENTAL V2
      try {
        const spamTriggered = await handleChatSpam(newMessage);
        if (spamTriggered) return;
      } catch (err) {
        logger.error('[MessageUpdate] Erreur AntiSpam :', err.message);
      }

    } catch (err) {
      logger.error('[MessageUpdate] Erreur générale lors du filtrage de sécurité :', err);
    }
  });
};
