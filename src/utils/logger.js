// ─────────────────────────────────────────────────────────────────────────────
//  LOGGER — Journalisation Console, Fichiers rotatifs & Synchronisation SFTP
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const os     = require('os');
const fs     = require('fs');
const path   = require('path');
const crypto = require('crypto');
const { Client: SSHClient } = require('ssh2');
const fileLogger = require('./fileLogger');

const isDev = process.argv.includes('--dev') || process.env.NODE_ENV === 'development';

// Protection contre les crashs EPIPE quand stdout/stderr est fermé (SSH déconnecté, pipe rompu, etc.)
let stdoutBroken = false;
let stderrBroken = false;

function isBrokenPipeError(err) {
  return Boolean(err && (err.code === 'EPIPE' || err.code === 'ERR_STREAM_DESTROYED' || err.code === 'EIO'));
}

if (process.stdout && typeof process.stdout.on === 'function') {
  process.stdout.on('error', (err) => {
    if (isBrokenPipeError(err)) stdoutBroken = true;
  });
}
if (process.stderr && typeof process.stderr.on === 'function') {
  process.stderr.on('error', (err) => {
    if (isBrokenPipeError(err)) stderrBroken = true;
  });
}

function safeConsoleWrite(method, prefix, text) {
  const isErrStream = method === 'error' || method === 'warn';
  if (isErrStream ? stderrBroken : stdoutBroken) return;
  const stream = isErrStream ? process.stderr : process.stdout;
  if (stream && (stream.destroyed || stream.writableEnded)) return;
  try {
    console[method](prefix, text);
  } catch (err) {
    if (isBrokenPipeError(err)) {
      if (isErrStream) stderrBroken = true;
      else stdoutBroken = true;
    }
  }
}

/**
 * Résout un chemin de manière multi-plateforme (gère ~ sur Linux/macOS et chemins relatifs)
 */
function resolvePath(p) {
  if (!p) return null;
  if (p.startsWith('~')) {
    return path.join(os.homedir(), p.slice(1));
  }
  return path.resolve(p);
}

// ── CHEMINS DES LOGS ───────────────────────────────────────────────────────────
// Emplacement local dynamique (dossier logs/all/all_logs.log)
const DEFAULT_LOG_FILE = path.resolve(__dirname, '../../logs/all/all_logs.log');
const LOCAL_LOG_FILE = process.env.LOG_FILE_PATH
  ? resolvePath(process.env.LOG_FILE_PATH)
  : DEFAULT_LOG_FILE;

// Emplacement distant sur le serveur SFTP
const REMOTE_LOG_FILE = process.env.LOG_REMOTE_PATH || '/home/user/logs/all_logs.log';

let currentSessionId = null;
let syncInterval = null;
let localLogStream = null;

function ensureLocalLogStream() {
  if (localLogStream && !localLogStream.destroyed) return localLogStream;
  const dir = path.dirname(LOCAL_LOG_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  localLogStream = fs.createWriteStream(LOCAL_LOG_FILE, { flags: 'a', encoding: 'utf8' });
  localLogStream.on('error', () => {
    localLogStream = null;
  });
  return localLogStream;
}

/**
 * Formate des arguments hétérogènes en chaîne lisible
 */
function formatArgs(args) {
  return args.map(arg => {
    if (arg instanceof Error) {
      return arg.stack || arg.message;
    }
    if (typeof arg === 'object' && arg !== null) {
      try { return JSON.stringify(arg); } catch { return String(arg); }
    }
    return String(arg);
  }).join(' ');
}

/**
 * Initialise une nouvelle session de log avec en-tête SESSION_START signée par HMAC SHA-256
 * @param {string} [secret] - Clé secrète HMAC (défaut: process.env.LOG_SECRET)
 * @returns {Object} L'en-tête de session généré
 */
function initLogSession(secret = process.env.LOG_SECRET) {
  currentSessionId = crypto.randomUUID();
  const timestamp = new Date().toISOString();
  const hmacKey = secret || 'default_log_secret_key';

  const signature = crypto.createHmac('sha256', hmacKey)
    .update(`${currentSessionId}:${timestamp}`)
    .digest('hex');

  const sessionHeader = {
    type: 'SESSION_START',
    timestamp,
    sessionId: currentSessionId,
    signature
  };

  const dir = path.dirname(LOCAL_LOG_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  fs.appendFileSync(LOCAL_LOG_FILE, JSON.stringify(sessionHeader) + '\n', 'utf8');
  return sessionHeader;
}

/**
 * Écrit une entrée au format JSON structuré dans le fichier local
 * @param {string|Object|Error} message - Message ou objet à journaliser
 * @param {string} [level='INFO'] - Niveau de log (ex: INFO, WARN, ERROR, SYSTEM, etc.)
 * @returns {Object} L'objet log écrit
 */
function log(message, level = 'INFO') {
  if (!currentSessionId) {
    initLogSession();
  }

  const timestamp = new Date().toISOString();
  let text = '';
  if (message instanceof Error) {
    text = message.stack || message.message;
  } else if (typeof message === 'object' && message !== null) {
    try {
      text = JSON.stringify(message);
    } catch {
      text = String(message);
    }
  } else {
    text = String(message);
  }

  const entry = {
    timestamp,
    sessionId: currentSessionId,
    level: String(level).toUpperCase(),
    message: text
  };

  const stream = ensureLocalLogStream();
  stream.write(JSON.stringify(entry) + '\n');
  return entry;
}

/**
 * Double vérification locale de l'intégrité avant synchronisation :
 * Vérifie que chaque ligne est un JSON valide contenant timestamp et sessionId
 * @param {Buffer|string} bufferOrString - Tampon de données à vérifier
 * @returns {boolean} True si valide, False sinon
 */
function verifyLocalLogIntegrity(bufferOrString) {
  if (!bufferOrString) return true;
  const content = Buffer.isBuffer(bufferOrString)
    ? bufferOrString.toString('utf8')
    : String(bufferOrString);

  const lines = content.split('\n').map(l => l.trim()).filter(Boolean);
  if (lines.length === 0) return true;

  for (const line of lines) {
    try {
      const parsed = JSON.parse(line);
      if (!parsed || typeof parsed !== 'object') {
        return false;
      }
      if (!parsed.timestamp || !parsed.sessionId) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Synchronisation SFTP incrémentale vers la machine distante via ssh2
 * @param {Object} [options]
 * @returns {Promise<{synced: boolean, bytesSent?: number, skipped?: boolean, reason?: string}>}
 */
function syncLogs(options = {}) {
  return new Promise((resolve, reject) => {
    const host = options.host || process.env.LOG_SSH_HOST;
    const port = parseInt(options.port || process.env.LOG_SSH_PORT, 10) || 22;
    const username = options.username || process.env.LOG_SSH_USER;
    const rawKeyPath = options.keyPath || process.env.LOG_SSH_KEY_PATH;
    const keyPath = resolvePath(rawKeyPath);
    const remotePath = options.remotePath || REMOTE_LOG_FILE;

    // Vérification de la configuration
    if (!host || !username || !rawKeyPath || host === 'ip_ou_domaine_de_la_machine_distante' || username === 'ton_user') {
      const reason = 'Configuration SSH incomplète ou valeurs par défaut non renseignées (.env)';
      return resolve({ skipped: true, reason });
    }

    if (!keyPath || !fs.existsSync(keyPath)) {
      const reason = `Clé SSH privée introuvable au chemin : ${rawKeyPath}`;
      log(`[SFTP Sync] ${reason}`, 'ERROR');
      return reject(new Error(reason));
    }

    if (!fs.existsSync(LOCAL_LOG_FILE)) {
      const reason = `Fichier de logs local introuvable : ${LOCAL_LOG_FILE}`;
      return resolve({ skipped: true, reason });
    }

    let privateKey;
    try {
      privateKey = fs.readFileSync(keyPath);
    } catch (readKeyErr) {
      log(`[SFTP Sync] Impossible de lire la clé SSH privée : ${readKeyErr.message}`, 'ERROR');
      return reject(readKeyErr);
    }

    const conn = new SSHClient();

    conn.on('ready', () => {
      conn.sftp((err, sftp) => {
        if (err) {
          conn.end();
          log(`[SFTP Sync] Erreur sous-système SFTP : ${err.message}`, 'ERROR');
          return reject(err);
        }

        sftp.stat(remotePath, (statErr, stats) => {
          let remoteSize = 0;
          if (!statErr && stats) {
            remoteSize = stats.size;
          } else {
            // Le fichier distant n'existe pas encore
            remoteSize = 0;
          }

          let localStats;
          try {
            localStats = fs.statSync(LOCAL_LOG_FILE);
          } catch (localStatErr) {
            conn.end();
            return reject(localStatErr);
          }

          const localSize = localStats.size;

          if (localSize <= remoteSize) {
            conn.end();
            return resolve({ synced: true, bytesSent: 0, reason: 'Fichier distant déjà synchronisé.' });
          }

          const deltaLength = localSize - remoteSize;
          const deltaBuffer = Buffer.alloc(deltaLength);
          let fd;

          try {
            fd = fs.openSync(LOCAL_LOG_FILE, 'r');
            fs.readSync(fd, deltaBuffer, 0, deltaLength, remoteSize);
          } catch (readErr) {
            if (fd !== undefined) fs.closeSync(fd);
            conn.end();
            return reject(readErr);
          } finally {
            if (fd !== undefined) {
              try { fs.closeSync(fd); } catch {}
            }
          }

          // ── DOUBLE VÉRIFICATION LOCALE ──────────────────────────────────────
          if (!verifyLocalLogIntegrity(deltaBuffer)) {
            conn.end();
            const integrityErr = new Error('Échec de la double vérification locale : données de logs invalides ou corrompues.');
            log(`[SFTP Sync] ${integrityErr.message}`, 'ERROR');
            return reject(integrityErr);
          }

          const remoteDir = path.posix.dirname(remotePath);

          const performUpload = () => {
            const writeStream = sftp.createWriteStream(remotePath, {
              flags: remoteSize > 0 ? 'a' : 'w',
              start: remoteSize
            });

            const readStream = fs.createReadStream(LOCAL_LOG_FILE, {
              start: remoteSize
            });

            readStream.pipe(writeStream);

            writeStream.on('close', () => {
              conn.end();
              log(`[SFTP Sync] Synchronisation réussie : ${deltaLength} octets transmis.`, 'INFO');
              resolve({ synced: true, bytesSent: deltaLength });
            });

            writeStream.on('error', (wErr) => {
              conn.end();
              log(`[SFTP Sync] Erreur écriture SFTP : ${wErr.message}`, 'ERROR');
              reject(wErr);
            });

            readStream.on('error', (rErr) => {
              conn.end();
              log(`[SFTP Sync] Erreur lecture locale : ${rErr.message}`, 'ERROR');
              reject(rErr);
            });
          };

          if (remoteSize === 0 && remoteDir && remoteDir !== '.' && remoteDir !== '/') {
            sftp.mkdir(remoteDir, () => {
              performUpload();
            });
          } else {
            performUpload();
          }
        });
      });
    });

    conn.on('error', (connErr) => {
      log(`[SFTP Sync] Échec de connexion SSH (${host}:${port}) : ${connErr.message}`, 'ERROR');
      reject(connErr);
    });

    conn.connect({
      host,
      port,
      username,
      privateKey,
      readyTimeout: 10000
    });
  });
}

/**
 * Version sécurisée de syncLogs qui ne lance pas d'exception non interceptée
 */
async function syncLogsSafely(options = {}) {
  try {
    return await syncLogs(options);
  } catch (err) {
    return { synced: false, error: err.message };
  }
}

/**
 * Démarre la synchronisation périodique automatique
 */
function startAutoSync(intervalMs = 60000) {
  if (syncInterval) clearInterval(syncInterval);
  syncInterval = setInterval(() => {
    syncLogsSafely().catch(() => {});
  }, intervalMs);
  if (syncInterval.unref) syncInterval.unref();
}

/**
 * Arrête la synchronisation automatique
 */
function stopAutoSync() {
  if (syncInterval) {
    clearInterval(syncInterval);
    syncInterval = null;
  }
}

function emitLog(level, consoleMethod, consolePrefix, args, printToConsole = true) {
  const text = formatArgs(args);
  if (printToConsole) {
    safeConsoleWrite(consoleMethod, consolePrefix, text);
  }
  fileLogger.writeLog(level, text);
  log(text, level);
}

// ── OBJET LOGGER PRINCIPAL (COMPATIBILITÉ TOTALE AVEC L'EXISTANT) ────────────
const logger = {
  isDev,
  LOCAL_LOG_FILE,
  REMOTE_LOG_FILE,
  log,
  initLogSession,
  verifyLocalLogIntegrity,
  syncLogs,
  syncLogsSafely,
  startAutoSync,
  stopAutoSync,

  security(...args) {
    emitLog('SECURITY', 'log', '\x1b[31;1m[SECURITY]\x1b[0m', args);
  },

  network(...args) {
    emitLog('NETWORK', 'log', '\x1b[36;1m[NETWORK]\x1b[0m', args);
  },

  database(...args) {
    emitLog('DATABASE', 'log', '\x1b[34;1m[DATABASE]\x1b[0m', args);
  },

  discord(...args) {
    emitLog('DISCORD', 'log', '\x1b[35;1m[DISCORD]\x1b[0m', args);
  },

  music(...args) {
    emitLog('MUSIC', 'log', '\x1b[96m[MUSIC]\x1b[0m', args);
  },

  jobs(...args) {
    emitLog('JOBS', 'log', '\x1b[33m[JOBS]\x1b[0m', args);
  },

  server(...args) {
    emitLog('SERVER', 'log', '\x1b[32;1m[SERVER]\x1b[0m', args);
  },

  debug(...args) {
    emitLog('DEBUG', 'log', '\x1b[90m[DEBUG]\x1b[0m', args, isDev);
  },

  info(...args) {
    emitLog('INFO', 'log', '\x1b[32m[INFO]\x1b[0m', args);
  },

  system(...args) {
    emitLog('SYSTEM', 'log', '\x1b[35m[SYSTEM]\x1b[0m', args);
  },

  warn(...args) {
    emitLog('WARN', 'warn', '\x1b[33;1m[WARN]\x1b[0m', args);
  },

  error(...args) {
    emitLog('ERROR', 'error', '\x1b[31;1m[ERROR]\x1b[0m', args);
  },

  /** Écrit directement un événement typé dans le fichier de log */
  logAction(type, message) {
    fileLogger.writeLog(type, message);
    log(message, type);
  }
};

module.exports = logger;
module.exports.log = log;
module.exports.initLogSession = initLogSession;
module.exports.verifyLocalLogIntegrity = verifyLocalLogIntegrity;
module.exports.syncLogs = syncLogs;
module.exports.syncLogsSafely = syncLogsSafely;
module.exports.startAutoSync = startAutoSync;
module.exports.stopAutoSync = stopAutoSync;
module.exports.LOCAL_LOG_FILE = LOCAL_LOG_FILE;
module.exports.REMOTE_LOG_FILE = REMOTE_LOG_FILE;
