'use strict';

require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '.env'), quiet: true });
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');

const PRIMARY_CONFIG_PATH = path.join(__dirname, '..', '..', 'json', 'config.json');
const FALLBACK_CONFIG_PATH = path.join(__dirname, '..', '..', 'config.json');
const CONFIG_PATH = fs.existsSync(PRIMARY_CONFIG_PATH) ? PRIMARY_CONFIG_PATH : (fs.existsSync(FALLBACK_CONFIG_PATH) ? FALLBACK_CONFIG_PATH : PRIMARY_CONFIG_PATH);

const DEFAULT_CONFIG = {
  prefix: "*",
  ticketCategories: {},
  ticketSettings: {
    panelTitle: "Support",
    panelDescription: "Cliquez sur le bouton ci-dessous pour ouvrir un ticket.",
    buttonLabel: "Ouvrir un ticket",
    maxTickets: 1,
    globalCategory: "",
    closeCategory: "",
    ticketWelcomeTitle: "Bienvenue dans votre ticket",
    ticketWelcomeMessage: "Un membre de notre équipe va s'occuper de vous d'ici peu. N'hésitez pas à décrire votre demande."
  },
  autoroleEnabled: false
};

if (!fs.existsSync(CONFIG_PATH)) {
  logger.debug('config.json manquant, création du fichier avec les paramètres par défaut.');
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(DEFAULT_CONFIG, null, 2), 'utf-8');
}

let localConfigCache = null;

/**
 * Charge la configuration depuis config.json
 */
function readConfig() {
  if (localConfigCache) {
    return localConfigCache;
  }

  logger.debug(`[Config] Lecture du fichier : ${CONFIG_PATH}`);
  let config = {};
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const data = fs.readFileSync(CONFIG_PATH, 'utf-8');
      config = JSON.parse(data);
    } else {
      config = { ...DEFAULT_CONFIG };
    }
  } catch (error) {
    logger.error('Erreur lors de la lecture de config.json, retour aux valeurs par défaut :', error.message);
    config = { ...DEFAULT_CONFIG };
  }

  if (!config.prefix) config.prefix = '*';
  if (!config.ticketCategories) config.ticketCategories = {};
  if (!config.ticketSettings) config.ticketSettings = {};
  if (config.autoroleEnabled === undefined) config.autoroleEnabled = false;

  const ts = config.ticketSettings;
  if (!ts.panelTitle) ts.panelTitle = 'Support';
  if (!ts.panelDescription) ts.panelDescription = 'Cliquez sur le bouton ci-dessous pour ouvrir un ticket.';
  if (!ts.buttonLabel) ts.buttonLabel = 'Ouvrir un ticket';
  if (ts.maxTickets === undefined) ts.maxTickets = 1;
  if (ts.globalCategory === undefined) ts.globalCategory = '';
  if (ts.closeCategory === undefined) ts.closeCategory = '';
  if (!ts.ticketWelcomeTitle) ts.ticketWelcomeTitle = 'Bienvenue dans votre ticket';
  if (!ts.ticketWelcomeMessage) ts.ticketWelcomeMessage = 'Un membre de notre équipe va s\'occuper de vous d\'ici peu. N\'hésitez pas à décrire votre demande.';

  localConfigCache = config;
  return config;
}

/**
 * Sauvegarde la configuration dans config.json
 */
function writeConfig(newConfig) {
  logger.debug(`[Config] Écriture des données dans : ${CONFIG_PATH}`);
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(newConfig, null, 2), 'utf-8');
    localConfigCache = newConfig;
    return true;
  } catch (error) {
    logger.error('Erreur lors de l\'écriture dans config.json :', error.message);
    return false;
  }
}

module.exports = {
  tokens: process.env.DISCORD_TOKENS ? process.env.DISCORD_TOKENS.split(',').map(t => t.trim()).filter(t => t.length > 0) : [],
  deploySlash: process.env.DEPLOY_SLASH === 'true',
  clientId: process.env.CLIENT_ID,
  serverId: process.env.SERVER_ID,

  dbHost: process.env.DB_HOST,
  dbUser: process.env.DB_USER,
  dbPassword: process.env.DB_PASSWORD,
  dbName: process.env.DB_NAME,
  
  get(key) {
    const current = readConfig();
    return current[key];
  },
  
  set(key, value) {
    const current = readConfig();
    current[key] = value;
    return writeConfig(current);
  },

  getAll() {
    return readConfig();
  },

  getConfig: readConfig,
  saveConfig: writeConfig
};
