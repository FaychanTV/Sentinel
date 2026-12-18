// ─────────────────────────────────────────────────────────────────────────────
//  AUTOROLES DATABASE ACCESS — Gestion des Panneaux Interactifs & Règlements
//  Supporte SQLite (better-sqlite3) & MySQL (pool db.js)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');
const db = require('./db');
const logger = require('../utils/logger');

// Initialisation de la BDD SQLite locale
const dataDir = path.join(__dirname, '..', '..', 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const sqliteDbPath = path.join(dataDir, 'autoroles.db');
let sqliteDb = null;

try {
  sqliteDb = new Database(sqliteDbPath, { verbose: null });

  sqliteDb.prepare(`
    CREATE TABLE IF NOT EXISTS interactive_autoroles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      guild_id TEXT NOT NULL,
      channel_id TEXT NOT NULL,
      message_id TEXT DEFAULT NULL,
      title TEXT DEFAULT NULL,
      description TEXT DEFAULT NULL,
      color TEXT DEFAULT '#5865F2',
      is_plain_text INTEGER DEFAULT 0,
      interaction_type TEXT NOT NULL DEFAULT 'buttons',
      options_json TEXT NOT NULL,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
      updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `).run();

  logger.database('[AutoRolesDB] Base SQLite locale prête (interactive_autoroles).');
} catch (err) {
  logger.error('[AutoRolesDB] Erreur initialisation SQLite :', err.message);
}

// ─────────────────────────────────────────────────────────────────────────────
// GESTION DES PANNEAUX INTERACTIFS / RÈGLEMENTS
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Crée ou enregistre un nouveau panneau interactif
 * @param {Object} panelData 
 * @returns {Promise<number>} ID du panneau créé
 */
async function createInteractivePanel({ guild_id, channel_id, message_id = null, title = null, description = null, color = '#5865F2', is_plain_text = 0, interaction_type = 'buttons', options = [] }) {
  const optionsJson = typeof options === 'string' ? options : JSON.stringify(options);

  let insertedId = null;

  // 1. MySQL comme source de vérité principale
  if (db) {
    try {
      const [res] = await db.query(`
        INSERT INTO interactive_autoroles (guild_id, channel_id, message_id, title, description, color, is_plain_text, interaction_type, options_json)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [guild_id, channel_id, message_id, title, description, color, is_plain_text ? 1 : 0, interaction_type, optionsJson]);
      insertedId = res.insertId;
    } catch (err) {
      logger.error(`[Database MySQL] Erreur createInteractivePanel :`, err.message);
    }
  }

  // 2. Écriture dans le cache SQLite local en forçant l'ID exact de MySQL pour éviter toute désynchronisation
  if (sqliteDb) {
    try {
      if (insertedId) {
        sqliteDb.prepare(`
          INSERT OR REPLACE INTO interactive_autoroles (id, guild_id, channel_id, message_id, title, description, color, is_plain_text, interaction_type, options_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(insertedId, guild_id, channel_id, message_id, title, description, color, is_plain_text ? 1 : 0, interaction_type, optionsJson);
      } else {
        const res = sqliteDb.prepare(`
          INSERT INTO interactive_autoroles (guild_id, channel_id, message_id, title, description, color, is_plain_text, interaction_type, options_json)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(guild_id, channel_id, message_id, title, description, color, is_plain_text ? 1 : 0, interaction_type, optionsJson);
        insertedId = res.lastInsertRowid;
      }
    } catch (err) {
      logger.error(`[Database SQLite] Erreur createInteractivePanel :`, err.message);
    }
  }

  return insertedId;
}

/**
 * Récupère tous les panneaux interactifs d'une guilde
 * @param {string} guildId 
 * @returns {Promise<Array<Object>>}
 */
async function getInteractivePanels(guildId) {
  if (db) {
    try {
      const [rows] = await db.query('SELECT * FROM interactive_autoroles WHERE guild_id = ? ORDER BY id DESC', [guildId]);
      if (rows && rows.length > 0) {
        return rows.map(r => ({
          ...r,
          options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
        }));
      }
    } catch (err) {
      logger.error(`[Database MySQL] Erreur getInteractivePanels pour ${guildId} :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      const rows = sqliteDb.prepare('SELECT * FROM interactive_autoroles WHERE guild_id = ? ORDER BY id DESC').all(guildId);
      return (rows || []).map(r => ({
        ...r,
        options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
      }));
    } catch (err) {
      logger.error(`[Database SQLite] Erreur getInteractivePanels pour ${guildId} :`, err.message);
    }
  }

  return [];
}

/**
 * Récupère un panneau spécifique par son ID
 * @param {number|string} id 
 * @returns {Promise<Object|null>}
 */
async function getInteractivePanelById(id) {
  if (db) {
    try {
      const [rows] = await db.query('SELECT * FROM interactive_autoroles WHERE id = ?', [id]);
      if (rows && rows.length > 0) {
        const r = rows[0];
        return {
          ...r,
          options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
        };
      }
    } catch (err) {
      logger.error(`[Database MySQL] Erreur getInteractivePanelById (${id}) :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      const r = sqliteDb.prepare('SELECT * FROM interactive_autoroles WHERE id = ?').get(id);
      if (r) {
        return {
          ...r,
          options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
        };
      }
    } catch (err) {
      logger.error(`[Database SQLite] Erreur getInteractivePanelById (${id}) :`, err.message);
    }
  }

  return null;
}

/**
 * Récupère un panneau interactif par l'ID de son message Discord
 * @param {string} messageId 
 * @returns {Promise<Object|null>}
 */
async function getInteractivePanelByMessageId(messageId) {
  if (db) {
    try {
      const [rows] = await db.query('SELECT * FROM interactive_autoroles WHERE message_id = ?', [messageId]);
      if (rows && rows.length > 0) {
        const r = rows[0];
        return {
          ...r,
          options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
        };
      }
    } catch (err) {
      logger.error(`[Database MySQL] Erreur getInteractivePanelByMessageId (${messageId}) :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      const r = sqliteDb.prepare('SELECT * FROM interactive_autoroles WHERE message_id = ?').get(messageId);
      if (r) {
        return {
          ...r,
          options: typeof r.options_json === 'string' ? JSON.parse(r.options_json || '[]') : (r.options_json || [])
        };
      }
    } catch (err) {
      logger.error(`[Database SQLite] Erreur getInteractivePanelByMessageId (${messageId}) :`, err.message);
    }
  }

  return null;
}

/**
 * Met à jour l'ID du message Discord d'un panneau publié
 * @param {number|string} id 
 * @param {string} messageId 
 */
async function updateInteractivePanelMessage(id, messageId) {
  if (db) {
    try {
      await db.query('UPDATE interactive_autoroles SET message_id = ? WHERE id = ?', [messageId, id]);
    } catch (err) {
      logger.error(`[Database MySQL] Erreur updateInteractivePanelMessage :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      sqliteDb.prepare('UPDATE interactive_autoroles SET message_id = ? WHERE id = ?').run(messageId, id);
    } catch (err) {
      logger.error(`[Database SQLite] Erreur updateInteractivePanelMessage :`, err.message);
    }
  }
}

/**
 * Met à jour un panneau interactif existant
 * @param {Object} panelData 
 * @returns {Promise<boolean>}
 */
async function updateInteractivePanel({ id, guild_id, channel_id, message_id = null, title = null, description = null, color = '#5865F2', is_plain_text = 0, interaction_type = 'buttons', options = [] }) {
  const optionsJson = typeof options === 'string' ? options : JSON.stringify(options);
  let updated = false;

  if (db) {
    try {
      const [res] = await db.query(`
        UPDATE interactive_autoroles 
        SET channel_id = ?, message_id = ?, title = ?, description = ?, color = ?, is_plain_text = ?, interaction_type = ?, options_json = ?
        WHERE id = ? AND guild_id = ?
      `, [channel_id, message_id, title, description, color, is_plain_text ? 1 : 0, interaction_type, optionsJson, id, guild_id]);
      if (res.affectedRows > 0) updated = true;
    } catch (err) {
      logger.error(`[Database MySQL] Erreur updateInteractivePanel :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      const res = sqliteDb.prepare(`
        UPDATE interactive_autoroles 
        SET channel_id = ?, message_id = ?, title = ?, description = ?, color = ?, is_plain_text = ?, interaction_type = ?, options_json = ?
        WHERE id = ? AND guild_id = ?
      `).run(channel_id, message_id, title, description, color, is_plain_text ? 1 : 0, interaction_type, optionsJson, id, guild_id);
      if (res.changes > 0) updated = true;
    } catch (err) {
      logger.error(`[Database SQLite] Erreur updateInteractivePanel :`, err.message);
    }
  }

  return updated;
}

/**
 * Récupère les menus de rôles interactifs d'une guilde (exclut le règlement)
 * @param {string} guildId 
 * @returns {Promise<Array<Object>>}
 */
async function getRoleMenus(guildId) {
  const all = await getInteractivePanels(guildId);
  return all.filter(p => p.interaction_type !== 'rules');
}

/**
 * Récupère le panneau de règlement d'une guilde
 * @param {string} guildId 
 * @returns {Promise<Object|null>}
 */
async function getRulesPanel(guildId) {
  const all = await getInteractivePanels(guildId);
  return all.find(p => p.interaction_type === 'rules') || null;
}

/**
 * Supprime un panneau interactif
 * @param {string} guildId 
 * @param {number|string} id 
 * @returns {Promise<boolean>}
 */
async function deleteInteractivePanel(guildId, id) {
  let deleted = false;
  if (db) {
    try {
      const [res] = await db.query('DELETE FROM interactive_autoroles WHERE id = ? AND guild_id = ?', [id, guildId]);
      if (res.affectedRows > 0) deleted = true;
    } catch (err) {
      logger.error(`[Database MySQL] Erreur deleteInteractivePanel :`, err.message);
    }
  }

  if (sqliteDb) {
    try {
      const res = sqliteDb.prepare('DELETE FROM interactive_autoroles WHERE id = ? AND guild_id = ?').run(id, guildId);
      if (res.changes > 0) deleted = true;
    } catch (err) {
      logger.error(`[Database SQLite] Erreur deleteInteractivePanel :`, err.message);
    }
  }

  return deleted;
}

module.exports = {
  createInteractivePanel,
  updateInteractivePanel,
  getInteractivePanels,
  getRoleMenus,
  getRulesPanel,
  getInteractivePanelById,
  getInteractivePanelByMessageId,
  updateInteractivePanelMessage,
  deleteInteractivePanel
};
