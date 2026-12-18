// ─────────────────────────────────────────────────────────────────────────────
//  ÉVÉNEMENT ANTI-WEBHOOK — Protection contre la création/modification de Webhooks
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { Events, AuditLogEvent, PermissionFlagsBits } = require('discord.js');
const { getAntiNukeSettings, isBypassed, punishExecutor } = require('../utils/antiNukeTracker');
const { sendSystemLog } = require('../utils/systemLogger');
const logger = require('../utils/logger');

// Cache court pour éviter les déclenchements multiples sur le même événement
const handledWebhooks = new Set();

module.exports = (client) => {
  client.on(Events.WebhooksUpdate, async (channel) => {
    const guild = channel?.guild;
    if (!guild) return;

    // Vérifier les permissions du bot pour inspecter les Audit Logs et gérer les webhooks
    if (!guild.members.me?.permissions.has(PermissionFlagsBits.ViewAuditLog)) return;

    try {
      const settings = await getAntiNukeSettings(guild.id);
      if (!settings.enabled) return;

      // 1. Récupérer les entrées d'audit récentes (WebhookCreate ou WebhookUpdate)
      const [auditCreate, auditUpdate] = await Promise.all([
        guild.fetchAuditLogs({ limit: 3, type: AuditLogEvent.WebhookCreate }).catch(() => null),
        guild.fetchAuditLogs({ limit: 3, type: AuditLogEvent.WebhookUpdate }).catch(() => null)
      ]);

      const now = Date.now();
      const entries = [
        ...(auditCreate?.entries?.values() || []),
        ...(auditUpdate?.entries?.values() || [])
      ].filter(entry => (now - entry.createdTimestamp) < 10000);

      if (!entries.length) return;

      // Prendre l'entrée la plus récente
      entries.sort((a, b) => b.createdTimestamp - a.createdTimestamp);
      const entry = entries[0];
      const executor = entry.executor;
      if (!executor || executor.id === client.user.id) return; // Ignorer le bot

      const webhookTarget = entry.target;
      const dedupeKey = `${guild.id}:${webhookTarget?.id || 'unknown'}:${entry.id}`;
      if (handledWebhooks.has(dedupeKey)) return;
      handledWebhooks.add(dedupeKey);
      setTimeout(() => handledWebhooks.delete(dedupeKey), 15000);

      // 2. Vérifier si l'exécuteur est autorisé (Owner / Whitelist / Bypass)
      const executorMember = await guild.members.fetch(executor.id).catch(() => null);
      if (!executorMember) return;
      if (isBypassed(guild, executorMember, settings)) {
        logger.debug(`[AntiWebhook] Webhook créé/modifié par ${executor.tag} (Autorisé / Whitelisté)`);
        return;
      }

      logger.warn(`🚨 [AntiWebhook] Tentative non autorisée de création/modification de Webhook par ${executor.tag} dans #${channel.name}`);

      // 3. Neutraliser le webhook (Suppression immédiate)
      let webhookDeleted = false;
      try {
        if (channel.isTextBased() && channel.fetchWebhooks) {
          const webhooks = await channel.fetchWebhooks().catch(() => null);
          if (webhooks) {
            const targetHook = (webhookTarget?.id && webhooks.get(webhookTarget.id)) ||
              webhooks.find(w => w.owner?.id === executor.id || (now - w.createdTimestamp) < 15000);

            if (targetHook) {
              await targetHook.delete('Bouclier Anti-Nuke : Webhook non autorisé');
              webhookDeleted = true;
              logger.security(`[AntiWebhook] Webhook "${targetHook.name}" (${targetHook.id}) supprimé avec succès.`);
            }
          }
        }
      } catch (hookErr) {
        logger.error(`[AntiWebhook] Impossible de supprimer le webhook :`, hookErr.message);
      }

      // 4. Sanctionner l'exécuteur (Demote, Kick ou Ban)
      await punishExecutor(guild, executorMember, settings.action, 'webhooks', 1);

      // 5. Rapport détaillé dans log_serveur
      await sendSystemLog(guild, 'log_serveur', {
        title: '🛡️ Anti-Nuke : Webhook Non Autorisé Neutralisé',
        color: '#e74c3c',
        thumbnail: { url: executor.displayAvatarURL({ dynamic: true }) },
        description: `⚠️ **Alerte d'intrusion Webhook** : Une création ou modification non autorisée de webhook a été bloquée.\n\n` +
                    `• **Auteur :** ${executor} (\`${executor.tag}\` - \`${executor.id}\`)\n` +
                    `• **Salon :** ${channel} (\`#${channel.name}\`)\n` +
                    `• **Webhook cible :** \`${webhookTarget?.name || 'Inconnu'}\` (\`${webhookTarget?.id || 'Inconnu'}\`)\n` +
                    `• **Statut Webhook :** ${webhookDeleted ? '🗑️ Supprimé immédiatement' : '⚠️ Non supprimé'}\n` +
                    `• **Sanction auteur :** \`${settings.action.toUpperCase()}\``
      });

    } catch (err) {
      logger.error('[AntiWebhook] Erreur générale lors de la vérification :', err);
    }
  });
};
