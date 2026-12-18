// ─────────────────────────────────────────────────────────────────────────────
//  ROLE QUEUE — File d'attente centralisée avec protection anti-Rate Limit (HTTP 429)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const logger = require('./logger');

class RoleQueue {
  constructor(delayMs = 250) {
    this.delayMs = delayMs;
    this.queue = [];
    this.isProcessing = false;
  }

  /**
   * Ajoute une opération d'ajout de rôle dans la file d'attente
   * @param {import('discord.js').GuildMember} member 
   * @param {string|import('discord.js').Role} roleOrId 
   * @param {string} [reason='Auto-Role'] 
   * @returns {Promise<boolean>}
   */
  async addRole(member, roleOrId, reason = 'Auto-Role') {
    return new Promise((resolve, reject) => {
      this.queue.push({
        action: 'ADD',
        member,
        roleOrId,
        reason,
        resolve,
        reject
      });
      this.processQueue();
    });
  }

  /**
   * Ajoute une opération de retrait de rôle dans la file d'attente
   * @param {import('discord.js').GuildMember} member 
   * @param {string|import('discord.js').Role} roleOrId 
   * @param {string} [reason='Auto-Role'] 
   * @returns {Promise<boolean>}
   */
  async removeRole(member, roleOrId, reason = 'Auto-Role') {
    return new Promise((resolve, reject) => {
      this.queue.push({
        action: 'REMOVE',
        member,
        roleOrId,
        reason,
        resolve,
        reject
      });
      this.processQueue();
    });
  }

  /**
   * Ajoute plusieurs rôles dans la file d'attente
   * @param {import('discord.js').GuildMember} member 
   * @param {Array<string|import('discord.js').Role>} rolesOrIds 
   * @param {string} [reason='Auto-Role'] 
   * @returns {Promise<boolean[]>}
   */
  async addRoles(member, rolesOrIds, reason = 'Auto-Role') {
    const list = Array.isArray(rolesOrIds) ? rolesOrIds : (rolesOrIds?.values ? [...rolesOrIds.values()] : [rolesOrIds]);
    const results = [];
    for (const role of list) {
      results.push(await this.addRole(member, role, reason));
    }
    return results;
  }

  /**
   * Retire plusieurs rôles dans la file d'attente
   * @param {import('discord.js').GuildMember} member 
   * @param {Array<string|import('discord.js').Role>} rolesOrIds 
   * @param {string} [reason='Auto-Role'] 
   * @returns {Promise<boolean[]>}
   */
  async removeRoles(member, rolesOrIds, reason = 'Auto-Role') {
    const list = Array.isArray(rolesOrIds) ? rolesOrIds : (rolesOrIds?.values ? [...rolesOrIds.values()] : [rolesOrIds]);
    const results = [];
    for (const role of list) {
      results.push(await this.removeRole(member, role, reason));
    }
    return results;
  }

  /**
   * Traitement séquentiel de la file d'attente
   */
  async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0) {
      const task = this.queue.shift();
      if (!task) continue;

      const { action, member, roleOrId, reason, resolve, reject } = task;

      try {
        if (!member || !member.roles) {
          logger.warn('[RoleQueue] Membre invalide ou non présent dans le cache.');
          resolve(false);
          continue;
        }

        const roleId = typeof roleOrId === 'string' ? roleOrId : roleOrId?.id;
        const roleName = typeof roleOrId === 'object' ? roleOrId?.name : (member.guild.roles.cache.get(roleId)?.name || roleId);

        if (action === 'ADD') {
          // Vérifier si le membre possède déjà le rôle pour économiser une requête API
          if (member.roles.cache.has(roleId)) {
            logger.debug(`[RoleQueue] ${member.user?.tag || member.id} possède déjà le rôle "${roleName}". Ignoré.`);
            resolve(true);
            continue;
          }

          await member.roles.add(roleOrId, reason);
          logger.info(`[RoleQueue] ➕ Rôle "${roleName}" ajouté à ${member.user?.tag || member.id} (Raison: ${reason})`);
          resolve(true);
        } else if (action === 'REMOVE') {
          // Vérifier si le membre possède le rôle pour économiser une requête API
          if (!member.roles.cache.has(roleId)) {
            logger.debug(`[RoleQueue] ${member.user?.tag || member.id} ne possède pas le rôle "${roleName}". Ignoré.`);
            resolve(true);
            continue;
          }

          await member.roles.remove(roleOrId, reason);
          logger.info(`[RoleQueue] ➖ Rôle "${roleName}" retiré de ${member.user?.tag || member.id} (Raison: ${reason})`);
          resolve(true);
        }
      } catch (err) {
        // Gestion proactive du rate-limit Discord HTTP 429
        if (err.status === 429 || err.code === 429) {
          const retryAfter = (err.retry_after ? err.retry_after * 1000 : 1000) + 100;
          logger.warn(`[RoleQueue] ⚠️ Rate limit Discord (HTTP 429) détecté. Pause de ${retryAfter}ms avant reprise.`);
          // Réinsérer la tâche en début de file
          this.queue.unshift(task);
          await new Promise(r => setTimeout(r, retryAfter));
          continue;
        }

        logger.error(`[RoleQueue] Erreur lors de l'opération ${action} de rôle : ${err.message}`);
        resolve(false); // Résoudre à false pour ne pas bloquer les autres tâches
      }

      // Temporisation de sécurité pour respecter les rate-limits Discord
      if (this.delayMs > 0) {
        await new Promise(r => setTimeout(r, this.delayMs));
      }
    }

    this.isProcessing = false;
  }
}

// Instance globale singleton
const roleQueue = new RoleQueue(250);

module.exports = roleQueue;
