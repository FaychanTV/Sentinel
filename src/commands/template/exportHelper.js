// ─────────────────────────────────────────────────────────────────────────────
//  COMMAND / TEMPLATE : EXPORT HELPER V2
//  Sérialisation pure et exhaustive de la structure Discord (rôles, salons, perms)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  PermissionFlagsBits,
  ChannelType,
  AttachmentBuilder,
  MessageFlags,
  EmbedBuilder
} = require('discord.js');
const shared = require('../../shared');
const db = require('../../data/db');
const { getTicket } = require('../../data/tickets.db');

const PERM_MAPPING = {};
for (const [key, value] of Object.entries(PermissionFlagsBits)) {
  const screamingSnake = key.replace(/([A-Z]+)/g, '_$1').toUpperCase().replace(/^_+/, '');
  PERM_MAPPING[screamingSnake] = value;
}

const reversePermMapping = new Map();
for (const [name, bit] of Object.entries(PERM_MAPPING)) {
  reversePermMapping.set(bit, name);
}

function getPermissionNames(bitfield) {
  const names = [];
  const bigIntVal = typeof bitfield === 'bigint' ? bitfield : BigInt(bitfield || 0);
  for (const [bit, name] of reversePermMapping.entries()) {
    if ((bigIntVal & bit) === bit) {
      names.push(name);
    }
  }
  return names;
}

function getRoleKey(role) {
  if (role.name === '@everyone') return 'everyone';
  return role.name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_');
}

function getChannelTypeString(type) {
  switch (type) {
    case ChannelType.GuildText:
      return 'text';
    case ChannelType.GuildVoice:
      return 'voice';
    case ChannelType.GuildAnnouncement:
      return 'announcement';
    case ChannelType.GuildStageVoice:
      return 'stage';
    case ChannelType.GuildCategory:
      return 'category';
    case ChannelType.GuildForum:
      return 'forum';
    default:
      return 'text';
  }
}

/**
 * Détecte les tags de comportement spécial dans le topic d'un salon (ex: [behavior:welcome_channel])
 */
function extractBehavior(topic, channelName) {
  if (topic) {
    const match = topic.match(/\[behavior:([a-z_]+)\]/i);
    if (match) return match[1].toLowerCase();
  }
  const lowerName = (channelName || '').toLowerCase();
  if (lowerName.includes('bienvenue') || lowerName.includes('welcome')) return 'welcome_channel';
  if (lowerName.includes('depart') || lowerName.includes('leave') || lowerName.includes('au-revoir')) return 'leave_channel';
  if (lowerName.includes('sanction') && lowerName.includes('panel')) return 'sanction_panel';
  if (lowerName.includes('creer-vocal') || lowerName.includes('creation-vocal')) return 'create_vocale';
  if (lowerName.includes('recrutement')) return 'recruitment_channel';
  return null;
}

/**
 * Génère le JSON pur de la structure du serveur Discord
 * 
 * @param {import('discord.js').Guild} guild 
 * @returns {Promise<Object>} Structure sérialisée
 */
async function generateGuildTemplateJson(guild) {
  await guild.roles.fetch().catch(() => guild.roles.cache);
  const channelsCol = await guild.channels.fetch().catch(() => guild.channels.cache);
  const channels = channelsCol ? [...channelsCol.values()].filter(Boolean) : [];

  // Identifier les salons vocaux temporaires depuis SQLite/MySQL ou shared
  const tempVoiceIds = new Set();
  if (shared.tempVoiceChannels) {
    for (const id of shared.tempVoiceChannels) tempVoiceIds.add(id);
  }
  if (db) {
    try {
      const [rows] = await db.query('SELECT channel_id FROM temp_active_channels WHERE guild_id = ?', [guild.id]);
      if (Array.isArray(rows)) {
        for (const r of rows) tempVoiceIds.add(r.channel_id);
      }
    } catch (_) {}
  }

  // ── 1. EXTRACTION DES RÔLES ────────────────────────────────────────────────
  const rolesList = [];
  const excludedRoleIds = new Set([
    guild.roles.everyone.id,
    process.env.ROLE_GOLD,
    process.env.ROLE_PREMIUM,
    process.env.ROLE_FREE
  ]);

  const allRoles = [...guild.roles.cache.values()].filter(Boolean);
  for (const role of allRoles) {
    // Exclure rôles gérés (bots, intégrations) et @everyone
    if (role.managed || role.id === guild.roles.everyone.id) continue;
    // Exclure rôles système internes
    if (excludedRoleIds.has(role.id)) continue;

    rolesList.push({
      key: getRoleKey(role),
      name: role.name,
      color: role.hexColor === '#000000' ? '#000000' : role.hexColor.toUpperCase(),
      hoist: Boolean(role.hoist),
      mentionable: Boolean(role.mentionable),
      position: role.position,
      permissionsBitfield: role.permissions?.bitfield ? role.permissions.bitfield.toString() : '0',
      permissions: role.permissions?.bitfield ? getPermissionNames(role.permissions.bitfield) : [],
      description: ''
    });
  }

  // Trier les rôles par position décroissante (du plus haut au plus bas)
  rolesList.sort((a, b) => b.position - a.position);

  // ── 2. PERMISSIONS OVERWRITES MAPPÉES PAR NOM DE RÔLE ───────────────────────
  function getPermissionsOverride(channelObj) {
    const overrides = {};
    if (!channelObj.permissionOverwrites?.cache) return undefined;

    for (const [targetId, overwrite] of channelObj.permissionOverwrites.cache) {
      let targetName = 'everyone';
      if (targetId !== guild.roles.everyone.id) {
        const roleObj = guild.roles.cache.get(targetId);
        if (!roleObj || roleObj.managed) continue;
        targetName = roleObj.name;
      }

      const allowList = overwrite?.allow?.bitfield ? getPermissionNames(overwrite.allow.bitfield) : [];
      const denyList = overwrite?.deny?.bitfield ? getPermissionNames(overwrite.deny.bitfield) : [];

      if (allowList.length > 0 || denyList.length > 0) {
        overrides[targetName] = {
          allow: allowList,
          deny: denyList,
          allowBitfield: overwrite?.allow?.bitfield ? overwrite.allow.bitfield.toString() : '0',
          denyBitfield: overwrite?.deny?.bitfield ? overwrite.deny.bitfield.toString() : '0'
        };
      }
    }
    return Object.keys(overrides).length > 0 ? overrides : undefined;
  }

  // ── 3. FILTRAGE ET TRAITEMENT DES SALONS ─────────────────────────────────────
  async function isExcludedChannel(c) {
    if (!c || !c.name) return true;
    // Exclure salons vocaux éphémères
    if (tempVoiceIds.has(c.id)) return true;
    // Exclure salons tickets
    if (c.name.startsWith('ticket-')) return true;
    try {
      const ticket = await getTicket(c.id);
      if (ticket) return true;
    } catch (_) {}
    return false;
  }

  function processChannelData(c, parentCat = null) {
    const chanData = {
      name: c.name,
      type: getChannelTypeString(c.type),
      position: c.position,
      parent: parentCat ? parentCat.name : null,
      nsfw: Boolean(c.nsfw)
    };

    if (c.rateLimitPerUser) chanData.rateLimitPerUser = c.rateLimitPerUser;
    if (c.topic) chanData.topic = c.topic;
    if (c.bitrate) chanData.bitrate = c.bitrate;
    if (c.userLimit) chanData.userLimit = c.userLimit;

    const behavior = extractBehavior(c.topic, c.name);
    if (behavior) chanData.behavior = behavior;

    const overrides = getPermissionsOverride(c);
    if (overrides) chanData.permissionOverwrites = overrides;

    return chanData;
  }

  const categoriesList = [];
  const flatChannelsList = [];
  let textChannelsCount = 0;
  let voiceChannelsCount = 0;

  const allCategories = channels.filter(c => c && c.type === ChannelType.GuildCategory);
  allCategories.sort((a, b) => a.position - b.position);

  for (const cat of allCategories) {
    const catChannels = channels.filter(c => c && c.parentId === cat.id);
    const validCatChannels = [];

    for (const c of catChannels) {
      if (await isExcludedChannel(c)) continue;
      validCatChannels.push(c);
      if (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) {
        voiceChannelsCount++;
      } else {
        textChannelsCount++;
      }
    }

    validCatChannels.sort((a, b) => a.position - b.position);

    const processedCatChannels = validCatChannels.map(c => {
      const processed = processChannelData(c, cat);
      flatChannelsList.push(processed);
      return processed;
    });

    const catData = {
      name: cat.name,
      type: 'category',
      position: cat.position,
      channels: processedCatChannels
    };

    const catOverrides = getPermissionsOverride(cat);
    if (catOverrides) catData.permissionOverwrites = catOverrides;

    categoriesList.push(catData);
  }

  // Salons hors catégorie (orphelins)
  const orphanChannels = channels.filter(c => c && !c.parentId && c.type !== ChannelType.GuildCategory);
  const validOrphans = [];

  for (const c of orphanChannels) {
    if (await isExcludedChannel(c)) continue;
    validOrphans.push(c);
    if (c.type === ChannelType.GuildVoice || c.type === ChannelType.GuildStageVoice) {
      voiceChannelsCount++;
    } else {
      textChannelsCount++;
    }
  }

  if (validOrphans.length > 0) {
    validOrphans.sort((a, b) => a.position - b.position);
    for (const c of validOrphans) {
      flatChannelsList.push(processChannelData(c, null));
    }
  }

  return {
    metadata: {
      serverName: guild.name,
      exportedAt: new Date().toISOString(),
      rolesCount: rolesList.length,
      categoriesCount: categoriesList.length,
      textChannelsCount,
      voiceChannelsCount,
      totalChannelsCount: flatChannelsList.length
    },
    roles: rolesList,
    categories: categoriesList,
    channels: flatChannelsList
  };
}

/**
 * Exporte et envoie la structure du serveur sous forme de fichier JSON
 * 
 * @param {import('discord.js').Interaction} interaction 
 */
async function executeExport(interaction) {
  const guild = interaction.guild;
  if (!interaction.member?.permissions?.has(PermissionFlagsBits.Administrator)) {
    if (interaction.deferred || interaction.replied) {
      return await interaction.editReply({
        content: '❌ **Permissions insuffisantes** : Vous devez posséder la permission `ADMINISTRATEUR` pour exporter la structure du serveur.'
      });
    }
    return await interaction.reply({
      content: '❌ **Permissions insuffisantes** : Vous devez posséder la permission `ADMINISTRATEUR` pour exporter la structure du serveur.',
      flags: MessageFlags.Ephemeral
    });
  }

  if (!interaction.replied && !interaction.deferred) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  }

  const templateJson = await generateGuildTemplateJson(guild);
  const jsonString = JSON.stringify(templateJson, null, 2);
  const buffer = Buffer.from(jsonString, 'utf-8');
  const safeFilename = `${guild.name.toLowerCase().replace(/[^a-z0-9_]/g, '_')}_structure.json`;
  const attachment = new AttachmentBuilder(buffer, { name: safeFilename });

  const embed = new EmbedBuilder()
    .setColor('#00B894')
    .setTitle('📤 Structure du Serveur Exportée (V2)')
    .setDescription(
      `La structure complète de **${guild.name}** a été sérialisée avec succès.\n\n` +
      `• 👑 **Rôles exportés :** \`${templateJson.metadata.rolesCount}\`\n` +
      `• 📁 **Catégories :** \`${templateJson.metadata.categoriesCount}\`\n` +
      `• 💬 **Salons textuels :** \`${templateJson.metadata.textChannelsCount}\`\n` +
      `• 🎙️ **Salons vocaux :** \`${templateJson.metadata.voiceChannelsCount}\`\n\n` +
      `*Les permissions sont mappées par nom de rôle pour un déploiement universel sans conflit d'IDs.*`
    )
    .setFooter({ text: guild.name, iconURL: guild.iconURL?.() || undefined })
    .setTimestamp();

  if (interaction.deferred || interaction.replied) {
    await interaction.editReply({
      embeds: [embed],
      files: [attachment]
    });
  } else {
    await interaction.reply({
      embeds: [embed],
      files: [attachment],
      flags: MessageFlags.Ephemeral
    });
  }
}

module.exports = {
  generateGuildTemplateJson,
  executeExport
};
