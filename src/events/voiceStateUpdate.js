const { Events, ChannelType, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const logger = require('../utils/logger');
const shared = require('../shared');
const db = require('../data/db');
const { getGuildSettings } = require('../utils/guildSettingsCache');

const waitingRoomCooldowns = new Map();

/**
 * Enregistre l'événement voiceStateUpdate pour la gestion des salons vocaux temporaires automatiques
 */
function registerVoiceStateUpdate(client) {
  client.on(Events.VoiceStateUpdate, async (oldState, newState) => {
    const member = newState.member;
    if (!member) return;

    const oldChannelId = oldState.channelId;
    const newChannelId = newState.channelId;

    // Détection d'un changement de salon vocal
    if (oldChannelId !== newChannelId) {
      
      // ── SURVEILLANCE ANTI-HOP VOCAL (Sauts rapides de salons) ───────────────
      try {
        const { handleVoiceAntiHop } = require('../features/antiraid/chatAndVoiceSpam.service');
        handleVoiceAntiHop(oldState, newState, client).catch(() => {});
      } catch (_) {}
      
      // Restauration de la parole si l'utilisateur avait été muté par le bot (Mode Conférence)
      // et qu'il change pour un salon classique, un salon sans Mode Conférence actif ou se déconnecte.
      if (shared.botMutedUsers && shared.botMutedUsers.has(member.id)) {
        let isConf = false;
        if (newChannelId && shared.tempVoiceChannels.has(newChannelId)) {
          const conf = shared.tempVoiceChannels.get(newChannelId);
          if (conf.conferenceMode && member.id !== conf.ownerId) {
            isConf = true;
          }
        }
        if (!isConf) {
          try {
            if (newState.serverMute) {
              await newState.setMute(false, 'Restauration de la parole (fin du Mode Conférence)');
            }
          } catch (err) {}
          shared.botMutedUsers.delete(member.id);
          const { removeMutedUser } = require('../data/tempVoiceMute.db');
          removeMutedUser(client.user?.id, (newState.guild || oldState.guild).id, member.id).catch(() => {});
        }
      }

      // ─── ÉTAPE 1 : CONNEXION AU SALON DE CRÉATION ──────────────────────────
      if (newChannelId) {
        const newChannel = newState.channel;

        if (newChannel) {
          let joinedBehavior = null;
          let configuredCategoryParent = null;

          // 1. Priorité absolue : guild_channels_config (Cache L1)
          try {
            const { getGuildChannelsConfig } = require('../data/channels.db');
            const chCfg = await getGuildChannelsConfig(client.user?.id, newState.guild.id);
            if (chCfg?.tempvoice_generator_id && chCfg.tempvoice_generator_id === newChannelId) {
              joinedBehavior = 'create_vocale';
            }
            if (chCfg?.tempvoice_category_id && newState.guild.channels.cache.has(chCfg.tempvoice_category_id)) {
              configuredCategoryParent = chCfg.tempvoice_category_id;
            }
          } catch (_) {}

          // 2. Recherche dans le template de guilde
          if (!joinedBehavior) {
            const template = await getGuildSettings(newState.guild.id);
            if (template) {
              for (const category of template.categories || []) {
                for (const channel of category.channels || []) {
                  if (channel.type !== 'voice') continue;
                  const nameNorm = (str) => str.toLowerCase().replace(/[^a-z0-9\u00C0-\u024F\u4E00-\u9FFF]/g, '');
                  const matchById = channel.discordId && channel.discordId === newChannelId;
                  const matchByName = channel.name === newChannel.name;
                  const matchByNorm = nameNorm(channel.name) === nameNorm(newChannel.name);
                  if (matchById || matchByName || matchByNorm) {
                    joinedBehavior = channel.behavior;
                    break;
                  }
                }
                if (joinedBehavior) break;
              }
            }
          }

          // Fallback : mots-clés courants de salon de création vocal
          if (!joinedBehavior) {
            const creationKeywords = ['créer', 'create', 'creer', 'créer-vocal', 'créer vocal', 'new vocal', 'nouveau vocal'];
            const nameLow = newChannel.name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
            if (creationKeywords.some(kw => nameLow.includes(kw.normalize('NFD').replace(/[\u0300-\u036f]/g, '')))) {
              joinedBehavior = 'create_vocale';
            }
          }

          // 1a. Comportement standard : create_vocale
          if (joinedBehavior === 'create_vocale') {
            logger.debug(`[TempVoice] ${member.user.tag} a rejoint le salon de création détecté ("${newChannel.name}")`);

            try {
              const tempChannelName = `Salon de ${member.displayName}`;

              const { getUserPlanLevel, getUserDefaultPreset } = require('../utils/tempVoiceManager');
              const plan = await getUserPlanLevel(newState.client, member.id, newState.guild);
              const defaultPreset = await getUserDefaultPreset(newState.guild.id, member.id);

              const activeLocked = defaultPreset ? (defaultPreset.locked === 1) : false;
              const activeHidden = defaultPreset ? (defaultPreset.hidden === 1) : false;
              const activeLimit = defaultPreset ? defaultPreset.user_limit : 0;
              const activeBitrate = defaultPreset ? defaultPreset.bitrate : 64000;
              const activeRegion = defaultPreset ? defaultPreset.rtc_region : 'auto';
              const nameToUse = (defaultPreset && defaultPreset.channel_name) ? defaultPreset.channel_name : tempChannelName;

              const initialWhitelist = new Set([member.id]);
              if (defaultPreset && defaultPreset.whitelist) {
                try {
                  const wlArr = typeof defaultPreset.whitelist === 'string' ? JSON.parse(defaultPreset.whitelist) : defaultPreset.whitelist;
                  if (Array.isArray(wlArr)) {
                    wlArr.forEach(id => initialWhitelist.add(id));
                  }
                } catch (e) {}
              }

              const everyoneAllow = activeHidden ? [] : [PermissionFlagsBits.ViewChannel];
              const everyoneDeny = [];
              if (activeLocked) everyoneDeny.push(PermissionFlagsBits.Connect);
              if (activeHidden) everyoneDeny.push(PermissionFlagsBits.ViewChannel);

              const permissionOverwrites = [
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
                  id: newState.guild.roles.everyone.id,
                  allow: everyoneAllow,
                  deny: everyoneDeny
                }
              ];

              for (const wlId of initialWhitelist) {
                if (wlId !== member.id) {
                  permissionOverwrites.push({
                    id: wlId,
                    allow: [
                      PermissionFlagsBits.ViewChannel,
                      PermissionFlagsBits.Connect,
                      PermissionFlagsBits.Speak,
                      PermissionFlagsBits.UseVAD
                    ]
                  });
                }
              }

              // Calculer la position tout en bas de la catégorie cible
              const targetParentId = configuredCategoryParent || newChannel.parentId;
              const siblings = targetParentId
                ? newState.guild.channels.cache.filter(c => c.parentId === targetParentId)
                : null;
              const bottomPosition = siblings && siblings.size > 0
                ? Math.max(...siblings.map(c => c.position)) + 1
                : undefined;

              // Création du salon vocal temporaire dans la même catégorie (Position prioritaire si Gold)
              const tempChannel = await newState.guild.channels.create({
                name: nameToUse,
                type: ChannelType.GuildVoice,
                parent: targetParentId, // Catégorie configurée ou même catégorie
                position: plan === 'gold' ? 0 : bottomPosition,
                userLimit: activeLimit,
                bitrate: activeBitrate,
                rtcRegion: activeRegion === 'auto' ? null : activeRegion,
                permissionOverwrites: permissionOverwrites,
                reason: `Salon vocal temporaire créé par ${member.user.tag}`
              });

              logger.info(`[TempVoice] Salon "${tempChannelName}" créé avec succès`);

              // Initialiser la configuration complète du salon temporaire
              const configData = {
                ownerId: member.id,
                plan: plan, // Enregistrer le grade
                locked: activeLocked,
                hidden: activeHidden,
                limit: activeLimit,
                whitelist: initialWhitelist,
                blacklist: new Set(),
                conferenceMode: false,
                allowedSpeakers: new Set(initialWhitelist),
                logs: [defaultPreset ? `Salon créé et preset "${defaultPreset.preset_name}" appliqué automatiquement` : `Salon créé par ${member.user.tag}`],
                status: "",
                rtcRegion: activeRegion,
                bitrate: activeBitrate,
                panelMessageId: null
              };
              shared.tempVoiceChannels.set(tempChannel.id, configData);

              const { addActiveChannel } = require('../utils/tempVoiceManager');
              await addActiveChannel(newState.guild.id, tempChannel.id, member.id);

              // Déplacer immédiatement l'utilisateur dans son nouveau salon (auto-moov)
              await newState.setChannel(tempChannel);
              logger.debug(`[TempVoice] Déplacement automatique de ${member.user.tag} réussi`);

              // Envoyer le panneau de contrôle dans le salon textuel du vocal
              const { sendControlPanel } = require('../utils/tempVoiceManager');
              await sendControlPanel(tempChannel, member);

            } catch (error) {
              logger.error(`[TempVoice] Erreur lors de la création ou du déplacement :`, error.message);
            }
          }

          // 1b. Nouveau comportement : role_category_voice
          else if (joinedBehavior === 'role_category_voice') {
            logger.debug(`[TempVoice] ${member.user.tag} a rejoint le salon de création par rôle ("${newChannel.name}")`);

            try {
              // Récupérer le rôle le plus élevé du membre (excluant @everyone)
              const { isRoleEligible } = require('../utils/roleVoiceSync');
              const targetRole = member.roles.cache
                .filter(r => r.id !== newState.guild.roles.everyone.id && !r.managed && isRoleEligible(r))
                .sort((a, b) => b.position - a.position)
                .first();

              // Trouver la position la plus basse pour la placer tout en bas
              const categories = newState.guild.channels.cache.filter(c => c.type === ChannelType.GuildCategory);
              const maxPos = categories.reduce((max, cat) => cat.position > max ? cat.position : max, 0);

              // Vérifier si une catégorie spécifique est configurée pour ce rôle dans botconfig
              let category = null;
              if (targetRole) {
                const { getGuildSettings } = require('../utils/guildSettingsCache');
                const tSettings = await getGuildSettings(newState.guild.id);
                if (tSettings?.settings?.role_voice?.rules) {
                  const matchedRule = tSettings.settings.role_voice.rules.find(r => r.role_id === targetRole.id);
                  if (matchedRule?.category_id) {
                    category = newState.guild.channels.cache.get(matchedRule.category_id);
                    if (category && category.type !== ChannelType.GuildCategory) {
                      category = null;
                    }
                  }
                }
              }

              const categoryName = targetRole ? targetRole.name : "Salons Vocaux";

              // Trouver ou créer la catégorie si non trouvée
              if (!category) {
                category = newState.guild.channels.cache.find(
                  c => c.type === ChannelType.GuildCategory && c.name === categoryName
                );
              }

              if (!category) {
                logger.debug(`[TempVoice] Création de la catégorie "${categoryName}" tout en bas (position ${maxPos + 1})`);
                category = await newState.guild.channels.create({
                  name: categoryName,
                  type: ChannelType.GuildCategory,
                  position: maxPos + 1,
                  reason: `Catégorie créée pour le rôle ${targetRole ? targetRole.name : 'sans rôle'}`
                });
              }

              // S'assurer que le salon "⏳・Salle d'attente" existe tout en haut de la catégorie
              const { getOrCreateWaitingRoom } = require('../utils/tempVoiceManager');
              await getOrCreateWaitingRoom(category).catch(() => {});

              const { getUserPlanLevel, getUserDefaultPreset } = require('../utils/tempVoiceManager');
              const plan = await getUserPlanLevel(newState.client, member.id, newState.guild);
              const defaultPreset = await getUserDefaultPreset(newState.guild.id, member.id);

              const activeLocked = defaultPreset ? (defaultPreset.locked === 1) : true; // locked by default for role channels
              const activeHidden = defaultPreset ? (defaultPreset.hidden === 1) : false;
              const activeLimit = defaultPreset ? defaultPreset.user_limit : 0;
              const activeBitrate = defaultPreset ? defaultPreset.bitrate : 64000;
              const activeRegion = defaultPreset ? defaultPreset.rtc_region : 'auto';
              const tempChannelName = member.displayName;
              const nameToUse = (defaultPreset && defaultPreset.channel_name) ? defaultPreset.channel_name : tempChannelName;

              const initialWhitelist = new Set([member.id]);
              if (defaultPreset && defaultPreset.whitelist) {
                try {
                  const wlArr = typeof defaultPreset.whitelist === 'string' ? JSON.parse(defaultPreset.whitelist) : defaultPreset.whitelist;
                  if (Array.isArray(wlArr)) {
                    wlArr.forEach(id => initialWhitelist.add(id));
                  }
                } catch (e) {}
              }

              const everyoneAllow = [PermissionFlagsBits.Connect];
              if (!activeHidden) everyoneAllow.push(PermissionFlagsBits.ViewChannel);
              const everyoneDeny = [];
              if (activeHidden) everyoneDeny.push(PermissionFlagsBits.ViewChannel);

              const permissionOverwrites = [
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
                  id: newState.guild.roles.everyone.id,
                  allow: everyoneAllow,
                  deny: everyoneDeny
                }
              ];

              for (const wlId of initialWhitelist) {
                if (wlId !== member.id) {
                  permissionOverwrites.push({
                    id: wlId,
                    allow: [
                      PermissionFlagsBits.ViewChannel,
                      PermissionFlagsBits.Connect,
                      PermissionFlagsBits.Speak,
                      PermissionFlagsBits.UseVAD
                    ]
                  });
                }
              }

              // Calculer la position tout en bas de la catégorie
              const catSiblings = newState.guild.channels.cache.filter(c => c.parentId === category.id);
              const catBottomPosition = catSiblings.size > 0
                ? Math.max(...catSiblings.map(c => c.position)) + 1
                : undefined;

              // Création du salon vocal dans cette catégorie (Position prioritaire si Gold)
              const tempChannel = await newState.guild.channels.create({
                name: nameToUse,
                type: ChannelType.GuildVoice,
                parent: category.id,
                position: plan === 'gold' ? 0 : catBottomPosition,
                userLimit: activeLimit,
                bitrate: activeBitrate,
                rtcRegion: activeRegion === 'auto' ? null : activeRegion,
                permissionOverwrites: permissionOverwrites,
                reason: `Salon vocal par rôle permanent créé par ${member.user.tag}`
              });

              logger.info(`[TempVoice] Salon permanent par rôle "${tempChannelName}" créé dans "${categoryName}"`);

              // Initialiser la configuration complète du salon temporaire
              const configData = {
                ownerId: member.id,
                plan: plan, // Enregistrer le grade
                locked: activeLocked,
                hidden: activeHidden,
                limit: activeLimit,
                whitelist: initialWhitelist,
                blacklist: new Set(),
                conferenceMode: false,
                allowedSpeakers: new Set(initialWhitelist),
                logs: [defaultPreset ? `Salon créé et preset "${defaultPreset.preset_name}" appliqué automatiquement` : `Salon de rôle créé par ${member.user.tag}`],
                status: "",
                rtcRegion: activeRegion,
                bitrate: activeBitrate,
                panelMessageId: null,
                isPermanent: true
              };
              shared.tempVoiceChannels.set(tempChannel.id, configData);

              const { addActiveChannel } = require('../utils/tempVoiceManager');
              await addActiveChannel(newState.guild.id, tempChannel.id, member.id);

              // Déplacer l'utilisateur
              await newState.setChannel(tempChannel);
              logger.debug(`[TempVoice] Déplacement de ${member.user.tag} dans son salon par rôle permanent réussi`);

              // Envoyer le panneau de contrôle dans le salon textuel du vocal
              const { sendControlPanel } = require('../utils/tempVoiceManager');
              await sendControlPanel(tempChannel, member);

            } catch (error) {
              logger.error(`[TempVoice] Erreur lors du traitement role_category_voice :`, error.stack || error.message);
            }
          }
        }
      }

      // ─── ÉTAPE 1.5 : MODÉRATION ET RÈGLES D'ENTRÉE DU SALON ACTIF ──────────
      if (newChannelId && shared.tempVoiceChannels.has(newChannelId)) {
        const config = shared.tempVoiceChannels.get(newChannelId);
        const newChannel = newState.channel;

        if (newChannel && member && !member.user.bot && member.id !== config.ownerId) {
          // 1. Blacklist
          if (config.blacklist && config.blacklist.has(member.id)) {
            logger.info(`[TempVoice] Connexion refusée : ${member.user.tag} est sur la blacklist du salon.`);
            try {
              await newState.disconnect('Blacklisté de ce salon');
            } catch (err) {
              logger.error(`[TempVoice] Impossible d'expulser le membre blacklisté :`, err.message);
            }
            return;
          }

          // 2. Salon Verrouillé (Salle d'attente)
          const isWhitelisted = config.whitelist && config.whitelist.has(member.id);
          if (config.locked && !isWhitelisted) {
            logger.info(`[TempVoice] ${member.user.tag} a tenté de rejoindre le salon verrouillé "${newChannel.name}". Redirection vers la salle d'attente...`);

            let waitingRoom = null;
            if (newChannel.parent) {
              const { getOrCreateWaitingRoom } = require('../utils/tempVoiceManager');
              waitingRoom = await getOrCreateWaitingRoom(newChannel.parent);
            }

            if (waitingRoom) {
              try {
                await newState.setChannel(waitingRoom, 'Redirection automatique vers la salle d\'attente');
              } catch (err) {
                logger.warn(`[TempVoice] Impossible de déplacer ${member.user.tag} vers la salle d'attente :`, err.message);
              }
            } else {
              try {
                await newState.disconnect('Salon verrouillé');
              } catch (_) {}
              return;
            }

            // Anti-spam pour la notification au propriétaire (15 secondes par utilisateur)
            const requestKey = `${newChannel.id}:${member.id}`;
            const lastReq = waitingRoomCooldowns.get(requestKey) || 0;
            const now = Date.now();

            if (now - lastReq > 15000) {
              waitingRoomCooldowns.set(requestKey, now);

              try {
                const row = new ActionRowBuilder().addComponents(
                  new ButtonBuilder()
                    .setCustomId(`tempvoice_wa_accept:${newChannel.id}:${member.id}`)
                    .setLabel('Accepter')
                    .setStyle(ButtonStyle.Success)
                    .setEmoji('✅'),
                  new ButtonBuilder()
                    .setCustomId(`tempvoice_wa_refuse:${newChannel.id}:${member.id}`)
                    .setLabel('Refuser')
                    .setStyle(ButtonStyle.Danger)
                    .setEmoji('❌')
                );

                const requestMsg = await newChannel.send({
                  content: `🔔 <@${config.ownerId}>, **<@${member.id}>** (\`${member.displayName}\`) souhaite rejoindre votre salon vocal !\n*Souhaitez-vous l'accepter ?*`,
                  components: [row]
                });

                // Suppression automatique du message au bout de 5 minutes
                setTimeout(async () => {
                  try {
                    await requestMsg.delete().catch(() => {});
                  } catch (_) {}
                }, 5 * 60 * 1000);

              } catch (err) {
                logger.error(`[TempVoice] Erreur envoi message salle d'attente dans "${newChannel.name}" :`, err.message);
              }
            }

            return;
          }

          // 3. Mode Conférence (Mute automatique des auditeurs)
          const needsMute = !!config.conferenceMode;
          if (needsMute) {
            try {
              // Muter l'utilisateur (Mode Conférence actif)
              await newState.setMute(true, 'Mode Conférence actif');
              if (shared.botMutedUsers) {
                shared.botMutedUsers.add(member.id);
              }
              const { addMutedUser } = require('../data/tempVoiceMute.db');
              addMutedUser(client.user?.id, newState.guild.id, member.id, newChannelId).catch(() => {});
            } catch (err) {
              logger.error(`[TempVoice] Erreur lors du mute du membre :`, err.message);
            }
          }
        }
      }

      // ─── ÉTAPE 2 : DÉCONNEXION OU ABANDON D'UN SALON TEMPORAIRE ──────────────
      if (oldChannelId) {
        if (shared.tempVoiceChannels.has(oldChannelId)) {
          const config = shared.tempVoiceChannels.get(oldChannelId);
          const oldChannel = oldState.channel;

          // Retrait automatique si invité temporaire accepté depuis la Salle d'attente
          if (member.id !== config.ownerId && config.temporaryGuests && config.temporaryGuests.has(member.id)) {
            config.temporaryGuests.delete(member.id);
            if (config.whitelist) {
              config.whitelist.delete(member.id);
            }
            if (oldChannel) {
              try {
                await oldChannel.permissionOverwrites.delete(member.id).catch(() => {});
              } catch (_) {}
            }
            logger.debug(`[TempVoice] Invité temporaire ${member.user.tag} retiré du salon "${oldChannel?.name || oldChannelId}" suite à son départ.`);
          }

          // Si le salon est désormais vide et n'est PAS un salon permanent de rôle
          if (oldChannel && oldChannel.members.size === 0 && !config?.isPermanent) {
            logger.debug(`[TempVoice] Le salon temporaire "${oldChannel.name}" est vide, suppression...`);
            
            try {
              const parentId = oldChannel.parentId;
              await oldChannel.delete('Salon temporaire vide');
              shared.tempVoiceChannels.delete(oldChannelId);
              const { removeActiveChannel } = require('../utils/tempVoiceManager');
              await removeActiveChannel(oldChannelId);
              const { removeMutedUsersForChannel } = require('../data/tempVoiceMute.db');
              removeMutedUsersForChannel(oldChannelId).catch(() => {});
              logger.info(`[TempVoice] Salon temporaire "${oldChannel.name}" supprimé`);

              // Si la catégorie parent existe et est désormais vide, et que ce n'est PAS une catégorie de rôle
              if (parentId) {
                const parentCategory = oldState.guild.channels.cache.get(parentId);
                if (parentCategory && parentCategory.type === ChannelType.GuildCategory) {
                  // Récupérer les salons restants dans cette catégorie (excluant le salon supprimé)
                  const remainingChannels = oldState.guild.channels.cache.filter(
                    c => c.parentId === parentId && c.id !== oldChannelId
                  );

                  if (remainingChannels.size === 0) {
                    // Si le nom de la catégorie correspond à un rôle du serveur, on la garde (permanente)
                    // Sinon, si c'est une catégorie vide ordinaire qui n'a pas de rôle associé, on peut la supprimer
                    const roleExists = oldState.guild.roles.cache.some(r => r.name === parentCategory.name);
                    if (!roleExists && parentCategory.name !== "Salons Vocaux") {
                      logger.debug(`[TempVoice] La catégorie parent "${parentCategory.name}" est vide, suppression...`);
                      await parentCategory.delete('Catégorie parent temporaire vide');
                      logger.info(`[TempVoice] Catégorie parent "${parentCategory.name}" supprimée`);
                    }
                  }
                }
              }
            } catch (error) {
              logger.error(`[TempVoice] Impossible de supprimer le salon temporaire vide :`, error.message);
            }
          }
        }
      }

    }
  });
}

module.exports = registerVoiceStateUpdate;
