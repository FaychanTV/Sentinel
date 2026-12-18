// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : CONFIGURATION ANTI-RAID & DÉFENSE ACTIVE V2 (/BOTCONFIG)
//  Interface à 5 onglets avec ComponentRouter et persistance MySQL immédiate
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder,
  RoleSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  UserSelectMenuBuilder,
  ChannelType,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
  MessageFlags
} = require('discord.js');
const router = require('../../core/router');
const logger = require('../../utils/logger');
const { getAntiRaidConfig, updateAntiRaidConfig } = require('../../data/antiraid.db');

// Onglet actif par serveur (guildId -> 'general'|'filters'|'antispam'|'antinuke'|'whitelist')
const activeConfigTabs = new Map();

/**
 * Génère le payload d'affichage de la configuration Anti-Raid
 * 
 * @param {import('discord.js').Guild} guild 
 * @param {string} botId 
 * @param {string} [tabOverride] 
 * @returns {Promise<Object>} Payload Discord
 */
async function generateAntiRaidConfigPayload(guild, botIdOrTab = null, tabOverride = null) {
  let botId = botIdOrTab;
  let currentTab = tabOverride;

  const validTabs = ['general', 'filters', 'antispam', 'antinuke', 'whitelist'];
  if (typeof botIdOrTab === 'string' && validTabs.includes(botIdOrTab.toLowerCase())) {
    currentTab = botIdOrTab.toLowerCase();
    botId = guild?.client?.user?.id || '';
  } else if (!botId) {
    botId = guild?.client?.user?.id || '';
  }

  currentTab = currentTab || activeConfigTabs.get(guild.id) || 'general';
  activeConfigTabs.set(guild.id, currentTab);

  const config = await getAntiRaidConfig(botId, guild.id);

  const container = { type: 17, components: [] };

  // ── EN-TÊTE PRINCIPAL ──────────────────────────────────────────────────────
  const isGlobalOn = config.enabled === 1;
  container.components.push({
    type: 10,
    content:
      `🛡️ **CENTRE ANTI-RAID & DÉFENSE ACTIVE V2 — ${guild.name.toUpperCase()}**\n\n` +
      `• **Statut Global du Bouclier :** ${isGlobalOn ? '🟢 **ARMÉ & ACTIF**' : '🔴 **DÉSACTIVÉ**'}\n` +
      `• **Onglet Actuel :** \`${currentTab.toUpperCase()}\`\n` +
      `*Configurez les contre-mesures automatiques en temps réel pour sécuriser votre serveur.*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── LIGNE DE NAVIGATION PAR ONGLETS (5 ONGLETS) ─────────────────────────────
  const tabRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:antiraid:tab:general')
      .setLabel('1. Arrivées')
      .setStyle(currentTab === 'general' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🚪'),
    new ButtonBuilder()
      .setCustomId('botconfig:antiraid:tab:filters')
      .setLabel('2. Filtres & Captcha')
      .setStyle(currentTab === 'filters' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🔐'),
    new ButtonBuilder()
      .setCustomId('botconfig:antiraid:tab:antispam')
      .setLabel('3. Anti-Spam')
      .setStyle(currentTab === 'antispam' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('💬'),
    new ButtonBuilder()
      .setCustomId('botconfig:antiraid:tab:antinuke')
      .setLabel('4. Anti-Nuke')
      .setStyle(currentTab === 'antinuke' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('💣'),
    new ButtonBuilder()
      .setCustomId('botconfig:antiraid:tab:whitelist')
      .setLabel('5. Whitelist & Alertes')
      .setStyle(currentTab === 'whitelist' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('📋')
  );
  container.components.push(tabRow.toJSON());
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── CONTENU DÉTAILLÉ DE L'ONGLET SÉLECTIONNÉ ─────────────────────────────────

  if (currentTab === 'general') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 1 : GÉNÉRAL & ANTI-JOIN RAID
    // ══════════════════════════════════════════════════════════════════════════
    const isJoinRaidOn = config.join_raid_enabled === 1;
    const isPauseOn = config.auto_pause_invites === 1;
    const isElevateOn = config.auto_elevate_verification === 1;

    container.components.push({
      type: 10,
      content:
        `### 🚪 Protection des Arrivées & Vagues de Raid\n` +
        `• **Anti-Join Raid :** ${isJoinRaidOn ? '🟢 Actif' : '🔴 Inactif'}\n` +
        `• **Seuil de déclenchement :** \`${config.join_max_count} arrivées\` en \`${config.join_window_sec} secondes\`\n` +
        `• **Action contre les arrivants :** \`${config.join_action.toUpperCase()}\`\n` +
        `• **Pause native des invitations :** ${isPauseOn ? `🟢 Oui (${config.pause_duration_min} min)` : '🔴 Non'}\n` +
        `• **Élévation de vérification :** ${isElevateOn ? '🟢 Oui (VeryHigh)' : '🔴 Non'}\n` +
        `• **Fin auto d'état de crise :** \`${config.raid_cooldown_min || 10} minute(s)\``
    });

    const actionSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_join_action')
      .setPlaceholder('Choisir l\'action appliquée en cas de raid...')
      .addOptions([
        { label: 'Expulser (Kick)', value: 'kick', default: config.join_action === 'kick' },
        { label: 'Bannir (Ban 24h)', value: 'ban', default: config.join_action === 'ban' },
        { label: 'Mettre en Quarantaine', value: 'quarantine', default: config.join_action === 'quarantine' },
        { label: 'Timeout (10 minutes)', value: 'timeout', default: config.join_action === 'timeout' }
      ]);

    const toggleRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:enabled')
        .setLabel(isGlobalOn ? 'Désactiver Bouclier' : 'Activer Bouclier')
        .setStyle(isGlobalOn ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(isGlobalOn ? '🛑' : '🟢'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:join_raid_enabled')
        .setLabel(isJoinRaidOn ? 'Couper Anti-Join' : 'Activer Anti-Join')
        .setStyle(isJoinRaidOn ? ButtonStyle.Secondary : ButtonStyle.Success),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:auto_pause_invites')
        .setLabel(isPauseOn ? 'Pause Invites: ON' : 'Pause Invites: OFF')
        .setStyle(isPauseOn ? ButtonStyle.Primary : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:auto_elevate_verification')
        .setLabel(isElevateOn ? 'Élévation: ON' : 'Élévation: OFF')
        .setStyle(isElevateOn ? ButtonStyle.Primary : ButtonStyle.Secondary)
    );

    const configBtnRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:join_thresholds')
        .setLabel('Modifier Seuils & Délais')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⚙️'),
      new ButtonBuilder()
        .setCustomId('btn_config_main_menu')
        .setLabel('Retour')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(new ActionRowBuilder().addComponents(actionSelect).toJSON());
    container.components.push(toggleRow.toJSON());
    container.components.push(configBtnRow.toJSON());

  } else if (currentTab === 'filters') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 2 : FILTRES DE COMPTES & CAPTCHA VISUEL
    // ══════════════════════════════════════════════════════════════════════════
    const qRole = config.quarantine_role_id ? `<@&${config.quarantine_role_id}>` : '`Aucun`';
    const vRole = config.verified_role_id ? `<@&${config.verified_role_id}>` : '`Aucun`';
    const cChan = config.captcha_channel_id ? `<#${config.captcha_channel_id}>` : '`MP ou Salon par défaut`';

    container.components.push({
      type: 10,
      content:
        `### 🔐 Filtres des Nouveaux Comptes & Captcha Visuel\n` +
        `• **Âge minimum du compte :** \`${config.min_account_age_days} jour(s)\` *(0 = désactivé)*\n` +
        `• **Bloquer avatar par défaut :** ${config.block_default_avatar ? '🟢 Oui' : '🔴 Non'}\n` +
        `• **Bloquer liens discord dans le pseudo :** ${config.block_invite_username ? '🟢 Oui' : '🔴 Non'}\n` +
        `• **Détection de similarité de pseudos :** ${config.similar_name_detection ? '🟢 Oui' : '🔴 Non'}\n` +
        `• **Action compte suspect :** \`${(config.suspicious_action || 'captcha').toUpperCase()}\`\n` +
        `• **Mode Captcha :** \`${(config.captcha_mode || 'smart').toUpperCase()}\` *(Délai: ${config.captcha_timeout_sec || 180}s | Essais: ${config.captcha_attempts || 3} | Échec: ${(config.captcha_fail_action || 'kick').toUpperCase()})*\n` +
        `• **Livraison Captcha :** \`${config.captcha_delivery || 'channel_or_dm'}\`\n` +
        `• **Rôle Quarantaine :** ${qRole} | **Rôle Vérifié :** ${vRole}\n` +
        `• **Salon Captcha :** ${cChan}`
    });

    const captchaModeSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_captcha_mode')
      .setPlaceholder('Choisir le mode d\'activation du Captcha...')
      .addOptions([
        { label: 'Smart (Recommandé: suspects & vagues de raid)', value: 'smart', default: config.captcha_mode === 'smart' },
        { label: 'Always (100% des arrivants doivent valider)', value: 'always', default: config.captcha_mode === 'always' },
        { label: 'Off (Désactiver complètement le Captcha)', value: 'off', default: config.captcha_mode === 'off' }
      ]);

    const suspiciousActionSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_suspicious_action')
      .setPlaceholder('Action si compte suspect (si Captcha OFF)...')
      .addOptions([
        { label: 'Captcha (Défi visuel)', value: 'captcha', default: config.suspicious_action === 'captcha' },
        { label: 'Expulser (Kick)', value: 'kick', default: config.suspicious_action === 'kick' },
        { label: 'Bannir (Ban 24h)', value: 'ban', default: config.suspicious_action === 'ban' },
        { label: 'Quarantaine', value: 'quarantine', default: config.suspicious_action === 'quarantine' }
      ]);

    const deliverySelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_captcha_delivery')
      .setPlaceholder('Mode d\'envoi du Captcha...')
      .addOptions([
        { label: 'Salon dédié sinon MP (Défaut)', value: 'channel_or_dm', default: (config.captcha_delivery || 'channel_or_dm') === 'channel_or_dm' },
        { label: 'Salon dédié uniquement', value: 'channel_only', default: config.captcha_delivery === 'channel_only' },
        { label: 'Message Privé (MP) uniquement', value: 'dm_only', default: config.captcha_delivery === 'dm_only' }
      ]);

    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_captcha_channel')
      .setPlaceholder('Sélectionner le salon textuel du Captcha...')
      .setChannelTypes([ChannelType.GuildText]);

    const qRoleSelect = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_quarantine_role')
      .setPlaceholder('Sélectionner le rôle de Quarantaine...');

    const vRoleSelect = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_verified_role')
      .setPlaceholder('Sélectionner le rôle Vérifié (post-captcha)...');

    const toggleRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:account_age')
        .setLabel('Âge Min')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⏳'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:captcha_settings')
        .setLabel('Options Captcha')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔐'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:block_default_avatar')
        .setLabel(config.block_default_avatar ? 'Sans Avatar: BLOQUÉ' : 'Sans Avatar: OK')
        .setStyle(config.block_default_avatar ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:block_invite_username')
        .setLabel(config.block_invite_username ? 'Anti-Pub Pseudo: OUI' : 'Anti-Pub Pseudo: NON')
        .setStyle(config.block_invite_username ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:similar_name_detection')
        .setLabel(config.similar_name_detection ? 'Similarité: OUI' : 'Similarité: NON')
        .setStyle(config.similar_name_detection ? ButtonStyle.Success : ButtonStyle.Secondary)
    );

    container.components.push(new ActionRowBuilder().addComponents(captchaModeSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(suspiciousActionSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(deliverySelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(qRoleSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(vRoleSelect).toJSON());
    container.components.push(toggleRow.toJSON());

  } else if (currentTab === 'antispam') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 3 : ANTI-SPAM TEXTE, ANTI-LIEN, MENTIONS & ANTI-HOP VOCAL
    // ══════════════════════════════════════════════════════════════════════════
    const isAntiSpamOn = config.antispam_enabled === 1;
    const isVoiceAntiHopOn = config.voice_antihop_enabled === 1;
    const ignoredList = (config.ignored_channels || []).map(id => `<#${id}>`).join(', ') || '*Aucun*';

    container.components.push({
      type: 10,
      content:
        `### 💬 Anti-Spam Comportemental, Anti-Lien & Vocal\n` +
        `• **Anti-Spam Texte :** ${isAntiSpamOn ? '🟢 Actif' : '🔴 Inactif'} *(Sanction: \`${(config.antispam_action || 'timeout').toUpperCase()}\` ${config.antispam_timeout_min || 10}m)*\n` +
        `• **Vélocité :** max \`${config.max_msgs_window} msgs\` / \`${config.msgs_window_sec}s\` | **Multi-Salons :** max \`${config.max_cross_channels}\` / 6s\n` +
        `• **Contenu :** Similarité \`${config.similarity_percent}%\` | Emojis \`${config.max_emojis}\` | Lignes \`${config.max_lines}\` | Mentions \`${config.max_mentions || 5}\`\n` +
        `• **Anti-Lien :** \`${(config.antilink_mode || 'off').toUpperCase()}\` *(Action: \`${(config.antilink_action || 'delete').toUpperCase()}\`)*\n` +
        `• **Anti-Hop Vocal :** ${isVoiceAntiHopOn ? '🟢 Actif' : '🔴 Inactif'} *(max \`${config.voice_max_hops} sauts\` / ${config.voice_antihop_window_sec || 10}s → ${config.voice_antihop_timeout_min || 5}m)*\n` +
        `• **Salons/Catégories ignorés :** ${ignoredList}`
    });

    const spamActionSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_antispam_action')
      .setPlaceholder('Sanction Anti-Spam Texte...')
      .addOptions([
        { label: 'Timeout (Durée configurable)', value: 'timeout', default: (config.antispam_action || 'timeout') === 'timeout' },
        { label: 'Escalade (Warn -> Timeout -> Kick)', value: 'warn_escalate', default: config.antispam_action === 'warn_escalate' },
        { label: 'Expulser (Kick)', value: 'kick', default: config.antispam_action === 'kick' },
        { label: 'Bannir (Ban)', value: 'ban', default: config.antispam_action === 'ban' },
        { label: 'Quarantaine', value: 'quarantine', default: config.antispam_action === 'quarantine' }
      ]);

    const antiLinkSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_antilink_mode')
      .setPlaceholder('Mode Anti-Lien...')
      .addOptions([
        { label: 'Désactivé (Off)', value: 'off', default: (config.antilink_mode || 'off') === 'off' },
        { label: 'Invitations Discord uniquement', value: 'invites', default: config.antilink_mode === 'invites' },
        { label: 'Tous les liens (All)', value: 'all', default: config.antilink_mode === 'all' },
        { label: 'Préfixes personnalisés (Custom)', value: 'custom', default: config.antilink_mode === 'custom' }
      ]);

    const ignoredChanSelect = new ChannelSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:toggle_ignored_channel')
      .setPlaceholder('Ajouter/Retirer un salon ou catégorie ignoré(e)...')
      .setChannelTypes([ChannelType.GuildText, ChannelType.GuildCategory]);

    const toggleRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antispam_enabled')
        .setLabel(isAntiSpamOn ? 'Anti-Spam: ON' : 'Anti-Spam: OFF')
        .setStyle(isAntiSpamOn ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:voice_antihop_enabled')
        .setLabel(isVoiceAntiHopOn ? 'Anti-Hop: ON' : 'Anti-Hop: OFF')
        .setStyle(isVoiceAntiHopOn ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:antilink_settings')
        .setLabel('Config Anti-Lien')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔗')
    );

    const configBtnRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:spam_velocity')
        .setLabel('Vélocité & Durée')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⚡'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:spam_content')
        .setLabel('Contenu & Mentions')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📝'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:voice_hops')
        .setLabel('Sauts Vocaux')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🎙️'),
      new ButtonBuilder()
        .setCustomId('btn_config_main_menu')
        .setLabel('Retour')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(new ActionRowBuilder().addComponents(spamActionSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(antiLinkSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(ignoredChanSelect).toJSON());
    container.components.push(toggleRow.toJSON());
    container.components.push(configBtnRow.toJSON());

  } else if (currentTab === 'antinuke') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 4 : ANTI-NUKE V2 & AUTO-HEAL
    // ══════════════════════════════════════════════════════════════════════════
    const isAntiNukeOn = config.antinuke_enabled === 1;
    const isRestoreChanOn = config.auto_restore_channels === 1;
    const isRestoreRolesOn = config.auto_restore_roles === 1;
    const isBlockBotsOn = config.antinuke_block_bots === 1;
    const isBlockWebhooksOn = config.antinuke_block_webhooks === 1;
    const isProtectMemberRoles = config.antinuke_protect_member_roles !== 0;
    const isProtectGuildUpdate = config.antinuke_protect_guild_update !== 0;
    const isProtectEmojis = config.antinuke_protect_emojis !== 0;
    const limits = config.antinuke_limits || {};

    container.components.push({
      type: 10,
      content:
        `### 💣 Bouclier Anti-Nuke V2 & Auto-Heal (WebSocket Natif)\n` +
        `• **Surveillance WebSocket Audit Logs :** ${isAntiNukeOn ? '🟢 Actif (0 requête HTTP REST)' : '🔴 Inactif'}\n` +
        `• **Action contre le raideur :** \`${config.antinuke_action.toUpperCase()}\`\n` +
        `• **Seuil Global de Tolérance :** \`${config.antinuke_max_actions || 3} actions\` en \`${config.antinuke_window_sec || 10} secondes\`\n` +
        `• **Auto-Ban Bots :** ${isBlockBotsOn ? '🟢' : '🔴'} | **Anti-Webhooks :** ${isBlockWebhooksOn ? '🟢' : '🔴'} | **Rôles Membres :** ${isProtectMemberRoles ? '🟢' : '🔴'}\n` +
        `• **Modif Serveur :** ${isProtectGuildUpdate ? '🟢' : '🔴'} | **Emojis/Stickers :** ${isProtectEmojis ? '🟢' : '🔴'}\n` +
        `• **Auto-Heal Salons :** ${isRestoreChanOn ? '🟢 Actif' : '🔴 Off'} | **Auto-Heal Rôles :** ${isRestoreRolesOn ? '🟢 Actif' : '🔴 Off'}\n` +
        `• **Slowmode Confinement d'Urgence :** \`${config.emergency_slowmode_sec} secondes\`\n\n` +
        `**📊 Limites Spécifiques par Action :**\n` +
        `• 📂 Salons : \`${limits.channels_delete ?? 2} suppr\` / \`${limits.channels_create ?? 3} créations\`\n` +
        `• 👑 Rôles : \`${limits.roles_delete ?? 2} suppr\` / \`${limits.roles_create ?? 3} créations\`\n` +
        `• 🔨 Modération : \`${limits.bans ?? 3} bans\` / \`${limits.kicks ?? 3} kicks\` / \`${limits.emojis_delete ?? 3} emojis\``
    });

    const actionSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_antinuke_action')
      .setPlaceholder('Choisir la sanction contre l\'auteur du nuke...')
      .addOptions([
        { label: 'Rétrograder (Retrait des rôles administratifs)', value: 'strip_roles', default: config.antinuke_action === 'strip_roles' },
        { label: 'Bannir définitivement (Ban 24h purge)', value: 'ban', default: config.antinuke_action === 'ban' },
        { label: 'Expulser immédiatement (Kick)', value: 'kick', default: config.antinuke_action === 'kick' }
      ]);

    const toggleRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_enabled')
        .setLabel(isAntiNukeOn ? 'Anti-Nuke: ON' : 'Anti-Nuke: OFF')
        .setStyle(isAntiNukeOn ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:auto_restore_channels')
        .setLabel(isRestoreChanOn ? 'Heal Salons: OUI' : 'Heal Salons: NON')
        .setStyle(isRestoreChanOn ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:auto_restore_roles')
        .setLabel(isRestoreRolesOn ? 'Heal Rôles: OUI' : 'Heal Rôles: NON')
        .setStyle(isRestoreRolesOn ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_block_bots')
        .setLabel(isBlockBotsOn ? 'Anti-Bot: OUI' : 'Anti-Bot: NON')
        .setStyle(isBlockBotsOn ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setEmoji('🤖'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_block_webhooks')
        .setLabel(isBlockWebhooksOn ? 'Anti-Hook: OUI' : 'Anti-Hook: NON')
        .setStyle(isBlockWebhooksOn ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setEmoji('🔗')
    );

    const toggleRow2 = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_protect_member_roles')
        .setLabel(isProtectMemberRoles ? 'Rôles Admin: OUI' : 'Rôles Admin: NON')
        .setStyle(isProtectMemberRoles ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_protect_guild_update')
        .setLabel(isProtectGuildUpdate ? 'Modif Serveur: OUI' : 'Modif Serveur: NON')
        .setStyle(isProtectGuildUpdate ? ButtonStyle.Success : ButtonStyle.Secondary),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:toggle:antinuke_protect_emojis')
        .setLabel(isProtectEmojis ? 'Emojis: OUI' : 'Emojis: NON')
        .setStyle(isProtectEmojis ? ButtonStyle.Success : ButtonStyle.Secondary)
    );

    const configBtnRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:antinuke_thresholds')
        .setLabel('Seuils & Kicks/Emojis')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⚙️'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:antinuke_limits')
        .setLabel('Limites Salons/Rôles/Bans')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📊'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:modal_open:slowmode')
        .setLabel('Slowmode')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⏱️'),
      new ButtonBuilder()
        .setCustomId('btn_config_main_menu')
        .setLabel('Retour')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(new ActionRowBuilder().addComponents(actionSelect).toJSON());
    container.components.push(toggleRow.toJSON());
    container.components.push(toggleRow2.toJSON());
    container.components.push(configBtnRow.toJSON());

  } else if (currentTab === 'whitelist') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 5 : WHITELIST & SALON D'ALERTE
    // ══════════════════════════════════════════════════════════════════════════
    const alertChannelDisplay = config.alert_channel_id ? `<#${config.alert_channel_id}>` : '`Salon Système par défaut`';
    const usersList = (config.whitelisted_users || []).map(uId => `<@${uId}>`).join(', ') || '*Aucun*';
    const rolesList = (config.whitelisted_roles || []).map(rId => `<@&${rId}>`).join(', ') || '*Aucun*';
    const nukeUsersList = (config.trusted_nuke_users || []).map(uId => `<@${uId}>`).join(', ') || '*Aucun (hérite de la whitelist)*';
    const nukeRolesList = (config.trusted_nuke_roles || []).map(rId => `<@&${rId}>`).join(', ') || '*Aucun (hérite de la whitelist)*';

    container.components.push({
      type: 10,
      content:
        `### 📋 Listes Blanches Granulaires & Salon d'Alerte\n` +
        `*Le propriétaire du serveur et les Administrateurs natifs sont toujours immunisés d'office.*\n\n` +
        `• **🚨 Salon des Alertes de Crise :** ${alertChannelDisplay}\n\n` +
        `**💬 Bypass Chat / Spam / Join :**\n` +
        `• Utilisateurs : ${usersList}\n` +
        `• Rôles : ${rolesList}\n\n` +
        `**💣 Confiance Anti-Nuke (Critique) :**\n` +
        `• Utilisateurs : ${nukeUsersList}\n` +
        `• Rôles : ${nukeRolesList}`
    });

    const alertChanSelect = new ChannelSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:set_alert_channel')
      .setPlaceholder('Sélectionner le salon où poster les alertes de crise...')
      .setChannelTypes([ChannelType.GuildText]);

    const userSelect = new UserSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:add_whitelist_user')
      .setPlaceholder('Ajouter un utilisateur (Bypass Chat/Join)...');

    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:add_whitelist_role')
      .setPlaceholder('Ajouter un rôle (Bypass Chat/Join)...');

    const nukeUserSelect = new UserSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:add_trusted_nuke_user')
      .setPlaceholder('Ajouter un utilisateur (Confiance Anti-Nuke)...');

    const nukeRoleSelect = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:antiraid:add_trusted_nuke_role')
      .setPlaceholder('Ajouter un rôle (Confiance Anti-Nuke)...');

    // Menu pour retirer un élément (jusqu'à 25 entrées)
    const removeOptions = [];
    for (const uId of (config.whitelisted_users || [])) {
      if (removeOptions.length >= 25) break;
      const u = guild.members.cache.get(uId)?.user;
      removeOptions.push({ label: `💬 👤 ${u ? u.tag : uId}`.substring(0, 100), value: `user:${uId}`, description: 'Retirer du Bypass Chat/Join' });
    }
    for (const rId of (config.whitelisted_roles || [])) {
      if (removeOptions.length >= 25) break;
      const r = guild.roles.cache.get(rId);
      removeOptions.push({ label: `💬 🛡️ @${r ? r.name : rId}`.substring(0, 100), value: `role:${rId}`, description: 'Retirer du Bypass Chat/Join' });
    }
    for (const uId of (config.trusted_nuke_users || [])) {
      if (removeOptions.length >= 25) break;
      const u = guild.members.cache.get(uId)?.user;
      removeOptions.push({ label: `💣 👤 ${u ? u.tag : uId}`.substring(0, 100), value: `nuke_user:${uId}`, description: 'Retirer de la Confiance Anti-Nuke' });
    }
    for (const rId of (config.trusted_nuke_roles || [])) {
      if (removeOptions.length >= 25) break;
      const r = guild.roles.cache.get(rId);
      removeOptions.push({ label: `💣 🛡️ @${r ? r.name : rId}`.substring(0, 100), value: `nuke_role:${rId}`, description: 'Retirer de la Confiance Anti-Nuke' });
    }

    container.components.push(new ActionRowBuilder().addComponents(alertChanSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(userSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(roleSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(nukeUserSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(nukeRoleSelect).toJSON());

    if (removeOptions.length > 0) {
      const removeSelect = new StringSelectMenuBuilder()
        .setCustomId('botconfig:antiraid:remove_whitelist')
        .setPlaceholder('🗑️ Retirer un membre ou rôle de la whitelist...')
        .addOptions(removeOptions);
      container.components.push(new ActionRowBuilder().addComponents(removeSelect).toJSON());
    }

    const backRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_config_main_menu')
        .setLabel('Retour')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );
    container.components.push(backRow.toJSON());
  }

  return {
    components: [container],
    flags: 32768 | MessageFlags.Ephemeral
  };
}

// ── ENREGISTREMENT DANS COMPONENT ROUTER ──────────────────────────────────────

// 1. Changement d'onglets (Navigation fluide avec defer update)
router.register('botconfig:antiraid:tab', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetTab = parts[3] || 'general';
  activeConfigTabs.set(interaction.guildId, targetTab);

  const payload = await generateAntiRaidConfigPayload(interaction.guild, interaction.client?.user?.id, targetTab);
  return await interaction.editReply(payload);
});

// 2. Bascule d'options booléennes (Toggle ON/OFF)
router.register('botconfig:antiraid:toggle', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const parts = interaction.customId.split(':');
  const fieldName = parts[3];

  const botId = interaction.client?.user?.id;
  const config = await getAntiRaidConfig(botId, interaction.guildId);

  const currentValue = config[fieldName] ? 1 : 0;
  const newValue = currentValue ? 0 : 1;

  await updateAntiRaidConfig(botId, interaction.guildId, { [fieldName]: newValue });
  logger.info(`[AntiRaidConfig] ${interaction.user.tag} a basculé ${fieldName} vers ${newValue} sur ${interaction.guild.name}.`);

  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

// 3. Menus déroulants de sélection (StringSelect, RoleSelect, ChannelSelect, UserSelect)
router.register('botconfig:antiraid:set_', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const customId = interaction.customId;
  const botId = interaction.client?.user?.id;
  const selectedValue = interaction.values?.[0];

  if (customId === 'botconfig:antiraid:set_join_action') {
    await updateAntiRaidConfig(botId, interaction.guildId, { join_action: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_captcha_mode') {
    await updateAntiRaidConfig(botId, interaction.guildId, { captcha_mode: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_suspicious_action') {
    await updateAntiRaidConfig(botId, interaction.guildId, { suspicious_action: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_captcha_delivery') {
    await updateAntiRaidConfig(botId, interaction.guildId, { captcha_delivery: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_captcha_channel') {
    await updateAntiRaidConfig(botId, interaction.guildId, { captcha_channel_id: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_quarantine_role') {
    await updateAntiRaidConfig(botId, interaction.guildId, { quarantine_role_id: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_verified_role') {
    await updateAntiRaidConfig(botId, interaction.guildId, { verified_role_id: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_antispam_action') {
    await updateAntiRaidConfig(botId, interaction.guildId, { antispam_action: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_antilink_mode') {
    await updateAntiRaidConfig(botId, interaction.guildId, { antilink_mode: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_antinuke_action') {
    await updateAntiRaidConfig(botId, interaction.guildId, { antinuke_action: selectedValue });
  } else if (customId === 'botconfig:antiraid:set_alert_channel') {
    await updateAntiRaidConfig(botId, interaction.guildId, { alert_channel_id: selectedValue });
  }

  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

router.register('botconfig:antiraid:toggle_ignored_channel', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const channelId = interaction.values?.[0];
  if (channelId) {
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    const current = config.ignored_channels || [];
    const updated = current.includes(channelId)
      ? current.filter(id => id !== channelId)
      : [...current, channelId];
    await updateAntiRaidConfig(botId, interaction.guildId, { ignored_channels: updated });
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

// 4. Ajout & Retrait Whitelist
router.register('botconfig:antiraid:add_whitelist_user', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const selectedUserId = interaction.values?.[0];
  if (selectedUserId) {
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    const users = Array.from(new Set([...(config.whitelisted_users || []), selectedUserId]));
    await updateAntiRaidConfig(botId, interaction.guildId, { whitelisted_users: users });
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

router.register('botconfig:antiraid:add_whitelist_role', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const selectedRoleId = interaction.values?.[0];
  if (selectedRoleId) {
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    const roles = Array.from(new Set([...(config.whitelisted_roles || []), selectedRoleId]));
    await updateAntiRaidConfig(botId, interaction.guildId, { whitelisted_roles: roles });
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

router.register('botconfig:antiraid:add_trusted_nuke_user', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const selectedUserId = interaction.values?.[0];
  if (selectedUserId) {
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    const users = Array.from(new Set([...(config.trusted_nuke_users || []), selectedUserId]));
    await updateAntiRaidConfig(botId, interaction.guildId, { trusted_nuke_users: users });
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

router.register('botconfig:antiraid:add_trusted_nuke_role', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const selectedRoleId = interaction.values?.[0];
  if (selectedRoleId) {
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    const roles = Array.from(new Set([...(config.trusted_nuke_roles || []), selectedRoleId]));
    await updateAntiRaidConfig(botId, interaction.guildId, { trusted_nuke_roles: roles });
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

router.register('botconfig:antiraid:remove_whitelist', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const botId = interaction.client?.user?.id;
  const val = interaction.values?.[0];
  if (val) {
    const [type, id] = val.split(':');
    const config = await getAntiRaidConfig(botId, interaction.guildId);
    if (type === 'user') {
      const users = (config.whitelisted_users || []).filter(u => u !== id);
      await updateAntiRaidConfig(botId, interaction.guildId, { whitelisted_users: users });
    } else if (type === 'role') {
      const roles = (config.whitelisted_roles || []).filter(r => r !== id);
      await updateAntiRaidConfig(botId, interaction.guildId, { whitelisted_roles: roles });
    } else if (type === 'nuke_user') {
      const users = (config.trusted_nuke_users || []).filter(u => u !== id);
      await updateAntiRaidConfig(botId, interaction.guildId, { trusted_nuke_users: users });
    } else if (type === 'nuke_role') {
      const roles = (config.trusted_nuke_roles || []).filter(r => r !== id);
      await updateAntiRaidConfig(botId, interaction.guildId, { trusted_nuke_roles: roles });
    }
  }
  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

// 5. Ouverture des Modales de configuration numérique (defer: false obligatoire)
router.register('botconfig:antiraid:modal_open', {
  type: 'button',
  permission: PermissionFlagsBits.Administrator,
  defer: false
}, async (interaction) => {
  const parts = interaction.customId.split(':');
  const modalType = parts[3];

  const botId = interaction.client?.user?.id;
  const config = await getAntiRaidConfig(botId, interaction.guildId);

  if (modalType === 'join_thresholds') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:join_thresholds')
      .setTitle('⚙️ Seuils Anti-Join Raid');

    const maxCountInput = new TextInputBuilder()
      .setCustomId('join_max_count')
      .setLabel('Nombre max d\'arrivées (ex: 6)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.join_max_count || 6))
      .setRequired(true);

    const windowSecInput = new TextInputBuilder()
      .setCustomId('join_window_sec')
      .setLabel('Fenêtre en secondes (ex: 10)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.join_window_sec || 10))
      .setRequired(true);

    const pauseMinInput = new TextInputBuilder()
      .setCustomId('pause_duration_min')
      .setLabel('Durée pause invitations (minutes)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.pause_duration_min || 30))
      .setRequired(true);

    const cooldownMinInput = new TextInputBuilder()
      .setCustomId('raid_cooldown_min')
      .setLabel('Fin auto d\'état de crise (minutes)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.raid_cooldown_min || 10))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(maxCountInput),
      new ActionRowBuilder().addComponents(windowSecInput),
      new ActionRowBuilder().addComponents(pauseMinInput),
      new ActionRowBuilder().addComponents(cooldownMinInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'captcha_settings') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:captcha_settings')
      .setTitle('🔐 Options du Captcha');

    const timeoutInput = new TextInputBuilder()
      .setCustomId('captcha_timeout_sec')
      .setLabel('Délai d\'expiration en secondes (ex: 180)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.captcha_timeout_sec || 180))
      .setRequired(true);

    const attemptsInput = new TextInputBuilder()
      .setCustomId('captcha_attempts')
      .setLabel('Nombre max de tentatives (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.captcha_attempts || 3))
      .setRequired(true);

    const failActionInput = new TextInputBuilder()
      .setCustomId('captcha_fail_action')
      .setLabel('Action si échec (kick / ban / quarantine)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.captcha_fail_action || 'kick'))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(timeoutInput),
      new ActionRowBuilder().addComponents(attemptsInput),
      new ActionRowBuilder().addComponents(failActionInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'account_age') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:account_age')
      .setTitle('⏳ Âge Minimum du Compte');

    const ageInput = new TextInputBuilder()
      .setCustomId('min_account_age_days')
      .setLabel('Âge minimum en jours (0 = désactivé)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.min_account_age_days || 3))
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(ageInput));
    return await interaction.showModal(modal);

  } else if (modalType === 'spam_velocity') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:spam_velocity')
      .setTitle('⚡ Vélocité & Durée Anti-Spam');

    const maxMsgs = new TextInputBuilder()
      .setCustomId('max_msgs_window')
      .setLabel('Nombre max de messages (ex: 5)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.max_msgs_window || 5))
      .setRequired(true);

    const windowSec = new TextInputBuilder()
      .setCustomId('msgs_window_sec')
      .setLabel('Fenêtre en secondes (ex: 4)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.msgs_window_sec || 4))
      .setRequired(true);

    const crossChan = new TextInputBuilder()
      .setCustomId('max_cross_channels')
      .setLabel('Max salons distincts en 6s (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.max_cross_channels || 3))
      .setRequired(true);

    const timeoutMin = new TextInputBuilder()
      .setCustomId('antispam_timeout_min')
      .setLabel('Durée timeout en minutes (ex: 10)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.antispam_timeout_min || 10))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(maxMsgs),
      new ActionRowBuilder().addComponents(windowSec),
      new ActionRowBuilder().addComponents(crossChan),
      new ActionRowBuilder().addComponents(timeoutMin)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'spam_content') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:spam_content')
      .setTitle('📝 Contenu, Similarité & Mentions');

    const simInput = new TextInputBuilder()
      .setCustomId('similarity_percent')
      .setLabel('% Similarité consécutive (ex: 85)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.similarity_percent || 85))
      .setRequired(true);

    const emojiInput = new TextInputBuilder()
      .setCustomId('max_emojis')
      .setLabel('Nombre max d\'emojis par message (ex: 12)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.max_emojis || 12))
      .setRequired(true);

    const linesInput = new TextInputBuilder()
      .setCustomId('max_lines')
      .setLabel('Nombre max de lignes par message (ex: 25)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.max_lines || 25))
      .setRequired(true);

    const mentionsInput = new TextInputBuilder()
      .setCustomId('max_mentions')
      .setLabel('Max mentions par message (ex: 5, 0 = off)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.max_mentions ?? 5))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(simInput),
      new ActionRowBuilder().addComponents(emojiInput),
      new ActionRowBuilder().addComponents(linesInput),
      new ActionRowBuilder().addComponents(mentionsInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'voice_hops') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:voice_hops')
      .setTitle('🎙️ Sauts Vocaux Anti-Hop');

    const hopsInput = new TextInputBuilder()
      .setCustomId('voice_max_hops')
      .setLabel('Nombre max de sauts (ex: 5)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.voice_max_hops || 5))
      .setRequired(true);

    const hopWinInput = new TextInputBuilder()
      .setCustomId('voice_antihop_window_sec')
      .setLabel('Fenêtre en secondes (ex: 10)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.voice_antihop_window_sec || 10))
      .setRequired(true);

    const hopTimeoutInput = new TextInputBuilder()
      .setCustomId('voice_antihop_timeout_min')
      .setLabel('Durée timeout en minutes (ex: 5)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.voice_antihop_timeout_min || 5))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(hopsInput),
      new ActionRowBuilder().addComponents(hopWinInput),
      new ActionRowBuilder().addComponents(hopTimeoutInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'antilink_settings') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:antilink_settings')
      .setTitle('🔗 Configuration Anti-Lien');

    const actionInput = new TextInputBuilder()
      .setCustomId('antilink_action')
      .setLabel('Action (delete / timeout / kick / ban)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.antilink_action || 'delete'))
      .setRequired(true);

    const prefixesInput = new TextInputBuilder()
      .setCustomId('blocked_link_prefixes')
      .setLabel('Préfixes bloqués (mode custom, séparés par ,)')
      .setStyle(TextInputStyle.Paragraph)
      .setValue((config.blocked_link_prefixes || []).join(', '))
      .setRequired(false);

    modal.addComponents(
      new ActionRowBuilder().addComponents(actionInput),
      new ActionRowBuilder().addComponents(prefixesInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'slowmode') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:slowmode')
      .setTitle('⏱️ Slowmode Confinement');

    const slowmodeInput = new TextInputBuilder()
      .setCustomId('emergency_slowmode_sec')
      .setLabel('Délai slowmode en secondes (ex: 15)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.emergency_slowmode_sec || 15))
      .setRequired(true);

    modal.addComponents(new ActionRowBuilder().addComponents(slowmodeInput));
    return await interaction.showModal(modal);

  } else if (modalType === 'antinuke_thresholds') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:antinuke_thresholds')
      .setTitle('⚙️ Seuils Détection Anti-Nuke');

    const limits = config.antinuke_limits || {};

    const maxActionsInput = new TextInputBuilder()
      .setCustomId('antinuke_max_actions')
      .setLabel('Actions critiques avant sanction (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.antinuke_max_actions || 3))
      .setRequired(true);

    const windowSecInput = new TextInputBuilder()
      .setCustomId('antinuke_window_sec')
      .setLabel('Fenêtre d\'analyse en secondes (ex: 10)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(config.antinuke_window_sec || 10))
      .setRequired(true);

    const kicksInput = new TextInputBuilder()
      .setCustomId('kicks')
      .setLabel('Kicks max dans la fenêtre (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.kicks ?? 3))
      .setRequired(true);

    const emojisInput = new TextInputBuilder()
      .setCustomId('emojis_delete')
      .setLabel('Suppressions max d\'emojis/stickers (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.emojis_delete ?? 3))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(maxActionsInput),
      new ActionRowBuilder().addComponents(windowSecInput),
      new ActionRowBuilder().addComponents(kicksInput),
      new ActionRowBuilder().addComponents(emojisInput)
    );
    return await interaction.showModal(modal);

  } else if (modalType === 'antinuke_limits') {
    const modal = new ModalBuilder()
      .setCustomId('botconfig:antiraid:modal_submit:antinuke_limits')
      .setTitle('📊 Limites par Type d\'Action');

    const limits = config.antinuke_limits || {};

    const chDelInput = new TextInputBuilder()
      .setCustomId('channels_delete')
      .setLabel('Suppression max de salons (ex: 2)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.channels_delete ?? 2))
      .setRequired(true);

    const chCreateInput = new TextInputBuilder()
      .setCustomId('channels_create')
      .setLabel('Création max de salons (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.channels_create ?? 3))
      .setRequired(true);

    const roleDelInput = new TextInputBuilder()
      .setCustomId('roles_delete')
      .setLabel('Suppression max de rôles (ex: 2)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.roles_delete ?? 2))
      .setRequired(true);

    const roleCreateInput = new TextInputBuilder()
      .setCustomId('roles_create')
      .setLabel('Création max de rôles (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.roles_create ?? 3))
      .setRequired(true);

    const bansInput = new TextInputBuilder()
      .setCustomId('bans_kicks')
      .setLabel('Bans / Kicks max (ex: 3)')
      .setStyle(TextInputStyle.Short)
      .setValue(String(limits.bans ?? 3))
      .setRequired(true);

    modal.addComponents(
      new ActionRowBuilder().addComponents(chDelInput),
      new ActionRowBuilder().addComponents(chCreateInput),
      new ActionRowBuilder().addComponents(roleDelInput),
      new ActionRowBuilder().addComponents(roleCreateInput),
      new ActionRowBuilder().addComponents(bansInput)
    );
    return await interaction.showModal(modal);
  }
});

// 6. Traitement des soumissions de Modales
router.register('botconfig:antiraid:modal_submit', {
  type: 'modal',
  permission: PermissionFlagsBits.Administrator,
  defer: false
}, async (interaction) => {
  if (!interaction.deferred && !interaction.replied) {
    await interaction.deferUpdate().catch(() => {});
  }
  const parts = interaction.customId.split(':');
  const modalType = parts[3];
  const botId = interaction.client?.user?.id;

  if (modalType === 'join_thresholds') {
    const count = parseInt(interaction.fields.getTextInputValue('join_max_count').trim(), 10) || 6;
    const windowSec = parseInt(interaction.fields.getTextInputValue('join_window_sec').trim(), 10) || 10;
    const pauseMin = parseInt(interaction.fields.getTextInputValue('pause_duration_min').trim(), 10) || 30;
    const cooldownMin = parseInt(interaction.fields.getTextInputValue('raid_cooldown_min').trim(), 10) || 10;

    await updateAntiRaidConfig(botId, interaction.guildId, {
      join_max_count: count,
      join_window_sec: windowSec,
      pause_duration_min: pauseMin,
      raid_cooldown_min: Math.max(1, cooldownMin)
    });

  } else if (modalType === 'captcha_settings') {
    const timeoutSec = parseInt(interaction.fields.getTextInputValue('captcha_timeout_sec').trim(), 10) || 180;
    const attempts = parseInt(interaction.fields.getTextInputValue('captcha_attempts').trim(), 10) || 3;
    const rawAction = interaction.fields.getTextInputValue('captcha_fail_action').trim().toLowerCase();
    const failAction = ['kick', 'ban', 'quarantine'].includes(rawAction) ? rawAction : 'kick';

    await updateAntiRaidConfig(botId, interaction.guildId, {
      captcha_timeout_sec: Math.max(30, timeoutSec),
      captcha_attempts: Math.max(1, Math.min(attempts, 10)),
      captcha_fail_action: failAction
    });

  } else if (modalType === 'account_age') {
    const age = parseInt(interaction.fields.getTextInputValue('min_account_age_days').trim(), 10) || 0;
    await updateAntiRaidConfig(botId, interaction.guildId, { min_account_age_days: age });

  } else if (modalType === 'spam_velocity') {
    const count = parseInt(interaction.fields.getTextInputValue('max_msgs_window').trim(), 10) || 5;
    const sec = parseInt(interaction.fields.getTextInputValue('msgs_window_sec').trim(), 10) || 4;
    const cross = parseInt(interaction.fields.getTextInputValue('max_cross_channels').trim(), 10) || 3;
    const timeoutMin = parseInt(interaction.fields.getTextInputValue('antispam_timeout_min').trim(), 10) || 10;
    await updateAntiRaidConfig(botId, interaction.guildId, {
      max_msgs_window: count,
      msgs_window_sec: sec,
      max_cross_channels: cross,
      antispam_timeout_min: Math.max(1, timeoutMin)
    });

  } else if (modalType === 'spam_content') {
    const sim = parseInt(interaction.fields.getTextInputValue('similarity_percent').trim(), 10) || 85;
    const emojis = parseInt(interaction.fields.getTextInputValue('max_emojis').trim(), 10) || 12;
    const lines = parseInt(interaction.fields.getTextInputValue('max_lines').trim(), 10) || 25;
    const mentions = parseInt(interaction.fields.getTextInputValue('max_mentions').trim(), 10);
    await updateAntiRaidConfig(botId, interaction.guildId, {
      similarity_percent: sim,
      max_emojis: emojis,
      max_lines: lines,
      max_mentions: Number.isNaN(mentions) ? 5 : Math.max(0, mentions)
    });

  } else if (modalType === 'voice_hops') {
    const hops = parseInt(interaction.fields.getTextInputValue('voice_max_hops').trim(), 10) || 5;
    const hopWin = parseInt(interaction.fields.getTextInputValue('voice_antihop_window_sec').trim(), 10) || 10;
    const hopTimeout = parseInt(interaction.fields.getTextInputValue('voice_antihop_timeout_min').trim(), 10) || 5;
    await updateAntiRaidConfig(botId, interaction.guildId, {
      voice_max_hops: hops,
      voice_antihop_window_sec: Math.max(3, hopWin),
      voice_antihop_timeout_min: Math.max(1, hopTimeout)
    });

  } else if (modalType === 'antilink_settings') {
    const rawAction = interaction.fields.getTextInputValue('antilink_action').trim().toLowerCase();
    const action = ['delete', 'timeout', 'kick', 'ban'].includes(rawAction) ? rawAction : 'delete';
    const rawPrefixes = interaction.fields.getTextInputValue('blocked_link_prefixes') || '';
    const prefixes = rawPrefixes.split(',').map(s => s.trim()).filter(Boolean);
    await updateAntiRaidConfig(botId, interaction.guildId, {
      antilink_action: action,
      blocked_link_prefixes: prefixes
    });

  } else if (modalType === 'slowmode') {
    const slowmode = parseInt(interaction.fields.getTextInputValue('emergency_slowmode_sec').trim(), 10) || 15;
    await updateAntiRaidConfig(botId, interaction.guildId, { emergency_slowmode_sec: slowmode });

  } else if (modalType === 'antinuke_thresholds') {
    const maxActions = parseInt(interaction.fields.getTextInputValue('antinuke_max_actions').trim(), 10) || 3;
    const windowSec = parseInt(interaction.fields.getTextInputValue('antinuke_window_sec').trim(), 10) || 10;
    const kicks = parseInt(interaction.fields.getTextInputValue('kicks').trim(), 10) || 3;
    const emojisDel = parseInt(interaction.fields.getTextInputValue('emojis_delete').trim(), 10) || 3;
    const currentConfig = await getAntiRaidConfig(botId, interaction.guildId);
    await updateAntiRaidConfig(botId, interaction.guildId, {
      antinuke_max_actions: Math.max(1, Math.min(maxActions, 50)),
      antinuke_window_sec: Math.max(2, Math.min(windowSec, 300)),
      antinuke_limits: {
        ...(currentConfig.antinuke_limits || {}),
        kicks: Math.max(1, kicks),
        emojis_delete: Math.max(1, emojisDel)
      }
    });

  } else if (modalType === 'antinuke_limits') {
    const chDel = parseInt(interaction.fields.getTextInputValue('channels_delete').trim(), 10) || 2;
    const chCreate = parseInt(interaction.fields.getTextInputValue('channels_create').trim(), 10) || 3;
    const roleDel = parseInt(interaction.fields.getTextInputValue('roles_delete').trim(), 10) || 2;
    const roleCreate = parseInt(interaction.fields.getTextInputValue('roles_create').trim(), 10) || 3;
    const bans = parseInt(interaction.fields.getTextInputValue('bans_kicks').trim(), 10) || 3;

    const currentConfig = await getAntiRaidConfig(botId, interaction.guildId);
    const updatedLimits = {
      ...(currentConfig.antinuke_limits || {}),
      channels_delete: Math.max(1, chDel),
      channels_create: Math.max(1, chCreate),
      roles_delete: Math.max(1, roleDel),
      roles_create: Math.max(1, roleCreate),
      bans: Math.max(1, bans)
    };

    await updateAntiRaidConfig(botId, interaction.guildId, { antinuke_limits: updatedLimits });
  }

  const payload = await generateAntiRaidConfigPayload(interaction.guild, botId);
  return await interaction.editReply(payload);
});

// 7. Accès direct au Hub Anti-Raid V2
router.register('botconfig:antiraid:hub', {
  permission: PermissionFlagsBits.Administrator,
  defer: 'update'
}, async (interaction) => {
  const payload = await generateAntiRaidConfigPayload(interaction.guild, interaction.client?.user?.id, 'general');
  return await interaction.editReply(payload);
});

module.exports = {
  generateAntiRaidConfigPayload
};
