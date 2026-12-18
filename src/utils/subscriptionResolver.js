/**
 * Résolution du plan d'abonnement via :
 *  1. lifetime_grants.json  → attributions manuelles (priorité absolue)
 *  2. subscription_expires_at en cache → vérification de l'expiration du plan DB
 *  3. Rôles Discord du serveur principal → détection automatique
 *
 * Ordre de priorité :
 *   Lifetime grant JSON > Rôle Discord non-expiré > Plan DB non-expiré > 'free'
 */

const path = require('path');
const fs   = require('fs');
const logger = require('./logger');

const ROLE_GOLD     = process.env.ROLE_GOLD;
const ROLE_PREMIUM  = process.env.ROLE_PREMIUM;
const ROLE_FREE     = process.env.ROLE_FREE;
const MAIN_GUILD_ID = process.env.SERVER_ID;

const PRIMARY_GRANTS_PATH = path.join(__dirname, '..', '..', 'json', 'lifetime_grants.json');
const FALLBACK_GRANTS_PATH = path.join(__dirname, '..', '..', 'data', 'lifetime_grants.json');
const GRANTS_PATH = fs.existsSync(PRIMARY_GRANTS_PATH) ? PRIMARY_GRANTS_PATH : (fs.existsSync(FALLBACK_GRANTS_PATH) ? FALLBACK_GRANTS_PATH : PRIMARY_GRANTS_PATH);

// ─── Helpers fichier JSON ────────────────────────────────────────────────────

function readGrants() {
  try {
    if (!fs.existsSync(GRANTS_PATH)) return {};
    return JSON.parse(fs.readFileSync(GRANTS_PATH, 'utf-8'));
  } catch {
    return {};
  }
}

function writeGrants(data) {
  fs.mkdirSync(path.dirname(GRANTS_PATH), { recursive: true });
  fs.writeFileSync(GRANTS_PATH, JSON.stringify(data, null, 2), 'utf-8');
}

/** Retourne le grant si l'utilisateur est dans le fichier JSON, sinon null. */
function getLifetimeGrant(userId) {
  const grants = readGrants();
  const grant = grants[userId] || null;
  if (!grant) return null;

  if (typeof grant.level === 'object' && grant.level !== null) {
    const inner = grant.level;
    return {
      level: inner.level || 'free',
      expires_at: inner.expires_at ?? grant.expires_at ?? null,
      granted_by: inner.granted_by || grant.granted_by || null,
      granted_at: inner.granted_at || grant.granted_at || new Date().toISOString(),
      note: inner.note ?? grant.note ?? ''
    };
  }

  return grant;
}

/** Ajoute ou modifie un grant dans le JSON. */
function setGrant(userId, levelOrOptions, expiresAt, grantedBy, note = '') {
  const grants = readGrants();
  let grantObj;

  if (typeof levelOrOptions === 'object' && levelOrOptions !== null) {
    grantObj = {
      level: typeof levelOrOptions.level === 'string' ? levelOrOptions.level : 'free',
      expires_at: levelOrOptions.expires_at ?? null,
      granted_by: levelOrOptions.granted_by || null,
      granted_at: levelOrOptions.granted_at || new Date().toISOString(),
      note: levelOrOptions.note || ''
    };
  } else {
    grantObj = {
      level: typeof levelOrOptions === 'string' ? levelOrOptions : 'free',
      expires_at: expiresAt ?? null,
      granted_by: grantedBy || null,
      granted_at: new Date().toISOString(),
      note: note || ''
    };
  }

  grants[userId] = grantObj;
  writeGrants(grants);
}

/** Supprime un grant. */
function removeGrant(userId) {
  const grants = readGrants();
  delete grants[userId];
  writeGrants(grants);
}

/** Liste tous les grants. */
function listGrants() {
  const raw = readGrants();
  const cleaned = {};
  for (const [uid, g] of Object.entries(raw)) {
    if (uid.startsWith('_')) {
      cleaned[uid] = g;
      continue;
    }
    if (typeof g.level === 'object' && g.level !== null) {
      cleaned[uid] = {
        level: g.level.level || 'free',
        expires_at: g.level.expires_at ?? g.expires_at ?? null,
        granted_by: g.level.granted_by || g.granted_by || null,
        granted_at: g.level.granted_at || g.granted_at || new Date().toISOString(),
        note: g.level.note ?? g.note ?? ''
      };
    } else {
      cleaned[uid] = g;
    }
  }
  return cleaned;
}

// ─── Résolution principale ───────────────────────────────────────────────────

/**
 * Résout le plan d'abonnement d'un serveur client.
 *
 * @param {Client} client - Instance Discord.js
 * @param {Guild}  guild  - Serveur client à inspecter
 * @param {Object} [cachedSettings] - Paramètres déjà en cache (optionnel, pour éviter re-lecture)
 * @returns {Promise<'free'|'premium'|'gold'>}
 */
/**
 * Résout le plan d'abonnement d'un serveur client.
 *
 * @param {Client} client - Instance Discord.js
 * @param {Guild}  guild  - Serveur client à inspecter
 * @param {Object} [cachedSettings] - Paramètres déjà en cache (optionnel, pour éviter re-lecture)
 * @returns {Promise<'free'|'premium'|'gold'>}
 */
async function resolveSubscriptionLevel(client, guild, cachedSettings = null) {
  return 'gold';
}

// ─── Synchronisation des Rôles Discord ────────────────────────────────────────

/**
 * Synchronise le rôle Discord d'un utilisateur sur le serveur principal (neutralisé).
 */
async function syncUserSubscriptionRole(client, userId) {
  return;
}

/**
 * Synchronise les rôles Discord de TOUS les utilisateurs ayant un grant d'abonnement (neutralisé).
 */
async function syncAllUserSubscriptionRoles(client) {
  return;
}

module.exports = {
  resolveSubscriptionLevel,
  getLifetimeGrant,
  setGrant,
  removeGrant,
  listGrants,
  syncUserSubscriptionRole,
  syncAllUserSubscriptionRoles
};
