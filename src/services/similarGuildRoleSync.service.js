'use strict';

const logger = require('../utils/logger');
const { getGuildSettings } = require('../utils/guildSettingsCache');
const roleQueue = require('../utils/roleQueue');

const MIN_SIMILARITY = 0.8;
const SIGNATURE_CACHE_TTL_MS = 5 * 60 * 1000;
const signatureCache = new Map();

function normalizeName(name) {
  return String(name || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

function getGuildSignature(guild) {
  const cached = signatureCache.get(guild.id);
  if (cached && Date.now() - cached.createdAt < SIGNATURE_CACHE_TTL_MS) {
    return cached.items;
  }

  const items = [];
  for (const role of guild.roles.cache.values()) {
    if (!role.managed && role.id !== guild.roles.everyone.id) {
      items.push(`role:${normalizeName(role.name)}`);
    }
  }

  for (const channel of guild.channels.cache.values()) {
    if (channel.isThread?.()) continue;
    items.push(`channel:${channel.type}:${normalizeName(channel.name)}`);
  }

  signatureCache.set(guild.id, { createdAt: Date.now(), items });
  return items;
}

function calculateSimilarity(left, right) {
  if (left.length === 0 || right.length === 0) return 0;

  const counts = new Map();
  for (const item of left) counts.set(item, (counts.get(item) || 0) + 1);

  let matches = 0;
  for (const item of right) {
    const count = counts.get(item) || 0;
    if (count > 0) {
      matches++;
      counts.set(item, count - 1);
    }
  }

  return matches / Math.max(left.length, right.length);
}

function isUnknownMemberError(error) {
  return error?.code === 10007 || error?.rawError?.code === 10007;
}

function isGatewayRateLimitError(error) {
  return error?.name === 'GatewayRateLimitError' || error?.message?.includes('rate limited');
}

async function fetchMembersWithRetry(guild, maxAttempts = 3) {
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await guild.members.fetch();
    } catch (error) {
      if (isGatewayRateLimitError(error) && attempt < maxAttempts) {
        const retryAfterMs = (() => {
          const match = error.message?.match(/Retry after ([\d.]+)/i);
          return match ? Math.ceil(parseFloat(match[1]) * 1000) : 15000;
        })();
        logger.warn(
          `[SimilarGuildRoleSync] Rate limit opcode 8 sur ${guild.name}, attente ${retryAfterMs}ms (tentative ${attempt}/${maxAttempts}).`
        );
        await new Promise(resolve => setTimeout(resolve, retryAfterMs + 500));
      } else {
        throw error;
      }
    }
  }
}

function findSimilarGuilds(client, targetGuild, targetSignature) {
  const candidates = [];

  for (const guild of client.guilds.cache.values()) {
    if (guild.id === targetGuild.id) continue;

    const similarity = calculateSimilarity(targetSignature, getGuildSignature(guild));
    if (similarity >= MIN_SIMILARITY) candidates.push({ guild, similarity });
  }

  candidates.sort((a, b) => b.similarity - a.similarity);
  return candidates;
}

async function findFreshSimilarGuilds(client, targetGuild) {
  const candidates = [];
  await Promise.all([
    targetGuild.roles.fetch(),
    targetGuild.channels.fetch()
  ]);
  signatureCache.delete(targetGuild.id);

  const sourceGuilds = [...client.guilds.cache.values()]
    .filter(guild => guild.id !== targetGuild.id);

  await Promise.all(sourceGuilds.map(async guild => {
    try {
      await Promise.all([guild.roles.fetch(), guild.channels.fetch()]);
      signatureCache.delete(guild.id);
      const similarity = calculateSimilarity(getGuildSignature(targetGuild), getGuildSignature(guild));
      if (similarity >= MIN_SIMILARITY) candidates.push({ guild, similarity });
    } catch (error) {
      logger.warn(
        `[SimilarGuildRoleSync] Impossible d’évaluer la structure de ${guild.name} : ${error.message}`
      );
    }
  }));

  candidates.sort((a, b) => b.similarity - a.similarity);
  return candidates;
}

async function calculateGuildSimilarity(targetGuild, sourceGuild) {
  await Promise.all([
    targetGuild.roles.fetch(),
    targetGuild.channels.fetch(),
    sourceGuild.roles.fetch(),
    sourceGuild.channels.fetch()
  ]);
  signatureCache.delete(targetGuild.id);
  signatureCache.delete(sourceGuild.id);
  return calculateSimilarity(getGuildSignature(targetGuild), getGuildSignature(sourceGuild));
}

function getTargetRolesByName(guild) {
  const targetRolesByName = new Map();
  const targetRoles = [...guild.roles.cache.values()]
    .filter(role => !role.managed && role.id !== guild.roles.everyone.id)
    .sort((a, b) => b.position - a.position);

  for (const role of targetRoles) {
    const key = normalizeName(role.name);
    if (key && !targetRolesByName.has(key)) targetRolesByName.set(key, role);
  }
  return targetRolesByName;
}

function getMatchingRoles(sourceMember, sourceGuild, targetGuild, targetRolesByName) {
  const rolesToAdd = new Map();
  for (const sourceRole of sourceMember.roles.cache.values()) {
    if (sourceRole.managed || sourceRole.id === sourceGuild.roles.everyone.id) continue;

    const targetRole = targetRolesByName.get(normalizeName(sourceRole.name));
    if (!targetRole) continue;
    if (!targetRole.editable) {
      logger.warn(
        `[SimilarGuildRoleSync] Le rôle "${targetRole.name}" n'est pas modifiable sur ${targetGuild.name}.`
      );
      continue;
    }
    rolesToAdd.set(targetRole.id, targetRole);
  }
  return [...rolesToAdd.values()];
}

async function findSourceMember(client, targetGuild, userId, targetSignature) {
  const candidates = findSimilarGuilds(client, targetGuild, targetSignature);

  if (candidates.length > 1) {
    const candidateNames = candidates.slice(0, 5).map(({ guild }) => guild.name).join(', ');
    logger.warn(
      `[SimilarGuildRoleSync] Synchronisation automatique ignorée pour ${targetGuild.name} : plusieurs serveurs similaires ont été trouvés (${candidateNames}). Une sélection manuelle est requise.`
    );
    return null;
  }

  for (const candidate of candidates) {
    const cachedMember = candidate.guild.members.cache.get(userId);
    if (cachedMember) return { ...candidate, member: cachedMember };
  }

  for (const candidate of candidates) {
    try {
      const member = await candidate.guild.members.fetch(userId);
      return { ...candidate, member };
    } catch (error) {
      if (isUnknownMemberError(error)) continue;
      logger.warn(
        `[SimilarGuildRoleSync] Impossible de vérifier ${userId} dans ${candidate.guild.name} : ${error.message}`
      );
    }
  }

  return null;
}

async function syncRolesFromSimilarGuild(member, client = member.guild.client) {
  if (!member || member.user.bot) return;

  const settings = await getGuildSettings(member.guild.id);
  if (settings?.settings?.role_sync?.enabled !== true) return;

  const targetRolesByName = getTargetRolesByName(member.guild);

  const source = await findSourceMember(client, member.guild, member.id, getGuildSignature(member.guild));
  if (!source) {
    logger.debug(`[SimilarGuildRoleSync] Aucun serveur membre similaire à 80 % trouvé pour ${member.user.tag}.`);
    return;
  }

  const rolesToAdd = getMatchingRoles(source.member, source.guild, member.guild, targetRolesByName);

  if (rolesToAdd.size === 0) {
    logger.debug(
      `[SimilarGuildRoleSync] Aucun rôle correspondant à synchroniser pour ${member.user.tag} depuis ${source.guild.name}.`
    );
    return;
  }

  let successfulAssignments = 0;
  for (const role of rolesToAdd.values()) {
    const assigned = await roleQueue.addRole(
      member,
      role,
      `Synchronisation depuis ${source.guild.name} (${Math.round(source.similarity * 100)} % similaire)`
    );
    if (assigned) successfulAssignments++;
  }

  if (successfulAssignments > 0) {
    logger.info(
      `[SimilarGuildRoleSync] ${successfulAssignments}/${rolesToAdd.length} rôle(s) synchronisé(s) pour ${member.user.tag} depuis ${source.guild.name} (${Math.round(source.similarity * 100)} %).`
    );
  }
}

async function syncGuildRolesFromSimilarGuild(
  targetGuild,
  client = targetGuild.client,
  sourceGuildId = null,
  { allowNonSimilar = false } = {}
) {
  let source;
  if (sourceGuildId && allowNonSimilar) {
    let sourceGuild = client.guilds.cache.get(sourceGuildId);
    if (!sourceGuild) {
      sourceGuild = await client.guilds.fetch(sourceGuildId).catch(() => null);
    }
    if (sourceGuild && sourceGuild.id !== targetGuild.id) {
      const similarity = await calculateGuildSimilarity(targetGuild, sourceGuild);
      source = { guild: sourceGuild, similarity };
    }
  } else {
    const candidates = await findFreshSimilarGuilds(client, targetGuild);
    source = sourceGuildId
      ? candidates.find(candidate => candidate.guild.id === sourceGuildId)
      : candidates[0];
  }

  if (!source) {
    return { status: sourceGuildId ? 'source-not-similar' : 'no-source' };
  }

  // Fetch séquentiel pour éviter le rate limit gateway opcode 8 (REQUEST_GUILD_MEMBERS)
  const targetMembers = await fetchMembersWithRetry(targetGuild);
  const sourceMembers = await fetchMembersWithRetry(source.guild);
  const targetRolesByName = getTargetRolesByName(targetGuild);
  const result = {
    status: 'completed',
    sourceGuild: source.guild,
    similarity: source.similarity,
    targetMembers: 0,
    matchedMembers: 0,
    unmatchedMembers: 0,
    assignedRoles: 0,
    failedMembers: 0
  };

  for (const targetMember of targetMembers.values()) {
    if (targetMember.user.bot) continue;
    result.targetMembers++;

    const sourceMember = sourceMembers.get(targetMember.id);
    if (!sourceMember) {
      result.unmatchedMembers++;
      continue;
    }
    result.matchedMembers++;

    const rolesToAdd = getMatchingRoles(sourceMember, source.guild, targetGuild, targetRolesByName)
      .filter(role => !targetMember.roles.cache.has(role.id));
    if (rolesToAdd.length === 0) continue;

    try {
      await targetMember.roles.add(
        rolesToAdd.map(role => role.id),
        `Synchronisation manuelle depuis ${source.guild.name} (${Math.round(source.similarity * 100)} % similaire)`
      );
      result.assignedRoles += rolesToAdd.length;
    } catch (error) {
      result.failedMembers++;
      logger.error(
        `[SimilarGuildRoleSync] Échec de synchronisation des rôles pour ${targetMember.user.tag} sur ${targetGuild.name} :`,
        error.message
      );
    }
  }

  logger.info(
    `[SimilarGuildRoleSync] Synchronisation manuelle terminée sur ${targetGuild.name} depuis ${source.guild.name} : ${result.matchedMembers}/${result.targetMembers} membre(s) trouvé(s), ${result.assignedRoles} rôle(s) attribué(s), ${result.failedMembers} échec(s).`
  );
  return result;
}

module.exports = {
  MIN_SIMILARITY,
  findFreshSimilarGuilds,
  calculateGuildSimilarity,
  syncRolesFromSimilarGuild,
  syncGuildRolesFromSimilarGuild
};
