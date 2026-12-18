const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');

/**
 * Construit l'embed du panneau de contrôle
 */
function getPanelEmbed(channel, config) {
  const owner = channel.guild.members.cache.get(config.ownerId);
  const statusStr = config.locked ? '🔒 Verrouillé (Salle d\'attente)' : '🔓 Ouvert';
  const visibilityStr = config.hidden ? '👁️ Masqué' : '👁️ Visible';
  const currentLimit = (channel.userLimit !== undefined && channel.userLimit !== null) ? channel.userLimit : (config.limit || 0);
  const limitStr = currentLimit === 0 ? 'Illimitée' : `${currentLimit} membres`;
  const currentBitrate = channel.bitrate || config.bitrate || 64000;
  const bitrateStr = `${currentBitrate / 1000} kbps`;
  const currentRegion = channel.rtcRegion || config.rtcRegion;
  const regionStr = (!currentRegion || currentRegion === 'auto') ? 'Automatique' : currentRegion;
  const statusMsg = config.status || 'Aucun';
  const confMode = config.conferenceMode ? '📢 Activé (Muet par défaut)' : '🔇 Désactivé';

  return new EmbedBuilder()
    .setTitle(`🛠️ Gestion du Salon Vocal`)
    .setDescription(
      `Bienvenue dans votre salon vocal temporaire **${channel.name}** !\n` +
      `En tant que propriétaire, vous pouvez utiliser ce panneau interactif pour le configurer.`
    )
    .setColor('#2b2d31')
    .addFields([
      { name: '👑 Propriétaire', value: owner ? `${owner} (\`${owner.displayName}\`)` : 'Inconnu', inline: true },
      { name: '🔒 Accès', value: statusStr, inline: true },
      { name: '👁️ Visibilité', value: visibilityStr, inline: true },
      { name: '👥 Limite', value: limitStr, inline: true },
      { name: '🎙️ Bitrate', value: bitrateStr, inline: true },
      { name: '🌐 Région RTC', value: regionStr, inline: true },
      { name: '📝 Statut Vocal', value: `\`${statusMsg}\``, inline: true },
      { name: '📢 Conférence', value: confMode, inline: true },
      { name: '📹 Caméra / Stream', value: config.allowVideo === false ? '🚫 Désactivé' : '📹 Autorisé', inline: true }
    ])
    .setFooter({ text: 'Gary\'s Umbra • Système Multi-Serveurs', iconURL: channel.guild.iconURL() })
    .setTimestamp();
}

/**
 * Génère le payload de l'embed éphémère de gestion de la Whitelist / Blacklist
 */
function getWhitelistControlPayload(channel, config) {
  const wlArray = Array.from(config.whitelist || []).filter(id => id !== config.ownerId);
  const blArray = Array.from(config.blacklist || []);

  const wlListStr = wlArray.length > 0
    ? wlArray.map(id => `• <@${id}> (\`${id}\`)`).join('\n')
    : '*Aucun membre en Whitelist*';

  const blListStr = blArray.length > 0
    ? blArray.map(id => `• <@${id}> (\`${id}\`)`).join('\n')
    : '*Aucun membre banni du vocal*';

  const embed = new EmbedBuilder()
    .setTitle(`🛡️ Gestion Whitelist & Accès Vocal — ${channel.name}`)
    .setDescription(
      `Gérez les autorisations et interdictions d'accès de votre salon vocal temporaire.\n\n` +
      `🟢 **Membres Whitelistés (${wlArray.length}) :**\n${wlListStr}\n\n` +
      `🚫 **Membres Bannis / Blacklistés (${blArray.length}) :**\n${blListStr}`
    )
    .setColor('#2b2d31')
    .setFooter({ text: 'Gary\'s Umbra • Système Multi-Serveurs', iconURL: channel.guild.iconURL() })
    .setTimestamp();

  const rowButtons = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tempvoice_wl_add').setLabel('➕ Whitelister').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_wl_remove').setLabel('➖ Retirer WL').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_wl_ban').setLabel('🚫 Bannir Vocal').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_wl_unban').setLabel('🔓 Débannir Vocal').setStyle(ButtonStyle.Secondary)
  );

  return {
    embeds: [embed],
    components: [rowButtons],
    flags: 64
  };
}

/**
 * Génère les composants de boutons pour le panneau principal
 */
function getPanelComponents(config = null) {
  // Option 1 : Lock (Ouvert = Vert, Verrouillé = Rouge)
  const isLocked = config ? Boolean(config.locked) : false;
  const lockBtnStyle = isLocked ? ButtonStyle.Danger : ButtonStyle.Success;
  const lockBtnLabel = isLocked ? '🔒 Verrouillé' : '🔓 Ouvert';

  // Option 2 : Visibilité (Visible = Vert, Masqué = Rouge)
  const isHidden = config ? Boolean(config.hidden) : false;
  const visBtnStyle = isHidden ? ButtonStyle.Danger : ButtonStyle.Success;
  const visBtnLabel = isHidden ? '👁️ Masqué' : '👁️ Visible';

  // Option 3 : Caméra / Stream (ON = Vert, OFF = Rouge)
  const isCamEnabled = config ? (config.allowVideo !== false) : true;
  const camBtnStyle = isCamEnabled ? ButtonStyle.Success : ButtonStyle.Danger;
  const camBtnLabel = isCamEnabled ? '📹 Caméra (ON)' : '📹 Caméra (OFF)';

  // Option 4 : Mode Conférence (ON = Vert, OFF = Rouge)
  const isConference = config ? Boolean(config.conferenceMode) : false;
  const confBtnStyle = isConference ? ButtonStyle.Success : ButtonStyle.Danger;
  const confBtnLabel = isConference ? '📢 Conférence (ON)' : '📢 Conférence (OFF)';

  // Rangée 1 : Paramètres généraux (Renommer, Lock, Visibilité, Limite)
  const row1 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tempvoice_rename').setLabel('✏️ Renommer').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_lock').setLabel(lockBtnLabel).setStyle(lockBtnStyle),
    new ButtonBuilder().setCustomId('tempvoice_visibility').setLabel(visBtnLabel).setStyle(visBtnStyle),
    new ButtonBuilder().setCustomId('tempvoice_limit').setLabel('👥 Limite').setStyle(ButtonStyle.Secondary)
  );

  // Rangée 2 : Gestion membres / Modération (Kick, Mute Micro, Mute Casque, Whitelist, Transférer)
  const row2 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tempvoice_kick').setLabel('🚷 Renvoyer / Kick').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_server_mute').setLabel('🔇 Mute Micro').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_server_deaf').setLabel('🎧 Mute Casque').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_whitelist').setLabel('🛡️ Whitelist & Accès').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_transfer').setLabel('👑 Transférer').setStyle(ButtonStyle.Secondary)
  );

  // Rangée 3 : Qualité & Flux (Bitrate, Région, Statut, Caméra/Stream)
  const row3 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tempvoice_bitrate').setLabel('🔊 Bitrate').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_region').setLabel('🌐 Région RTC').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_status').setLabel('📝 Statut Vocal').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_camera').setLabel(camBtnLabel).setStyle(camBtnStyle)
  );

  // Rangée 4 : Presets, Conférence & Outils (Sauvegarder, Charger, Conférence, Par défaut, Logs)
  const row4 = new ActionRowBuilder().addComponents(
    new ButtonBuilder().setCustomId('tempvoice_save').setLabel('💾 Sauvegarder').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_load').setLabel('📂 Charger').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_conference').setLabel(confBtnLabel).setStyle(confBtnStyle),
    new ButtonBuilder().setCustomId('tempvoice_default').setLabel('⭐ Par défaut').setStyle(ButtonStyle.Secondary),
    new ButtonBuilder().setCustomId('tempvoice_logs').setLabel('📜 Logs').setStyle(ButtonStyle.Secondary)
  );

  return [row1, row2, row3, row4];
}

module.exports = {
  getPanelEmbed,
  getWhitelistControlPayload,
  getPanelComponents
};
