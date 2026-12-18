// ─────────────────────────────────────────────────────────────────────────────
//  GRADES DATABASE ACCESS — Gestion MariaDB/MySQL pour les Packages de Grades
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('./db');
const logger = require('../utils/logger');

/**
 * Récupère tous les grades configurés pour une guilde avec la liste de leurs rôles
 * @param {string} guildId 
 * @returns {Promise<Array<{id: number, grade_key: string, name: string, role_ids: string[]}>>}
 */
async function getGuildGrades(guildId) {
  if (!db) return [];
  try {
    const [rows] = await db.query(
      `SELECT g.id, g.grade_key, g.name, g.master_role_id, r.role_id 
       FROM guild_grades g
       LEFT JOIN guild_grade_roles r ON g.id = r.grade_id
       WHERE g.guild_id = ?
       ORDER BY g.name ASC`,
      [guildId]
    );

    const gradesMap = new Map();
    for (const row of rows) {
      if (!gradesMap.has(row.id)) {
        gradesMap.set(row.id, {
          id: row.id,
          grade_key: row.grade_key,
          name: row.name,
          master_role_id: row.master_role_id || null,
          role_ids: []
        });
      }
      if (row.role_id) {
        gradesMap.get(row.id).role_ids.push(row.role_id);
      }
    }

    return Array.from(gradesMap.values());
  } catch (error) {
    logger.error(`[GradesDB] Erreur lors de la récupération des grades pour ${guildId} :`, error.message);
    return [];
  }
}

/**
 * Récupère un grade spécifique par sa clé unique
 * @param {string} guildId 
 * @param {string} gradeKey 
 * @returns {Promise<{id: number, grade_key: string, name: string, master_role_id: string|null, role_ids: string[]}|null>}
 */
async function getGradeByKey(guildId, gradeKey) {
  if (!db || !gradeKey) return null;
  try {
    const normalizedKey = gradeKey.toLowerCase().trim();
    const [rows] = await db.query(
      `SELECT g.id, g.grade_key, g.name, g.master_role_id, r.role_id 
       FROM guild_grades g
       LEFT JOIN guild_grade_roles r ON g.id = r.grade_id
       WHERE g.guild_id = ? AND LOWER(g.grade_key) = ?`,
      [guildId, normalizedKey]
    );

    if (rows.length === 0) return null;

    return {
      id: rows[0].id,
      grade_key: rows[0].grade_key,
      name: rows[0].name,
      master_role_id: rows[0].master_role_id || null,
      role_ids: rows.filter(r => r.role_id).map(r => r.role_id)
    };
  } catch (error) {
    logger.error(`[GradesDB] Erreur lors de la récupération du grade "${gradeKey}" sur ${guildId} :`, error.message);
    return null;
  }
}

/**
 * Enregistre ou met à jour un grade et l'ensemble de ses rôles dans une transaction SQL
 * @param {string} guildId 
 * @param {string} gradeKey 
 * @param {string} name 
 * @param {string[]} roleIds 
 * @param {string|null} masterRoleId 
 * @returns {Promise<{id: number, grade_key: string, name: string, master_role_id: string|null, role_ids: string[]}>}
 */
async function saveGradeWithRoles(guildId, gradeKey, name, roleIds = [], masterRoleId = null) {
  if (!db) throw new Error("Base de données MariaDB non connectée.");
  
  const normalizedKey = gradeKey.toLowerCase().trim();
  const displayName = (name || gradeKey).trim();
  
  // Rôles uniques incluant le rôle maître s'il est spécifié
  const allRolesToLink = [...(roleIds || [])];
  if (masterRoleId && !allRolesToLink.includes(masterRoleId)) {
    allRolesToLink.unshift(masterRoleId);
  }
  const uniqueRoles = [...new Set(allRolesToLink.filter(Boolean))];

  const connection = await db.getConnection();
  try {
    await connection.beginTransaction();

    // 1. Insertion ou mise à jour du Grade (nom d'affichage et rôle maître mis à jour si la clé existe déjà)
    await connection.query(
      `INSERT INTO guild_grades (guild_id, grade_key, name, master_role_id)
       VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE name = VALUES(name), master_role_id = VALUES(master_role_id)`,
      [guildId, normalizedKey, displayName, masterRoleId || null]
    );

    // 2. Récupérer l'ID primaire généré
    const [gradeRows] = await connection.query(
      `SELECT id FROM guild_grades WHERE guild_id = ? AND grade_key = ?`,
      [guildId, normalizedKey]
    );
    const gradeId = gradeRows[0]?.id;
    if (!gradeId) throw new Error("Impossible d'obtenir l'identifiant ID du grade inséré.");

    // 3. Purge des rôles existants pour réassignation propre
    await connection.query(
      `DELETE FROM guild_grade_roles WHERE grade_id = ?`,
      [gradeId]
    );

    // 4. Insertion en lot des nouveaux rôles associés (Maître + Secondaires)
    if (uniqueRoles.length > 0) {
      const values = uniqueRoles.map(roleId => [gradeId, roleId]);
      await connection.query(
        `INSERT INTO guild_grade_roles (grade_id, role_id) VALUES ?`,
        [values]
      );
    }

    await connection.commit();
    return {
      id: gradeId,
      grade_key: normalizedKey,
      name: displayName,
      master_role_id: masterRoleId || null,
      role_ids: uniqueRoles
    };
  } catch (error) {
    await connection.rollback();
    logger.error(`[GradesDB] Erreur transactionnelle lors de la sauvegarde du grade "${gradeKey}" :`, error.message);
    throw error;
  } finally {
    connection.release();
  }
}

/**
 * Supprime un grade et ses associations (automatiquement cascaded par la FK)
 * @param {string} guildId 
 * @param {string} gradeKey 
 * @returns {Promise<boolean>}
 */
async function deleteGrade(guildId, gradeKey) {
  if (!db || !gradeKey) return false;
  try {
    const normalizedKey = gradeKey.toLowerCase().trim();
    const [result] = await db.query(
      `DELETE FROM guild_grades WHERE guild_id = ? AND LOWER(grade_key) = ?`,
      [guildId, normalizedKey]
    );
    return result.affectedRows > 0;
  } catch (error) {
    logger.error(`[GradesDB] Erreur lors de la suppression du grade "${gradeKey}" :`, error.message);
    throw error;
  }
}

/**
 * Récupère tous les role_ids appartenant à n'importe quel grade configuré sur la guilde
 * Utile pour l'option exclusive (retrait des rôles des anciens grades)
 * @param {string} guildId 
 * @returns {Promise<string[]>}
 */
async function getAllGradeRoleIds(guildId) {
  if (!db) return [];
  try {
    const [rows] = await db.query(
      `SELECT DISTINCT r.role_id
       FROM guild_grade_roles r
       INNER JOIN guild_grades g ON r.grade_id = g.id
       WHERE g.guild_id = ?`,
      [guildId]
    );
    return rows.map(r => r.role_id);
  } catch (error) {
    logger.error(`[GradesDB] Erreur récupération globale des rôles de grades pour ${guildId} :`, error.message);
    return [];
  }
}

module.exports = {
  getGuildGrades,
  getGradeByKey,
  saveGradeWithRoles,
  deleteGrade,
  getAllGradeRoleIds
};
