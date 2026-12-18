const Database = require('better-sqlite3');
const path = require('path');
const logger = require('../utils/logger');
const fs = require('fs');

const dataDir = path.join(__dirname, '..', '..', 'data');
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'subscriptions.db');
const db = new Database(dbPath, { verbose: null });

let isInit = false;

// Initialisation de la table
function initSubscriptionsDb() {
    if (isInit) return db;
    try {
        db.prepare(`
            CREATE TABLE IF NOT EXISTS subscriptions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                discord_id TEXT NOT NULL,
                role_id TEXT NOT NULL,
                start_date DATETIME NOT NULL,
                end_date DATETIME NOT NULL,
                active INTEGER DEFAULT 1
            )
        `).run();
        logger.database('[SubscriptionsDB] Table SQLite des abonnements prête.');
        isInit = true;
    } catch (error) {
        logger.error(`[SubscriptionsDB] Erreur lors de l'initialisation de la table : ${error.message}`);
    }
    return db;
}

// Ajouter un abonnement
function addSubscription(discordId, roleId, startDate, endDate) {
    try {
        const stmt = db.prepare(`
            INSERT INTO subscriptions (discord_id, role_id, start_date, end_date, active)
            VALUES (?, ?, ?, ?, 1)
        `);
        stmt.run(discordId, roleId, startDate.toISOString(), endDate.toISOString());
        logger.info(`[SubscriptionsDB] Abonnement ajouté pour l'utilisateur ${discordId} (rôle: ${roleId}). Fin: ${endDate.toISOString()}`);
    } catch (error) {
        logger.error(`[SubscriptionsDB] Erreur lors de l'ajout d'abonnement pour ${discordId} : ${error.message}`);
    }
}

// Récupérer les abonnements expirés (active = 1 et end_date <= maintenant)
function getExpiredSubscriptions() {
    try {
        const now = new Date().toISOString();
        const stmt = db.prepare(`
            SELECT * FROM subscriptions 
            WHERE active = 1 AND end_date <= ?
        `);
        return stmt.all(now);
    } catch (error) {
        logger.error(`[SubscriptionsDB] Erreur lors de la récupération des abonnements expirés : ${error.message}`);
        return [];
    }
}

// Vérifier s'il existe déjà un abonnement actif pour cet utilisateur et ce rôle
function getActiveSubscription(discordId, roleId) {
    try {
        const stmt = db.prepare(`
            SELECT * FROM subscriptions 
            WHERE discord_id = ? AND role_id = ? AND active = 1 AND end_date > ?
        `);
        return stmt.get(discordId, roleId, new Date().toISOString());
    } catch (error) {
        logger.error(`[SubscriptionsDB] Erreur lors de la vérification d'abonnement actif : ${error.message}`);
        return null;
    }
}

// Marquer un abonnement comme inactif
function markAsInactive(id) {
    try {
        const stmt = db.prepare(`
            UPDATE subscriptions SET active = 0 WHERE id = ?
        `);
        stmt.run(id);
        logger.info(`[SubscriptionsDB] Abonnement ID ${id} marqué comme inactif.`);
    } catch (error) {
        logger.error(`[SubscriptionsDB] Erreur lors de la mise à jour de l'abonnement ID ${id} : ${error.message}`);
    }
}

module.exports = {
    initSubscriptionsDb,
    addSubscription,
    getExpiredSubscriptions,
    getActiveSubscription,
    markAsInactive,
    db
};
