// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : CAPTCHA VISUEL ANTI-RAID (@napi-rs/canvas)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  AttachmentBuilder,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  MessageFlags
} = require('discord.js');
const { createCanvas } = require('@napi-rs/canvas');
const logger = require('../../utils/logger');
const router = require('../../core/router');
const { getAntiRaidConfig, recordAntiRaidSanction } = require('../../data/antiraid.db');

// Sessions de captcha en attente (clé : `${guildId}:${userId}`)
const pendingCaptchas = new Map();

/**
 * Génère un code alphanumérique lisible (évite 0/O et 1/I/l pour confort utilisateur)
 */
function generateCaptchaCode(length = 6) {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let code = '';
  for (let i = 0; i < length; i++) {
    code += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return code;
}

/**
 * Génère une image de Captcha sécurisée avec bruit et déformations néon
 * 
 * @param {string} code 
 * @returns {Buffer} Buffer PNG
 */
function renderCaptchaImage(code) {
  const width = 360;
  const height = 130;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Fond sombre néon Sentinel
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, '#090B12');
  grad.addColorStop(0.5, '#12172A');
  grad.addColorStop(1, '#0F1221');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // 2. Grille de bruit en arrière-plan
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)';
  ctx.lineWidth = 1;
  for (let x = 0; x < width; x += 25) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = 0; y < height; y += 25) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  // 3. Lignes aléatoires de perturbation (Arcs & Courbes)
  const neonColors = ['#00F5D4', '#7928CA', '#38BDF8', '#FF007F', '#F59E0B'];
  for (let i = 0; i < 7; i++) {
    ctx.strokeStyle = neonColors[i % neonColors.length];
    ctx.globalAlpha = 0.35;
    ctx.lineWidth = Math.random() * 2 + 1;
    ctx.beginPath();
    ctx.moveTo(Math.random() * width, Math.random() * height);
    ctx.bezierCurveTo(
      Math.random() * width, Math.random() * height,
      Math.random() * width, Math.random() * height,
      Math.random() * width, Math.random() * height
    );
    ctx.stroke();
  }

  // 4. Points de bruit
  ctx.globalAlpha = 0.25;
  for (let i = 0; i < 120; i++) {
    ctx.fillStyle = neonColors[Math.floor(Math.random() * neonColors.length)];
    ctx.beginPath();
    ctx.arc(Math.random() * width, Math.random() * height, Math.random() * 2, 0, Math.PI * 2);
    ctx.fill();
  }

  // 5. Rendu de chaque caractère avec rotation et translation aléatoires
  ctx.globalAlpha = 1.0;
  const letterSpacing = (width - 60) / code.length;

  for (let i = 0; i < code.length; i++) {
    const char = code[i];
    const x = 35 + i * letterSpacing + (Math.random() * 6 - 3);
    const y = 80 + (Math.random() * 14 - 7);
    const angle = (Math.random() * 36 - 18) * (Math.PI / 180); // -18 à +18 deg
    const fontSize = Math.floor(Math.random() * 8) + 38; // 38 à 46px

    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.font = `bold ${fontSize}px "Segoe UI", sans-serif`;

    // Effet d'ombre portée néon
    ctx.shadowColor = neonColors[i % neonColors.length];
    ctx.shadowBlur = 12;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(char, 0, 0);

    // Contre-tracé coloré
    ctx.shadowBlur = 0;
    ctx.strokeStyle = neonColors[(i + 1) % neonColors.length];
    ctx.lineWidth = 1.2;
    ctx.strokeText(char, 0, 0);

    ctx.restore();
  }

  return canvas.toBuffer('image/png');
}

/**
 * Lance le défi Captcha pour un membre suspect ou soumis au mode strict
 * 
 * @param {import('discord.js').GuildMember} member 
 * @param {Object} config 
 * @returns {Promise<boolean>} true si le captcha a été initié
 */
async function initiateCaptcha(member, config) {
  if (!member || !member.guild) return false;

  const guild = member.guild;
  const key = `${guild.id}:${member.id}`;

  // Si un captcha est déjà actif pour ce membre, ne pas en superposer un
  if (pendingCaptchas.has(key)) return true;

  // 1. Attribution du rôle de quarantaine (si configuré)
  if (config.quarantine_role_id) {
    const qRole = guild.roles.cache.get(config.quarantine_role_id);
    if (qRole && guild.members.me?.permissions.has('ManageRoles')) {
      await member.roles.add(qRole, 'Anti-Raid : Mise en quarantaine Captcha').catch(() => {});
      await recordAntiRaidSanction({ client: member.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'quarantine', reason: 'Anti-Raid : Mise en quarantaine Captcha' });
    }
  }

  const code = generateCaptchaCode(6);
  const buffer = renderCaptchaImage(code);
  const attachment = new AttachmentBuilder(buffer, { name: 'captcha.png' });

  const timeoutSec = Math.max(30, Number(config.captcha_timeout_sec || 180));
  const maxAttempts = Math.max(1, Number(config.captcha_attempts || 3));
  const failAction = config.captcha_fail_action || 'kick';
  const deliveryMode = config.captcha_delivery || 'channel_or_dm';

  async function applyCaptchaFailAction(reasonText) {
    const freshMember = await guild.members.fetch(member.id).catch(() => null);
    if (!freshMember) return;
    if (failAction === 'ban' && freshMember.bannable) {
      await freshMember.ban({ reason: reasonText, deleteMessageSeconds: 3600 }).catch(() => {});
      await recordAntiRaidSanction({ client: guild.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'ban', reason: reasonText });
    } else if (failAction === 'quarantine') {
      // Le membre reste en quarantaine (rôle déjà appliqué)
      await recordAntiRaidSanction({ client: guild.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'quarantine', reason: reasonText });
    } else if (freshMember.kickable) {
      await freshMember.kick(reasonText).catch(() => {});
      await recordAntiRaidSanction({ client: guild.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'kick', reason: reasonText });
    }
  }

  // Timer d'expulsion/sanction si non résolu dans le délai
  const timeoutTimer = setTimeout(async () => {
    const session = pendingCaptchas.get(key);
    if (session) {
      pendingCaptchas.delete(key);
      try {
        await applyCaptchaFailAction(`Anti-Raid : Délai de Captcha expiré (${timeoutSec}s)`);
        logger.security(`[Captcha] Sanction (${failAction}) appliquée à ${member.user.tag} pour non-résolution du Captcha sur ${guild.name}.`);
      } catch (err) {
        logger.error(`[Captcha] Erreur sanction suite expiration :`, err.message);
      }
    }
  }, timeoutSec * 1000);

  const actionLabel = failAction === 'ban' ? 'banni' : (failAction === 'quarantine' ? 'maintenu en quarantaine' : 'expulsé');

  const embed = new EmbedBuilder()
    .setColor('#00F5D4')
    .setTitle('🛡️ Vérification de Sécurité — Sentinel Captcha')
    .setDescription(
      `Bienvenue sur **${guild.name}** !\n\n` +
      `Ce serveur est actuellement sous haute protection Anti-Raid.\n` +
      `Veuillez recopier les **6 caractères** affichés dans l'image ci-dessous pour débloquer votre accès.\n\n` +
      `⏱️ **Temps imparti :** \`${timeoutSec} secondes\` (${maxAttempts} tentative(s))\n` +
      `⚠️ *En cas d'inactivité ou d'échecs répétés, vous serez automatiquement ${actionLabel}.*`
    )
    .setImage('attachment://captcha.png')
    .setFooter({ text: 'Sentinel Active Defense • Protection Anti-Bot & Token-Grab' })
    .setTimestamp();

  const row = new ActionRowBuilder().addComponents(
    new ButtonBuilder()
      .setCustomId(`antiraid:captcha_open:${member.id}`)
      .setLabel('Saisir le Code')
      .setStyle(ButtonStyle.Success)
      .setEmoji('🔐')
  );

  let sentMessage = null;

  // Envoi dans le salon de captcha configuré (si autorisé par deliveryMode)
  if (deliveryMode !== 'dm_only' && config.captcha_channel_id) {
    const channel = guild.channels.cache.get(config.captcha_channel_id);
    if (channel && channel.isTextBased()) {
      sentMessage = await channel.send({
        content: `🚨 <@${member.id}>, vérification requise ci-dessous :`,
        embeds: [embed],
        files: [attachment],
        components: [row]
      }).catch(() => null);
    }
  }

  // Envoi en Message Privé (si dm_only ou fallback de channel_or_dm)
  if (!sentMessage && deliveryMode !== 'channel_only') {
    sentMessage = await member.send({
      embeds: [embed],
      files: [attachment],
      components: [row]
    }).catch(() => null);
  }

  pendingCaptchas.set(key, {
    code,
    memberId: member.id,
    guildId: guild.id,
    attempts: 0,
    maxAttempts,
    failAction,
    timeoutTimer,
    messageId: sentMessage?.id || null,
    channelId: sentMessage?.channelId || null
  });

  logger.security(`[Captcha] Défi généré pour ${member.user.tag} sur ${guild.name} (Code: ${code}).`);
  return true;
}

// ── ENREGISTREMENT DANS COMPONENT ROUTER ──────────────────────────────────────

// 1. Clic sur le bouton "Saisir le Code" (ouvre la Modale sans defer préventif)
router.register('antiraid:captcha_open', { type: 'button', defer: false }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetMemberId = parts[2];

  if (interaction.user.id !== targetMemberId) {
    return await interaction.reply({
      content: '❌ Ce défi de sécurité est réservé à un autre utilisateur.',
      flags: MessageFlags.Ephemeral
    });
  }

  const key = `${interaction.guildId}:${interaction.user.id}`;
  if (!pendingCaptchas.has(key)) {
    return await interaction.reply({
      content: '⚠️ Ce Captcha a déjà été validé ou a expiré.',
      flags: MessageFlags.Ephemeral
    });
  }

  const modal = new ModalBuilder()
    .setCustomId(`antiraid:captcha_modal:${targetMemberId}`)
    .setTitle('🔐 Validation du Captcha');

  const input = new TextInputBuilder()
    .setCustomId('captcha_input')
    .setLabel('Entrez les 6 caractères de l\'image')
    .setStyle(TextInputStyle.Short)
    .setMinLength(4)
    .setMaxLength(8)
    .setPlaceholder('Exemple: 8H7K2B')
    .setRequired(true);

  modal.addComponents(new ActionRowBuilder().addComponents(input));
  return await interaction.showModal(modal);
});

// 2. Soumission de la Modale de validation
router.register('antiraid:captcha_modal', { type: 'modal', defer: 'reply-ephemeral' }, async (interaction) => {
  const parts = interaction.customId.split(':');
  const targetMemberId = parts[2];

  if (interaction.user.id !== targetMemberId) {
    return await interaction.editReply({
      content: '❌ Action non autorisée.'
    });
  }

  const guild = interaction.guild;
  const key = `${guild.id}:${interaction.user.id}`;
  const session = pendingCaptchas.get(key);

  if (!session) {
    return await interaction.editReply({
      content: '⚠️ La session de vérification a expiré ou est introuvable.'
    });
  }

  const userInput = interaction.fields.getTextInputValue('captcha_input').trim().toUpperCase();

  if (userInput === session.code) {
    // ── SUCCÈS : Captcha Validé ──────────────────────────────────────────────
    clearTimeout(session.timeoutTimer);
    pendingCaptchas.delete(key);

    const config = await getAntiRaidConfig(interaction.client?.user?.id, guild.id);
    const member = await guild.members.fetch(interaction.user.id).catch(() => null);

    if (member) {
      // 1. Retrait du rôle de quarantaine
      if (config.quarantine_role_id && member.roles.cache.has(config.quarantine_role_id)) {
        await member.roles.remove(config.quarantine_role_id, 'Anti-Raid : Captcha validé').catch(() => {});
      }

      // 2. Attribution du rôle vérifié
      if (config.verified_role_id) {
        const vRole = guild.roles.cache.get(config.verified_role_id);
        if (vRole) {
          await member.roles.add(vRole, 'Anti-Raid : Captcha validé avec succès').catch(() => {});
        }
      }
    }

    // 3. Suppression du message de défi dans le salon public si existant
    if (session.channelId && session.messageId) {
      const ch = guild.channels.cache.get(session.channelId);
      if (ch) {
        await ch.messages.delete(session.messageId).catch(() => {});
      }
    }

    logger.security(`[Captcha] ✅ ${interaction.user.tag} a validé le Captcha avec succès sur ${guild.name}.`);

    return await interaction.editReply({
      content: '🎉 **Vérification réussie !** Vous avez prouvé votre humanité. Bienvenue sur le serveur !'
    });

  } else {
    // ── ÉCHEC DE CODE ────────────────────────────────────────────────────────
    session.attempts += 1;

    if (session.attempts >= session.maxAttempts) {
      clearTimeout(session.timeoutTimer);
      pendingCaptchas.delete(key);

      const failAction = session.failAction || 'kick';
      const member = await guild.members.fetch(interaction.user.id).catch(() => null);
      if (member) {
        const failReason = 'Anti-Raid : Nombre maximum d\'échecs au Captcha atteint';
        if (failAction === 'ban' && member.bannable) {
          await member.ban({ reason: failReason, deleteMessageSeconds: 3600 }).catch(() => {});
          await recordAntiRaidSanction({ client: interaction.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'ban', reason: failReason });
        } else if (failAction === 'quarantine') {
          await recordAntiRaidSanction({ client: interaction.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'quarantine', reason: failReason });
        } else if (member.kickable) {
          await member.kick(failReason).catch(() => {});
          await recordAntiRaidSanction({ client: interaction.client, guild, targetId: member.id, targetTag: member.user?.tag, type: 'kick', reason: failReason });
        }
      }

      logger.warn(`[Captcha] ❌ ${interaction.user.tag} sanctionné (${failAction}) après ${session.attempts} échecs.`);
      const msg = failAction === 'quarantine'
        ? '⛔ **Échec de vérification** : Trop de tentatives incorrectes. Vous êtes maintenu en quarantaine.'
        : `⛔ **Échec de vérification** : Trop de tentatives incorrectes. Vous avez été ${failAction === 'ban' ? 'banni' : 'expulsé'}.`;
      return await interaction.editReply({ content: msg });
    }

    const remaining = session.maxAttempts - session.attempts;
    return await interaction.editReply({
      content: `❌ **Code incorrect !** Veuillez réexaminer attentivement l'image.\nIl vous reste **${remaining} tentative(s)** avant expulsion.`
    });
  }
});

module.exports = {
  renderCaptchaImage,
  initiateCaptcha,
  pendingCaptchas
};
