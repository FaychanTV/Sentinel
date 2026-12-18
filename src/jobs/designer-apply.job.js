/**
 * Gayr's Umbra — src/jobs/designer-apply.job.js
 *
 * Job de surveillance BDD — Communication PHP ↔ Bot via MySQL
 *
 * Logique :
 *  1. Toutes les 30 secondes, interroge guild_settings
 *  2. Pour chaque ligne avec pending_apply = 1 dans template_content :
 *     a. Récupère le designer_template JSON
 *     b. Log l'événement (ou appelle une fonction d'application)
 *     c. Remet pending_apply à 0 pour éviter une boucle infinie
 *
 * Extension future : appeler une vraie fonction applyTemplate(guild, template)
 * pour recréer rôles et salons automatiquement sur Discord.
 */

'use strict';

const db = require('../data/db');
const logger = require('../utils/logger');

const POLL_INTERVAL_MS = 30_000; // 30 secondes

/**
 * Traite les guilds qui ont un pending_apply = 1 dans leur template_content.
 * @param {import('discord.js').Client} client
 */
async function processPendingApply(client) {
    if (!db) return;

    try {
        // Récupérer toutes les guilds avec un template_content non nul via le pool partagé
        const [rows] = await db.query(
            `SELECT guild_id, template_content FROM guild_settings WHERE template_content IS NOT NULL`
        );

        for (const row of rows) {
            let content;
            try {
                content = JSON.parse(row.template_content);
            } catch (_) {
                continue; // JSON invalide — ignorer
            }

            // Vérifier le flag pending_apply
            if (!content.pending_apply) continue;

            const guildId = row.guild_id;
            const template = content.designer_template;

            logger.info(`[Designer Job] 🎨 pending_apply détecté pour guild ${guildId}`);

            // ── Appliquer le template ────────────────────────────────
            if (template) {
                try {
                    await applyTemplate(client, guildId, template);
                } catch (applyErr) {
                    logger.error(`[Designer Job] ❌ Erreur lors de l'application du template pour ${guildId}: ${applyErr.message}`);
                }
            }

            // ── Remettre pending_apply à 0 ──────────────────────────
            content.pending_apply = 0;
            content.last_applied_at = new Date().toISOString();

            const newJson = JSON.stringify(content);
            await db.query(
                'UPDATE guild_settings SET template_content = ? WHERE guild_id = ?',
                [newJson, guildId]
            );

            logger.info(`[Designer Job] ✅ pending_apply traité et réinitialisé pour guild ${guildId}`);
        }

    } catch (err) {
        logger.error(`[Designer Job] Erreur de polling BDD: ${err.message}`);
    }
}

/**
 * Applique le template Discord pour une guild.
 * - Log les rôles et catégories/salons à créer
 * - Émet un événement custom sur le client Discord.js pour que
 *   d'autres handlers puissent réagir
 *
 * @param {import('discord.js').Client} client
 * @param {string} guildId
 * @param {object} template
 */
async function applyTemplate(client, guildId, template) {
    const guild = client.guilds.cache.get(guildId);

    if (!guild) {
        logger.warn(`[Designer Job] Guild ${guildId} introuvable dans le cache Discord (bot absent ?).`);
        return;
    }

    logger.info(`[Designer Job] Application du template sur "${guild.name}" (${guildId})`);
    logger.info(`  → Serveur     : ${template.serverName || '?'}`);
    logger.info(`  → Rôles       : ${(template.roles || []).length}`);
    logger.info(`  → Catégories  : ${(template.categories || []).length}`);

    // ── Émet un événement custom — tu peux l'écouter dans tes handlers ──
    // Ex: client.on('designerTemplateApply', (guild, template) => { ... })
    client.emit('designerTemplateApply', guild, template);

    // ── [OPTIONNEL] Application réelle des rôles ─────────────────────────
    // Décommente si tu veux que le bot crée/modifie les rôles automatiquement :
    //
    // for (const roleData of (template.roles || [])) {
    //     if (roleData.key === 'everyone') continue;
    //     const existing = guild.roles.cache.find(r => r.name === roleData.name);
    //     const perms = computePermissions(roleData.permissions || []);
    //     if (existing) {
    //         await existing.edit({ color: roleData.color, hoist: roleData.hoist, permissions: perms });
    //     } else {
    //         await guild.roles.create({ name: roleData.name, color: roleData.color, hoist: roleData.hoist, permissions: perms });
    //     }
    // }
}

let designerJobInterval = null;

/**
 * Démarre le job de polling.
 * @param {import('discord.js').Client} client
 */
function startDesignerJob(client) {
    if (designerJobInterval) {
        logger.warn('[Designer Job] Le job est déjà démarré, skip.');
        return;
    }

    logger.jobs(`🎨 [Designer Job] Démarrage — polling toutes les ${POLL_INTERVAL_MS / 1000}s`);

    // Première exécution immédiate
    processPendingApply(client);

    // Puis toutes les 30 secondes
    designerJobInterval = setInterval(() => processPendingApply(client), POLL_INTERVAL_MS);
}

module.exports = startDesignerJob;
