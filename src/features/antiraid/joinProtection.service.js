// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : PROTECTION DES ARRIVÉES & ANTI-JOIN RAID (ACTIVE DEFENSE)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { GuildVerificationLevel } = require('discord.js');
const logger = require('../../utils/logger');
const { getAntiRaidConfig, isWhitelisted, recordAntiRaidSanction } = require('../../data/antiraid.db');
const { initiateCaptcha } = require('./captcha.service');
const { generateCrisisPanelPayload, recordRaidWaveAccount } = require('./crisisPanel.ui.js');
const { sendSystemLog } = require('../../utils/systemLogger');

// Fenêtre glissante des arrivées (guildId -> Array de timestamps)
const arrivalTimestamps = new Map();

// Historique des 15 derniers pseudos arrivés par serveur pour détection de similarité
const recentUsernames = new Map();

// État de crise en cours (guildId -> { isActive, triggerTimestamp, previousVerificationLevel, cooldownTimer })
const activeRaidStates = new Map();

/**
 * Termine proprement l'état de raid actif et restaure le niveau de vérification si élevé
 */
async function clearRaidState(guild, reason = 'Fin automatique de la période de crise') {
  if (!guild) return false;
  const state = activeRaidStates.get(guild.id);
  if (!state) return false;

  if (state.cooldownTimer) {
    clearTimeout(state.cooldownTimer);
  }
  activeRaidStates.delete(guild.id);

  if (state.elevatedVerification && state.previousVerificationLevel !== undefined && guild.setVerificationLevel) {
    await guild.setVerificationLevel(state.previousVerificationLevel, `Sentinel Anti-Raid : ${reason}`).catch(() => {});
  }

  logger.security(`🛡️ [AntiRaid] État de crise levé sur "${guild.name}" (${reason}).`);
  await sendSystemLog(guild, 'security', {
    title: '🛡️ Fin de l\'État de Crise Anti-Raid',
    description: `La surveillance est revenue à la normale sur **${guild.name}**.\n• **Motif :** ${reason}`,
    color: '#57F287'
  }).catch(() => {});

  return true;
}

/**
 * Programme ou réinitialise le minuteur de sortie automatique d'état de raid
 */
function scheduleRaidCooldown(guild, config) {
  const state = activeRaidStates.get(guild.id);
  if (!state) return;

  if (state.cooldownTimer) {
    clearTimeout(state.cooldownTimer);
  }

  const cooldownMin = Math.max(1, Number(config.raid_cooldown_min ?? 10));
  state.cooldownTimer = setTimeout(() => {
    clearRaidState(guild, `Aucune nouvelle vague détectée pendant ${cooldownMin} min`).catch(() => {});
  }, cooldownMin * 60 * 1000);
}

/**
 * Calcule la distance de Levenshtein entre deux chaînes
 */
function levenshteinDistance(s1, s2) {
  const a = s1.toLowerCase();
  const b = s2.toLowerCase();
  const matrix = [];

  for (let i = 0; i <= b.length; i++) matrix[i] = [i];
  for (let j = 0; j <= a.length; j++) matrix[0][j] = j;

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

/**
 * Calcule le pourcentage de similarité (0 à 100)
 */
function getSimilarityPercent(s1, s2) {
  const maxLen = Math.max(s1.length, s2.length);
  if (maxLen === 0) return 100;
  const dist = levenshteinDistance(s1, s2);
  return Math.round(((maxLen - dist) / maxLen) * 100);
}

/**
 * Traite l'arrivée d'un nouveau membre (appelé en début de guildMemberAdd).
 * Renvoie true si le membre a été intercepté/sanctionné (ce qui doit couper l'accueil classique).
 * 
 * @param {import('discord.js').GuildMember} member 
 * @param {import('discord.js').Client} client 
 * @returns {Promise<boolean>} true si intercepté
 */
async function handleJoinProtection(member, client) {
  if (!member || !member.guild || member.user.bot) return false;

  const guild = member.guild;
  const botId = client?.user?.id;
  const config = await getAntiRaidConfig(botId, guild.id);

  if (!config.enabled) return false;

  // 1. Vérification de la Whitelist (périmètre 'join')
  if (await isWhitelisted(member, config, 'join')) {
    return false;
  }

  const now = Date.now();

  // ── 2. DÉTECTION DE VAGUE DE RAID (ANTI-JOIN RAID) ──────────────────────────
  if (config.join_raid_enabled) {
    if (!arrivalTimestamps.has(guild.id)) {
      arrivalTimestamps.set(guild.id, []);
    }
    const timestamps = arrivalTimestamps.get(guild.id);
    const windowMs = (config.join_window_sec || 10) * 1000;

    // Purger les timestamps plus anciens que la fenêtre glissante
    const recentArrivals = timestamps.filter(t => now - t < windowMs);
    recentArrivals.push(now);
    arrivalTimestamps.set(guild.id, recentArrivals);

    const maxCount = config.join_max_count || 6;

    if (recentArrivals.length >= maxCount) {
      // Déclenchement de l'état de Raid
      let raidState = activeRaidStates.get(guild.id);
      const isNewRaid = !raidState || !raidState.isActive;

      if (isNewRaid) {
        logger.security(`🚨 [AntiRaid] VAGUE DE RAID DÉTECTÉE sur "${guild.name}" : ${recentArrivals.length} arrivées en ${config.join_window_sec}s !`);

        raidState = {
          isActive: true,
          triggerTimestamp: now,
          previousVerificationLevel: guild.verificationLevel,
          elevatedVerification: false,
          cooldownTimer: null
        };
        activeRaidStates.set(guild.id, raidState);

        // a. Pause automatique des invitations Discord
        if (config.auto_pause_invites) {
          if (typeof guild.disableInvites === 'function') {
            await guild.disableInvites(true).catch(e =>
              logger.warn(`[AntiRaid] Impossible de suspendre les invitations : ${e.message}`)
            );
          } else if (typeof guild.edit === 'function' && guild.features) {
            await guild.edit({
              features: Array.from(new Set([...guild.features, 'INVITES_DISABLED']))
            }).catch(e =>
              logger.warn(`[AntiRaid] Impossible de suspendre les invitations via guild.edit : ${e.message}`)
            );
          }

          // Programmation de la réactivation après pause_duration_min
          const pauseMinutes = config.pause_duration_min || 30;
          setTimeout(async () => {
            try {
              if (typeof guild.disableInvites === 'function') {
                await guild.disableInvites(false);
              } else if (typeof guild.edit === 'function' && guild.features) {
                await guild.edit({
                  features: guild.features.filter(f => f !== 'INVITES_DISABLED')
                });
              }
              logger.security(`[AntiRaid] Fin de la suspension automatique des invitations sur ${guild.name}.`);
            } catch (_) {}
          }, pauseMinutes * 60 * 1000);
        }

        // b. Élévation de sécurité maximale (VerificationLevel.VeryHigh)
        if (config.auto_elevate_verification && guild.setVerificationLevel) {
          await guild.setVerificationLevel(GuildVerificationLevel.VeryHigh)
            .then(() => { raidState.elevatedVerification = true; })
            .catch(e =>
              logger.warn(`[AntiRaid] Impossible d'élever la vérification : ${e.message}`)
            );
        }

        // c. Déploiement du Panneau de Crise Interactif dans alert_channel_id ou logs
        const crisisPayload = generateCrisisPanelPayload(guild, {
          count: recentArrivals.length,
          timeWindow: config.join_window_sec,
          reason: `Seuil d'arrivées dépassé (${recentArrivals.length}/${maxCount} en ${config.join_window_sec}s)`
        });

        let alertSent = false;
        if (config.alert_channel_id) {
          const alertChan = guild.channels.cache.get(config.alert_channel_id);
          if (alertChan && alertChan.isTextBased()) {
            await alertChan.send(crisisPayload).catch(() => {});
            alertSent = true;
          }
        }
        if (!alertSent) {
          await sendSystemLog(guild, 'security', {
            title: '🚨 ALERTE MAXIMALE — VAGUE DE RAID DÉTECTÉE',
            description: `Seuil d'arrivées dépassé (\`${recentArrivals.length}/${maxCount}\` en \`${config.join_window_sec}s\`).\n*Configurez un salon d'alerte dans \`/botconfig\` pour recevoir le Panneau de Crise interactif.*`,
            color: '#ED4245'
          }).catch(() => {});
        }
      }

      // Rafraîchir le minuteur de sortie automatique de crise
      scheduleRaidCooldown(guild, config);

      // Consigner ce membre dans la vague de raid pour action de groupe (ex: Ban Wave)
      recordRaidWaveAccount(guild.id, member.id);

      // Sanctionner immédiatement selon join_action
      const joinAction = config.join_action || 'kick';
      if (joinAction === 'kick') {
        if (member.kickable) {
          await member.kick('Sentinel Anti-Raid : Vague de raid en cours');
          await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'kick', reason: 'Anti-Join Raid : Vague de raid en cours' });
          return true;
        }
      } else if (joinAction === 'ban') {
        if (member.bannable) {
          await member.ban({ reason: 'Sentinel Anti-Raid : Vague de raid en cours', deleteMessageSeconds: 86400 });
          await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'ban', reason: 'Anti-Join Raid : Vague de raid en cours' });
          return true;
        }
      } else if (joinAction === 'quarantine' && config.quarantine_role_id) {
        const qRole = guild.roles.cache.get(config.quarantine_role_id);
        if (qRole) {
          await member.roles.add(qRole, 'Sentinel Anti-Raid : Confinement de vague');
          await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'quarantine', reason: 'Anti-Join Raid : Quarantaine de vague' });
          return true;
        }
      } else if (joinAction === 'timeout') {
        if (member.moderatable) {
          await member.timeout(10 * 60 * 1000, 'Sentinel Anti-Raid : Vague de raid en cours');
          await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'timeout', duration: '10m', reason: 'Anti-Join Raid : Vague de raid en cours' });
          return true;
        }
      }
    }
  }

  // ── 3. FILTRAGE DES PROFILS ENTRANTS (ACCOUNT FILTERS) ──────────────────────
  let isSuspicious = false;
  let suspiciousReason = '';

  // a. Âge minimum du compte
  if (config.min_account_age_days > 0) {
    const accountAgeMs = now - member.user.createdTimestamp;
    const minAgeMs = config.min_account_age_days * 24 * 60 * 60 * 1000;
    if (accountAgeMs < minAgeMs) {
      const ageHours = Math.floor(accountAgeMs / (1000 * 60 * 60));
      isSuspicious = true;
      suspiciousReason = `Compte trop récent (${ageHours}h, minimum requis: ${config.min_account_age_days}j)`;
    }
  }

  // b. Avatar par défaut
  if (!isSuspicious && config.block_default_avatar) {
    if (!member.user.avatar) {
      isSuspicious = true;
      suspiciousReason = 'Avatar par défaut non autorisé (compte sans photo de profil)';
    }
  }

  // c. Pseudonyme contenant un lien d'invitation Discord
  if (!isSuspicious && config.block_invite_username) {
    const username = member.user.username.toLowerCase();
    if (username.includes('discord.gg/') || username.includes('.gg/') || username.includes('discord.com/invite/')) {
      isSuspicious = true;
      suspiciousReason = 'Pseudonyme contenant un lien d\'invitation Discord publicitaire';
    }
  }

  // d. Détection de similarité de pseudonymes par lot (Raid bots séquentiels)
  if (!isSuspicious && config.similar_name_detection) {
    if (!recentUsernames.has(guild.id)) {
      recentUsernames.set(guild.id, []);
    }
    const history = recentUsernames.get(guild.id);
    const currentName = member.user.username;

    // Tester la similarité avec les pseudos récents
    let similarMatches = 0;
    for (const pastName of history) {
      if (getSimilarityPercent(currentName, pastName) >= 80) {
        similarMatches++;
      }
    }

    history.push(currentName);
    if (history.length > 15) history.shift();

    if (similarMatches >= 3) {
      isSuspicious = true;
      suspiciousReason = `Pseudos identiques ou trop similaires détectés par vague (${similarMatches} correspondances)`;
    }
  }

  // ── 4. GESTION DU CAPTCHA OU SANCTION SUSPECTE ──────────────────────────────
  const isRaidActive = activeRaidStates.get(guild.id)?.isActive === true;
  const captchaMode = config.captcha_mode || 'smart';

  // Le Captcha se déclenche si mode 'always' OU si mode 'smart' et compte suspect / raid actif
  const shouldTriggerCaptcha =
    captchaMode === 'always' ||
    (captchaMode === 'smart' && (isSuspicious || isRaidActive));

  if (shouldTriggerCaptcha) {
    logger.security(`[AntiRaid] Déclenchement du Captcha pour ${member.user.tag} (${suspiciousReason || 'Mode Smart/Raid actif'}).`);
    await initiateCaptcha(member, config);
    return true; // Intercepté : pas de bannière d'accueil tant que le captcha n'est pas réussi !
  }

  // Si le compte est suspect mais que le captcha est 'off' : appliquer suspicious_action
  if (isSuspicious) {
    logger.warn(`[AntiRaid] Compte suspect détecté : ${member.user.tag} (${suspiciousReason}). Action: ${config.suspicious_action}`);

    const action = config.suspicious_action || 'captcha';

    if (action === 'kick' && member.kickable) {
      await member.kick(`Sentinel Anti-Raid : ${suspiciousReason}`);
      await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'kick', reason: `Anti-Join Raid : ${suspiciousReason}` });
      return true;
    } else if (action === 'ban' && member.bannable) {
      await member.ban({ reason: `Sentinel Anti-Raid : ${suspiciousReason}`, deleteMessageSeconds: 86400 });
      await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'ban', reason: `Anti-Join Raid : ${suspiciousReason}` });
      return true;
    } else if (action === 'quarantine' && config.quarantine_role_id) {
      const qRole = guild.roles.cache.get(config.quarantine_role_id);
      if (qRole) {
        await member.roles.add(qRole, `Sentinel Anti-Raid : ${suspiciousReason}`);
        await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'quarantine', reason: `Anti-Join Raid : ${suspiciousReason}` });
        return true;
      }
    } else {
      // Fallback sur Captcha
      await initiateCaptcha(member, config);
      return true;
    }
  }

  // Membre légitime et aucune vague en cours
  return false;
}

module.exports = {
  handleJoinProtection,
  activeRaidStates,
  clearRaidState
};
