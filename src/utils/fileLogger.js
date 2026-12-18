// ─────────────────────────────────────────────────────────────────────────────
//  FILE LOGGER — Journalisation Hebdomadaire (1 Dossier par Semaine)
//  Conservation du fichier hebdomadaire lors des redémarrages & Séparateur Horodaté
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs   = require('fs');
const path = require('path');

const LOGS_BASE_DIR = path.join(__dirname, '..', '..', 'logs');

// S'assurer que le dossier racine logs/ existe
if (!fs.existsSync(LOGS_BASE_DIR)) {
  fs.mkdirSync(LOGS_BASE_DIR, { recursive: true });
}

/**
 * Calcule l'année et le numéro de semaine ISO-8601 (1 à 53)
 * @param {Date} [d=new Date()]
 * @returns {{ year: number, week: number, weekPadded: string }}
 */
function getWeekInfo(d = new Date()) {
  const date = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil((((date - yearStart) / 86400000) + 1) / 7);
  const year = date.getUTCFullYear();
  const weekPadded = String(weekNo).padStart(2, '0');
  return { year, week: weekNo, weekPadded };
}

/**
 * Résout l'emplacement et le nom du fichier log au format hebdomadaire :
 * Dossier : logs/YYYY/semaine-WW/
 * Fichier : LOGS-YYYY-semaine-WW.log
 * @param {Date} [d=new Date()]
 */
function getLogFileLocation(d = new Date()) {
  const { year, week, weekPadded } = getWeekInfo(d);

  const subDir = path.join(LOGS_BASE_DIR, String(year), `semaine-${weekPadded}`);
  if (!fs.existsSync(subDir)) {
    fs.mkdirSync(subDir, { recursive: true });
  }

  const fileName = `LOGS-${year}-semaine-${weekPadded}.log`;
  const filePath = path.join(subDir, fileName);

  return { subDir, fileName, filePath, year, week, weekPadded };
}

/**
 * Horodatage complet et précis au format JJ/MM/AAAA HH:MM:SS
 */
function getTimestamp(d = new Date()) {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${day}/${month}/${year} ${h}:${m}:${s}`;
}

/**
 * Formate un tag au milieu d'un crochet de 30 caractères de large : [        TAG        ]
 */
function formatTypeBracket(type, totalWidth = 30, preserveCase = false) {
  const cleanType = preserveCase ? String(type).trim() : String(type).toUpperCase().trim();
  const innerWidth = totalWidth - 2;
  if (cleanType.length >= innerWidth) {
    return `[${cleanType.substring(0, innerWidth)}]`;
  }
  const totalPadding = innerWidth - cleanType.length;
  const padLeft = Math.floor(totalPadding / 2);
  const padRight = totalPadding - padLeft;
  return `[${' '.repeat(padLeft)}${cleanType}${' '.repeat(padRight)}]`;
}

// ─── ÉTAT ACTIF DU FLUX DE LOGS HEBDOMADAIRE ──────────────────────────────────
let activeStream = null;
let activeWeekKey = null;
let activeFilePath = null;
let activeFileName = null;
let activeDir = null;

/**
 * Initialise ou retourne le flux d'écriture vers le fichier log de la semaine en cours.
 * En cas de redémarrage (le fichier existe déjà avec du contenu), insère une ligne de séparation
 * avec la date et l'heure précises du redémarrage.
 */
function ensureLogStream() {
  const now = new Date();
  const { year, weekPadded } = getWeekInfo(now);
  const weekKey = `${year}-${weekPadded}`;

  if (activeStream && activeWeekKey === weekKey) {
    return activeStream;
  }

  // Fermer le flux précédent si on change de semaine en direct
  if (activeStream) {
    try {
      activeStream.write(`\n[${getTimestamp()}] [            SYSTEM            ] [        WEEK_END          ] 🏁 FIN DE LA SEMAINE ${activeWeekKey} — Rotation vers la nouvelle semaine\n`);
      activeStream.end();
    } catch (_) {}
  }

  const loc = getLogFileLocation(now);
  activeDir = loc.subDir;
  activeFileName = loc.fileName;
  activeFilePath = loc.filePath;
  activeWeekKey = weekKey;

  const fileExists = fs.existsSync(activeFilePath);
  let fileHasContent = false;
  if (fileExists) {
    try {
      const stat = fs.statSync(activeFilePath);
      fileHasContent = stat.size > 0;
    } catch (_) {}
  }

  // Si le fichier existe déjà et a du contenu, s'assurer qu'il se termine bien par un saut de ligne
  if (fileHasContent) {
    try {
      const stat = fs.statSync(activeFilePath);
      if (stat.size > 0) {
        const fd = fs.openSync(activeFilePath, 'r');
        const buf = Buffer.alloc(1);
        fs.readSync(fd, buf, 0, 1, stat.size - 1);
        fs.closeSync(fd);
        if (buf.toString('utf8') !== '\n') {
          fs.appendFileSync(activeFilePath, '\n', 'utf8');
        }
      }
    } catch (_) {}
  }

  const timestampStr = getTimestamp(now);
  if (fileHasContent) {
    // 🔄 REDÉMARRAGE DU BOT : Ajout après la dernière ligne de logs
    const restartBanner =
      `\n====================================================================================================\n` +
      `[${timestampStr}] [            SYSTEM            ] [         RESTART          ] 🔄 REDÉMARRAGE DU BOT — Date & Heure : ${timestampStr}\n` +
      `====================================================================================================\n`;
    try {
      fs.appendFileSync(activeFilePath, restartBanner, 'utf8');
    } catch (err) {
      console.error(`❌ Impossible d'écrire le bandeau de redémarrage : ${err.message}`);
    }
  } else {
    // 🚀 PREMIER DÉMARRAGE DE LA SEMAINE
    const startBanner =
      `====================================================================================================\n` +
      `[${timestampStr}] [            SYSTEM            ] [          START           ] 🚀 NOUVELLE SEMAINE DE LOGS — Semaine ${weekPadded} (${year}) — Démarrage initial : ${timestampStr}\n` +
      `====================================================================================================\n`;
    try {
      fs.appendFileSync(activeFilePath, startBanner, 'utf8');
    } catch (err) {
      console.error(`❌ Impossible d'écrire le bandeau de démarrage : ${err.message}`);
    }
  }

  activeStream = fs.createWriteStream(activeFilePath, { flags: 'a', encoding: 'utf8' });

  return activeStream;
}

// ─── CONFIGURATION DES LIBELLÉS DE LOGS MODIFIABLES ──────────────────────────
const LOG_LABEL_MAPPING = {
  'SECURITY':              'SECURITY',
  'NETWORK':               'NETWORK',
  'DATABASE':              'DATABASE',
  'DISCORD':               'DISCORD',
  'MUSIC':                 'MUSIC',
  'JOBS':                  'JOBS',
  'SERVER':                'SERVER',
  'DEBUG':                 'DEBUG',
  'INFO':                  'INFO',
  'WARN':                  'WARN',
  'ERROR':                 'ERROR',
  'SYSTEM':                'SYSTEM',
  'BOT_ACTION':            'BOT_ACTION',
  'PREFIX_COMMAND':        'PREFIX_COMMAND',
  'COMMAND':               'COMMAND',
  'COMMAND_SUCCESS':       'COMMAND_SUCCESS',
  'BUTTON':                'BUTTON',
  'BUTTON_SUCCESS':        'BUTTON_SUCCESS',
  'MODAL':                 'MODAL',
  'MODAL_SUCCESS':         'MODAL_SUCCESS',
  'SELECT_MENU':           'SELECT_MENU',
  'SELECT_MENU_SUCCESS':   'SELECT_MENU_SUCCESS',
  'ANTI_SPAM':             'ANTI_SPAM',
  'INTERACTION_ERROR':     'INTERACTION_ERROR'
};

/**
 * Écrit une ligne formatée dans le fichier de log hebdomadaire :
 * [HH:MM:SS] [        TYPE        ] [       SUBTAG       ] Message
 * @param {string} type - Catégorie ou module
 * @param {string} message - Message détaillé de l'action
 */
function writeLog(type, message) {
  const stream = ensureLogStream();
  const label = LOG_LABEL_MAPPING[type] || type;
  const typeBracket = formatTypeBracket(label, 30);
  
  let subBracket = ' '.repeat(30);
  let finalMessage = String(message);

  const subTagMatch = finalMessage.match(/^\[([^\]]+)\]\s*(.*)$/s);
  if (subTagMatch) {
    const subTag = subTagMatch[1];
    finalMessage = subTagMatch[2];
    subBracket = formatTypeBracket(subTag, 30, true);
  }

  const line = `[${getTimestamp()}] ${typeBracket} ${subBracket} ${finalMessage}\n`;
  try {
    stream.write(line);
  } catch (err) {
    console.error(`❌ Impossible d'écrire dans le fichier log : ${err.message}`);
  }
}

/**
 * Parcourt récursivement le dossier de logs pour trouver tous les fichiers .log
 */
function getAllLogFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(getAllLogFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.log')) {
      results.push(fullPath);
    }
  }
  return results;
}

/**
 * Recherche et filtre les logs enregistrés dans les fichiers .log
 * @param {Object} options
 * @param {string} [options.date] - Date recherchée (ex: '28/09/2026' ou '2026-09-28')
 * @param {string} [options.day] - Jour (ex: '28')
 * @param {string} [options.month] - Mois (ex: '09')
 * @param {string} [options.year] - Année (ex: '2026')
 * @param {string} [options.type] - Catégorie (ex: 'SECURITY', 'DISCORD', 'COMMAND')
 * @param {string} [options.query] - Terme textuel ou ID
 * @param {number} [options.limit=25] - Nombre max de résultats
 * @returns {Array<string>} Lignes trouvées
 */
function searchFileLogs({ date = null, day = null, month = null, year = null, type = null, query = null, limit = 25 } = {}) {
  try {
    const files = getAllLogFiles(LOGS_BASE_DIR)
      .sort((a, b) => {
        try {
          return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
        } catch (_) {
          return path.basename(b).localeCompare(path.basename(a));
        }
      });

    const results = [];
    const normalizedQuery = query ? String(query).toLowerCase().trim() : null;
    const normalizedType = type ? String(type).toUpperCase().trim() : null;

    let targetDateStr = null;
    if (date) {
      const parts = date.replace(/-/g, '/').split('/');
      if (parts.length === 3) {
        if (parts[0].length === 4) {
          targetDateStr = `${parts[2].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[0]}`;
        } else {
          targetDateStr = `${parts[0].padStart(2, '0')}/${parts[1].padStart(2, '0')}/${parts[2]}`;
        }
      } else {
        targetDateStr = date;
      }
    } else if (day && month && year) {
      targetDateStr = `${String(day).padStart(2, '0')}/${String(month).padStart(2, '0')}/${year}`;
    }

    for (const filePath of files) {
      const content = fs.readFileSync(filePath, 'utf8');
      const lines = content.split('\n');

      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i].trim();
        if (!line) continue;

        if (targetDateStr && !line.includes(targetDateStr)) continue;
        if (normalizedType && !line.toUpperCase().includes(normalizedType)) continue;
        if (normalizedQuery && !line.toLowerCase().includes(normalizedQuery)) continue;

        results.push(line);
        if (results.length >= limit) return results;
      }
    }

    return results;
  } catch (err) {
    console.error(`[FileLogger] Erreur lors de la recherche dans les logs :`, err.message);
    return [];
  }
}

// Initialisation immédiate du flux de la semaine courante au chargement
ensureLogStream();

module.exports = {
  writeLog,
  getTimestamp,
  getWeekInfo,
  getLogFileLocation,
  ensureLogStream,
  searchFileLogs,
  get currentFileName() { return activeFileName; },
  get currentFilePath() { return activeFilePath; },
  get currentDir() { return activeDir; },
  LOGS_BASE_DIR,
  getAllLogFiles,
  LOG_LABEL_MAPPING
};
