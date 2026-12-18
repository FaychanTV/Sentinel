'use strict';

const fs = require('fs');
const path = require('path');
const { pipeline } = require('node:stream/promises');
const { Readable } = require('node:stream');
const logger = require('../utils/logger');

/**
 * Détermine dynamiquement le dossier de stockage des profils :
 * 1. Variable d'environnement USER_ARCHIVE_DIR si définie
 * 2. Dossier SITE/data/users s'il existe dans l'arborescence (ex: environnement local dev ou serveur)
 * 3. Dossier data/users interne à Sentinel par défaut (évite tout crash de dépendance externe)
 */
function resolveBaseDir() {
  if (process.env.USER_ARCHIVE_DIR) {
    return path.resolve(process.env.USER_ARCHIVE_DIR);
  }

  const candidateSiteDirs = [
    path.resolve(__dirname, '../../../SITE'),
    path.resolve(__dirname, '../../../../SITE'),
    path.resolve(__dirname, '../../SITE')
  ];

  for (const siteDir of candidateSiteDirs) {
    try {
      if (fs.existsSync(siteDir) && fs.existsSync(path.join(siteDir, 'server.js'))) {
        return path.join(siteDir, 'data', 'users');
      }
    } catch (_) {}
  }

  return path.resolve(__dirname, '../../data/users');
}

const DEFAULT_DATA_USERS_DIR = resolveBaseDir();

/**
 * Formate une date en horodatage ISO standard (ex: "2026-01-15T14:30:00Z")
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
function formatIsoTimestamp(date = new Date()) {
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

/**
 * Formate une date pour le nom de fichier (ex: "2026-01-15_14-30-00")
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
function formatFileTimestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  const y = date.getUTCFullYear();
  const m = pad(date.getUTCMonth() + 1);
  const d = pad(date.getUTCDate());
  const hh = pad(date.getUTCHours());
  const mm = pad(date.getUTCMinutes());
  const ss = pad(date.getUTCSeconds());
  return `${y}-${m}-${d}_${hh}-${mm}-${ss}`;
}

/**
 * Télécharge un fichier depuis une URL vers destPath en utilisant les streams Node.js
 * @param {string} url - URL du fichier (CDN Discord, etc.)
 * @param {string} destPath - Chemin absolu du fichier de destination
 * @param {number} [timeoutMs=15000] - Délai d'attente maximum en ms
 * @returns {Promise<boolean>}
 */
async function downloadFileStream(url, destPath, timeoutMs = 15000) {
  if (!url || typeof url !== 'string' || !url.startsWith('http')) {
    return false;
  }

  const parentDir = path.dirname(destPath);
  if (!fs.existsSync(parentDir)) {
    fs.mkdirSync(parentDir, { recursive: true });
  }

  const tempPath = `${destPath}.tmp.${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Sentinel/1.0'
      }
    });

    if (!res.ok || !res.body) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }

    const writeStream = fs.createWriteStream(tempPath);
    await pipeline(Readable.fromWeb(res.body), writeStream);

    // Remplacement atomique du fichier
    if (fs.existsSync(destPath)) {
      try { fs.unlinkSync(destPath); } catch {}
    }
    fs.renameSync(tempPath, destPath);
    return true;
  } catch (err) {
    if (fs.existsSync(tempPath)) {
      try { fs.unlinkSync(tempPath); } catch {}
    }
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Normalise un chemin relatif vers le format standard POSIX (slashes)
 * Exemple: "data/users/155048633783930889/banner.png"
 * @param {string} p
 * @returns {string}
 */
function toPosixPath(p) {
  return p.replace(/\\/g, '/');
}

/**
 * Assure que le répertoire de base existe
 * @param {string} [baseDir=DEFAULT_DATA_USERS_DIR]
 */
function ensureBaseDirs(baseDir = resolveBaseDir()) {
  if (!fs.existsSync(baseDir)) {
    fs.mkdirSync(baseDir, { recursive: true });
  }
}

/**
 * Lit l'index global des utilisateurs (index.json)
 * @param {string} [baseDir=DEFAULT_DATA_USERS_DIR]
 * @returns {Object}
 */
function readGlobalIndex(baseDir = resolveBaseDir()) {
  ensureBaseDirs(baseDir);
  const indexFile = path.join(baseDir, 'index.json');
  if (!fs.existsSync(indexFile)) {
    return {
      updatedAt: new Date().toISOString(),
      totalUsers: 0,
      users: {}
    };
  }
  try {
    return JSON.parse(fs.readFileSync(indexFile, 'utf8'));
  } catch {
    return {
      updatedAt: new Date().toISOString(),
      totalUsers: 0,
      users: {}
    };
  }
}

/**
 * Met à jour l'entrée d'un utilisateur dans index.json
 * @param {Object} profile
 * @param {string} [baseDir=DEFAULT_DATA_USERS_DIR]
 */
function updateGlobalIndex(profile, baseDir = resolveBaseDir()) {
  if (!profile || !profile.user_id) return;
  const index = readGlobalIndex(baseDir);
  if (!index.users) index.users = {};

  index.users[profile.user_id] = {
    user_id: profile.user_id,
    username: profile.username,
    global_name: profile.global_name,
    discriminator: profile.discriminator,
    banner: profile.banner,
    avatar: profile.avatars?.current || null,
    servers: Object.keys(profile.servers || {}),
    serversCount: Object.keys(profile.servers || {}).length,
    historyCount: (profile.history?.usernames || []).length,
    avatarHistoryCount: (profile.avatars?.history || []).length,
    last_updated: profile.last_updated
  };
  index.totalUsers = Object.keys(index.users).length;
  index.updatedAt = new Date().toISOString();

  const indexFile = path.join(baseDir, 'index.json');
  try {
    fs.writeFileSync(indexFile, JSON.stringify(index, null, 2), 'utf8');
  } catch (err) {
    logger.error(`[UserArchiver] Erreur mise à jour index.json : ${err.message}`);
  }
}

/**
 * Synchronise et miroite le profil dans SITE/USER/users/<USER_ID>/ si ce répertoire legacy existe
 * @param {Object} profile
 * @param {string} [baseDir=DEFAULT_DATA_USERS_DIR]
 */
function syncLegacyUserDirectory(profile, baseDir = resolveBaseDir()) {
  try {
    if (!profile || !profile.user_id) return;
    const userId = profile.user_id;

    // Détecter si un dossier USER existe au niveau parent du dossier de données
    const parentDir = path.resolve(baseDir, '..', '..');
    const userBaseDir = path.join(parentDir, 'USER');
    if (!fs.existsSync(userBaseDir)) return;

    const usersDir = path.join(userBaseDir, 'users');
    const userDir = path.join(usersDir, userId);
    const ppDir = path.join(userDir, 'pp');
    const bannerDir = path.join(userDir, 'banner');
    const globalIndexFile = path.join(userBaseDir, 'user.json');

    if (!fs.existsSync(ppDir)) fs.mkdirSync(ppDir, { recursive: true });
    if (!fs.existsSync(bannerDir)) fs.mkdirSync(bannerDir, { recursive: true });

    let localAvatar = null;
    const srcUserDir = path.join(baseDir, userId);
    const srcPng = path.join(srcUserDir, 'avatars', 'current.png');
    const srcGif = path.join(srcUserDir, 'avatars', 'current.gif');
    if (fs.existsSync(srcPng)) {
      const destAvatar = path.join(ppDir, 'avatar.png');
      fs.copyFileSync(srcPng, destAvatar);
      localAvatar = `USER/users/${userId}/pp/avatar.png`;
    } else if (fs.existsSync(srcGif)) {
      const destAvatar = path.join(ppDir, 'avatar.gif');
      fs.copyFileSync(srcGif, destAvatar);
      localAvatar = `USER/users/${userId}/pp/avatar.gif`;
    }

    let localBanner = null;
    const srcBannerPng = path.join(srcUserDir, 'banner.png');
    const srcBannerGif = path.join(srcUserDir, 'banner.gif');
    if (fs.existsSync(srcBannerPng)) {
      const destBanner = path.join(bannerDir, 'banner.png');
      fs.copyFileSync(srcBannerPng, destBanner);
      localBanner = `USER/users/${userId}/banner/banner.png`;
    } else if (fs.existsSync(srcBannerGif)) {
      const destBanner = path.join(bannerDir, 'banner.gif');
      fs.copyFileSync(srcBannerGif, destBanner);
      localBanner = `USER/users/${userId}/banner/banner.gif`;
    }

    const firstServer = Object.values(profile.servers || {})[0] || {};
    const legacyData = {
      id: userId,
      username: profile.username || '',
      globalName: profile.global_name || profile.username || '',
      currentNickname: firstServer.nickname || null,
      displayName: firstServer.nickname || profile.global_name || profile.username || '',
      discriminator: profile.discriminator || '0',
      firstSeen: profile.last_updated,
      lastUpdated: profile.last_updated,
      avatarUrl: profile.avatars?.history?.[profile.avatars.history.length - 1]?.url || null,
      bannerUrl: null,
      localAvatar,
      localBanner,
      nameHistory: (profile.history?.usernames || []).map(u => ({
        username: u.username,
        globalName: u.global_name,
        nickname: null,
        displayName: u.global_name || u.username,
        changedAt: u.changed_at,
        reason: 'Historique'
      })),
      avatarHistory: (profile.avatars?.history || []).map(a => ({
        url: a.url,
        localFile: localAvatar,
        savedAt: a.saved_at
      })),
      bannerHistory: []
    };

    fs.writeFileSync(path.join(userDir, 'data.json'), JSON.stringify(legacyData, null, 2), 'utf8');

    let globalIndex = { updatedAt: new Date().toISOString(), totalUsers: 0, users: {} };
    if (fs.existsSync(globalIndexFile)) {
      try { globalIndex = JSON.parse(fs.readFileSync(globalIndexFile, 'utf8')); } catch {}
    }
    if (!globalIndex.users) globalIndex.users = {};

    globalIndex.users[userId] = {
      id: userId,
      username: legacyData.username,
      globalName: legacyData.globalName,
      currentNickname: legacyData.currentNickname,
      discriminator: legacyData.discriminator,
      lastUpdated: legacyData.lastUpdated,
      hasLocalAvatar: !!localAvatar,
      hasLocalBanner: !!localBanner,
      localAvatar,
      localBanner,
      nameHistoryCount: legacyData.nameHistory.length
    };
    globalIndex.totalUsers = Object.keys(globalIndex.users).length;
    globalIndex.updatedAt = new Date().toISOString();

    fs.writeFileSync(globalIndexFile, JSON.stringify(globalIndex, null, 2), 'utf8');
  } catch (_) {}
}

/**
 * Lit le fichier profile.json d'un utilisateur
 * @param {string} userId - ID Discord de l'utilisateur
 * @param {string} [baseDir=DEFAULT_DATA_USERS_DIR]
 * @returns {Object|null}
 */
function getUserProfile(userId, baseDir = resolveBaseDir()) {
  if (!userId) return null;
  const profilePath = path.join(baseDir, String(userId), 'profile.json');
  if (!fs.existsSync(profilePath)) return null;
  try {
    const raw = fs.readFileSync(profilePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/**
 * Système complet d'archivage local des profils utilisateurs Discord.
 * Gère la création des dossiers, le téléchargement des avatars/bannières via streams,
 * et la mise à jour de profile.json avec l'historique complet.
 *
 * @param {Object} userOrMember - Instance discord.js User, GuildMember ou objet utilisateur
 * @param {Object} [options={}] - Options additionnelles
 * @param {Object} [options.oldUser] - Ancien état de l'utilisateur (cas de userUpdate)
 * @param {string} [options.baseDir] - Répertoire de stockage personnalisé (par défaut: détecté automatiquement)
 * @returns {Promise<Object>} - Contenu du profile.json sauvegardé
 */
async function archiveDiscordUser(userOrMember, options = {}) {
  const baseDir = options.baseDir || resolveBaseDir();

  // Récupération de l'objet utilisateur Discord
  let user = userOrMember.user || userOrMember;
  const userId = String(user.id || userOrMember.id);
  if (!userId || userId === 'undefined') {
    throw new Error('ID utilisateur Discord invalide ou manquant.');
  }

  // Si banner est undefined et qu'on a la méthode fetch() de discord.js, on fetch le profil complet
  if (user.banner === undefined && typeof user.fetch === 'function') {
    try {
      user = await user.fetch();
    } catch {
      // Ignoré en cas d'erreur réseau / rate-limit
    }
  }

  // 1. Architecture des dossiers
  // data/users/<USER_ID>/
  //   ├── profile.json
  //   ├── banner.png (ou .gif)
  //   └── avatars/
  //       ├── current.png (ou .gif)
  //       └── history/
  //           └── YYYY-MM-DD_HH-mm-ss.ext
  const userDir = path.join(baseDir, userId);
  const avatarsDir = path.join(userDir, 'avatars');
  const historyDir = path.join(avatarsDir, 'history');
  const profilePath = path.join(userDir, 'profile.json');

  // Création automatique et récursive des dossiers si inexistants
  if (!fs.existsSync(historyDir)) {
    fs.mkdirSync(historyDir, { recursive: true });
  }

  const nowDate = new Date();
  const nowIso = formatIsoTimestamp(nowDate);

  // 2. Chargement du profil existant ou création du profil initial
  let profile = getUserProfile(userId, baseDir);
  const isFirstDetection = !profile;
  let hasChanged = Boolean(isFirstDetection || options.forceSave);

  const currentUsername = user.username || '';
  const currentGlobalName = user.globalName !== undefined ? user.globalName : (user.global_name || null);
  const currentDiscriminator = user.discriminator || '0';

  if (!profile) {
    profile = {
      user_id: userId,
      username: currentUsername,
      global_name: currentGlobalName,
      discriminator: currentDiscriminator,
      banner: null,
      avatars: {
        current: null,
        history: []
      },
      history: {
        usernames: []
      },
      last_updated: nowIso
    };

    // Si on a un oldUser lors de la première détection ayant un nom différent, l'archiver
    if (options.oldUser) {
      const oldName = options.oldUser.username;
      const oldGlobal = options.oldUser.globalName !== undefined ? options.oldUser.globalName : options.oldUser.global_name;
      if ((oldName && oldName !== currentUsername) || (oldGlobal !== undefined && oldGlobal !== currentGlobalName)) {
        profile.history.usernames.push({
          username: oldName || currentUsername,
          global_name: oldGlobal || null,
          changed_at: nowIso
        });
      }
    }
  } else {
    // Profil existant : détection de changement de pseudo ou de global_name
    if (!profile.history) profile.history = { usernames: [] };
    if (!Array.isArray(profile.history.usernames)) profile.history.usernames = [];

    const prevUsername = profile.username;
    const prevGlobalName = profile.global_name;

    const usernameChanged = prevUsername && prevUsername !== currentUsername;
    const globalNameChanged = prevGlobalName !== undefined && prevGlobalName !== currentGlobalName;

    if (usernameChanged || globalNameChanged) {
      hasChanged = true;
      profile.history.usernames.push({
        username: prevUsername,
        global_name: prevGlobalName || null,
        changed_at: nowIso
      });
    }

    profile.username = currentUsername;
    profile.global_name = currentGlobalName;
    profile.discriminator = currentDiscriminator;
  }

  if (user.bot !== undefined) profile.bot = !!user.bot;

  // 3. Suivi des serveurs sur lesquels l'utilisateur a été scanné
  if (!profile.servers) profile.servers = {};
  const guildId = options.guildId || userOrMember.guildId || (userOrMember.guild ? userOrMember.guild.id : null);
  if (guildId) {
    const prevServer = profile.servers[guildId];
    const newNick = userOrMember.nickname || userOrMember.nick || null;
    const newRoles = userOrMember.roles || [];
    if (!prevServer) {
      hasChanged = true;
    } else {
      if (newNick && prevServer.nickname !== newNick) hasChanged = true;
      if (Array.isArray(newRoles) && newRoles.length > 0 && JSON.stringify(prevServer.roles) !== JSON.stringify(newRoles)) {
        hasChanged = true;
      }
    }
    const prevServerObj = prevServer || {};
    profile.servers[guildId] = {
      guild_id: String(guildId),
      guild_name: options.guildName || (userOrMember.guild ? userOrMember.guild.name : prevServerObj.guild_name) || null,
      nickname: newNick || prevServerObj.nickname || null,
      roles: newRoles.length > 0 ? newRoles : (prevServerObj.roles || []),
      joined_at: userOrMember.joinedAt || userOrMember.joined_at || prevServerObj.joined_at || null,
      last_scanned: nowIso
    };
  }

  // 4. Gestion des Avatars (Actuels + Historique)
  const isAvatarAnimated = Boolean(user.avatar && typeof user.avatar === 'string' && user.avatar.startsWith('a_'));
  const avatarExt = isAvatarAnimated ? 'gif' : 'png';

  let avatarUrl = null;
  if (typeof user.displayAvatarURL === 'function') {
    avatarUrl = user.displayAvatarURL({ extension: avatarExt, size: 1024, forceStatic: !isAvatarAnimated });
  } else if (user.avatarUrl) {
    avatarUrl = user.avatarUrl;
  } else if (user.avatar) {
    avatarUrl = `https://cdn.discordapp.com/avatars/${userId}/${user.avatar}.${avatarExt}?size=1024`;
  } else {
    const defaultIndex = (currentDiscriminator === '0' || !currentDiscriminator)
      ? Number((BigInt(userId || '0') >> 22n) % 6n)
      : Number(currentDiscriminator) % 5;
    avatarUrl = `https://cdn.discordapp.com/embed/avatars/${defaultIndex}.png`;
  }

  if (avatarUrl) {
    if (!profile.avatars) profile.avatars = { current: null, history: [] };
    if (!Array.isArray(profile.avatars.history)) profile.avatars.history = [];

    const lastAvatarEntry = profile.avatars.history.length > 0
      ? profile.avatars.history[profile.avatars.history.length - 1]
      : null;

    const currentAvatarFile = `current.${avatarExt}`;
    const currentAvatarPath = path.join(avatarsDir, currentAvatarFile);
    const relCurrentAvatar = toPosixPath(path.join('data', 'users', userId, 'avatars', currentAvatarFile));

    // Détermine si c'est la première détection de l'avatar ou s'il a changé
    const isNewAvatar = !lastAvatarEntry || (lastAvatarEntry.url !== avatarUrl);
    const currentFileMissing = !fs.existsSync(currentAvatarPath);

    if (isNewAvatar || currentFileMissing) {
      const downloaded = await downloadFileStream(avatarUrl, currentAvatarPath);
      if (downloaded) {
        hasChanged = true;
        // Nettoyage de l'ancienne extension (ex: si on passe de gif à png ou vice-versa)
        const otherExt = avatarExt === 'gif' ? 'png' : 'gif';
        const oldCurrentPath = path.join(avatarsDir, `current.${otherExt}`);
        if (fs.existsSync(oldCurrentPath)) {
          try { fs.unlinkSync(oldCurrentPath); } catch {}
        }

        profile.avatars.current = relCurrentAvatar;

        // Si l'avatar est nouveau, on en garde une copie horodatée dans avatars/history/
        if (isNewAvatar) {
          const timestamp = formatFileTimestamp(nowDate);
          let historyFileName = `${timestamp}.${avatarExt}`;
          let historyFilePath = path.join(historyDir, historyFileName);

          let counter = 1;
          while (fs.existsSync(historyFilePath)) {
            historyFileName = `${timestamp}_${counter}.${avatarExt}`;
            historyFilePath = path.join(historyDir, historyFileName);
            counter++;
          }

          fs.copyFileSync(currentAvatarPath, historyFilePath);

          const relHistoryFile = toPosixPath(path.join('data', 'users', userId, 'avatars', 'history', historyFileName));

          profile.avatars.history.push({
            file: relHistoryFile,
            url: avatarUrl,
            saved_at: nowIso
          });
        }
      }
    } else {
      profile.avatars.current = relCurrentAvatar;
    }
  }

  // 5. Gestion de la Bannière (banner.png ou banner.gif)
  let bannerUrl = null;
  let bannerExt = 'png';

  if (user.banner) {
    const isBannerAnimated = typeof user.banner === 'string' && user.banner.startsWith('a_');
    bannerExt = isBannerAnimated ? 'gif' : 'png';
    if (typeof user.bannerURL === 'function') {
      bannerUrl = user.bannerURL({ extension: bannerExt, size: 1024, forceStatic: !isBannerAnimated });
    } else if (user.bannerUrl) {
      bannerUrl = user.bannerUrl;
    } else {
      bannerUrl = `https://cdn.discordapp.com/banners/${userId}/${user.banner}.${bannerExt}?size=1024`;
    }
  } else if (user.bannerUrl) {
    bannerUrl = user.bannerUrl;
    bannerExt = bannerUrl.includes('.gif') ? 'gif' : 'png';
  }

  if (bannerUrl) {
    const bannerFileName = `banner.${bannerExt}`;
    const bannerFilePath = path.join(userDir, bannerFileName);
    const relBannerPath = toPosixPath(path.join('data', 'users', userId, bannerFileName));

    const bannerFileMissing = !fs.existsSync(bannerFilePath);
    const bannerNeedsUpdate = profile.banner !== relBannerPath || bannerFileMissing;

    if (bannerNeedsUpdate) {
      const downloaded = await downloadFileStream(bannerUrl, bannerFilePath);
      if (downloaded) {
        hasChanged = true;
        // Supprime l'ancienne bannière si l'extension a changé
        const otherBannerExt = bannerExt === 'gif' ? 'png' : 'gif';
        const oldBannerPath = path.join(userDir, `banner.${otherBannerExt}`);
        if (fs.existsSync(oldBannerPath)) {
          try { fs.unlinkSync(oldBannerPath); } catch {}
        }
        profile.banner = relBannerPath;
      }
    }
  } else {
    // Si l'utilisateur n'a plus de bannière
    if (profile.banner !== null) {
      hasChanged = true;
    }
    profile.banner = null;
  }

  profile._modified = hasChanged;

  if (hasChanged) {
    // Horodatage de dernière mise à jour
    profile.last_updated = nowIso;

    // Écriture atomique du fichier profile.json
    const tempProfilePath = `${profilePath}.tmp.${Date.now()}`;
    fs.writeFileSync(tempProfilePath, JSON.stringify(profile, null, 2), 'utf8');
    if (fs.existsSync(profilePath)) {
      try { fs.unlinkSync(profilePath); } catch {}
    }
    fs.renameSync(tempProfilePath, profilePath);

    // Mise à jour de l'index global data/users/index.json
    try {
      updateGlobalIndex(profile, baseDir);
    } catch (_) {}

    // Rétrocompatibilité et miroir automatique si USER/users/<id>/ existe
    try {
      syncLegacyUserDirectory(profile, baseDir);
    } catch (_) {}
  }

  try {
    logger.debug(`[UserArchiver] Profil synchronisé avec succès pour ${user.tag || user.username || userId} (${userId})`);
  } catch (_) {}

  return profile;
}

/**
 * Traite directement l'événement userUpdate de discord.js
 * @param {Object} oldUser - État précédent de l'utilisateur
 * @param {Object} newUser - Nouvel état de l'utilisateur
 * @param {Object} [options={}] - Options additionnelles
 */
async function handleUserUpdate(oldUser, newUser, options = {}) {
  if (!newUser || !newUser.id) return null;

  try {
    // Vérifier si un changement notable a eu lieu
    const usernameChanged = oldUser?.username !== newUser.username;
    const globalNameChanged = (oldUser?.globalName || oldUser?.global_name) !== (newUser.globalName || newUser.global_name);
    const avatarChanged = oldUser?.avatar !== newUser.avatar;
    const bannerChanged = oldUser?.banner !== newUser.banner;

    // Si rien n'a changé et que le profil existe déjà, on évite les I/O inutiles
    const baseDir = options.baseDir || resolveBaseDir();
    const existingProfile = getUserProfile(newUser.id, baseDir);
    if (existingProfile && !usernameChanged && !globalNameChanged && !avatarChanged && !bannerChanged) {
      return existingProfile;
    }

    return await archiveDiscordUser(newUser, {
      ...options,
      baseDir,
      oldUser
    });
  } catch (err) {
    logger.error(`[UserArchiver] Erreur lors du handleUserUpdate pour ${newUser?.id} : ${err.message}`);
    throw err;
  }
}

/**
 * Archive en lot une liste de membres Discord de manière asynchrone et concurrente
 * @param {Array<Object>|Iterable<Object>} membersArray
 * @param {Object} [options={}]
 * @param {number} [options.concurrency=5]
 * @param {string} [options.baseDir]
 * @returns {Promise<Array<Object>>}
 */
async function batchArchiveUsers(membersArray, options = {}) {
  const baseDir = options.baseDir || resolveBaseDir();
  ensureBaseDirs(baseDir);
  const concurrency = options.concurrency || 5;
  const list = Array.isArray(membersArray) ? [...membersArray] : Array.from(membersArray?.values ? membersArray.values() : (membersArray || []));
  const results = [];

  logger.info(`[UserArchiver] Démarrage de l'archivage en lot de ${list.length} membres...`);

  async function worker() {
    while (list.length > 0) {
      const item = list.shift();
      if (!item) continue;
      try {
        const u = item.user
          ? {
              ...item.user,
              nickname: item.nick || item.nickname,
              roles: item.roles,
              joinedAt: item.joined_at || item.joinedAt
            }
          : item;
        const res = await archiveDiscordUser(u, {
          ...options,
          baseDir,
          guildId: options.guildId || item.guildId || item.guild?.id,
          guildName: options.guildName || item.guildName || item.guild?.name
        });
        if (res) results.push(res);
      } catch (_) {}
    }
  }

  const workers = [];
  for (let i = 0; i < concurrency; i++) {
    workers.push(worker());
  }
  await Promise.all(workers);

  logger.info(`[UserArchiver] Archivage en lot terminé : ${results.length} profils sauvegardés.`);
  return results;
}

module.exports = {
  resolveBaseDir,
  DEFAULT_DATA_USERS_DIR,
  formatIsoTimestamp,
  formatFileTimestamp,
  downloadFileStream,
  getUserProfile,
  archiveDiscordUser,
  handleUserUpdate,
  ensureBaseDirs,
  readGlobalIndex,
  updateGlobalIndex,
  batchArchiveUsers
};
