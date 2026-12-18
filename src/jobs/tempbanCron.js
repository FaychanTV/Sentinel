// ─────────────────────────────────────────────────────────────────────────────
//  TEMPBAN CRON — Débannissement automatique à expiration
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const db = require('../data/db');
const logger = require('../utils/logger');
const { sendSystemLog } = require('../utils/systemLogger');

const startedClients = new Set();

async function processExpiredTempbans(client) {
  if (!db || !client?.user?.id) return;

  try {
    const now = Date.now();
    const [rows] = await db.query(
      'SELECT * FROM guild_tempbans WHERE unbanned = 0 AND expires_at <= ? AND (bot_id = ? OR bot_id = "")',
      [now, client.user.id]
    );

    if (!rows || rows.length === 0) return;

    for (const row of rows) {
      const guild = client.guilds.cache.get(row.guild_id);
      if (!guild) continue;

      try {
        await guild.members.unban(row.target_id, 'Tempban expiré (Débannissement automatique)');
      } catch (err) {
        // 10026 = Unknown Ban (déjà débanni manuellement)
        if (err.code !== 10026) {
          logger.warn(`[TempbanCron] Impossible de débannir ${row.target_id} sur ${guild.name} : ${err.message}`);
          continue;
        }
      }

      await db.query('UPDATE guild_tempbans SET unbanned = 1 WHERE id = ?', [row.id]).catch(() => {});

      await db.query(
        'INSERT INTO guild_sanctions (bot_id, guild_id, target_id, target_tag, moderator_id, moderator_tag, type, reason, duration, proof) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL)',
        [client.user.id, guild.id, row.target_id, row.target_tag || row.target_id, client.user.id, client.user.tag, 'UNBAN', 'Expiration automatique du tempban']
      ).catch(() => {});

      await sendSystemLog(guild, 'log_moderation', {
        title: '🔓 Débannissement Automatique (Tempban expiré)',
        color: '#57F287',
        description:
          `👤 **Cible :** <@${row.target_id}> (\`${row.target_tag || row.target_id}\` - \`${row.target_id}\`)\n` +
          `📝 **Motif initial :** ${row.reason}\n` +
          `🛡️ **Modérateur initial :** <@${row.moderator_id}>`
      }).catch(() => {});
    }
  } catch (err) {
    logger.error('[TempbanCron] Erreur lors de la vérification des tempbans :', err.message);
  }
}

function startTempbanCron(client) {
  if (!client?.user?.id || startedClients.has(client.user.id)) return;
  startedClients.add(client.user.id);

  logger.jobs(`⏰ [TempbanCron] Démarrage du job de déban automatique pour ${client.user.tag} (60s).`);
  processExpiredTempbans(client).catch(() => {});
  setInterval(() => processExpiredTempbans(client), 60 * 1000);
}

module.exports = { startTempbanCron, processExpiredTempbans };
