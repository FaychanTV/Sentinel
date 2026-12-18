// ─────────────────────────────────────────────────────────────────────────────
//  UTILITAIRE CONFIGURATION TICKETS PAR SERVEUR (DB / CACHE)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { getGuildSettings, saveGuildSettings } = require('./guildSettingsCache');
const logger = require('./logger');

const DEFAULT_TICKET_SETTINGS = {
  panelTitle: "Support",
  panelDescription: "Cliquez sur le bouton ci-dessous pour ouvrir un ticket.",
  buttonLabel: "Ouvrir un ticket",
  maxTickets: 1,
  globalCategory: "",
  closeCategory: "",
  ticketWelcomeTitle: "Bienvenue dans votre ticket",
  ticketWelcomeMessage: "Un membre de notre équipe va s'occuper de vous d'ici peu. N'hésitez pas à décrire votre demande."
};

/**
 * Préréglages de templates de tickets prêts à être importés
 */
const TICKET_PRESET_TEMPLATES = {
  'general': {
    name: '🤝 Support Général & Technique',
    ticketSettings: {
      panelTitle: '🎫 Support & Assistance',
      panelDescription: 'Sélectionnez une catégorie ci-dessous pour ouvrir un ticket de support.',
      buttonLabel: 'Ouvrir un ticket',
      maxTickets: 2,
      globalCategory: '',
      closeCategory: '',
      ticketWelcomeTitle: 'Bienvenue dans votre ticket de support',
      ticketWelcomeMessage: 'Un membre de l\'équipe support va prendre en charge votre demande. Veuillez expliquer précisément votre besoin.'
    },
    ticketCategories: {
      'Support Technique': {
        ticketName: 'tech-{number}',
        emoji: '⚙️',
        style: 'Primary',
        requireUserInfo: false,
        claimable: true
      },
      'Informations': {
        ticketName: 'info-{number}',
        emoji: 'ℹ️',
        style: 'Secondary',
        requireUserInfo: false,
        claimable: false
      },
      'Signalement': {
        ticketName: 'report-{number}',
        emoji: '⚠️',
        style: 'Danger',
        requireUserInfo: true,
        claimable: true
      }
    }
  },
  'vip_shop': {
    name: '💳 Boutique, VIP & Communauté',
    ticketSettings: {
      panelTitle: '💳 Service Client & Boutique',
      panelDescription: 'Besoin d\'aide avec un achat, un grade VIP ou une question commerciale ? Ouvrez un ticket ci-dessous.',
      buttonLabel: 'Contacter le Support',
      maxTickets: 3,
      globalCategory: '',
      closeCategory: '',
      ticketWelcomeTitle: 'Service Client & Boutique',
      ticketWelcomeMessage: 'Merci de fournir votre reçu ou votre identifiant d\'achat si cela concerne une commande.'
    },
    ticketCategories: {
      'Boutique & VIP': {
        ticketName: 'shop-{number}',
        emoji: '💳',
        style: 'Success',
        requireUserInfo: true,
        claimable: true
      },
      'Support Général': {
        ticketName: 'ticket-{number}',
        emoji: '🎫',
        style: 'Primary',
        requireUserInfo: false,
        claimable: true
      },
      'Partenariat': {
        ticketName: 'part-{number}',
        emoji: '🤝',
        style: 'Secondary',
        requireUserInfo: false,
        claimable: false
      }
    }
  },
  'gaming': {
    name: '🎮 Gaming, Tournois & Recrutement',
    ticketSettings: {
      panelTitle: '🏆 Assistance Gaming & Esports',
      panelDescription: 'Ouverture de ticket pour inscriptions, recrutement staff/joueurs ou problèmes techniques.',
      buttonLabel: 'Ouvrir un ticket',
      maxTickets: 2,
      globalCategory: '',
      closeCategory: '',
      ticketWelcomeTitle: 'Assistance Esports & Gaming',
      ticketWelcomeMessage: 'Précisez votre pseudo en jeu et le motif de votre ticket.'
    },
    ticketCategories: {
      'Inscription Tournoi': {
        ticketName: 'tournoi-{number}',
        emoji: '🏆',
        style: 'Primary',
        requireUserInfo: true,
        claimable: true
      },
      'Recrutement Joueur': {
        ticketName: 'recrut-{number}',
        emoji: '🎮',
        style: 'Success',
        requireUserInfo: true,
        claimable: true
      },
      'Problème Tech': {
        ticketName: 'bug-{number}',
        emoji: '🔧',
        style: 'Danger',
        requireUserInfo: false,
        claimable: true
      }
    }
  }
};

const { getGuildTicketsConfig, updateGuildTicketsConfig } = require('../data/tickets.db');

/**
 * Récupère la configuration des tickets spécifique à un serveur (avec Cache L1 et MySQL).
 */
async function getGuildTicketConfig(guildId, botId = '') {
  if (!guildId) {
    return { ticketCategories: {}, ticketSettings: { ...DEFAULT_TICKET_SETTINGS } };
  }

  const dbConfig = await getGuildTicketsConfig(botId, guildId);

  // Construction des ticketSettings
  const ticketSettings = {
    ...DEFAULT_TICKET_SETTINGS,
    enabled: dbConfig.enabled === 1,
    panelChannelId: dbConfig.panel_channel_id || '',
    panelMessageId: dbConfig.panel_message_id || '',
    transcriptChannelId: dbConfig.transcript_channel_id || '',
    maxTickets: dbConfig.max_open_per_user || 1,
    requireCgu: dbConfig.require_cgu === 1,
    cguText: dbConfig.cgu_text || '',
    globalCategory: dbConfig.global_category || ''
  };

  const ticketCategories = dbConfig.categories || {};

  return {
    ticketCategories,
    ticketSettings,
    dbConfig
  };
}

/**
 * Enregistre la configuration des tickets spécifique à un serveur (avec Cache L1 et MySQL).
 */
async function saveGuildTicketConfig(guildId, ticketCategories, ticketSettings, botId = '') {
  if (!guildId) return false;

  const partialData = {
    categories: ticketCategories
  };

  if (ticketSettings) {
    if (ticketSettings.enabled !== undefined) partialData.enabled = ticketSettings.enabled ? 1 : 0;
    if (ticketSettings.panelChannelId !== undefined) partialData.panel_channel_id = ticketSettings.panelChannelId;
    if (ticketSettings.panelMessageId !== undefined) partialData.panel_message_id = ticketSettings.panelMessageId;
    if (ticketSettings.transcriptChannelId !== undefined) partialData.transcript_channel_id = ticketSettings.transcriptChannelId;
    if (ticketSettings.maxTickets !== undefined) partialData.max_open_per_user = Number(ticketSettings.maxTickets);
    if (ticketSettings.requireCgu !== undefined) partialData.require_cgu = ticketSettings.requireCgu ? 1 : 0;
    if (ticketSettings.cguText !== undefined) partialData.cgu_text = ticketSettings.cguText;
  }

  await updateGuildTicketsConfig(botId, guildId, partialData);

  // Rétrocompatibilité optionnelle avec guildSettings
  try {
    let template = await getGuildSettings(guildId) || { settings: {} };
    template.ticketCategories = ticketCategories;
    template.ticketSettings = ticketSettings;
    await saveGuildSettings(guildId, template).catch(() => {});
  } catch (_) {}

  return true;
}

module.exports = {
  getGuildTicketConfig,
  saveGuildTicketConfig,
  DEFAULT_TICKET_SETTINGS,
  TICKET_PRESET_TEMPLATES
};
