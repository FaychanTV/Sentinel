const { ChannelType, PermissionFlagsBits } = require('discord.js');
const crypto = require('crypto');
const logger = require('./logger');
const { getGuildSettings, saveGuildSettings } = require('./guildSettingsCache');
const shared = require('../shared');
const { getUserPlanLevel, sendControlPanel, addActiveChannel, removeActiveChannel } = require('./tempVoiceManager');

// Stockage en mémoire du hash des templates par guilde
const lastGuildTemplateHashes = new Map();

/**
 * Calcule le hash SHA256 d'un template
 */
function getTemplateHash(template) {
  if (!template) return '';
  const str = typeof template === 'string' ? template : JSON.stringify(template);
  return crypto.createHash('sha256').update(str).digest('hex');
}

/**
 * Vérifie si le template actif de la guilde a le comportement 'role_category_voice' configuré
 * ou si des vocaux de rôles sont configurés via botconfig
 * @param {Guild} guild 
 * @returns {Promise<boolean>}
 */
async function hasRoleCategoryVoiceBehavior(guild) {
  try {
    const template = await getGuildSettings(guild.id);
    if (!template) return false;

    // 1. Actif si configuré via botconfig (role_voice)
    if (template.settings?.role_voice?.enabled === true) {
      return true;
    }
    if (template.settings?.role_voice?.enabled !== false && Array.isArray(template.settings?.role_voice?.rules) && template.settings.role_voice.rules.length > 0) {
      return true;
    }
    if (template.settings?.role_voice_roles && Array.isArray(template.settings.role_voice_roles) && template.settings.role_voice_roles.length > 0) {
      return true;
    }

    // 2. Comportement via schémas de template JSON
    for (const category of template.categories || []) {
      for (const channel of category.channels || []) {
        if (channel.behavior === 'role_category_voice' || channel.behavior === 'create_vocale') {
          return true;
        }
      }
    }
  } catch (err) {
    logger.error(`[RoleVoiceSync] Erreur vérification behavior pour la guilde ${guild.name} :`, err.message);
  }
  return false;
}

/**
 * Détermine si un rôle est éligible pour la création de salon automatique
 * @param {Role} role 
 * @param {Object} [template]
 * @returns {boolean}
 */
function isRoleEligible(role, template = null) {
  if (!role || role.managed) return false;

  // 0. Si le template n'est pas fourni, tenter une récupération mémoire synchrone
  if (!template && role.guild) {
    try {
      const { cache } = require('./guildSettingsCache');
      template = cache.get(role.guild.id);
    } catch (_) {}
  }

  // 1. Vérification dans la configuration botconfig (role_voice)
  if (template?.settings?.role_voice && template.settings.role_voice.enabled !== false) {
    const rules = template.settings.role_voice.rules;
    if (Array.isArray(rules) && rules.some(r => r.role_id === role.id)) {
      return true;
    }
  }
  if (template?.settings?.role_voice_roles && Array.isArray(template.settings.role_voice_roles)) {
    if (template.settings.role_voice_roles.some(r => (typeof r === 'object' ? r.role_id === role.id : r === role.id))) {
      return true;
    }
  }

  const roleNameLower = role.name.toLowerCase().trim();

  // 2. Si le template définit explicitement des rôles avec "role_category_voice: true"
  if (template?.roles && Array.isArray(template.roles)) {
    const rolesWithVoiceFlag = template.roles.filter(r => r.role_category_voice === true);
    if (rolesWithVoiceFlag.length > 0) {
      const matched = template.roles.find(r => 
        (r.name && r.name.toLowerCase().trim() === roleNameLower) ||
        (r.key && roleNameLower.includes(r.key.toLowerCase()))
      );
      if (matched) {
        return matched.role_category_voice === true;
      }
    }
  }

  // 3. Exclure explicitement les rôles d'administration pure comme "⚡" ou "Perm Admin"
  if (roleNameLower === '⚡' || roleNameLower.includes('perm admin') || roleNameLower.includes('perm_admin')) {
    return false;
  }

  // 4. Fallback par défaut sur les mots-clés de rôle fondateur/créateur
  return roleNameLower.includes('fondateur') ||
    roleNameLower.includes('fondatrice') ||
    roleNameLower.includes('co-fondateur') ||
    roleNameLower.includes('crown') ||
    roleNameLower.includes('owner') ||
    roleNameLower.includes('créateur');
}

/**
 * Synchronise les salons vocaux d'un membre spécifique selon ses rôles
 * @param {GuildMember} member 
 */
async function syncMemberVoiceChannels(member) {
  const guild = member.guild;
  if (member.user.bot) return;

  const active = await hasRoleCategoryVoiceBehavior(guild);
  if (!active) return;

  const template = await getGuildSettings(guild.id);

  try {
    // Rôles actuels du membre filtrés par éligibilité
    const memberRoles = member.roles.cache.filter(r => 
      r.id !== guild.roles.everyone.id && 
      !r.managed && 
      isRoleEligible(r, template)
    );
    logger.debug(`[RoleVoiceSync] Synchronisation de ${member.user.tag}. Pseudo: "${member.displayName}". Rôles détectés : ${memberRoles.map(r => r.name).join(', ')}`);
    
    // Tous les rôles de la guilde
    const allRoles = await guild.roles.fetch();

    // 1. S'assurer que le membre possède un salon vocal pour chacun de ses rôles éligibles
    for (const [roleId, role] of memberRoles) {
      // Vérifier si une catégorie spécifique a été assignée dans botconfig
      let targetCategoryId = null;
      if (template?.settings?.role_voice?.rules && Array.isArray(template.settings.role_voice.rules)) {
        const rule = template.settings.role_voice.rules.find(r => r.role_id === role.id);
        if (rule?.category_id) targetCategoryId = rule.category_id;
      }

      let category = null;
      if (targetCategoryId) {
        category = guild.channels.cache.get(targetCategoryId) || await guild.channels.fetch(targetCategoryId).catch(() => null);
        if (category && category.type !== ChannelType.GuildCategory) {
          category = null;
        }
      }

      const categoryName = role.name;
      logger.debug(`[RoleVoiceSync] Vérification pour le rôle "${categoryName}" (Catégorie: ${category ? category.name : 'Auto'})...`);

      // Fallback sur la catégorie au nom du rôle si aucune catégorie spécifique n'est trouvée
      if (!category) {
        const categories = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory);
        const maxPos = categories.reduce((max, cat) => cat.position > max ? cat.position : max, 0);

        category = guild.channels.cache.find(
          c => c.type === ChannelType.GuildCategory && c.name === categoryName
        );

        if (!category) {
          try {
            logger.debug(`[RoleVoiceSync] Catégorie "${categoryName}" inexistante. Création...`);
            category = await guild.channels.create({
              name: categoryName,
              type: ChannelType.GuildCategory,
              position: maxPos + 1,
              reason: `Catégorie automatique pour le rôle ${categoryName}`
            });
            logger.debug(`[RoleVoiceSync] Catégorie "${categoryName}" créée à la position ${maxPos + 1}`);
          } catch (err) {
            logger.error(`[RoleVoiceSync] Erreur création catégorie "${categoryName}" :`, err.message);
            continue;
          }
        } else {
          logger.debug(`[RoleVoiceSync] Catégorie "${categoryName}" déjà existante.`);
        }
      }

      // S'assurer que le salon "⏳・Salle d'attente" existe tout en haut de la catégorie
      const { getOrCreateWaitingRoom } = require('./tempVoiceManager');
      await getOrCreateWaitingRoom(category).catch(() => {});

      // Trouver le salon vocal existant du membre sous cette catégorie en vérifiant son rôle de propriétaire
      const chanName = member.displayName;
      let voiceChannel = guild.channels.cache.find(c => {
        if (c.type !== ChannelType.GuildVoice || c.parentId !== category.id) return false;
        const config = shared.tempVoiceChannels.get(c.id);
        if (config) return config.ownerId === member.id;
        const ow = c.permissionOverwrites.cache.get(member.id);
        return ow && ow.allow.has(PermissionFlagsBits.ManageChannels);
      });

      if (voiceChannel) {
        // Le salon existe déjà : s'assurer que le nom est à jour avec le pseudo Discord
        if (voiceChannel.name !== chanName) {
          try {
            const oldName = voiceChannel.name;
            await voiceChannel.setName(chanName, 'Mise à jour du pseudo Discord');
            logger.debug(`[RoleVoiceSync] Renommage du salon de "${oldName}" à "${chanName}" pour ${member.user.tag}`);
          } catch (err) {
            logger.error(`[RoleVoiceSync] Erreur renommage salon "${voiceChannel.name}" à "${chanName}" :`, err.message);
          }
        }

        // S'assurer qu'il est enregistré dans shared.tempVoiceChannels
        if (!shared.tempVoiceChannels.has(voiceChannel.id)) {
          const plan = await getUserPlanLevel(guild.client, member.id, guild);
          const configData = {
            ownerId: member.id,
            plan: plan,
            locked: true,
            hidden: false,
            limit: voiceChannel.userLimit || 0,
            whitelist: new Set([member.id]),
            blacklist: new Set(),
            conferenceMode: false,
            allowedSpeakers: new Set([member.id]),
            logs: [`Salon de rôle synchronisé pour ${member.user.tag}`],
            status: "",
            rtcRegion: voiceChannel.rtcRegion || "auto",
            bitrate: voiceChannel.bitrate || 64000,
            panelMessageId: null,
            isPermanent: true
          };
          shared.tempVoiceChannels.set(voiceChannel.id, configData);
          await addActiveChannel(guild.id, voiceChannel.id, member.id);

          // Envoyer ou rafraîchir le panneau de contrôle existant
          const { refreshPanel } = require('./tempVoiceManager');
          const fetchedMsgs = await voiceChannel.messages.fetch({ limit: 10 }).catch(() => null);
          const foundPanel = fetchedMsgs ? fetchedMsgs.find(m => m.author.id === guild.client.user.id && m.embeds.length > 0 && m.embeds[0].title?.includes('Gestion du Salon Vocal')) : null;
          if (foundPanel) {
            configData.panelMessageId = foundPanel.id;
            await refreshPanel(voiceChannel);
          } else {
            await sendControlPanel(voiceChannel, member);
          }
        }
      } else {
        try {
          logger.debug(`[RoleVoiceSync] Salon vocal "${chanName}" inexistant dans "${categoryName}". Création...`);
          
          const plan = await getUserPlanLevel(guild.client, member.id, guild);

          voiceChannel = await guild.channels.create({
            name: chanName,
            type: ChannelType.GuildVoice,
            parent: category.id,
            position: plan === 'gold' ? 0 : undefined,
            permissionOverwrites: [
              {
                id: member.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.ManageChannels,
                  PermissionFlagsBits.ManageRoles,
                  PermissionFlagsBits.MuteMembers,
                  PermissionFlagsBits.DeafenMembers,
                  PermissionFlagsBits.MoveMembers,
                  PermissionFlagsBits.Connect,
                  PermissionFlagsBits.Speak,
                  PermissionFlagsBits.UseVAD
                ]
              },
              {
                id: guild.roles.everyone.id,
                allow: [
                  PermissionFlagsBits.ViewChannel,
                  PermissionFlagsBits.Connect
                ]
              }
            ],
            reason: `Salon vocal verrouillé pour ${member.user.tag} (Rôle ${categoryName})`
          });
          logger.debug(`[RoleVoiceSync] Salon vocal "${chanName}" créé dans "${categoryName}" (verrouillé pour lui seul)`);

          const configData = {
            ownerId: member.id,
            plan: plan,
            locked: true,
            hidden: false,
            limit: 0,
            whitelist: new Set([member.id]),
            blacklist: new Set(),
            conferenceMode: false,
            allowedSpeakers: new Set([member.id]),
            logs: [`Salon de rôle créé pour ${member.user.tag}`],
            status: "",
            rtcRegion: "auto",
            bitrate: 64000,
            panelMessageId: null,
            isPermanent: true
          };
          shared.tempVoiceChannels.set(voiceChannel.id, configData);
          await addActiveChannel(guild.id, voiceChannel.id, member.id);

          // Envoyer le panneau de contrôle
          await sendControlPanel(voiceChannel, member);

        } catch (err) {
          logger.error(`[RoleVoiceSync] Erreur création salon vocal "${chanName}" dans "${categoryName}" :`, err.message);
        }
      }
    }

    // 2. Nettoyer (supprimer) les salons vocaux du membre UNIQUEMENT s'il est le propriétaire et qu'il a perdu le rôle
    const nonEligibleRoles = allRoles.filter(r => !memberRoles.has(r.id));
    for (const [roleId, role] of nonEligibleRoles) {
      const categoryName = role.name;
      const categoriesToCheck = [];

      // Vérifier la catégorie spécifique assignée
      if (template?.settings?.role_voice?.rules && Array.isArray(template.settings.role_voice.rules)) {
        const rule = template.settings.role_voice.rules.find(r => r.role_id === role.id);
        if (rule?.category_id) {
          const customCat = guild.channels.cache.get(rule.category_id);
          if (customCat && customCat.type === ChannelType.GuildCategory) {
            categoriesToCheck.push(customCat);
          }
        }
      }

      // Catégorie au nom du rôle
      const namedCat = guild.channels.cache.find(
        c => c.type === ChannelType.GuildCategory && c.name === categoryName
      );
      if (namedCat && !categoriesToCheck.some(c => c.id === namedCat.id)) {
        categoriesToCheck.push(namedCat);
      }

      for (const category of categoriesToCheck) {
        // Recherche STRICTEMENT le salon DONT CE MEMBRE EST LE PROPRIÉTAIRE (ownerId === member.id)
        const voiceChannel = guild.channels.cache.find(c => {
          if (c.type !== ChannelType.GuildVoice || c.parentId !== category.id) return false;
          const config = shared.tempVoiceChannels.get(c.id);
          if (config) return config.ownerId === member.id;
          const ow = c.permissionOverwrites.cache.get(member.id);
          return ow && ow.allow.has(PermissionFlagsBits.ManageChannels);
        });

        if (voiceChannel) {
          // CE MEMBRE EST LE PROPRIÉTAIRE ET IL A PERDU CE RÔLE -> Supprimer son salon !
          try {
            const oldName = voiceChannel.name;
            await voiceChannel.delete(`Perte du rôle ${categoryName} par le propriétaire ${member.user.tag}`);
            await removeActiveChannel(voiceChannel.id);
            shared.tempVoiceChannels.delete(voiceChannel.id);
            logger.debug(`[RoleVoiceSync] Salon vocal "${oldName}" supprimé de "${category.name}" car le propriétaire ${member.user.tag} a perdu le grade.`);
          } catch (err) {
            logger.error(`[RoleVoiceSync] Erreur suppression salon vocal "${voiceChannel.name}" dans "${category.name}" :`, err.message);
          }
        }
      }
    }
  } catch (error) {
    logger.error(`[RoleVoiceSync] Erreur lors de la synchronisation du membre ${member.user.tag} :`, error.stack || error.message);
  }
}

/**
 * Synchronise tous les membres d'une guilde et nettoie les catégories non-éligibles
 * @param {Guild} guild 
 * @param {boolean} [forceFetch=false]
 */
async function syncGuildVoiceChannels(guild, forceFetch = false) {
  const active = await hasRoleCategoryVoiceBehavior(guild);
  if (!active) return;

  const template = await getGuildSettings(guild.id);

  try {
    logger.debug(`[RoleVoiceSync] Début de la synchronisation globale pour "${guild.name}" (force: ${forceFetch})...`);

    // 1. Nettoyage des catégories non-éligibles (ex: "⚡")
    const allGuildCategories = guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory);
    for (const [catId, cat] of allGuildCategories) {
      const matchingRole = guild.roles.cache.find(r => r.name === cat.name);
      if (matchingRole && !isRoleEligible(matchingRole, template)) {
        const childChannels = guild.channels.cache.filter(c => c.parentId === cat.id);
        const hasMembers = childChannels.some(c => c.members && c.members.size > 0);
        if (hasMembers) {
          logger.debug(`[RoleVoiceSync] Catégorie "${cat.name}" non-éligible conservée car des membres y sont connectés.`);
          continue;
        }
        logger.debug(`[RoleVoiceSync] Nettoyage de la catégorie non-éligible "${cat.name}"...`);
        for (const [chanId, chan] of childChannels) {
          if (chan.members && chan.members.size > 0) continue;
          await removeActiveChannel(chan.id);
          shared.tempVoiceChannels.delete(chan.id);
          await chan.delete('Suppression catégorie rôle non-éligible').catch(() => {});
        }
        if (guild.channels.cache.filter(c => c.parentId === cat.id).size === 0) {
          await cat.delete('Suppression catégorie rôle non-éligible').catch(() => {});
        }
      }
    }

    // Réutiliser le cache sauf si forceFetch est activé ou si le cache est incomplet
    let members = guild.members.cache;
    const cacheRatio = guild.memberCount > 0 ? members.size / guild.memberCount : 0;

    if (forceFetch || cacheRatio < 0.8) {
      logger.debug(`[RoleVoiceSync] Fetch forcé/complet des membres pour "${guild.name}"...`);
      try {
        members = await guild.members.fetch();
      } catch (fetchErr) {
        const retryAfter = fetchErr?.rawError?.retry_after ?? fetchErr?.retry_after ?? 5;
        logger.warn(`[RoleVoiceSync] Rate-limit opcode 8 pour "${guild.name}" — attente ${retryAfter}s...`);
        await new Promise(r => setTimeout(r, retryAfter * 1000 + 500));
        members = await guild.members.fetch().catch(() => guild.members.cache);
      }
    } else {
      logger.debug(`[RoleVoiceSync] Cache complet (${members.size} membres) pour "${guild.name}" — pas de re-fetch.`);
    }

    for (const [, member] of members) {
      await syncMemberVoiceChannels(member);
    }
    logger.debug(`[RoleVoiceSync] Synchronisation terminée pour "${guild.name}" (${members.size} membres traités).`);
  } catch (error) {
    logger.error(`[RoleVoiceSync] Erreur synchronisation "${guild.name}" :`, error.message);
  }
}

/**
 * Gestionnaire de la suppression d'un rôle sur Discord
 * Supprime la catégorie et les salons associés à ce rôle
 * @param {Role} role 
 */
async function handleRoleDelete(role) {
  const guild = role.guild;
  const categoryName = role.name;

  try {
    const template = await getGuildSettings(guild.id);
    if (template?.settings?.role_voice?.rules) {
      const prevLength = template.settings.role_voice.rules.length;
      template.settings.role_voice.rules = template.settings.role_voice.rules.filter(r => r.role_id !== role.id);
      if (template.settings.role_voice.rules.length !== prevLength) {
        if (template.settings.role_voice_roles) {
          template.settings.role_voice_roles = template.settings.role_voice.rules.map(r => r.role_id);
        }
        await saveGuildSettings(guild.id, template).catch(() => {});
      }
    }

    const category = guild.channels.cache.find(
      c => c.type === ChannelType.GuildCategory && c.name === categoryName
    );

    if (category) {
      const childChannels = guild.channels.cache.filter(c => c.parentId === category.id);
      const hasMembers = childChannels.some(c => c.members && c.members.size > 0);
      if (hasMembers) {
        logger.debug(`[RoleVoiceSync] Catégorie "${categoryName}" conservée lors de la suppression du rôle car des membres y sont connectés.`);
        return;
      }
      logger.debug(`[RoleVoiceSync] Suppression de la catégorie "${categoryName}" suite à la suppression du rôle.`);
      for (const [chanId, channel] of childChannels) {
        if (channel.members && channel.members.size > 0) continue;
        await removeActiveChannel(channel.id);
        shared.tempVoiceChannels.delete(channel.id);
        await channel.delete(`Suppression du rôle ${categoryName}`).catch(() => {});
      }
      if (guild.channels.cache.filter(c => c.parentId === category.id).size === 0) {
        await category.delete(`Suppression du rôle ${categoryName}`).catch(() => {});
      }
    }
  } catch (err) {
    logger.error(`[RoleVoiceSync] Erreur lors de la suppression de la catégorie de rôle "${categoryName}" :`, err.message);
  }
}

module.exports = {
  syncMemberVoiceChannels,
  syncGuildVoiceChannels,
  hasRoleCategoryVoiceBehavior,
  isRoleEligible,
  handleRoleDelete,
  getTemplateHash
};
