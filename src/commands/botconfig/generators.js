const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  RoleSelectMenuBuilder,
  ChannelSelectMenuBuilder,
  ChannelType,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  EmbedBuilder
} = require('discord.js');

const { STAT_DEFINITIONS, HOME_GUILD_ID } = require('../../utils/statChannelsManager');

const { getInteractivePanels, getRoleMenus, getRulesPanel } = require('../../data/autoroles.db');
const { getGuildGrades } = require('../../data/grades.db');
const config = require('../../config');

const { getGuildSettings, syncSubscriptionLevel } = require('../../utils/guildSettingsCache');
const { getGuildChannelsConfig } = require('../../data/channels.db');

const FLAG_COMPONENTS_V2 = 32768;

const activeHubTabs = new Map();
const activeGeneralTabs = new Map();
const activeChannelTabs = new Map();
const activeSpecialSelectedTypes = new Map();
const activeLogTabs = new Map();
const activeLogSelectedTypes = new Map();

const roleVoiceDrafts = new Map(); // guildId -> { roleId: null, categoryId: null }

function getRoleVoiceDraft(guildId) {
  if (!roleVoiceDrafts.has(guildId)) {
    roleVoiceDrafts.set(guildId, { roleId: null, categoryId: null });
  }
  return roleVoiceDrafts.get(guildId);
}
function setRoleVoiceDraft(guildId, draft) {
  roleVoiceDrafts.set(guildId, draft);
}
function clearRoleVoiceDraft(guildId) {
  roleVoiceDrafts.delete(guildId);
}

function setActiveHubTab(guildId, tab) {
  activeHubTabs.set(guildId, tab);
}
function setActiveGeneralTab(guildId, tab) {
  activeGeneralTabs.set(guildId, tab);
}
function setActiveChannelTab(guildId, tab) {
  activeChannelTabs.set(guildId, tab);
  activeLogTabs.set(guildId, tab);
}
function setActiveLogTab(guildId, tab) {
  activeChannelTabs.set(guildId, tab);
  activeLogTabs.set(guildId, tab);
}
function setActiveSpecialSelectedType(guildId, type) {
  activeSpecialSelectedTypes.set(guildId, type);
}
function setActiveLogSelectedType(guildId, type) {
  activeLogSelectedTypes.set(guildId, type);
}

const massRoleStates = new Map();
function getMassRoleState(guildId) {
  if (!massRoleStates.has(guildId)) {
    massRoleStates.set(guildId, { action: 'add', target: 'humans', roleId: null });
  }
  return massRoleStates.get(guildId);
}

const HUB_TABS = {
  security: {
    title: '🛡️ 1. SÉCURITÉ & DÉFENSE',
    sub: 'Protégez votre serveur contre les raids, comptes piratés, abus admin et gérez la hiérarchie.'
  },
  logs: {
    title: '📋 2. SALONS, LOGS & STATS',
    sub: 'Configurez les salons spéciaux, les 6 flux de logs dédiés et les compteurs vocaux dynamiques.'
  },
  community: {
    title: '🎫 3. SUPPORT & COMMUNAUTÉ',
    sub: 'Pilotez vos panneaux de tickets V2, le règlement officiel et vos menus de rôles interactifs.'
  },
  admin: {
    title: '⚙️ 4. ADMINISTRATION & OUTILS',
    sub: 'Réglez le préfixe, les auto-rôles, les vocaux de rôle, les templates JSON et le Mass Role.'
  }
};

async function buildHubTabSection(guild, currentTab) {
  const botId = guild?.client?.user?.id || '';

  if (currentTab === 'security') {
    const { getAntiRaidConfig } = require('../../data/antiraid.db');
    const { getHoneypotChannelId } = require('../../features/honeypot/honeypot.service');
    const { getPermsFromDB } = require('../permissions');
    const { findChannelByBehavior } = require('../../utils/channelResolver');

    const [antiRaidCfg, honeypotId, permLevels, channelsCfg] = await Promise.all([
      getAntiRaidConfig(botId, guild.id).catch(() => null),
      getHoneypotChannelId(guild.id).catch(() => null),
      getPermsFromDB(guild.id).catch(() => []),
      getGuildChannelsConfig(botId, guild.id).catch(() => null)
    ]);

    const isShieldOn = antiRaidCfg?.enabled === 1;
    const captchaMode = (antiRaidCfg?.captcha_mode || 'smart').toUpperCase();
    const joinStatus = antiRaidCfg?.join_raid_enabled === 1 ? 'ON' : 'OFF';
    const nukeStatus = antiRaidCfg?.antinuke_enabled === 1 ? 'ON' : 'OFF';
    const antiRaidDisplay = isShieldOn
      ? `🟢 **Armé & Actif** *(Captcha: \`${captchaMode}\` • Join: \`${joinStatus}\` • Nuke: \`${nukeStatus}\`)*`
      : '🔴 **Désactivé** *(Protection active en pause)*';

    const honeypotChan = honeypotId ? guild.channels?.cache?.get(honeypotId) : null;
    const honeypotDisplay = honeypotChan
      ? `🟢 **Armé** (<#${honeypotChan.id}>)`
      : '🔴 **Désactivé**';

    const permCount = Array.isArray(permLevels) ? permLevels.length : 0;
    const permDisplay = permCount > 0
      ? `🟢 **${permCount} niveau(x)**`
      : '⚪ `Aucun niveau`';

    let sanctionChanId = channelsCfg?.sanction_panel_channel_id || null;
    if (!sanctionChanId) {
      const resolved = await findChannelByBehavior(guild, 'sanction_panel').catch(() => null);
      sanctionChanId = resolved?.id || null;
    }
    const sanctionDisplay = sanctionChanId
      ? `🟢 **Configuré** (<#${sanctionChanId}>)`
      : '⚪ `Non configuré`';

    return {
      content:
        `### 🛡️ Modules de Sécurité & Défense Active\n` +
        `• 🛡️ **Anti-Raid V2 :** ${antiRaidDisplay}\n` +
        `• 🍯 **Honeypot Anti-Hack :** ${honeypotDisplay} *(Piège position 0 & kick instantané)*\n` +
        `• 🔐 **Permissions Dynamiques :** ${permDisplay} *(Hiérarchie par priorité numérique)*\n` +
        `• ⚖️ **Panneau Sanctions :** ${sanctionDisplay} *(Warn, Mute, Kick, Ban interactif)*\n\n` +
        `*Sélectionnez un module ci-dessous pour ouvrir sa configuration :*`,
      buttons: [
        new ButtonBuilder()
          .setCustomId('botconfig:antiraid:hub')
          .setLabel('Anti-Raid V2')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🛡️'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:honeypot')
          .setLabel('Honeypot')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🍯'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:permissions')
          .setLabel('Permissions')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🔐'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:sanctions')
          .setLabel('Sanctions')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('⚖️')
      ]
    };
  }

  if (currentTab === 'logs') {
    const [channelsCfg, guildSettings] = await Promise.all([
      getGuildChannelsConfig(botId, guild.id).catch(() => ({})),
      getGuildSettings(guild.id).catch(() => null)
    ]);

    const specialFields = [
      'welcome_channel_id',
      'leave_channel_id',
      'honeypot_channel_id',
      'tempvoice_generator_id',
      'tempvoice_category_id',
      'sanction_panel_channel_id',
      'boost_channel_id'
    ];
    const specialCount = specialFields.filter(f => Boolean(channelsCfg?.[f])).length;

    const logPairs = [
      ['log_security_channel_id', 'enable_security_logs'],
      ['log_moderation_channel_id', 'enable_moderation_logs'],
      ['log_messages_channel_id', 'enable_messages_logs'],
      ['log_voice_channel_id', 'enable_voice_logs'],
      ['log_members_channel_id', 'enable_members_logs'],
      ['log_server_channel_id', 'enable_server_logs']
    ];
    const logsConfigured = logPairs.filter(([ch]) => Boolean(channelsCfg?.[ch])).length;
    const logsActive = logPairs.filter(([ch, en]) => Boolean(channelsCfg?.[ch]) && Number(channelsCfg?.[en] ?? 1) === 1).length;

    const statCount = guildSettings?.settings?.stat_channels?.enabled?.length || 0;

    return {
      content:
        `### 📋 Salons Fonctionnels, Logs & Compteurs\n` +
        `• ⚙️ **Salons Spéciaux :** ${specialCount > 0 ? `🟢 **${specialCount}/7 configuré(s)**` : '⚪ `0/7 configuré`'} *(Bienvenue, Départs, TempVoice, Boosts, Sanctions)*\n` +
        `• 📑 **Routage des Logs :** ${logsConfigured > 0 ? `🟢 **${logsConfigured}/6 salon(s)** (${logsActive}/6 actif(s))` : '⚪ `0/6 configuré`'} *(6 flux dédiés & Auto-Setup 1 clic)*\n` +
        `• 📊 **Stat Channels :** ${statCount > 0 ? `🟢 **${statCount} compteur(s) actif(s)**` : '⚪ `Aucun compteur`'} *(Salons vocaux temps réel)*\n\n` +
        `*Sélectionnez un module ci-dessous pour ouvrir sa configuration :*`,
      buttons: [
        new ButtonBuilder()
          .setCustomId('botconfig:channels:tab_special')
          .setLabel('Salons Spéciaux')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('⚙️'),
        new ButtonBuilder()
          .setCustomId('botconfig:channels:tab_logs')
          .setLabel('Routage des Logs')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('📑'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:stats')
          .setLabel('Stat Channels')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('📊')
      ]
    };
  }

  if (currentTab === 'community') {
    const { getGuildTicketConfig } = require('../../utils/ticketConfig');
    const [ticketCfg, rulesPanel, roleMenus] = await Promise.all([
      getGuildTicketConfig(guild.id, botId).catch(() => null),
      getRulesPanel(guild.id).catch(() => null),
      getRoleMenus(guild.id).catch(() => [])
    ]);

    const catCount = Object.keys(ticketCfg?.ticketCategories || {}).length;
    const maxTickets = ticketCfg?.ticketSettings?.maxTickets || 1;
    const ticketsDisplay = catCount > 0
      ? `🟢 **${catCount} catégorie(s)** *(max \`${maxTickets}\`/membre)*`
      : '⚪ `Aucune catégorie`';

    const rulesDisplay = rulesPanel?.message_id
      ? `🟢 **Déployé** (<#${rulesPanel.channel_id}>)`
      : '⚪ `Non déployé`';

    const menusCount = Array.isArray(roleMenus) ? roleMenus.length : 0;
    const menusDisplay = menusCount > 0
      ? `🟢 **${menusCount} menu(s) actif(s)**`
      : '⚪ `Aucun menu`';

    return {
      content:
        `### 🎫 Support & Interaction Communautaire\n` +
        `• 🎫 **Tickets Support V2 :** ${ticketsDisplay} *(Panneaux, modales & transcripts HTML)*\n` +
        `• 📜 **Règlement Officiel :** ${rulesDisplay} *(Validation interactive & attribution de rôles)*\n` +
        `• 🎭 **Menus de Rôles :** ${menusDisplay} *(Boutons ou listes déroulantes multi-rôles)*\n\n` +
        `*Sélectionnez un module ci-dessous pour ouvrir sa configuration :*`,
      buttons: [
        new ButtonBuilder()
          .setCustomId('botconfig:hub:tickets')
          .setLabel('Tickets V2')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🎫'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:reglement')
          .setLabel('Règlement')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('📜'),
        new ButtonBuilder()
          .setCustomId('botconfig:hub:role_menus')
          .setLabel('Menus de Rôles')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🎭')
      ]
    };
  }

  // Onglet 'admin'
  const template = await getGuildSettings(guild.id).catch(() => null) || { settings: {} };
  const settings = template.settings || {};
  const prefixDisplay = settings.prefix || '*';
  const autoRoleOn = settings.auto_role?.enabled !== false;
  const rvCount = Array.isArray(settings.role_voice?.rules) ? settings.role_voice.rules.length : 0;
  const roleSyncOn = settings.role_sync?.enabled === true;

  let backupDisplay = '⚪ `Aucun snapshot`';
  try {
    const db = require('../../data/db');
    if (db) {
      const [bRows] = await db.query(
        'SELECT created_at FROM guild_template_backups WHERE (bot_id = ? OR bot_id = "") AND guild_id = ? ORDER BY created_at DESC LIMIT 1',
        [botId, guild.id]
      );
      if (bRows && bRows.length > 0 && bRows[0].created_at) {
        const ts = Math.floor(new Date(bRows[0].created_at).getTime() / 1000);
        backupDisplay = `🟢 **Backup** (<t:${ts}:R>)`;
      }
    }
  } catch (_) {}

  return {
    content:
      `### ⚙️ Administration & Outils Serveur\n` +
      `• ⚙️ **Général & Auto-Rôle :** Préfixe \`${prefixDisplay}\` • Auto-Rôle ${autoRoleOn ? '🟢 **ON**' : '🔴 **OFF**'} • Vocaux Rôle \`${rvCount}\` • Sync ${roleSyncOn ? '🟢 **ON**' : '🔴 **OFF**'}\n` +
      `• 📁 **Templates JSON V2 :** ${backupDisplay} *(Export, import JSON, déploiement & Rollback)*\n` +
      `• 👥 **Mass Role :** \`Prêt\` *(Ajout ou retrait massif : Humains, Bots ou Tous)*\n\n` +
      `*Sélectionnez un module ci-dessous pour ouvrir sa configuration :*`,
    buttons: [
      new ButtonBuilder()
        .setCustomId('botconfig:hub:general')
        .setLabel('Général & Auto-Rôle')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⚙️'),
      new ButtonBuilder()
        .setCustomId('botconfig:hub:templates')
        .setLabel('Templates V2')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('📁'),
      new ButtonBuilder()
        .setCustomId('botconfig:hub:massrole')
        .setLabel('Mass Role')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('👥')
    ]
  };
}

/**
 * 1. GÉNÉRATEUR DU MENU PRINCIPAL (HUB) - LAYOUT V2 PAR ONGLETS DE SOUS-CATÉGORIES
 */
async function generateHubPayload(guild, tabOverride = null) {
  let currentTab = tabOverride || activeHubTabs.get(guild.id) || 'security';
  if (!HUB_TABS[currentTab]) currentTab = 'security';
  activeHubTabs.set(guild.id, currentTab);

  const tabMeta = HUB_TABS[currentTab];
  const container = { type: 17, components: [] };

  // ── 1. En-tête Principal & Identité Serveur ─────────────────────────────────
  container.components.push({
    type: 10,
    content:
      `🛸 **CENTRE DE CONTRÔLE — SENTINEL — ${(guild.name || 'SERVEUR').toUpperCase()}**\n\n` +
      `🆔 **ID Serveur :** \`${guild.id}\`  |  👥 **Membres :** \`${guild.memberCount ?? '?'}\`  |  🤖 **Statut :** 🟢 **Opérationnel**\n` +
      `• **Catégorie Active :** \`${tabMeta.title}\`\n` +
      `*${tabMeta.sub}*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 2. Onglets des Sous-Catégories ──────────────────────────────────────────
  const tabRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:hub:tab:security')
      .setLabel('1. Sécurité')
      .setStyle(currentTab === 'security' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🛡️'),
    new ButtonBuilder()
      .setCustomId('botconfig:hub:tab:logs')
      .setLabel('2. Salons & Logs')
      .setStyle(currentTab === 'logs' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('📋'),
    new ButtonBuilder()
      .setCustomId('botconfig:hub:tab:community')
      .setLabel('3. Communauté')
      .setStyle(currentTab === 'community' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🎫'),
    new ButtonBuilder()
      .setCustomId('botconfig:hub:tab:admin')
      .setLabel('4. Administration')
      .setStyle(currentTab === 'admin' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('⚙️')
  );
  container.components.push(tabRow.toJSON());
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 3. Contenu Détaillé & Modules de la Catégorie Active ────────────────────
  const section = await buildHubTabSection(guild, currentTab);
  container.components.push({
    type: 10,
    content: section.content
  });

  const rowModules = new ActionRowBuilder().addComponents(section.buttons);
  container.components.push(rowModules.toJSON());
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 4. Boutons Utilitaires (Guide & Actualiser) ─────────────────────────────
  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_help_hub')
      .setLabel('Guide & Commandes')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('📖'),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Actualiser')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🔄')
  );
  container.components.push(rowButtons.toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * SOUS-HUBS OBSOLÈTES : Redirection directe vers le Hub Principal
 */
async function generateAdminCategoryPayload(guild) {
  return await generateHubPayload(guild);
}
const generateSecurityCategoryPayload = generateAdminCategoryPayload;

async function generateGeneralCategoryPayload(guild) {
  return await generateHubPayload(guild);
}

async function generateCommunityCategoryPayload(guild) {
  return await generateHubPayload(guild);
}

async function generateServicesCategoryPayload(guild) {
  return await generateHubPayload(guild);
}

/**
 * 2. PARAMÈTRES GÉNÉRAUX - LAYOUT V2 (ONGLETS DYNAMIQUES)
 */
async function generateGeneralPayload(guild, tabOverride = null) {
  const currentTab = tabOverride || activeGeneralTabs.get(guild.id) || 'autorole';
  activeGeneralTabs.set(guild.id, currentTab);

  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.auto_role) {
    template.settings.auto_role = { enabled: false, default_role_key: 'default_membre' };
  }

  const settings = template.settings;
  const autoRoleSettings = settings.auto_role || {};
  const autoRoleEnabled = autoRoleSettings.enabled !== false;
  const roleSyncEnabled = settings.role_sync?.enabled === true;
  const autoRoleKey = autoRoleSettings.default_role_key || 'default_membre';
  const prefixDisplay = settings.prefix || '*';

  let autoRoleDisplay = 'Non configuré';
  if (autoRoleSettings.default_role_id) {
    const r = guild.roles.cache.get(autoRoleSettings.default_role_id);
    autoRoleDisplay = r ? `<@&${r.id}>` : `ID: \`${autoRoleSettings.default_role_id}\``;
  } else if (autoRoleKey === 'everyone') {
    autoRoleDisplay = '@everyone';
  } else if (template.roles) {
    const roleConfig = template.roles.find(r => r.key === autoRoleKey);
    if (roleConfig) {
      const gRole = guild.roles.cache.find(r => r.name === roleConfig.name);
      autoRoleDisplay = gRole ? `<@&${gRole.id}>` : `Rôle: ${roleConfig.name}`;
    }
  }

  let botRoleDisplay = 'Non configuré';
  if (autoRoleSettings.bot_role_id) {
    const bRole = guild.roles.cache.get(autoRoleSettings.bot_role_id);
    botRoleDisplay = bRole ? `<@&${bRole.id}>` : `ID: \`${autoRoleSettings.bot_role_id}\``;
  } else {
    const botKey = autoRoleSettings.default_bot_role_key || 'default_bot';
    const bRoleConfig = template.roles?.find(r => r.key === botKey || r.default_bot === true);
    if (bRoleConfig) {
      const bRole = guild.roles.cache.find(r => r.name.toLowerCase() === bRoleConfig.name.toLowerCase());
      botRoleDisplay = bRole ? `<@&${bRole.id}>` : `Rôle: ${bRoleConfig.name}`;
    } else {
      const defaultNameBotRole = guild.roles.cache.find(r => ['bot', 'bots'].includes(r.name.toLowerCase()));
      if (defaultNameBotRole) {
        botRoleDisplay = `<@&${defaultNameBotRole.id}> *(détecté par nom)*`;
      }
    }
  }

  const container = { type: 17, components: [] };

  // ── EN-TÊTE PRINCIPAL ──────────────────────────────────────────────────────
  let tabTitle = '👥 AUTO-RÔLES D\'ARRIVÉE';
  let tabSub = 'Configurez l\'accueil automatique des membres et bots, ainsi que le préfixe textuel du bot.';
  if (currentTab === 'prefix') {
    tabTitle = '⌨️ PRÉFIXE & COMMANDES';
    tabSub = 'Configurez le préfixe textuel pour les commandes du bot.';
  } else if (currentTab === 'rolevoice') {
    tabTitle = '🎙️ VOCAUX AUTOMATIQUES DE RÔLE';
    tabSub = 'Attribuez automatiquement un salon vocal privé permanent aux membres selon leur rôle, sous une catégorie dédiée.';
  } else if (currentTab === 'rolesync') {
    tabTitle = '🔄 SYNCHRONISATION DE RÔLES';
    tabSub = 'Synchronisez les rôles depuis une source similaire (seuil automatique : 80 %) ou choisissez manuellement un autre serveur et confirmez.';
  }

  container.components.push({
    type: 10,
    content:
      `⚙️ **PARAMÈTRES GÉNÉRAUX & CONFIGURATION — ${guild.name.toUpperCase()}**\n\n` +
      `• **Onglet Actif :** \`${tabTitle}\`\n` +
      `*${tabSub}*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── ONGLETS DE NAVIGATION ──────────────────────────────────────────────────
  const tabRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:general:tab:autorole')
      .setLabel('1. Auto-Rôles')
      .setStyle(currentTab === 'autorole' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('👥'),
    new ButtonBuilder()
      .setCustomId('botconfig:general:tab:prefix')
      .setLabel('2. Préfixe & Commandes')
      .setStyle(currentTab === 'prefix' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('⌨️'),
    new ButtonBuilder()
      .setCustomId('botconfig:general:tab:rolevoice')
      .setLabel('3. Vocaux de Rôle')
      .setStyle(currentTab === 'rolevoice' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🎙️'),
    new ButtonBuilder()
      .setCustomId('botconfig:general:tab:rolesync')
      .setLabel('4. Sync Rôles')
      .setStyle(currentTab === 'rolesync' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🔄')
  );
  container.components.push(tabRow.toJSON());
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── CONTENU DE L'ONGLET ────────────────────────────────────────────────────
  if (currentTab === 'autorole') {
    container.components.push({
      type: 10,
      content:
        `### 👥 Attribution Automatique des Rôles à l'Arrivée\n` +
        `• **Auto-Role Membres (Humains) :** ${autoRoleEnabled ? '🟢 **Actif**' : '🔴 **Désactivé**'} | ${autoRoleDisplay}\n` +
        `• **Auto-Role Bots Dédié :** ${botRoleDisplay}\n\n` +
        `*Le rôle membre est attribué dès qu'un utilisateur humain rejoint le serveur. Les bots reçoivent leur rôle dédié séparément.*`
    });

    const actionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:general:toggle:autorole')
        .setLabel(autoRoleEnabled ? 'Désactiver Auto-Role Membre' : 'Activer Auto-Role Membre')
        .setStyle(autoRoleEnabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(autoRoleEnabled ? '🛑' : '🟢'),
      new ButtonBuilder()
        .setCustomId('btn_config_help_general')
        .setLabel('Aide')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('❓'),
      new ButtonBuilder()
        .setCustomId('botconfig:nav:general')
        .setLabel('Retour Général')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    const selectRoleMember = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:general:set_role:member')
      .setPlaceholder('👥 Sélectionner le rôle d\'arrivée des membres (Humains)...');

    const selectRoleBot = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:general:set_role:bot')
      .setPlaceholder('🤖 Sélectionner le rôle d\'arrivée dédié aux bots...');

    container.components.push(actionRow.toJSON());
    container.components.push(new ActionRowBuilder().addComponents(selectRoleMember).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(selectRoleBot).toJSON());

  } else if (currentTab === 'prefix') {
    // ONGLET 2 : PRÉFIXE & COMMANDES
    container.components.push({
      type: 10,
      content:
        `### ⌨️ Préfixe Personnalisé & Commandes Textuelles\n` +
        `• **Préfixe Actuel :** \`${prefixDisplay}\`\n` +
        `• **Exemples de commandes rapides :** \`${prefixDisplay}help\`, \`${prefixDisplay}botconfig\`, \`${prefixDisplay}ping\`\n` +
        `• **Préfixe Universel :** Mentionner le bot (\`@Sentinel\`) fonctionne toujours comme préfixe de secours.\n\n` +
        `*Cliquez ci-dessous pour modifier le préfixe ou le réinitialiser.*`
    });

    const prefixRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:general:modal_open:prefix')
        .setLabel('Modifier le Préfixe')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⌨️'),
      new ButtonBuilder()
        .setCustomId('botconfig:general:reset:prefix')
        .setLabel('Réinitialiser (*)')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('🔄'),
      new ButtonBuilder()
        .setCustomId('botconfig:nav:general')
        .setLabel('Retour Général')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(prefixRow.toJSON());

  } else if (currentTab === 'rolevoice') {
    // ONGLET 3 : VOCAUX AUTOMATIQUES DE RÔLE & CATÉGORIE
    const rvConfig = template.settings.role_voice || { enabled: false, rules: [] };
    if (!Array.isArray(rvConfig.rules)) rvConfig.rules = [];
    const isRvEnabled = rvConfig.enabled === true;
    const draft = getRoleVoiceDraft(guild.id);

    // Liste des règles configurées
    let rulesListDisplay = '*Aucun rôle configuré pour le moment. Associez un rôle et une catégorie ci-dessous.*';
    if (rvConfig.rules.length > 0) {
      rulesListDisplay = rvConfig.rules.map((rule, idx) => {
        const r = guild.roles.cache.get(rule.role_id);
        const c = guild.channels.cache.get(rule.category_id);
        const rDisplay = r ? `👑 <@&${r.id}> (\`@${r.name}\`)` : `👑 Rôle ID: \`${rule.role_id}\``;
        const cDisplay = c ? `📁 <#${c.id}> (\`${c.name}\`)` : (rule.category_id ? `📁 Catégorie ID: \`${rule.category_id}\`` : '*Automatique (Nom du rôle)*');
        const membersCount = r ? r.members.size : 0;
        return `> **${idx + 1}.** ${rDisplay} ➔ ${cDisplay} *(👥 ${membersCount} membre(s))*`;
      }).join('\n');
    }

    // Sélection en cours dans le brouillon
    const pendingRole = draft.roleId ? `<@&${draft.roleId}>` : '❌ *Aucun rôle sélectionné*';
    const pendingCat = draft.categoryId ? `<#${draft.categoryId}>` : '❌ *Aucune catégorie sélectionnée*';
    const canSave = Boolean(draft.roleId && draft.categoryId);

    container.components.push({
      type: 10,
      content:
        `### 🎙️ Attribution Automatique d'un Vocal par Rôle & Catégorie\n` +
        `• **Statut du module :** ${isRvEnabled ? '🟢 **Actif**' : '🔴 **Désactivé**'}\n` +
        `• **Rôles configurés :** **${rvConfig.rules.length}** rôle(s)\n\n` +
        `**📋 Associations Actives (Rôle ➔ Catégorie) :**\n${rulesListDisplay}\n\n` +
        `**🎯 Sélection en cours pour nouvelle association :**\n` +
        `• **1. Rôle ciblé :** ${pendingRole}\n` +
        `• **2. Catégorie parente :** ${pendingCat}\n\n` +
        `*Choisissez un rôle et une catégorie, puis cliquez sur **Associer Rôle & Catégorie**.*`
    });

    const rvActionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:general:rolevoice:toggle')
        .setLabel(isRvEnabled ? 'Désactiver Vocaux Rôle' : 'Activer Vocaux Rôle')
        .setStyle(isRvEnabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(isRvEnabled ? '🛑' : '🟢'),
      new ButtonBuilder()
        .setCustomId('botconfig:general:rolevoice:save')
        .setLabel('Associer Rôle & Catégorie')
        .setStyle(canSave ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(!canSave)
        .setEmoji('💾'),
      new ButtonBuilder()
        .setCustomId('botconfig:general:rolevoice:sync')
        .setLabel('Synchroniser Vocaux')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔄'),
      new ButtonBuilder()
        .setCustomId('btn_config_help_general')
        .setLabel('Aide')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('❓'),
      new ButtonBuilder()
        .setCustomId('botconfig:nav:general')
        .setLabel('Retour Général')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    const selectRole = new RoleSelectMenuBuilder()
      .setCustomId('botconfig:general:rolevoice:select_role')
      .setPlaceholder('1️⃣ Choisir le rôle qui bénéficiera d\'un salon vocal...');

    const selectCategory = new ChannelSelectMenuBuilder()
      .setCustomId('botconfig:general:rolevoice:select_category')
      .setPlaceholder('2️⃣ Choisir la catégorie dans laquelle créer les vocaux...')
      .setChannelTypes([ChannelType.GuildCategory]);

    container.components.push(rvActionRow.toJSON());
    container.components.push(new ActionRowBuilder().addComponents(selectRole).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(selectCategory).toJSON());

    // Si des règles existent, ajouter le menu déroulant de suppression
    if (rvConfig.rules.length > 0) {
      const deleteOptions = rvConfig.rules.slice(0, 25).map((rule, idx) => {
        const r = guild.roles.cache.get(rule.role_id);
        const c = guild.channels.cache.get(rule.category_id);
        const rName = r ? r.name : rule.role_id;
        const cName = c ? c.name : (rule.category_id || 'Auto');
        return new StringSelectMenuOptionBuilder()
          .setLabel(`${idx + 1}. ${rName.slice(0, 45)}`)
          .setDescription(`Catégorie : ${cName.slice(0, 45)}`)
          .setValue(rule.role_id)
          .setEmoji('🗑️');
      });

      const deleteSelect = new StringSelectMenuBuilder()
        .setCustomId('botconfig:general:rolevoice:delete_rule')
        .setPlaceholder('🗑️ Retirer un rôle de la liste des vocaux automatiques...')
        .addOptions(deleteOptions);

      container.components.push(new ActionRowBuilder().addComponents(deleteSelect).toJSON());
    }
  } else if (currentTab === 'rolesync') {
    container.components.push({
      type: 10,
      content:
        `### 🔄 Récupération des rôles d'un serveur similaire\n` +
        `• **Statut :** ${roleSyncEnabled ? '🟢 **Activée**' : '🔴 **Désactivée**'}\n` +
        `• **Seuil automatique :** **80 %** minimum\n` +
        `• **Choix manuel :** sélectionnez un serveur administré, même si des sources dépassent 80 %, et confirmez pour ignorer le seuil sur cette opération\n` +
        `• **Sources multiples :** l'automatisation est suspendue ; en manuel, choisissez un serveur et confirmez\n` +
        `• **Correspondance :** même nom de rôle (sans tenir compte de la casse ni des accents)\n\n` +
        `*À l'arrivée d'un membre, Sentinel retrouve ses rôles sur un serveur correspondant. Utilisez **Synchroniser maintenant** pour traiter manuellement les membres humains déjà présents, même si l'option automatique est désactivée.*`
    });

    const roleSyncRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:general:role_sync:toggle')
        .setLabel(roleSyncEnabled ? 'Désactiver la synchronisation' : 'Activer la synchronisation')
        .setStyle(roleSyncEnabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(roleSyncEnabled ? '🛑' : '🟢'),
      new ButtonBuilder()
        .setCustomId('botconfig:general:role_sync:run')
        .setLabel('Synchroniser maintenant')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔄'),
      new ButtonBuilder()
        .setCustomId('botconfig:nav:general')
        .setLabel('Retour Général')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );
    container.components.push(roleSyncRow.toJSON());
  }

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 3. SALONS SPÉCIAUX & GESTIONNAIRE DE LOGS V2
 * @param {Guild} guild
 * @param {'special'|'logs'|null} tabOverride
 * @param {string|null} activeSelectType
 */
async function generateLogsPayload(guild, tabOverride = null, activeSelectType = null) {
  const botId = guild.client.user?.id || '';
  const channelsConfig = await getGuildChannelsConfig(botId, guild.id);

  // Normalisation de l'onglet actif ('special' ou 'logs')
  let currentTab = tabOverride || activeChannelTabs.get(guild.id) || activeLogTabs.get(guild.id) || 'special';
  if (currentTab === 'annonces') currentTab = 'special';
  if (currentTab === 'moderation' || currentTab === 'activite') currentTab = 'logs';
  if (currentTab !== 'special' && currentTab !== 'logs') currentTab = 'special';
  activeChannelTabs.set(guild.id, currentTab);
  activeLogTabs.set(guild.id, currentTab);

  const container = { type: 17, components: [] };

  // ── EN-TÊTE PRINCIPAL ──────────────────────────────────────────────────────
  const tabTitles = {
    'special': '⚙️ 1. SALONS FONCTIONNELS SPÉCIAUX',
    'logs': '📑 2. ROUTAGE & ACTIVATION DES LOGS'
  };

  container.components.push({
    type: 10,
    content:
      `📋 **SALONS SPÉCIAUX & GESTIONNAIRE DE LOGS V2 — ${guild.name.toUpperCase()}**\n\n` +
      `• **Onglet Actif :** \`${tabTitles[currentTab]}\`\n` +
      `*Configurez les salons fonctionnels de Sentinel, personnalisez les 6 flux de logs ou générez automatiquement toute l'infrastructure en 1 clic.*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── NAVIGATION DES ONGLETS & BOUTON MAGIQUE ───────────────────────────────
  const tabRow = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:channels:tab_special')
      .setLabel('1. Salons Spéciaux')
      .setStyle(currentTab === 'special' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('⚙️'),
    new ButtonBuilder()
      .setCustomId('botconfig:channels:tab_logs')
      .setLabel('2. Routage des Logs')
      .setStyle(currentTab === 'logs' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('📑'),
    new ButtonBuilder()
      .setCustomId('botconfig:channels:auto_setup_logs')
      .setLabel('Auto-Créer Logs')
      .setStyle(ButtonStyle.Success)
      .setEmoji('⚡')
  );
  container.components.push(tabRow.toJSON());
  container.components.push({ type: 14, spacing: 1, divider: true });

  if (currentTab === 'special') {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 1 : SALONS FONCTIONNELS SPÉCIAUX
    // ══════════════════════════════════════════════════════════════════════════
    let selectedType = activeSelectType || activeSpecialSelectedTypes.get(guild.id) || 'welcome';
    activeSpecialSelectedTypes.set(guild.id, selectedType);

    const welcomeDisplay = channelsConfig.welcome_channel_id ? `<#${channelsConfig.welcome_channel_id}>` : '`Non configuré`';
    const leaveDisplay = channelsConfig.leave_channel_id ? `<#${channelsConfig.leave_channel_id}>` : '`Non configuré`';
    const honeypotDisplay = channelsConfig.honeypot_channel_id ? `<#${channelsConfig.honeypot_channel_id}>` : '`Non configuré`';
    const tempGenDisplay = channelsConfig.tempvoice_generator_id ? `<#${channelsConfig.tempvoice_generator_id}>` : '`Non configuré`';
    const tempCatDisplay = channelsConfig.tempvoice_category_id ? `<#${channelsConfig.tempvoice_category_id}>` : '`Non configuré`';
    const sanctionsDisplay = channelsConfig.sanction_panel_channel_id ? `<#${channelsConfig.sanction_panel_channel_id}>` : '`Non configuré`';
    const boostDisplay = channelsConfig.boost_channel_id ? `<#${channelsConfig.boost_channel_id}>` : '`Non configuré`';

    container.components.push({
      type: 10,
      content:
        `### ⚙️ Salons Fonctionnels\n` +
        `• 👋 **Salon de Bienvenue :** ${welcomeDisplay} *(Cartes Canvas d'accueil)*\n` +
        `• 🚪 **Salon de Départs :** ${leaveDisplay} *(Messages d'au revoir)*\n` +
        `• 🍯 **Salon Honeypot :** ${honeypotDisplay} *(Piège anti-token-grabbers & neutralisation)*\n` +
        `• 🎙️ **Générateur TempVoice :** ${tempGenDisplay} *(Salon vocal "Rejoindre pour créer")*\n` +
        `• 📁 **Catégorie TempVoice :** ${tempCatDisplay} *(Catégorie parent des vocaux éphémères)*\n` +
        `• ⚖️ **Panneau Sanctions :** ${sanctionsDisplay} *(Interface interactive de sanctions staff)*\n` +
        `• 🚀 **Salon Boosts :** ${boostDisplay} *(Annonces publiques de boosts)*\n\n` +
        `*1. Sélectionnez ci-dessous la fonctionnalité à configurer, puis associez-lui un salon Discord :*`
    });

    if (selectedType === 'tempvoice_gen' || selectedType === 'tempvoice_cat') {
      container.components.push({ type: 14, spacing: 1, divider: true });
      container.components.push({
        type: 10,
        content:
          `### 🎙️ Mise en place des salons temporaires\n` +
          `1. Choisissez un **salon vocal générateur** : les membres le rejoignent pour créer leur propre vocal.\n` +
          `2. Choisissez une **catégorie dédiée** pour ranger les nouveaux vocaux. Sans catégorie configurée, celle du générateur sera utilisée.\n` +
          `3. Vérifiez que le bot peut **gérer les salons** et **déplacer les membres** dans cette catégorie.`
      });
    }

    const specialOptions = [
      { label: '👋 Salon de Bienvenue', value: 'welcome', default: selectedType === 'welcome', description: 'Cartes Canvas d\'accueil personnalisées' },
      { label: '🚪 Salon de Départ', value: 'leave', default: selectedType === 'leave', description: 'Messages d\'au revoir pour les membres quittant' },
      { label: '🍯 Salon Honeypot Anti-Grabber', value: 'honeypot', default: selectedType === 'honeypot', description: 'Salon piège silencieux neutralisant les grabbers' },
      { label: '🎙️ Générateur TempVoice', value: 'tempvoice_gen', default: selectedType === 'tempvoice_gen', description: 'Salon vocal "Rejoindre pour créer"' },
      { label: '📁 Catégorie TempVoice', value: 'tempvoice_cat', default: selectedType === 'tempvoice_cat', description: 'Catégorie parent où créer les salons temporaires' },
      { label: '⚖️ Panneau de Sanctions', value: 'sanctions', default: selectedType === 'sanctions', description: 'Salon dédié à l\'interface interactive de modération' },
      { label: '🚀 Salon des Boosts', value: 'boost', default: selectedType === 'boost', description: 'Annonces automatiques lors des boosts serveur' }
    ];

    const typeSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:channels:select_special_type')
      .setPlaceholder('1️⃣ Choisir le salon fonctionnel à configurer...')
      .addOptions(specialOptions);

    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId(`botconfig:channels:set_special_channel:${selectedType}`);

    if (selectedType === 'tempvoice_gen') {
      channelSelect
        .setPlaceholder('2️⃣ Sélectionner le salon vocal générateur...')
        .setChannelTypes([ChannelType.GuildVoice]);
    } else if (selectedType === 'tempvoice_cat') {
      channelSelect
        .setPlaceholder('2️⃣ Sélectionner la catégorie parent des vocaux...')
        .setChannelTypes([ChannelType.GuildCategory]);
    } else {
      channelSelect
        .setPlaceholder(`2️⃣ Sélectionner le salon textuel pour : ${specialOptions.find(o => o.value === selectedType)?.label || selectedType}`)
        .setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
    }

    container.components.push(new ActionRowBuilder().addComponents(typeSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());

    // Actions contextuelles
    const actionRow = new ActionRowBuilder();

    if (selectedType === 'tempvoice_gen' && !channelsConfig.tempvoice_generator_id) {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId('botconfig:channels:create_tempvoice_generator')
          .setLabel('Créer le salon Creator')
          .setStyle(ButtonStyle.Success)
          .setEmoji('🎙️')
      );
    }

    // Bouton de réinitialisation si le salon est configuré
    const fieldMapping = {
      'welcome': 'welcome_channel_id',
      'leave': 'leave_channel_id',
      'honeypot': 'honeypot_channel_id',
      'tempvoice_gen': 'tempvoice_generator_id',
      'tempvoice_cat': 'tempvoice_category_id',
      'sanctions': 'sanction_panel_channel_id',
      'boost': 'boost_channel_id'
    };
    const currentVal = channelsConfig[fieldMapping[selectedType]];
    if (currentVal) {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`botconfig:channels:reset_special:${selectedType}`)
          .setLabel('Réinitialiser ce salon')
          .setStyle(ButtonStyle.Danger)
          .setEmoji('🗑️')
      );
    }

    // Boutons de déploiement officiel d'embeds
    if (selectedType === 'honeypot' && channelsConfig.honeypot_channel_id) {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId('botconfig:channels:deploy_embed:honeypot')
          .setLabel('Déployer Embed Honeypot')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('🍯')
      );
    }
    if (selectedType === 'sanctions' && channelsConfig.sanction_panel_channel_id) {
      actionRow.addComponents(
        new ButtonBuilder()
          .setCustomId('botconfig:channels:deploy_embed:sanctions')
          .setLabel('Déployer Panneau Sanctions')
          .setStyle(ButtonStyle.Primary)
          .setEmoji('⚖️')
      );
    }

    actionRow.addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:nav:admin')
        .setLabel('Retour Administration')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(actionRow.toJSON());

  } else {
    // ══════════════════════════════════════════════════════════════════════════
    // ONGLET 2 : ROUTAGE & TOGGLES DES LOGS (6 CATÉGORIES)
    // ══════════════════════════════════════════════════════════════════════════
    let selectedLogType = activeSelectType || activeLogSelectedTypes.get(guild.id) || 'security';
    activeLogSelectedTypes.set(guild.id, selectedLogType);

    const fmtStatus = (enabled) => Number(enabled ?? 1) === 1 ? '🟢 **Actif**' : '🔴 **Inactif**';

    const secChan = channelsConfig.log_security_channel_id ? `<#${channelsConfig.log_security_channel_id}>` : '`Non configuré`';
    const modChan = channelsConfig.log_moderation_channel_id ? `<#${channelsConfig.log_moderation_channel_id}>` : '`Non configuré`';
    const msgChan = channelsConfig.log_messages_channel_id ? `<#${channelsConfig.log_messages_channel_id}>` : '`Non configuré`';
    const vocChan = channelsConfig.log_voice_channel_id ? `<#${channelsConfig.log_voice_channel_id}>` : '`Non configuré`';
    const mbrChan = channelsConfig.log_members_channel_id ? `<#${channelsConfig.log_members_channel_id}>` : '`Non configuré`';
    const srvChan = channelsConfig.log_server_channel_id ? `<#${channelsConfig.log_server_channel_id}>` : '`Non configuré`';

    let ignoredSummary = '`Aucun (tous les salons surveillés)`';
    if (channelsConfig.ignored_log_channels && Array.isArray(channelsConfig.ignored_log_channels) && channelsConfig.ignored_log_channels.length > 0) {
      ignoredSummary = channelsConfig.ignored_log_channels.map(id => `<#${id}>`).join(', ');
    }

    container.components.push({
      type: 10,
      content:
        `### 📑 Routage & Activation des Logs Dédiés\n` +
        `• 🛡️ **Sécurité & Défense :** ${secChan} — ${fmtStatus(channelsConfig.enable_security_logs)} *(Anti-Raid V2, Anti-Nuke, Honeypot, Auto-Heal)*\n` +
        `• 🔨 **Modération & Sanctions :** ${modChan} — ${fmtStatus(channelsConfig.enable_moderation_logs)} *(Bans, kicks, mutes, warns, +clear, +lock)*\n` +
        `• 💬 **Messages & Filtres :** ${msgChan} — ${fmtStatus(channelsConfig.enable_messages_logs)} *(Suppressions, modifications, anti-spam, anti-link)*\n` +
        `• 🔊 **Activité Vocale :** ${vocChan} — ${fmtStatus(channelsConfig.enable_voice_logs)} *(Connexions, déconnexions, déplacements, tempVoice)*\n` +
        `• 📥 **Membres & Profils :** ${mbrChan} — ${fmtStatus(channelsConfig.enable_members_logs)} *(Arrivées, départs, pseudos, avatars, rôles)*\n` +
        `• ⚙️ **Structure Serveur :** ${srvChan} — ${fmtStatus(channelsConfig.enable_server_logs)} *(Salons, rôles, permissions, emojis, templates)*\n\n` +
        `🚫 **Salons Ignorés (Logs Messages) :** ${ignoredSummary}\n\n` +
        `*Sélectionnez ci-dessous la catégorie à configurer pour lui affecter un salon ou basculer son statut :*`
    });

    const logOptions = [
      { label: '🛡️ Sécurité & Anti-Raid', value: 'security', default: selectedLogType === 'security', description: 'Anti-Raid V2, Anti-Nuke, Honeypot, Auto-Heal' },
      { label: '🔨 Modération & Sanctions', value: 'moderation', default: selectedLogType === 'moderation', description: 'Bans, kicks, mutes, warns, +clear, +lock' },
      { label: '💬 Messages & Filtres', value: 'messages', default: selectedLogType === 'messages', description: 'Suppressions, modifications, anti-spam, anti-link' },
      { label: '🔊 Activité Vocale', value: 'voice', default: selectedLogType === 'voice', description: 'Connexions, déconnexions, switchs de salons vocaux' },
      { label: '📥 Membres & Profils', value: 'members', default: selectedLogType === 'members', description: 'Arrivées, départs, changements de profils & rôles' },
      { label: '⚙️ Structure Serveur', value: 'server', default: selectedLogType === 'server', description: 'Création/suppression de salons, rôles, permissions' }
    ];

    const logTypeSelect = new StringSelectMenuBuilder()
      .setCustomId('botconfig:channels:select_log_type')
      .setPlaceholder('1️⃣ Choisir la catégorie de log à configurer...')
      .addOptions(logOptions);

    const logChannelSelect = new ChannelSelectMenuBuilder()
      .setCustomId(`botconfig:channels:set_log_channel:${selectedLogType}`)
      .setPlaceholder(`2️⃣ Sélectionner le salon textuel pour : ${logOptions.find(o => o.value === selectedLogType)?.label || selectedLogType}`)
      .setChannelTypes([ChannelType.GuildText]);

    container.components.push(new ActionRowBuilder().addComponents(logTypeSelect).toJSON());
    container.components.push(new ActionRowBuilder().addComponents(logChannelSelect).toJSON());

    // Déterminer l'état actuel de la catégorie sélectionnée
    const logToggleFieldMap = {
      'security': 'enable_security_logs',
      'moderation': 'enable_moderation_logs',
      'messages': 'enable_messages_logs',
      'voice': 'enable_voice_logs',
      'members': 'enable_members_logs',
      'server': 'enable_server_logs'
    };
    const logChannelFieldMap = {
      'security': 'log_security_channel_id',
      'moderation': 'log_moderation_channel_id',
      'messages': 'log_messages_channel_id',
      'voice': 'log_voice_channel_id',
      'members': 'log_members_channel_id',
      'server': 'log_server_channel_id'
    };

    const isEnabled = Number(channelsConfig[logToggleFieldMap[selectedLogType]] ?? 1) === 1;
    const currentChanId = channelsConfig[logChannelFieldMap[selectedLogType]];

    const logActionRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`botconfig:channels:toggle_log:${selectedLogType}`)
        .setLabel(isEnabled ? 'Désactiver cette catégorie' : 'Activer cette catégorie')
        .setStyle(isEnabled ? ButtonStyle.Danger : ButtonStyle.Success)
        .setEmoji(isEnabled ? '🔴' : '🟢')
    );

    if (currentChanId) {
      logActionRow.addComponents(
        new ButtonBuilder()
          .setCustomId(`botconfig:channels:reset_log:${selectedLogType}`)
          .setLabel('Retirer le salon')
          .setStyle(ButtonStyle.Danger)
          .setEmoji('🗑️')
      );
    }

    container.components.push(logActionRow.toJSON());

    // Sélecteur des salons ignorés pour les messages
    const ignoredSelect = new ChannelSelectMenuBuilder()
      .setCustomId('botconfig:channels:set_ignored_channels')
      .setPlaceholder('🚫 Salons/Catégories ignorés par les logs de messages...')
      .setChannelTypes([ChannelType.GuildText, ChannelType.GuildCategory])
      .setMinValues(0)
      .setMaxValues(15);

    container.components.push(new ActionRowBuilder().addComponents(ignoredSelect).toJSON());

    // ActionRow finale
    const finalRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:channels:auto_setup_logs')
        .setLabel('⚡ Auto-Créer Logs')
        .setStyle(ButtonStyle.Success)
    );

    if (channelsConfig.ignored_log_channels && channelsConfig.ignored_log_channels.length > 0) {
      finalRow.addComponents(
        new ButtonBuilder()
          .setCustomId('botconfig:channels:clear_ignored_channels')
          .setLabel('Vider Salons Ignorés')
          .setStyle(ButtonStyle.Secondary)
          .setEmoji('🧹')
      );
    }

    finalRow.addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:nav:admin')
        .setLabel('Retour Administration')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('⬅️')
    );

    container.components.push(finalRow.toJSON());
  }

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 4. TEMPLATES JSON - LAYOUT V2
 */
async function generateTemplatesPayload(guild, userId) {
  const templateModule = require('../template');
  return await templateModule.generateTemplateHubPayload(guild, userId);
}

/**
 * 5. SÉCURITÉ : BOUCLIER ANTI-NUKE & ANTI-SPAM (LAYOUT V2 AVEC ONGLETS INTUITIFS)
 * @param {Guild} guild
 * @param {'overview'|'raid'|'spam'|'links'|'whitelist'} activeTab
 */
async function generateAntiNukePayload(guild, activeTab = 'antinuke') {
  const tabMap = {
    'overview': 'general',
    'raid': 'antinuke',
    'spam': 'antispam',
    'links': 'filters',
    'whitelist': 'whitelist'
  };
  const targetTab = tabMap[activeTab] || activeTab || 'antinuke';
  return await generateAntiRaidConfigPayload(guild, targetTab);
}

async function _legacy_generateAntiNukePayload(guild, activeTab = 'overview') {
  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.antinuke) {
    template.settings.antinuke = { enabled: false, action: 'demote', limits: {}, bypass_roles: [], bypass_users: [] };
  }

  const antinuke = template.settings.antinuke;
  const enabled = antinuke.enabled === true;
  const action = antinuke.action || 'demote';
  const limits = antinuke.limits || {};
  const bypassRoles = antinuke.bypass_roles || [];

  const antiLinkMode = antinuke.anti_link_mode || 'off';
  const blockedPrefixes = antinuke.blocked_link_prefixes || [];
  const botsBlocked = limits.bots !== false;

  const spamConfig = antinuke.anti_spam_identical || {
    enabled: true,
    max_duplicates: 3,
    time_window: 10,
    action: 'timeout',
    auto_delete: true
  };
  const spamEnabled = spamConfig.enabled !== false;
  const spamActionsMap = {
    'timeout': '⏳ Timeout (10m)',
    'kick': '🚪 Expulser (Kick)',
    'ban': '🚫 Bannir (Ban)',
    'demote': '🛡️ Rétrograder',
    'delete_only': '🗑️ Suppr. seule'
  };
  const spamActionDisplay = spamActionsMap[spamConfig.action] || spamConfig.action || '⏳ Timeout (10m)';

  const antiLinkModeMap = {
    'off': '🔴 Désactivé',
    'all': '🚫 Bloquer TOUS les liens',
    'custom': '⚙️ Bloquer par préfixes'
  };
  const antiLinkDisplay = antiLinkModeMap[antiLinkMode] || antiLinkMode;
  const prefixesDisplay = blockedPrefixes.length > 0
    ? blockedPrefixes.map(p => `\`${p}\``).join(', ')
    : '*Aucun préfixe/lien ajouté*';

  const statusDisplay = enabled ? '🟢 **Activé**' : '🔴 **Désactivé**';

  const actionMap = {
    'demote': '🛡️ Rétrograder',
    'kick': '🚪 Expulser (Kick)',
    'ban': '🚫 Bannir (Ban)'
  };
  const actionDisplay = actionMap[action] || action;

  const rolesDisplay = bypassRoles.length > 0
    ? bypassRoles.map(id => `<@&${id}>`).join(' ')
    : '*Aucun rôle whitelisté*';

  const container = { type: 17, components: [] };

  // ── HEADER & NAVIGATION ONGLET (LAYOUT V2) ──────────────────────────────
  container.components.push({
    type: 10,
    content:
      `🛡️ **CENTRE DE SÉCURITÉ & PROTECTION**\n` +
      `Serveur : **${guild.name.toUpperCase()}** • Bouclier : ${statusDisplay}`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── CONTENU DYNAMIQUE SELON L'ONGLET SÉLECTIONNÉ ─────────────────────────
  if (activeTab === 'raid') {
    container.components.push({
      type: 10,
      content:
        `### 🛡️ Module 1 : Bouclier Anti-Raid & Actions Massives\n\n` +
        `Surveille les actions destructrices via les logs d'audit et neutralise les administrateurs malveillants ou piratés.\n\n` +
        `• **Action en cas d'abus :** \`${actionDisplay}\`\n` +
        `• **Auto-Ban nouveaux Bots :** ${botsBlocked ? '🟢 **Actif** (Bots non whitelistés bannis)' : '🔴 **Inactif**'}\n\n` +
        `**📊 Seuils de Tolérance (Fenêtre glissante 60s) :**\n` +
        `• 🔨 Bans max : \`${limits.bans ?? 3}\` | 🚪 Kicks max : \`${limits.kicks ?? 3}\`\n` +
        `• 📂 Création salons : \`${limits.channels_create ?? 3}\` | 🗑️ Suppression salons : \`${limits.channels_delete ?? 3}\`\n` +
        `• 👑 Création rôles : \`${limits.roles_create ?? 3}\` | 🎭 Suppression rôles : \`${limits.roles_delete ?? 3}\``
    });
  } else if (activeTab === 'spam') {
    container.components.push({
      type: 10,
      content:
        `### 💬 Module 2 : Anti-Spam de Messages Identiques\n\n` +
        `Détecte et stoppe instantanément les attaques de flood, copiers-collers et bots de spam répétitif.\n\n` +
        `• **Statut du filtre :** ${spamEnabled ? '🟢 **Activé**' : '🔴 **Désactivé**'}\n` +
        `• **Seuil de tolérance :** \`${spamConfig.max_duplicates ?? 3}\` messages identiques en \`${spamConfig.time_window ?? 10}s\`\n` +
        `• **Sanction automatique :** \`${spamActionDisplay}\`\n` +
        `• **Purge auto des doublons :** ${spamConfig.auto_delete !== false ? '🟢 **Activée** (Supprime l\'historique doublons)' : '🔴 **Désactivée**'}`
    });
  } else if (activeTab === 'links') {
    container.components.push({
      type: 10,
      content:
        `### 🔗 Module 3 : Protection Anti-Lien & Publicité\n\n` +
        `Interdit les liens externes et invitations Discord non autorisés dans les salons textuels.\n\n` +
        `• **Mode de protection :** \`${antiLinkDisplay}\`\n` +
        `• **Action :** Suppression instantanée + Avertissement temporaire + Log\n` +
        `• **Liens & Préfixes bloqués :**\n${prefixesDisplay}`
    });
  } else if (activeTab === 'whitelist') {
    container.components.push({
      type: 10,
      content:
        `### 👥 Module 4 : Whitelist & Rôles Exemptés\n\n` +
        `Les membres possédant ces rôles sont totalement immunisés contre l'Anti-Nuke, l'Anti-Spam et l'Anti-Lien.\n` +
        `*(Le propriétaire du serveur et le bot Sentinel sont immunisés par défaut)*\n\n` +
        `• **Rôles actuellement whitelistés :**\n${rolesDisplay}`
    });
  } else {
    // OVERVIEW (VUE D'ENSEMBLE)
    container.components.push({
      type: 10,
      content:
        `### 📋 Synthèse Globale de Protection\n\n` +
        `• 🛡️ **Anti-Raid / Actions de Masse :** ${enabled ? '🟢 Actif' : '🔴 Inactif'} • Sanction : \`${actionDisplay}\`\n` +
        `• 🤖 **Anti-Bot non autorisé :** ${botsBlocked ? '🟢 Actif' : '🔴 Inactif'}\n` +
        `• 💬 **Anti-Spam Doublons :** ${spamEnabled ? '🟢 Actif' : '🔴 Inactif'} • Tolérance : \`${spamConfig.max_duplicates ?? 3} msgs / ${spamConfig.time_window ?? 10}s\` • Sanction : \`${spamActionDisplay}\`\n` +
        `• 🔗 **Filtre Anti-Lien :** \`${antiLinkDisplay}\`\n` +
        `• 👥 **Rôles Whitelistés :** ${rolesDisplay}\n\n` +
        `*💡 Sélectionnez un onglet ci-dessous pour configurer chaque module individuellement.*`
    });
  }

  container.components.push({ type: 14, spacing: 2 });

  // ── RANGÉE 1 : BOUTONS DE CONTRÔLE SELON L'ONGLET ────────────────────────
  if (activeTab === 'overview') {
    const rowControls = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_antinuke_spam_toggle').setLabel(spamEnabled ? 'Spam : ON' : 'Spam : OFF').setStyle(spamEnabled ? ButtonStyle.Success : ButtonStyle.Danger).setEmoji('💬'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_toggle_bots').setLabel(botsBlocked ? 'Anti-Bot : ON' : 'Anti-Bot : OFF').setStyle(botsBlocked ? ButtonStyle.Success : ButtonStyle.Secondary).setEmoji('🤖'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_link_mode').setLabel('Mode Liens').setStyle(ButtonStyle.Primary).setEmoji('🔗'),
      new ButtonBuilder().setCustomId('btn_config_help_antinuke').setLabel('Guide Sécurité').setStyle(ButtonStyle.Secondary).setEmoji('❓')
    );
    container.components.push(rowControls.toJSON());
  } else if (activeTab === 'raid') {
    const rowControls = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_antinuke_cycle_action').setLabel('Changer Action').setStyle(ButtonStyle.Primary).setEmoji('⚡'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_limits_modal').setLabel('Modifier Limites').setStyle(ButtonStyle.Secondary).setEmoji('⚙️'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_toggle_bots').setLabel(botsBlocked ? 'Anti-Bot : ON' : 'Anti-Bot : OFF').setStyle(botsBlocked ? ButtonStyle.Success : ButtonStyle.Secondary).setEmoji('🤖')
    );
    container.components.push(rowControls.toJSON());
  } else if (activeTab === 'spam') {
    const rowControls = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_antinuke_spam_toggle').setLabel(spamEnabled ? 'Anti-Spam : ON' : 'Anti-Spam : OFF').setStyle(spamEnabled ? ButtonStyle.Success : ButtonStyle.Danger).setEmoji('💬'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_spam_action').setLabel('Action Spam').setStyle(ButtonStyle.Primary).setEmoji('⚡'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_spam_limits').setLabel('Tolérance').setStyle(ButtonStyle.Secondary).setEmoji('⚙️'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_spam_autodel').setLabel(spamConfig.auto_delete !== false ? 'Purge : ON' : 'Purge : OFF').setStyle(spamConfig.auto_delete !== false ? ButtonStyle.Success : ButtonStyle.Secondary).setEmoji('🗑️')
    );
    container.components.push(rowControls.toJSON());
  } else if (activeTab === 'links') {
    const rowControls = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_antinuke_link_mode').setLabel('Mode Liens').setStyle(ButtonStyle.Primary).setEmoji('🔗'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_add_prefix').setLabel('Ajouter Lien').setStyle(ButtonStyle.Success).setDisabled(antiLinkMode !== 'custom').setEmoji('➕'),
      new ButtonBuilder().setCustomId('btn_config_antinuke_reset_prefixes').setLabel('Vider Liens').setStyle(ButtonStyle.Danger).setDisabled(blockedPrefixes.length === 0).setEmoji('🗑️')
    );
    container.components.push(rowControls.toJSON());
  } else if (activeTab === 'whitelist') {
    const selectRoles = new RoleSelectMenuBuilder()
      .setCustomId('select_config_antinuke_bypass_role')
      .setPlaceholder('Ajouter / Retirer un rôle whitelisté...');
    const rowRoles = new ActionRowBuilder().addComponents(selectRoles);
    container.components.push(rowRoles.toJSON());
  }

  // ── RANGÉE 2 : ONGLETS DE NAVIGATION (5 ONGLETS CLAIRS) ───────────────────
  const rowTabs = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_tab_overview')
      .setLabel('Synthèse')
      .setStyle(activeTab === 'overview' ? ButtonStyle.Success : ButtonStyle.Secondary)
      .setEmoji('📋'),
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_tab_raid')
      .setLabel('Anti-Raid')
      .setStyle(activeTab === 'raid' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🛡️'),
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_tab_spam')
      .setLabel('Anti-Spam')
      .setStyle(activeTab === 'spam' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('💬'),
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_tab_links')
      .setLabel('Anti-Liens')
      .setStyle(activeTab === 'links' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('🔗'),
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_tab_whitelist')
      .setLabel('Whitelist')
      .setStyle(activeTab === 'whitelist' ? ButtonStyle.Primary : ButtonStyle.Secondary)
      .setEmoji('👥')
  );
  container.components.push(rowTabs.toJSON());

  // ── RANGÉE 3 : ACTIONS GLOBALES & RETOUR ─────────────────────────────────
  const rowFooter = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_antinuke_toggle')
      .setLabel(enabled ? 'Désactiver le Bouclier' : 'Activer le Bouclier')
      .setStyle(enabled ? ButtonStyle.Danger : ButtonStyle.Success)
      .setEmoji(enabled ? '🔴' : '🟢'),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Retour')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );
  if (activeTab === 'whitelist' && bypassRoles.length > 0) {
    rowFooter.addComponents(
      new ButtonBuilder()
        .setCustomId('btn_config_antinuke_reset_whitelist')
        .setLabel('Vider Whitelist')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🗑️')
    );
  }
  if (activeTab !== 'overview') {
    rowFooter.addComponents(
      new ButtonBuilder()
        .setCustomId('btn_config_help_antinuke')
        .setLabel('Aide')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('❓')
    );
  }
  container.components.push(rowFooter.toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 6. RECRUTEMENT & GRADES - LAYOUT V2 (Connecté MariaDB/MySQL)
 */
async function generateRecruitmentPayload(guild, activeSelectType = null, activeGradeEdit = null) {
  let template = await getGuildSettings(guild.id) || { settings: {} };
  if (!template.settings) template.settings = {};
  if (!template.settings.recruitment) {
    template.settings.recruitment = { enabled: true, staff_roles: [] };
  }

  const recruitment = template.settings.recruitment;
  const reviewChanId = recruitment.channel_id;
  const reviewChannelDisplay = reviewChanId ? `<#${reviewChanId}>` : '`Non configuré (Cherche par behavior)`';

  const staffRoles = recruitment.staff_roles || [];
  const staffRolesDisplay = staffRoles.length > 0
    ? staffRoles.map(id => `<@&${id}>`).join(', ')
    : '*Aucun rôle staff configuré*';

  // Récupération des packages de grades depuis MariaDB
  const grades = await getGuildGrades(guild.id);
  let gradesDisplay = '';
  for (const grade of grades) {
    const masterRole = grade.master_role_id ? guild.roles.cache.get(grade.master_role_id) : null;
    const masterText = masterRole ? `👑 <@&${masterRole.id}>` : (grade.master_role_id ? `\`${grade.master_role_id}\`` : '*Non défini*');
    
    const secondaryIds = grade.role_ids.filter(id => id !== grade.master_role_id);
    const secondaryText = secondaryIds.length > 0
      ? secondaryIds.map(id => `<@&${id}>`).join(' ')
      : '*Aucun*';

    gradesDisplay += `• **${grade.name}** (\`${grade.grade_key}\`)\n  └ 👑 **Maître :** ${masterText} | 🎭 **Secondaires (${secondaryIds.length}) :** ${secondaryText}\n`;
  }
  if (!gradesDisplay) gradesDisplay = '*Aucun grade configuré en base de données MariaDB*';

  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: "🤝 **Configuration du Recrutement & Grades (MariaDB)**" });
  container.components.push({ type: 14, spacing: 1, divider: true });
  container.components.push({
    type: 10, content:
      `Configurez les options de candidature, les commissions de recrutement et les packages de rôles (Grades SQL).\n\n` +
      `📂 **Salon des Délibérations :** ${reviewChannelDisplay}\n` +
      `👥 **Membres Staff autorisés :** ${staffRolesDisplay}\n\n` +
      `📊 **Grades SQL configurés :**\n${gradesDisplay}`
  });
  container.components.push({ type: 14, spacing: 2 });

  const rowButtons1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('btn_config_recrutement_set_channel').setLabel('Salon d\'avis').setStyle(ButtonStyle.Primary).setEmoji('📂'),
    new ButtonBuilder().setCustomId('btn_config_recrutement_set_roles').setLabel('Rôles Staff').setStyle(ButtonStyle.Primary).setEmoji('👥'),
    new ButtonBuilder().setCustomId('btn_config_recrutement_add_grade').setLabel('Ajouter / Modifier Grade').setStyle(ButtonStyle.Success).setEmoji('🛡️'),
    new ButtonBuilder().setCustomId('btn_config_recrutement_del_grade').setLabel('Supprimer Grade').setStyle(ButtonStyle.Danger).setEmoji('🗑️').setDisabled(grades.length === 0)
  );

  const rowButtons2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('btn_config_recrutement_deploy').setLabel('Déployer Panel').setStyle(ButtonStyle.Success).setEmoji('📢'),
    new ButtonBuilder().setCustomId('btn_config_help_recrutement').setLabel('Aide').setStyle(ButtonStyle.Secondary).setEmoji('❓'),
    new ButtonBuilder().setCustomId('btn_config_cat_admin').setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
  );

  container.components.push(rowButtons1.toJSON());
  container.components.push(rowButtons2.toJSON());

  if (activeSelectType === 'recrutement_channel') {
    const selectMenu = new ChannelSelectMenuBuilder()
      .setCustomId('select_config_recrutement_channel')
      .setPlaceholder('Sélectionner le salon d\'avis de recrutement...')
      .addChannelTypes([ChannelType.GuildText]);
    const row = new ActionRowBuilder().addComponents(selectMenu);
    container.components.push(row.toJSON());
  }
  else if (activeSelectType === 'recrutement_staff') {
    const selectMenu = new RoleSelectMenuBuilder()
      .setCustomId('select_config_recrutement_staff_roles')
      .setPlaceholder('Sélectionner les rôles staff de recrutement...')
      .setMinValues(1)
      .setMaxValues(5);
    const row = new ActionRowBuilder().addComponents(selectMenu);
    container.components.push(row.toJSON());
  }
  else if (activeSelectType === 'recrutement_del_grade') {
    if (grades.length > 0) {
      const selectDeleteMenu = new StringSelectMenuBuilder()
        .setCustomId('select_config_recrutement_delete_grade')
        .setPlaceholder('Sélectionnez le grade à supprimer...')
        .addOptions(
          grades.slice(0, 25).map(g => ({
            label: g.name.slice(0, 25),
            value: g.grade_key,
            description: `Clé: ${g.grade_key} — ${g.role_ids.length} rôle(s) lié(s)`
          }))
        );
      const row = new ActionRowBuilder().addComponents(selectDeleteMenu);
      container.components.push(row.toJSON());
    }
  }

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 6.b GESTIONNAIRE DÉDIÉ DES GRADES & RÔLES MULTIPLES (LAYOUT V2)
 * Permet de configurer en toute clarté un Grade avec :
 * - Rôle Maître (identité / rôle principal obligatoire)
 * - Rôles Secondaires / Additionnels adaptatifs (cumulatifs, permissions, vocal, salons)
 */
async function generateGradeManagementPayload(guild, draft = null, activeSelector = null, noticeMessage = null) {
  const grades = await getGuildGrades(guild.id);

  // Si aucun brouillon n'est fourni, on sélectionne le 1er grade existant ou un modèle neuf
  if (!draft) {
    if (grades.length > 0) {
      const g = grades[0];
      draft = {
        grade_key: g.grade_key,
        name: g.name,
        master_role_id: g.master_role_id || (g.role_ids[0] || null),
        secondary_role_ids: g.role_ids.filter(id => id !== (g.master_role_id || g.role_ids[0])),
        isNew: false
      };
    } else {
      draft = {
        grade_key: '',
        name: '',
        master_role_id: null,
        secondary_role_ids: [],
        isNew: true
      };
    }
  }

  const container = { type: 17, components: [] };
  container.components.push({
    type: 10,
    content: "🛡️ **Gestionnaire de Grades — Rôle Maître & Multi-Rôles**"
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  if (noticeMessage) {
    container.components.push({
      type: 10,
      content: noticeMessage
    });
    container.components.push({ type: 14, spacing: 1 });
  }

  // Affichage du Rôle Maître
  let masterDisplay = '*Aucun rôle maître défini (Obligatoire)*';
  if (draft.master_role_id) {
    const role = guild.roles.cache.get(draft.master_role_id);
    masterDisplay = role ? `👑 <@&${role.id}> (\`@${role.name}\`)` : `👑 \`${draft.master_role_id}\``;
  }

  // Affichage des Rôles Secondaires
  let secondaryDisplay = '*Aucun rôle additionnel configuré*';
  if (draft.secondary_role_ids && draft.secondary_role_ids.length > 0) {
    secondaryDisplay = draft.secondary_role_ids
      .map(id => {
        const r = guild.roles.cache.get(id);
        return r ? `🎭 <@&${r.id}>` : `🎭 \`${id}\``;
      })
      .join(', ');
  }

  const statusBadge = draft.isNew ? '✨ **NOUVEAU GRADE (En cours de création)**' : '📝 **ÉDITION DU GRADE EXISTANT**';

  container.components.push({
    type: 10,
    content:
      `${statusBadge}\n\n` +
      `Configurez la structure de ce grade. L'attribution automatique équipera à la fois le **Rôle Maître** et tous les **Rôles Secondaires** (permissions, salons, hiérarchie).\n\n` +
      `📋 **Nom affiché :** ${draft.name ? `**${draft.name}**` : '*Non défini*'}\n` +
      `🔑 **Clé unique (ID interne) :** \`${draft.grade_key || 'Non définie'}\`\n\n` +
      `👑 **Rôle Maître (Principal / Hiérarchie) :**\n${masterDisplay}\n` +
      `*(Rôle d'affichage principal représentant le titre du membre)*\n\n` +
      `🎭 **Rôles Additionnels (${draft.secondary_role_ids?.length || 0}) :**\n${secondaryDisplay}\n` +
      `*(Rôles de permissions adaptatifs : salons réservés, alertes bot, vocaux, etc.)*`
  });
  container.components.push({ type: 14, spacing: 2 });

  // 1. Menu de sélection du grade à modifier (si des grades existent)
  if (grades.length > 0) {
    const options = [
      {
        label: '➕ Créer un nouveau grade',
        value: '__new__',
        description: 'Démarrer la configuration d\'un grade vierge'
      }
    ];

    for (const g of grades.slice(0, 24)) {
      const mRole = g.master_role_id ? guild.roles.cache.get(g.master_role_id)?.name : null;
      options.push({
        label: g.name.slice(0, 25),
        value: g.grade_key,
        description: `👑 ${mRole || 'Sans maître'} | 🎭 ${g.role_ids.length} rôle(s)`,
        default: !draft.isNew && draft.grade_key === g.grade_key
      });
    }

    const selectGradeRow = new ActionRowBuilder().addComponents(
      new StringSelectMenuBuilder()
        .setCustomId('select_grade_manage_choose')
        .setPlaceholder('Sélectionner un grade existant ou en créer un nouveau...')
        .addOptions(options)
    );
    container.components.push(selectGradeRow.toJSON());
  }

  // 2. Boutons de configuration des propriétés
  const rowConfigButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_grade_edit_info')
      .setLabel('Nom & Clé')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('✏️'),
    new ButtonBuilder()
      .setCustomId('btn_grade_set_master')
      .setLabel('Rôle Maître')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('👑'),
    new ButtonBuilder()
      .setCustomId('btn_grade_set_secondary')
      .setLabel('Rôles Secondaires')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('🎭'),
    new ButtonBuilder()
      .setCustomId('btn_grade_new')
      .setLabel('Nouveau Grade')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('➕')
  );
  container.components.push(rowConfigButtons.toJSON());

  // 3. Boutons d'action (Sauvegarder, Supprimer, Retour)
  const canSave = Boolean(draft.grade_key && draft.name && draft.master_role_id);
  const rowActionButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_grade_save')
      .setLabel('Sauvegarder le Grade')
      .setStyle(ButtonStyle.Success)
      .setEmoji('💾'),
    new ButtonBuilder()
      .setCustomId('btn_grade_delete')
      .setLabel('Supprimer ce Grade')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️')
      .setDisabled(draft.isNew || !draft.grade_key),
    new ButtonBuilder()
      .setCustomId('btn_grade_back_recrutement')
      .setLabel('Retour Recrutement')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );
  container.components.push(rowActionButtons.toJSON());

  // 4. Sélecteurs contextuels (si un bouton de rôle a été cliqué)
  if (activeSelector === 'master') {
    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId('select_grade_pick_master')
      .setPlaceholder('👑 Choisissez le Rôle Maître pour ce grade...')
      .setMinValues(1)
      .setMaxValues(1);
    const row = new ActionRowBuilder().addComponents(roleSelect);
    container.components.push(row.toJSON());
  } else if (activeSelector === 'secondary') {
    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId('select_grade_pick_secondary')
      .setPlaceholder('🎭 Sélectionnez les rôles additionnels / permissions (0 à 10)...')
      .setMinValues(0)
      .setMaxValues(10);
    const row = new ActionRowBuilder().addComponents(roleSelect);
    container.components.push(row.toJSON());
  }

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 7. CANVAS WELCOME - LAYOUT V2
 */
async function generateCanvasPayload(guild) {
  const template = await getGuildSettings(guild.id) || {};

  const canvasCfg = template.settings?.canvas || {};
  const gradStart = canvasCfg.gradient_start || '#0a0a0f';
  const gradEnd = canvasCfg.gradient_end || '#201135';
  const neonLeft = canvasCfg.neon_left || '#9b59b6';
  const neonRight = canvasCfg.neon_right || '#3498db';
  const bgUrl = canvasCfg.background_url || '*Aucune*';

  const container = { type: 17, components: [] };
  container.components.push({ type: 10, content: "🖼️ **Canvas Welcome — Configuration**" });
  container.components.push({ type: 14, spacing: 1, divider: true });
  container.components.push({
    type: 10, content:
      `🎨 **Dégradé de fond :** \`${gradStart}\` → \`${gradEnd}\`\n` +
      `✨ **Néon Gauche (Logo):** \`${neonLeft}\`\n` +
      `✨ **Néon Droit (Avatar):** \`${neonRight}\`\n` +
      `🖼️ **Image de fond (URL):** ${bgUrl !== '*Aucune*' ? `\`${bgUrl}\`` : bgUrl}`
  });
  container.components.push({ type: 14, spacing: 2 });

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('btn_canvas_edit_gradient').setLabel('🎨 Dégradé').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('btn_canvas_edit_neons').setLabel('✨ Néons').setStyle(ButtonStyle.Primary),
    new ButtonBuilder().setCustomId('btn_canvas_edit_bg').setLabel('🖼️ Image Fond').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('btn_canvas_reset').setLabel('🔄 Réinitialiser').setStyle(ButtonStyle.Danger),
    new ButtonBuilder().setCustomId('btn_config_help_canvas').setLabel('Aide').setStyle(ButtonStyle.Secondary).setEmoji('❓')
  );
  const rowBack = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
  );
  container.components.push(row.toJSON());
  container.components.push(rowBack.toJSON());

  return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
}

/**
 * 8. SANCTION PANEL CONFIGURATION
 */
async function generateSanctionPanelConfigPayload(guild, successMessage = null) {
  const { findChannelByBehavior } = require('../../utils/channelResolver');
  const panelChannel = await findChannelByBehavior(guild, 'sanction_panel');

  const container = { type: 17, components: [] };
  const isDeployed = Boolean(panelChannel);

  container.components.push({
    type: 10,
    content:
      `⚖️ **PANNEAU DE MODÉRATION & SANCTIONS — CONFIGURATION V2**\n\n` +
      `• **Statut du Panneau :** ${isDeployed ? `🟢 **OPÉRATIONNEL** (<#${panelChannel.id}>)` : '⚠️ **NON DÉTECTÉ / SALON MANQUANT**'}\n` +
      `• **Comportement requis :** \`[behavior:sanction_panel]\` dans le topic du salon.\n\n` +
      `*Le panneau interactif permet aux modérateurs d'appliquer des avertissements (Warn), exclusions temporaires (Mute) ou bannissements (Ban) en direct.*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  if (successMessage) {
    container.components.push({ type: 10, content: successMessage });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  const chanSelect = new ChannelSelectMenuBuilder()
    .setCustomId('botconfig:sanctions:set_channel')
    .setPlaceholder('Assigner ou modifier le salon pour le Panneau de Sanctions...')
    .setChannelTypes([ChannelType.GuildText]);

  const rowBtns = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:sanctions:deploy')
      .setLabel(isDeployed ? 'Reposter / Mettre à Jour le Panneau' : 'Déployer le Panneau')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('⚖️')
      .setDisabled(!panelChannel),
    new ButtonBuilder()
      .setCustomId('btn_config_help_sanctions')
      .setLabel('Aide')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('❓'),
    new ButtonBuilder()
      .setCustomId('botconfig:nav:admin')
      .setLabel('Retour Administration')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );

  container.components.push(new ActionRowBuilder().addComponents(chanSelect).toJSON());
  container.components.push(rowBtns.toJSON());

  return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
}

/**
 * 9. AIDE INTERACTIVE DÉDIÉE & GUIDE DE DOCUMENTATION
 * @param {string} sectionName - 'hub' | 'prefix' | 'modules' | 'permissions' | 'general' | 'logs' | 'templates' | 'tickets' | 'antinuke' | 'recrutement' | 'sanctions' | 'canvas' | 'autorole_panels'
 * @param {Guild} guild - Serveur Discord
 */
function generateBotConfigHelpPayload(sectionName = 'hub', guild) {
  const container = { type: 17, components: [] };
  let returnCustomId = 'btn_config_main_menu';

  // ── 0. SECTION PERMISSIONS DYNAMIQUES ───────────────────────────────────────
  if (sectionName === 'permissions') {
    container.components.push({
      type: 10,
      content:
        `🛡️ **GUIDE — PERMISSIONS DYNAMIQUES & HIÉRARCHIE**\n\n` +
        `Sentinel utilise un système de permissions adaptatif par serveur basé sur des priorités numériques.\n\n` +
        `• **⚡ Priorité Numérique :** Chaque niveau possède une valeur entière (ex: 10, 25, 50, 100). Plus le chiffre est élevé, plus le grade est important.\n` +
        `• **📈 Héritage Cumulatif :** Un niveau de priorité supérieur hérite automatiquement des commandes autorisées de tous les niveaux de priorité inférieure ou égale.\n` +
        `• **⛔ Refus Explicites :** Vous pouvez interdire une commande spécifique pour un niveau. Ce refus prend le pas sur les autorisations héritées.\n` +
        `• **🛡️ Protection contre le Ciblage :** Un membre ne peut sanctionner (*kick, ban, mute, nick, drag...*) qu'un membre dont la priorité est **strictement inférieure** à la sienne.\n` +
        `• **👑 Propriétaire du Serveur :** L'Owner dispose de tous les accès (\`*\`) et ne peut jamais être ciblé.\n` +
        `• **⚠️ Administrateurs :** La permission Discord \`ADMINISTRATOR\` ne contourne plus les règles du bot.`
    });
    container.components.push({ type: 14, spacing: 2 });

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_hub_permissions').setLabel('Gérer les Niveaux').setStyle(ButtonStyle.Primary).setEmoji('🔐'),
      new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
    );
    container.components.push(navRow.toJSON());

    return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
  }

  // ── 1. SECTION PREFIX (+) ──────────────────────────────────────────────────
  if (sectionName === 'prefix') {
    container.components.push({
      type: 10,
      content:
        `⌨️ **COMMANDES AVEC PRÉFIXE (+)**\n\n` +
        `*Toutes ces commandes s'exécutent avec le préfixe \`+\` dans les salons de texte autorisés.*`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 💬 1. Gestion des Messages & Logs\n` +
        `• **\`+logs [date | type | @user | mot-clé]\`** : Recherche et filtre les logs avec horodatage complet (Jour/Mois/Année), type et IDs.\n` +
        `• **\`+snipe\`** : Affiche le contenu, l'auteur et l'heure du dernier message supprimé dans le salon.\n` +
        `• **\`+clear [1-100]\`** : Supprime jusqu'à 100 messages récents (filtre auto les messages >14 jours).\n` +
        `• **\`+say [#salon] [texte]\`** : Le bot envoie votre texte dans le salon ciblé et supprime la commande.\n` +
        `• **\`+transfer\`** : Copie emojis et sons de soundboard entre serveurs autorisés.`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 🔒 2. Modération des Salons\n` +
        `• **\`+view\`** : Masque le salon actuel pour le rôle \`@everyone\`.\n` +
        `• **\`+unview\`** : Rend le salon actuel visible pour le rôle \`@everyone\`.\n` +
        `• **\`+lock\`** : Interdit l'envoi de messages dans ce salon pour \`@everyone\`.\n` +
        `• **\`+unlock\`** : Autorise l'envoi de messages dans ce salon pour \`@everyone\`.\n` +
        `• **\`+lockall\`** : Verrouille l'envoi de messages dans **tous les salons textuels** du serveur.\n` +
        `• **\`+unlockall\`** : Déverrouille l'envoi de messages dans **tous les salons textuels**.`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 🎙️ 3. Gestion Vocale & Membres\n` +
        `• **\`+find [@membre / ID]\`** : Localise un membre en vocal et fournit un lien cliquable direct.\n` +
        `• **\`+drag [@membre / ID]\`** : Téléporte instantanément un membre connecté vers votre salon vocal.\n` +
        `• **\`+moveall [ID salon]\`** : Déplace tous les membres de votre vocal vers un autre salon vocal cible.\n` +
        `• **\`+muteall\`** : Rend muets tous les membres de votre vocal (*ignore les rôles supérieurs ou égaux*).\n` +
        `• **\`+nick [@membre] [pseudo]\`** : Change le surnom d'un membre sur le serveur (\`reset\` pour réinitialiser).`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 📊 4. Statistiques & Graphiques HD (Statbot)\n` +
        `• **\`!s [@membre]\`** / **\`!stats\`** (ou \`+s\`) : Génère une carte graphique Canvas ultra-moderne avec vos rangs, compteurs 1j/7j/14j messages/vocal, top salons et courbes d'activité.\n` +
        `• **\`!topstats\`** / **\`!serverstats\`** (ou \`+topstats\`) : Génère la carte graphique Canvas HD du Top 3 membres et salons les plus actifs sur 14 jours.`
    });
    container.components.push({ type: 14, spacing: 2 });

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_help_hub').setLabel('Sommaire').setStyle(ButtonStyle.Primary).setEmoji('📖'),
      new ButtonBuilder().setCustomId('btn_config_help_modules').setLabel('Modules & Admin').setStyle(ButtonStyle.Secondary).setEmoji('🛡️'),
      new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour au Hub').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
    );
    container.components.push(navRow.toJSON());

    return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
  }

  // ── 2. SECTION MODULES & ADMIN ─────────────────────────────────────────────
  if (sectionName === 'modules') {
    container.components.push({
      type: 10,
      content:
        `🛡️ **MODULES & FONCTIONNALITÉS DU HUB**\n\n` +
        `*Toutes ces fonctionnalités sont gérées directement depuis les boutons et panneaux d'embeds de \`/botconfig\`.*`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### ⚙️ Organisation & Sécurité\n` +
        `• **⚙️ Général** : Préfixe personnalisé (\`*\`, \`+\`, etc.) et attribution d'un rôle automatique à l'arrivée.\n` +
        `• **📊 Salons & Logs** : Configuration des 6 salons de logs système & salons auto-clear périodiques.\n` +
        `• **📁 Templates JSON** : Sauvegarde et clonage intégrale de la structure de serveurs Discord.\n` +
        `• **🛡️ Anti-Nuke** : Bouclier anti-raid, détection de suppressions massives et protection anti-liens.\n` +
        `• **⚖️ Sanctions** : Panneau de modération embed interactif (Warn, Mute, Ban, Historique).`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 👥 Communauté & Outils Avancés\n` +
        `• **🎫 Tickets Support** : Panneau public V2, formulaires modals de création, prise en charge et fermeture.\n` +
        `• **🤝 Recrutement** : Système de candidatures staff avec salon d'avis et délibération.\n` +
        `• **📊 Stat Channels** : Salons vocaux verrouillés affichant les compteurs en temps réel (membres, vocaux, bots).\n` +
        `• **👥 Mass Role** : Attribution ou retrait massif de rôles (Humains, Bots ou Tous) avec cadencement anti-429.`
    });
    container.components.push({ type: 14, spacing: 2 });

    const navRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_help_hub').setLabel('Sommaire').setStyle(ButtonStyle.Primary).setEmoji('📖'),
      new ButtonBuilder().setCustomId('btn_config_help_prefix').setLabel('Commandes Prefix').setStyle(ButtonStyle.Secondary).setEmoji('⌨️'),
      new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour au Hub').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
    );
    container.components.push(navRow.toJSON());

    return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
  }

  // ── 3. SECTIONS MODULES SPÉCIFIQUES ────────────────────────────────────────
  if (sectionName === 'general') {
    returnCustomId = 'btn_config_hub_general';
    container.components.push({ type: 10, content: "❓ **Guide — Paramètres Généraux**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Auto-Role d'Arrivée** : Attribue automatiquement un rôle (ex: `👤 | Membre`) dès qu'un nouvel utilisateur rejoint le serveur.\n" +
        "• **Sélection du Rôle** : Utilisez le menu déroulant sous la configuration pour choisir le rôle par défaut.\n" +
        "• **Préfixe des Commandes** : Définit le symbole de préfixe pour les commandes textuelles du bot.\n" +
        "• **Vocaux de Rôle & Catégories** : Permet d'associer un rôle à une catégorie parente. Tout membre acquérant ce rôle recevra automatiquement son salon vocal privé permanent avec panneau de contrôle TempVoice dans la catégorie choisie."
    });
  } else if (sectionName === 'logs') {
    returnCustomId = 'botconfig:hub:logs';
    container.components.push({ type: 10, content: "❓ **Guide — Salons & Architecture Logs V2**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **6 Salons de Logs Dédiés** : Traçabilité inviolable par catégorie (Sécurité, Modération, Messages, Vocal, Membres, Serveur).\n" +
        "• **Sécurité HMAC SHA-256** : Chaque log important est horodaté et signé cryptographiquement contre toute altération.\n" +
        "• **File d'Attente Anti-Rate-Limit** : Regroupement intelligent (batching) des envois pour ne jamais saturer l'API Discord.\n" +
        "• **Auto-Setup en 1 Clic** : Le bouton `⚡ Auto-Configuration` crée la catégorie `📋・LOGS SENTINEL`, configure les permissions privées et déploie les 6 salons instantanément.\n" +
        "• **Salons Spéciaux** : Salons de bienvenue, départs, honeypot, boost et panneaux de sanctions."
    });
  } else if (sectionName === 'templates') {
    returnCustomId = 'botconfig:hub:templates';
    container.components.push({ type: 10, content: "❓ **Guide — Système de Templates V2**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Dissociation Structure & Métier** : Un template exporte et importe uniquement la structure Discord (rôles, salons, permissions) sans écraser vos réglages bot.\n" +
        "• **Auto-Backup & Rollback 1-Clic** : Sauvegarde d'urgence automatique avant tout chargement destructif avec possibilité de retour arrière immédiat.\n" +
        "• **4 Modes de Déploiement** : Complet, Fusion (Merge), Rôles uniquement, ou Salons uniquement avec prévisualisation et suivi en temps réel.\n" +
        "• **Importation par Fichier .json** : Déposez directement un fichier `.json` dans le salon pour l'importer instantanément."
    });
  } else if (sectionName === 'tickets') {
    returnCustomId = 'btn_config_hub_tickets';
    container.components.push({ type: 10, content: "❓ **Guide — Support Tickets V2**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Persistance MySQL Dédiée** : Configuration découplée stockée dans `guild_tickets_config` avec Cache RAM L1 ultra-rapide.\n" +
        "• **Catégories & Modales** : Formulaires d'informations personnalisables (UserInfo) avec acquittement instantané et anti-fuite mémoire.\n" +
        "• **Contrôles Staff Avancés** : Prise en charge (`claim`/`unclaim`), renommage avec anti-rate-limit Discord (2 / 10 min), salon miroir staff et gestion des membres.\n" +
        "• **Transcriptions HTML Sombre Stylisées** : Génération d'un fichier `.html` complet avec avatars, horodatages et pièces jointes envoyé dans les logs et en MP au créateur.\n" +
        "• **Compatibilité Anti-Nuke V2** : Retrait automatique des snapshots pour que l'Auto-Heal ne recrée jamais un ticket fermé."
    });
  } else if (sectionName === 'antinuke') {
    returnCustomId = 'botconfig:antiraid:hub';
    container.components.push({ type: 10, content: "❓ **Guide — Anti-Raid & Défense Active V2**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Flux WebSocket Audit Log Natif** : Détection instantanée des actions destructrices (suppressions massives de salons/rôles, bans non autorisés, webhooks pirates).\n" +
        "• **Auto-Heal Réactif** : Prise d'empreinte (snapshots) permanente et restauration automatique immédiate de la structure en cas d'attaque.\n" +
        "• **Honeypot Anti-Hack** : Salon piège en première position qui neutralise instantanément tout compte compromis ou token-grabber.\n" +
        "• **Anti-Spam Comportemental Cross-Channel** : Analyse de vélocité et similarité textuelle sur l'ensemble des salons avec sanctions modulables.\n" +
        "• **Protection Anti-Lien & Captcha Canvas** : Filtrage strict des invitations/liens interdits et vérification visuelle par image Canvas."
    });
  } else if (sectionName === 'sanctions') {
  } else if (sectionName === 'reglement') {
    returnCustomId = 'btn_config_hub_reglement';
    container.components.push({ type: 10, content: "❓ **Guide — Règlement Officiel du Serveur**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Salon du Règlement** : Choisissez le salon où le message officiel de vos règles sera posté.\n" +
        "• **Titre & Règles** : Personnalisez le texte intégral, vos articles ou chartes via la fenêtre de saisie.\n" +
        "• **Rôles Attribués** : Définissez le(s) rôle(s) qui seront accordés au membre lorsqu'il accepte le règlement.\n" +
        "• **Bouton d'Acceptation** : Bouton vert sécurisé qui valide le règlement et accorde les accès via la file anti rate-limit."
    });
  } else if (sectionName === 'role_menus' || sectionName === 'autorole_panels') {
    returnCustomId = 'btn_config_hub_role_menus';
    container.components.push({ type: 10, content: "❓ **Guide — Gestionnaire de Role Menus**" });
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10, content:
        "• **Plusieurs Menus** : Créez autant de menus de rôles indépendants que vous le souhaitez.\n" +
        "• **Modification 1 à 1** : Sélectionnez n'importe quel menu existant pour modifier son contenu, ajouter/retirer des options et mettre à jour le message Discord.\n" +
        "• **Type d'interaction** : Choisissez entre des Boutons interactifs ou un Menu Déroulant (Dropdown).\n" +
        "• **Attribution Multiple** : Associez de 1 à 10 rôles par bouton ou élément de sélection."
    });
  } else {
    // ── SOMMAIRE & VUE D'ENSEMBLE DU HUB PAR DÉFAUT ───────────────────────────
    container.components.push({
      type: 10,
      content:
        `📖 **CENTRE D'AIDE & DOCUMENTATION SENTINEL**\n\n` +
        `Bienvenue sur le guide officiel de **Sentinel**. Toutes les fonctionnalités sont centralisées pour simplifier l'administration de votre serveur Discord.`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 🚀 Accès Rapide aux Commandes Slash\n` +
        `• **\`/botconfig\`** : Ouvre le Hub d'administration centralisé ci-présent.\n` +
        `• **\`/botconfig public\`** : Espace réservé à la configuration des options publiques.`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });

    container.components.push({
      type: 10,
      content:
        `### 🧭 Choisissez une Catégorie d'Aide :\n` +
        `• Cliquez sur **⌨️ Commandes Prefix** pour découvrir les 11 commandes utilitaires (\`+snipe\`, \`+clear\`, \`+lock\`, \`+drag\`...).\n` +
        `• Cliquez sur **🛡️ Modules & Admin** pour consulter le fonctionnement des panneaux d'embeds (Anti-Nuke, Tickets, Mass Role, Sanctions...).`
    });
    container.components.push({ type: 14, spacing: 2 });

    const rowButtons = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('btn_config_help_prefix').setLabel('Commandes Prefix (+)').setStyle(ButtonStyle.Primary).setEmoji('⌨️'),
      new ButtonBuilder().setCustomId('btn_config_help_modules').setLabel('Modules & Admin').setStyle(ButtonStyle.Primary).setEmoji('🛡️'),
      new ButtonBuilder().setCustomId('btn_config_main_menu').setLabel('Retour au Hub').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
    );
    container.components.push(rowButtons.toJSON());

    return {
      components: [container],
      flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
    };
  }

  container.components.push({ type: 14, spacing: 2 });
  container.components.push(new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId(returnCustomId).setLabel('Retour').setStyle(ButtonStyle.Secondary).setEmoji('⬅️')
  ).toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 10. RÈGLEMENT DU SERVEUR — LAYOUT V2
 */
async function generateReglementPayload(guild, statusMsg = null, draft = null, activeSelector = null) {
  const existingRules = await getRulesPanel(guild.id);
  const container = { type: 17, components: [] };

  if (statusMsg) {
    container.components.push({ type: 10, content: statusMsg });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  container.components.push({
    type: 10,
    content: `📜 **Configuration du Règlement — ${guild.name}**`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  const activeDraft = draft || {
    id: existingRules?.id || null,
    messageId: existingRules?.message_id || null,
    channelId: existingRules?.channel_id || null,
    title: existingRules?.title || '📜 Règlement du Serveur',
    description: existingRules?.description || 'Veuillez lire attentivement le règlement du serveur avant d\'interagir.\nCliquez sur le bouton ci-dessous pour accepter le règlement et débloquer vos accès.',
    color: existingRules?.color || '#5865F2',
    isPlainText: existingRules ? !!existingRules.is_plain_text : false,
    buttonLabel: existingRules?.options?.[0]?.label || 'Accepter le règlement',
    buttonEmoji: existingRules?.options?.[0]?.emoji || '✅',
    roleIds: existingRules?.options?.[0]?.role_ids || []
  };

  const channelDisplay = activeDraft.channelId ? `<#${activeDraft.channelId}>` : '⚠️ *Aucun salon sélectionné*';
  const formatDisplay = activeDraft.isPlainText ? '📝 **Texte brut** (Idéal pour charte / lisibilité)' : `🎨 **Embed Discord** (\`${activeDraft.color}\`)`;
  const rolesDisplay = (activeDraft.roleIds && activeDraft.roleIds.length > 0)
    ? activeDraft.roleIds.map(rid => `<@&${rid}>`).join(', ')
    : '⚠️ *Aucun rôle sélectionné (aucun accès ne sera accordé)*';
  const statusDisplay = activeDraft.messageId
    ? `✅ **Déployé** dans <#${activeDraft.channelId}> (Message: \`${activeDraft.messageId}\`)`
    : '⚪ **Non déployé**';

  container.components.push({
    type: 10,
    content:
      `🛠️ **Paramètres du Règlement Officiel :**\n\n` +
      `• **Statut actuel :** ${statusDisplay}\n` +
      `• **Salon de publication :** ${channelDisplay}\n` +
      `• **Format de publication :** ${formatDisplay}\n` +
      `• **Titre :** *${activeDraft.title || 'Sans titre'}*\n` +
      `• **Bouton d'acceptation :** \`${activeDraft.buttonEmoji || '✅'} ${activeDraft.buttonLabel || 'Accepter le règlement'}\`\n` +
      `• **Rôle(s) attribué(s) lors de la validation :** ${rolesDisplay}\n\n` +
      `**Aperçu du contenu :**\n${activeDraft.description ? activeDraft.description.slice(0, 300) + (activeDraft.description.length > 300 ? '...' : '') : '*Aucun texte défini*'}`
  });

  container.components.push({ type: 14, spacing: 2 });

  // Rangée 1 : Édition du contenu
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_reglement_set_channel')
      .setLabel('Choisir Salon')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📢'),
    new ButtonBuilder()
      .setCustomId('btn_reglement_set_content')
      .setLabel('Titre & Règles')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('✏️'),
    new ButtonBuilder()
      .setCustomId('btn_reglement_set_roles')
      .setLabel('Rôles Attribués')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('🎭'),
    new ButtonBuilder()
      .setCustomId('btn_reglement_toggle_format')
      .setLabel(activeDraft.isPlainText ? 'Passer en Embed' : 'Passer en Texte')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🎨')
  );

  // Rangée 2 : Bouton & Déploiement
  const canPublish = activeDraft.channelId && activeDraft.roleIds && activeDraft.roleIds.length > 0;
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_reglement_set_button')
      .setLabel('Bouton d\'Acceptation')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🔘'),
    new ButtonBuilder()
      .setCustomId('btn_reglement_publish')
      .setLabel(activeDraft.messageId ? 'Mettre à Jour le Règlement' : 'Publier le Règlement')
      .setStyle(ButtonStyle.Success)
      .setEmoji(activeDraft.messageId ? '💾' : '🚀')
      .setDisabled(!canPublish),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Retour')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );

  container.components.push(row1.toJSON());
  container.components.push(row2.toJSON());

  // Sélecteur contextuel de salon
  if (activeSelector === 'channel') {
    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId('select_reglement_channel')
      .setPlaceholder('📢 Choisissez le salon du règlement...')
      .setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
    container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());
  }

  // Sélecteur contextuel de rôles
  if (activeSelector === 'roles') {
    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId('select_reglement_roles')
      .setPlaceholder('🎭 Choisissez le(s) rôle(s) attribué(s) à la validation (1 à 10)...')
      .setMinValues(1)
      .setMaxValues(10);
    container.components.push(new ActionRowBuilder().addComponents(roleSelect).toJSON());
  }

  return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
}

/**
 * 11. GESTIONNAIRE DE ROLE MENUS MULTIPLES — LAYOUT V2
 */
async function generateRoleMenusPayload(guild, statusMsg = null, draft = null, activeSelector = null) {
  const publishedMenus = await getRoleMenus(guild.id);
  const container = { type: 17, components: [] };

  if (statusMsg) {
    container.components.push({ type: 10, content: statusMsg });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  container.components.push({
    type: 10,
    content: `🎭 **Gestionnaire de Role Menus — ${guild.name}**\n` +
             `Créez plusieurs menus de rôles interactifs indépendants et modifiez-les librement à tout moment.`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // Liste des menus existants sur le serveur
  if (publishedMenus.length > 0) {
    const listLines = publishedMenus.map(m => {
      const channelMention = `<#${m.channel_id}>`;
      const typeLabel = m.interaction_type === 'dropdown' ? '📋 Menu Déroulant' : '🔘 Boutons';
      const formatLabel = m.is_plain_text ? '📝 Texte' : '🎨 Embed';
      const isCurrentlyEditing = draft?.id && Number(draft.id) === Number(m.id) ? ' *(en cours d\'édition)*' : '';
      return `• **[#${m.id}] ${m.title || 'Sans titre'}** dans ${channelMention} [${typeLabel} | ${formatLabel}] (\`${m.options?.length || 0}\` options)${isCurrentlyEditing}`;
    }).join('\n');

    container.components.push({
      type: 10,
      content: `**📋 Role Menus actifs sur le serveur (${publishedMenus.length}) :**\n${listLines}`
    });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  // Brouillon actif (nouveau ou en cours d'édition)
  const activeDraft = draft || {
    id: null,
    messageId: null,
    channelId: null,
    title: '🎭 Choix des Rôles',
    description: 'Cliquez sur les options ci-dessous pour choisir vos rôles.',
    color: '#5865F2',
    isPlainText: false,
    interactionType: 'buttons',
    options: []
  };

  const isEditing = !!activeDraft.id;
  const channelDisplay = activeDraft.channelId ? `<#${activeDraft.channelId}>` : '⚠️ *Aucun salon sélectionné*';
  const formatDisplay = activeDraft.isPlainText ? '📝 **Texte brut**' : `🎨 **Embed Discord** (\`${activeDraft.color}\`)`;
  const typeDisplay = activeDraft.interactionType === 'dropdown' ? '📋 **Menu Déroulant** (Dropdown)' : '🔘 **Boutons Interactifs**';

  let optionsDisplay = '*Aucune option configurée dans ce menu.*';
  if (activeDraft.options && activeDraft.options.length > 0) {
    optionsDisplay = activeDraft.options.map((opt, i) => {
      const rolesTxt = (opt.role_ids || []).map(rid => `<@&${rid}>`).join(', ') || '*(aucun rôle)*';
      const emojiTxt = opt.emoji ? `${opt.emoji} ` : '';
      return `**${i + 1}.** ${emojiTxt}\`${opt.label}\` ➔ ${rolesTxt}`;
    }).join('\n');
  }

  container.components.push({
    type: 10,
    content:
      `🛠️ **${isEditing ? `Modification du Role Menu #${activeDraft.id}` : 'Création d\'un Nouveau Role Menu'} :**\n\n` +
      `• **Salon de destination :** ${channelDisplay}\n` +
      `• **Format de publication :** ${formatDisplay}\n` +
      `• **Type d'interaction :** ${typeDisplay}\n` +
      `• **Titre :** *${activeDraft.title || 'Sans titre'}*\n` +
      `• **Description :** *${activeDraft.description ? activeDraft.description.slice(0, 150) + (activeDraft.description.length > 150 ? '...' : '') : 'Aucune'}*\n\n` +
      `**Boutons / Options du menu (${activeDraft.options?.length || 0}) :**\n${optionsDisplay}`
  });

  container.components.push({ type: 14, spacing: 2 });

  // Rangée 1 : Propriétés
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_set_channel')
      .setLabel('Choisir Salon')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('📢'),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_set_content')
      .setLabel('Titre & Texte')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('✏️'),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_toggle_format')
      .setLabel(activeDraft.isPlainText ? 'Passer en Embed' : 'Passer en Texte')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🎨'),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_toggle_type')
      .setLabel(activeDraft.interactionType === 'dropdown' ? 'Mode Boutons' : 'Mode Menu Déroulant')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🔄')
  );

  // Rangée 2 : Options & Déploiement
  const canPublish = activeDraft.channelId && activeDraft.options?.length > 0;
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_add_option')
      .setLabel('Ajouter Rôles')
      .setStyle(ButtonStyle.Success)
      .setEmoji('➕'),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_remove_option_menu')
      .setLabel('Retirer Option')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('➖')
      .setDisabled(!activeDraft.options || activeDraft.options.length === 0),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_publish')
      .setLabel(isEditing ? 'Mettre à Jour le Menu' : 'Publier le Menu')
      .setStyle(ButtonStyle.Success)
      .setEmoji(isEditing ? '💾' : '🚀')
      .setDisabled(!canPublish),
    new ButtonBuilder()
      .setCustomId('btn_rolemenu_new')
      .setLabel('Nouveau Menu')
      .setStyle(ButtonStyle.Primary)
      .setEmoji('✨')
  );

  // Rangée 3 : Suppression & Retour
  const row3 = new ActionRowBuilder();
  if (isEditing) {
    row3.addComponents(
      new ButtonBuilder()
        .setCustomId('btn_rolemenu_delete')
        .setLabel(`Supprimer Menu #${activeDraft.id}`)
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🗑️')
    );
  }
  row3.addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Retour')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );

  container.components.push(row1.toJSON());
  container.components.push(row2.toJSON());
  container.components.push(row3.toJSON());

  // Menu déroulant pour charger un Role Menu existant et le modifier
  if (publishedMenus.length > 0) {
    const loadSelect = new StringSelectMenuBuilder()
      .setCustomId('select_rolemenu_load')
      .setPlaceholder('🎯 Choisir un Role Menu existant à modifier...')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(
        publishedMenus.slice(0, 25).map(m =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`[#${m.id}] ${(m.title || 'Sans titre').slice(0, 75)}`)
            .setValue(String(m.id))
            .setDescription(`Salon: #${guild.channels.cache.get(m.channel_id)?.name || m.channel_id} | ${m.options?.length || 0} opt`)
            .setEmoji('✏️')
        )
      );
    container.components.push(new ActionRowBuilder().addComponents(loadSelect).toJSON());
  }

  // Sélecteur de salon contextuel si demandé
  if (activeSelector === 'channel') {
    const channelSelect = new ChannelSelectMenuBuilder()
      .setCustomId('select_rolemenu_channel')
      .setPlaceholder('📢 Choisissez le salon de publication...')
      .setChannelTypes([ChannelType.GuildText, ChannelType.GuildAnnouncement]);
    container.components.push(new ActionRowBuilder().addComponents(channelSelect).toJSON());
  }

  // Sélecteur de rôles pour l'option en cours de configuration
  if (activeSelector === 'role_option') {
    const roleSelect = new RoleSelectMenuBuilder()
      .setCustomId('select_rolemenu_option_roles')
      .setPlaceholder('🎭 Sélectionnez le(s) rôle(s) associé(s) à ce bouton (1 à 10)...')
      .setMinValues(1)
      .setMaxValues(10);
    container.components.push(new ActionRowBuilder().addComponents(roleSelect).toJSON());
  }

  // Sélecteur pour supprimer une option spécifique du menu en cours
  if (activeSelector === 'remove_option' && activeDraft.options && activeDraft.options.length > 0) {
    const removeSelect = new StringSelectMenuBuilder()
      .setCustomId('select_rolemenu_remove_option')
      .setPlaceholder('➖ Choisissez l\'option à retirer de ce menu...')
      .setMinValues(1)
      .setMaxValues(1)
      .addOptions(
        activeDraft.options.map((opt, idx) =>
          new StringSelectMenuOptionBuilder()
            .setLabel(`${idx + 1}. ${(opt.label || 'Sans libellé').slice(0, 80)}`)
            .setValue(String(opt.id || idx))
            .setDescription(`Rôles: ${(opt.role_ids || []).length}`)
            .setEmoji(opt.emoji || '🔘')
        )
      );
    container.components.push(new ActionRowBuilder().addComponents(removeSelect).toJSON());
  }

  return { components: [container], flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral };
}

const generateInteractivePanelsPayload = generateRoleMenusPayload;

/**
 * 11. STAT CHANNELS — LAYOUT V2
 */
async function generateStatChannelsPayload(guild, statusMsg = null) {
  const template = await getGuildSettings(guild.id) || { settings: {} };
  const statConfig = template.settings?.stat_channels || {};
  const timezone = statConfig.timezone || 'Europe/Paris';
  const enabledStats = statConfig.enabled || [];
  const channelIds = statConfig.channel_ids || {};

  // ── Construire la liste des stats activées pour l'affichage ──────────────
  const isHomGuild = guild.id === HOME_GUILD_ID;

  // Ligne de résumé : stats activées avec leur salon
  const statLines = Object.entries(STAT_DEFINITIONS)
    .filter(([key, def]) => !def.restricted || isHomGuild)
    .map(([key, def]) => {
      const isEnabled = enabledStats.includes(key);
      const chanId = channelIds[key];
      const chanDisplay = chanId ? `<#${chanId}>` : '*(non créé)*';
      return `${isEnabled ? '🟢' : '⚫'} **${def.label}** ${isEnabled ? `— ${chanDisplay}` : ''}`;
    })
    .join('\n');

  const container = { type: 17, components: [] };

  if (statusMsg) {
    container.components.push({ type: 10, content: statusMsg });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  container.components.push({ type: 10, content: '📊 **Stat Channels — Salons de Statistiques Dynamiques**' });
  container.components.push({ type: 14, spacing: 1, divider: true });
  container.components.push({
    type: 10,
    content:
      `🕒 **Fuseau Horaire :** \`${timezone}\`\n` +
      `📋 **Stats Configurées :** \`${enabledStats.length}\` activée(s)\n\n` +
      `**État des statistiques :**\n${statLines || '*Aucune stat configurée*'}\n\n` +
      `*Utilisez le menu ci-dessous pour activer/désactiver les statistiques, puis cliquez sur **🚀 Déployer**.*`
  });
  container.components.push({ type: 14, spacing: 2 });

  // ── Menu multi-sélection des statistiques ─────────────────────────────────
  const selectOptions = Object.entries(STAT_DEFINITIONS)
    .filter(([key, def]) => !def.restricted || isHomGuild)
    .map(([key, def]) =>
      new StringSelectMenuOptionBuilder()
        .setLabel(def.label)
        .setValue(key)
        .setDescription(def.description)
        .setEmoji(def.emoji)
        .setDefault(enabledStats.includes(key))
    );

  const allStatKeys = Object.keys(STAT_DEFINITIONS).filter(k => !STAT_DEFINITIONS[k].restricted || isHomGuild);
  const selectMenu = new StringSelectMenuBuilder()
    .setCustomId('select_config_stats_toggle')
    .setPlaceholder('Sélectionner les statistiques à activer...')
    .setMinValues(0)
    .setMaxValues(selectOptions.length)
    .addOptions(selectOptions);

  const rowSelect = new ActionRowBuilder().addComponents(selectMenu);
  container.components.push(rowSelect.toJSON());

  // ── Boutons d'action ──────────────────────────────────────────────────────
  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_stats_timezone')
      .setLabel('Fuseau Horaire')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('🕒'),
    new ButtonBuilder()
      .setCustomId('btn_config_stats_deploy')
      .setLabel('Déployer / Mettre à jour')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🚀'),
    new ButtonBuilder()
      .setCustomId('btn_config_stats_delete_all')
      .setLabel('Tout désactiver')
      .setStyle(ButtonStyle.Danger)
      .setEmoji('🗑️')
      .setDisabled(Object.keys(channelIds).length === 0),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Retour')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );
  container.components.push(rowButtons.toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

/**
 * 12. GESTION MASSIVE DE RÔLES (MASS ROLE) - LAYOUT V2
 */
function generateMassRolePayload(guild, state = {}, statusMessage = null) {
  const action = state.action || 'add'; // 'add' | 'remove'
  const target = state.target || 'humans'; // 'humans' | 'bots' | 'all'
  const roleId = state.roleId || null;

  const role = roleId ? guild.roles.cache.get(roleId) : null;

  const container = { type: 17, components: [] };

  container.components.push({
    type: 10,
    content:
      `👥 **ATTRIBUTION & RETRAIT MASSIF DE RÔLES (MASS ROLE) — ${guild.name.toUpperCase()}**\n\n` +
      `Gérez en un clic l'attribution ou le retrait d'un rôle pour l'ensemble de vos membres, bots ou humains.`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  if (statusMessage) {
    container.components.push({ type: 10, content: statusMessage });
    container.components.push({ type: 14, spacing: 1, divider: true });
  }

  const actionLabel = action === 'add' ? '➕ **Ajouter le rôle**' : '➖ **Retirer le rôle**';
  const targetLabel = target === 'humans' ? '👤 **Humains uniquement**' : (target === 'bots' ? '🤖 **Bots uniquement**' : '👥 **Tous les membres**');
  const roleDisplay = role ? `${role} (\`${role.name}\` - ID: \`${role.id}\`)` : '*⚠️ Aucun rôle sélectionné (utilisez le menu ci-dessous)*';

  let estimatedCount = 0;
  if (role && guild.members && guild.members.cache) {
    try {
      const cacheValues = Array.from(guild.members.cache.values());
      const filtered = cacheValues.filter(m => {
        if (target === 'humans') return !m.user?.bot;
        if (target === 'bots') return m.user?.bot;
        return true;
      });
      if (action === 'add') {
        estimatedCount = filtered.filter(m => !m.roles?.cache?.has(role.id)).length;
      } else {
        estimatedCount = filtered.filter(m => m.roles?.cache?.has(role.id)).length;
      }
    } catch (_) {}
  }

  container.components.push({
    type: 10,
    content:
      `### 📋 Paramètres de l'Opération\n\n` +
      `• **Action :** ${actionLabel}\n` +
      `• **Cible :** ${targetLabel}\n` +
      `• **Rôle sélectionné :** ${roleDisplay}\n` +
      (role ? `• **Membres concernés en cache :** \`${estimatedCount}\` membre(s)\n` : '')
  });
  container.components.push({ type: 14, spacing: 2 });

  // Rangée 1 : Choix de l'action (Ajouter / Retirer)
  const rowAction = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_act_add')
      .setLabel('➕ Mode Ajouter')
      .setStyle(action === 'add' ? ButtonStyle.Success : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_act_remove')
      .setLabel('➖ Mode Retirer')
      .setStyle(action === 'remove' ? ButtonStyle.Danger : ButtonStyle.Secondary)
  );

  // Rangée 2 : Choix de la cible (Humains / Bots / Tous)
  const rowTarget = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_tgt_humans')
      .setLabel('👤 Humains')
      .setStyle(target === 'humans' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_tgt_bots')
      .setLabel('🤖 Bots')
      .setStyle(target === 'bots' ? ButtonStyle.Primary : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_tgt_all')
      .setLabel('👥 Tous')
      .setStyle(target === 'all' ? ButtonStyle.Primary : ButtonStyle.Secondary)
  );

  // Rangée 3 : Sélecteur de rôle
  const rowRoleSelect = new ActionRowBuilder().addComponents(
    new RoleSelectMenuBuilder()
      .setCustomId('select_config_massrole_role')
      .setPlaceholder('🎭 Choisir le rôle à attribuer ou retirer...')
      .setMinValues(1)
      .setMaxValues(1)
  );

  // Rangée 4 : Exécution et Navigation
  const rowExecute = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId('btn_config_massrole_execute')
      .setLabel(action === 'add' ? '🚀 Lancer l\'ajout massif' : '⚠️ Lancer le retrait massif')
      .setStyle(action === 'add' ? ButtonStyle.Success : ButtonStyle.Danger)
      .setDisabled(!role),
    new ButtonBuilder()
      .setCustomId('btn_config_main_menu')
      .setLabel('Retour')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );

  container.components.push(rowAction.toJSON());
  container.components.push(rowTarget.toJSON());
  container.components.push(rowRoleSelect.toJSON());
  container.components.push(rowExecute.toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}



/**
 * 13. GÉNÉRATEUR DU PANNEAU HONEYPOT ANTI-HACK V2
 * @param {Guild} guild
 */
async function generateHoneypotPayload(guild) {
  const { getHoneypotChannelId } = require('../../features/honeypot/honeypot.service');
  const existingChannelId = await getHoneypotChannelId(guild.id);
  const existingChannel = existingChannelId ? guild.channels.cache.get(existingChannelId) : null;
  const isArmed = Boolean(existingChannel);

  const container = { type: 17, components: [] };

  container.components.push({
    type: 10,
    content:
      `🍯 **CENTRE DE SÉCURITÉ — HONEYPOT ANTI-HACK V2 — ${guild.name.toUpperCase()}**\n\n` +
      `• **Statut de Protection :** ${isArmed ? `🟢 **ARMÉ & ACTIF** (${existingChannel})` : '🔴 **DÉSACTIVÉ / INACTIF**'}\n` +
      `• **Position Stratégique :** \`Position 0 (Premier salon public)\`\n` +
      `• **Purge Programmée :** \`Automatique toutes les 10 minutes\`\n\n` +
      `*Le piège neutralise les selfbots et comptes piratés qui ciblent les premiers salons textuels accessibles pour diffuser des malwares.*`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  container.components.push({
    type: 10,
    content:
      `### 🛡️ Mécanisme de Défense Active\n` +
      `1. Un salon nommé **\`salon-piege\`** est créé tout en haut du serveur hors catégorie.\n` +
      `2. Dès qu'un compte infecté poste un **lien** (\`http/https/discord.gg\`) ou un **fichier/image** :\n` +
      `   • ⚡ **Suppression instantanée** du message suspect.\n` +
      `   • 📩 **Avertissement en MP** envoyé à l'utilisateur l'informant de son piratage.\n` +
      `   • 👢 **Expulsion immédiate (Kick)** pour couper le risque de propagation.`
  });
  container.components.push({ type: 14, spacing: 2, divider: true });

  const row = new ActionRowBuilder();
  if (isArmed) {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:honeypot:setup')
        .setLabel('Recréer / Réinitialiser le Salon Piège')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🔄'),
      new ButtonBuilder()
        .setCustomId('botconfig:honeypot:disable')
        .setLabel('Désactiver le Honeypot')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🛑')
    );
  } else {
    row.addComponents(
      new ButtonBuilder()
        .setCustomId('botconfig:honeypot:setup')
        .setLabel('Déployer le Honeypot Anti-Hack')
        .setStyle(ButtonStyle.Success)
        .setEmoji('🍯')
    );
  }

  row.addComponents(
    new ButtonBuilder()
      .setCustomId('botconfig:nav:admin')
      .setLabel('Retour Administration')
      .setStyle(ButtonStyle.Secondary)
      .setEmoji('⬅️')
  );

  container.components.push(row.toJSON());

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

module.exports = {
  generateHubPayload,
  generateAdminCategoryPayload,
  generateSecurityCategoryPayload,
  generateGeneralCategoryPayload,
  generateCommunityCategoryPayload,
  generateServicesCategoryPayload,
  generateGeneralPayload,
  generateLogsPayload,
  generateTemplatesPayload,
  generateAntiNukePayload,
  generateRecruitmentPayload,
  generateGradeManagementPayload,
  generateCanvasPayload,
  generateSanctionPanelConfigPayload,
  generateBotConfigHelpPayload,
  generateReglementPayload,
  generateRoleMenusPayload,
  generateInteractivePanelsPayload,
  generateStatChannelsPayload,
  generateMassRolePayload,
  generateHoneypotPayload,
  generateAntiRaidConfigPayload: require('../../features/antiraid/antiRaidConfig.ui').generateAntiRaidConfigPayload,
  setActiveHubTab,
  setActiveLogTab,
  setActiveChannelTab,
  setActiveGeneralTab,
  setActiveLogSelectedType,
  setActiveSpecialSelectedType,
  getMassRoleState,
  getRoleVoiceDraft,
  setRoleVoiceDraft,
  clearRoleVoiceDraft
};
