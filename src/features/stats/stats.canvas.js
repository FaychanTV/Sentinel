// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : STATISTIQUES — Moteur Graphique Canvas Haute Définition
//  Génération des cartes utilisateur et serveur (Style Statbot revisité Sentinel)
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');
const { createCanvas, loadImage, GlobalFonts } = require('@napi-rs/canvas');

// ── CHEMIN ET CHARGEMENT DU FOND ASSET (asset_01.jpg) ────────────────────────
const ASSET_BG_PATH = path.join(__dirname, '..', '..', 'asset', 'asset_01.jpg');
let cachedAssetBg = null;

async function getAssetBgImage() {
  if (cachedAssetBg) return cachedAssetBg;
  try {
    if (fs.existsSync(ASSET_BG_PATH)) {
      cachedAssetBg = await loadImage(ASSET_BG_PATH);
      return cachedAssetBg;
    }
  } catch (err) {
    console.error('[StatsCanvas] Impossible de charger asset_01.jpg :', err.message);
  }
  return null;
}

// ── ENREGISTREMENT DES POLICES UNICODE & EMOJIS SOUS WINDOWS ────────────────
try {
  if (fs.existsSync('C:/Windows/Fonts/segoeui.ttf')) {
    GlobalFonts.registerFromPath('C:/Windows/Fonts/segoeui.ttf', 'Segoe UI');
  }
  if (fs.existsSync('C:/Windows/Fonts/segoeuib.ttf')) {
    GlobalFonts.registerFromPath('C:/Windows/Fonts/segoeuib.ttf', 'Segoe UI Bold');
  }
  if (fs.existsSync('C:/Windows/Fonts/seguiemj.ttf')) {
    GlobalFonts.registerFromPath('C:/Windows/Fonts/seguiemj.ttf', 'Segoe UI Emoji');
  }
  if (fs.existsSync('C:/Windows/Fonts/msgothic.ttc')) {
    GlobalFonts.registerFromPath('C:/Windows/Fonts/msgothic.ttc', 'MS Gothic');
  }
} catch (_) {}

const FONT_PRIMARY = '"Segoe UI", "Segoe UI Emoji", "MS Gothic", sans-serif';
const FONT_BOLD = '"Segoe UI Bold", "Segoe UI", "Segoe UI Emoji", "MS Gothic", sans-serif';

// ── PALETTE DE COULEURS REVISITÉE SENTINEL (NÉON SOMBRE & GLASSMORPHISM) ─────
const THEME = {
  bgStart: '#080A12',
  bgEnd: '#111526',
  panelBg: 'rgba(20, 24, 41, 0.88)',
  panelBorder: 'rgba(255, 255, 255, 0.08)',
  pillBg: 'rgba(27, 32, 53, 0.82)',
  pillBorder: 'rgba(255, 255, 255, 0.05)',
  textWhite: '#F8FAFC',
  textMuted: '#94A3B8',
  textDimmed: '#55617D',
  accentCyan: '#00F5D4',
  accentBlue: '#38BDF8',
  accentPink: '#FF007F',
  accentPurple: '#A855F7',
  accentGold: '#F59E0B',
  accentSilver: '#94A3B8',
  accentBronze: '#B45309'
};

/**
 * Dessine l'arrière-plan de la carte avec asset_01.jpg (cover centré et voile sombre texturé pour une lisibilité maximale).
 */
function drawCardBackground(ctx, width, height, bgImg, overlayAlpha = 0.70) {
  if (bgImg) {
    const scale = Math.max(width / bgImg.width, height / bgImg.height);
    const drawW = bgImg.width * scale;
    const drawH = bgImg.height * scale;
    const drawX = (width - drawW) / 2;
    const drawY = (height - drawH) / 2;
    ctx.drawImage(bgImg, drawX, drawY, drawW, drawH);

    // Voile sombre subtil pour garantir un contraste optimal et préserver les couleurs néon
    const overlayGrad = ctx.createLinearGradient(0, 0, 0, height);
    overlayGrad.addColorStop(0, `rgba(8, 10, 18, ${overlayAlpha})`);
    overlayGrad.addColorStop(0.5, `rgba(12, 15, 28, ${overlayAlpha + 0.04})`);
    overlayGrad.addColorStop(1, `rgba(6, 8, 16, ${overlayAlpha + 0.08})`);
    ctx.fillStyle = overlayGrad;
    ctx.fillRect(0, 0, width, height);
  } else {
    const bgGrad = ctx.createLinearGradient(0, 0, width, height);
    bgGrad.addColorStop(0, THEME.bgStart);
    bgGrad.addColorStop(1, THEME.bgEnd);
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, width, height);
  }
}

/**
 * Trace un rectangle arrondi sur le contexte Canvas.
 */
function drawRoundedRect(ctx, x, y, width, height, radius) {
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + width - radius, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + radius);
  ctx.lineTo(x + width, y + height - radius);
  ctx.quadraticCurveTo(x + width, y + height, x + width - radius, y + height);
  ctx.lineTo(x + radius, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

/**
 * Dessine un panneau conteneur avec bordure subtile.
 */
function drawPanel(ctx, x, y, width, height, radius = 14) {
  ctx.save();
  drawRoundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = THEME.panelBg;
  ctx.fill();
  ctx.strokeStyle = THEME.panelBorder;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine une pilule interne pour afficher une statistique ou une ligne.
 */
function drawPill(ctx, x, y, width, height, radius = 8) {
  ctx.save();
  drawRoundedRect(ctx, x, y, width, height, radius);
  ctx.fillStyle = THEME.pillBg;
  ctx.fill();
  ctx.strokeStyle = THEME.pillBorder;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine un bouclier vectoriel.
 */
function drawShieldIcon(ctx, x, y, size = 16, color = THEME.accentBlue) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = 'rgba(56, 189, 248, 0.15)';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + size, y);
  ctx.quadraticCurveTo(x + size, y + size * 0.7, x + size / 2, y + size);
  ctx.quadraticCurveTo(x, y + size * 0.7, x, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine un trophée vectoriel.
 */
function drawTrophyIcon(ctx, x, y, size = 16, color = THEME.accentGold) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  // Coupe
  ctx.beginPath();
  ctx.moveTo(x + 3, y);
  ctx.lineTo(x + size - 3, y);
  ctx.lineTo(x + size - 4, y + size * 0.55);
  ctx.quadraticCurveTo(x + size / 2, y + size * 0.8, x + size / 2, y + size * 0.8);
  ctx.quadraticCurveTo(x + size / 2, y + size * 0.8, x + 4, y + size * 0.55);
  ctx.closePath();
  ctx.stroke();
  // Pied
  ctx.beginPath();
  ctx.moveTo(x + size / 2, y + size * 0.8);
  ctx.lineTo(x + size / 2, y + size);
  ctx.moveTo(x + 3, y + size);
  ctx.lineTo(x + size - 3, y + size);
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine un haut-parleur vectoriel.
 */
function drawSpeakerIcon(ctx, x, y, size = 16, color = THEME.accentPink) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(x + 2, y + 5);
  ctx.lineTo(x + 6, y + 5);
  ctx.lineTo(x + 11, y + 1);
  ctx.lineTo(x + 11, y + size - 1);
  ctx.lineTo(x + 6, y + size - 5);
  ctx.lineTo(x + 2, y + size - 5);
  ctx.closePath();
  ctx.fill();
  // Ondes
  ctx.beginPath();
  ctx.arc(x + 10, y + size / 2, 4, -Math.PI * 0.35, Math.PI * 0.35);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x + 10, y + size / 2, 8, -Math.PI * 0.35, Math.PI * 0.35);
  ctx.stroke();
  ctx.restore();
}

/**
 * Dessine une icône de tendance vectorielle.
 */
function drawTrendIcon(ctx, x, y, size = 16, color = THEME.accentCyan) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x + 1, y + size - 2);
  ctx.lineTo(x + 5, y + size - 7);
  ctx.lineTo(x + 9, y + size - 4);
  ctx.lineTo(x + size - 2, y + 3);
  ctx.stroke();
  // Flèche
  ctx.beginPath();
  ctx.moveTo(x + size - 6, y + 3);
  ctx.lineTo(x + size - 2, y + 3);
  ctx.lineTo(x + size - 2, y + 7);
  ctx.stroke();
  ctx.restore();
}

/**
 * Génère la carte complète des statistiques d'un membre (Image 1).
 * @param {Object} data 
 * @returns {Promise<Buffer>}
 */
async function generateUserStatsCard(data) {
  const width = 1040;
  const height = 580;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Fond d'ambiance avec asset_01.jpg
  const bgImg = await getAssetBgImage();
  drawCardBackground(ctx, width, height, bgImg, 0.70);

  // Halo subtil sous le header
  const halo = ctx.createRadialGradient(180, 40, 20, 180, 40, 320);
  halo.addColorStop(0, 'rgba(168, 85, 247, 0.15)');
  halo.addColorStop(1, 'transparent');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, 260);

  // 2. En-tête : Avatar & Profil
  const avatarX = 40;
  const avatarY = 32;
  const avatarSize = 64;

  let avatarImg = null;
  try {
    avatarImg = await loadImage(data.user.avatarUrl);
  } catch (_) {}

  // Avatar circulaire avec liseré lumineux
  ctx.save();
  ctx.beginPath();
  ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (avatarImg) {
    ctx.drawImage(avatarImg, avatarX, avatarY, avatarSize, avatarSize);
  } else {
    ctx.fillStyle = THEME.pillBg;
    ctx.fill();
  }
  ctx.restore();

  // Contour lumineux de l'avatar
  ctx.save();
  ctx.strokeStyle = THEME.accentCyan;
  ctx.lineWidth = 2.5;
  ctx.shadowColor = THEME.accentCyan;
  ctx.shadowBlur = 10;
  ctx.beginPath();
  ctx.arc(avatarX + avatarSize / 2, avatarY + avatarSize / 2, avatarSize / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Nom d'affichage (Ligne 1) & Tag / Serveur (Ligne 2)
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 22px ${FONT_BOLD}`;
  let displayName = data.user.displayName || data.user.username;
  if (displayName.length > 26) displayName = displayName.substring(0, 24) + '...';
  ctx.fillText(displayName, 120, 52);

  // Ligne 2 : @username  •  [Shield] ServerName
  ctx.font = `500 14px ${FONT_PRIMARY}`;
  ctx.fillStyle = THEME.textMuted;
  const usernameText = `@${data.user.username}`;
  ctx.fillText(usernameText, 120, 77);

  const userTagW = ctx.measureText(usernameText).width;
  ctx.fillStyle = THEME.textDimmed;
  ctx.fillText('•', 120 + userTagW + 8, 77);

  // Bouclier + Nom du serveur
  const shieldX = 120 + userTagW + 20;
  drawShieldIcon(ctx, shieldX, 66, 13, THEME.accentBlue);
  ctx.fillStyle = THEME.accentBlue;
  let guildName = data.guild.name;
  if (guildName.length > 24) guildName = guildName.substring(0, 22) + '...';
  ctx.fillText(guildName, shieldX + 17, 77);

  // Badges Created On & Joined On (à droite)
  const badgeW = 145;
  const badgeH = 50;
  const badge1X = width - 40 - badgeW * 2 - 14;
  const badge2X = width - 40 - badgeW;
  const badgeY = 38;

  // Badge Created On
  drawPill(ctx, badge1X, badgeY, badgeW, badgeH, 10);
  ctx.fillStyle = THEME.textDimmed;
  ctx.font = `bold 10px ${FONT_BOLD}`;
  ctx.fillText('Created On', badge1X + 16, badgeY + 20);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText(data.user.createdOn, badge1X + 16, badgeY + 39);

  // Badge Joined On
  drawPill(ctx, badge2X, badgeY, badgeW, badgeH, 10);
  ctx.fillStyle = THEME.textDimmed;
  ctx.font = `bold 10px ${FONT_BOLD}`;
  ctx.fillText('Joined On', badge2X + 16, badgeY + 20);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText(data.user.joinedOn, badge2X + 16, badgeY + 39);

  // ── LIGNE 1 : 3 CARTES (Server Ranks, Messages, Voice Activity) ─────────────
  const row1Y = 118;
  const card1W = 295;
  const card2W = 320;
  const card3W = 320;
  const cardGap = 12;
  const card1H = 175;

  const card1X = 40;
  const card2X = card1X + card1W + cardGap;
  const card3X = card2X + card2W + cardGap;

  // ── CARTE 1 : Server Ranks ─────────────────────────────────────────────────
  drawPanel(ctx, card1X, row1Y, card1W, card1H);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Server Ranks', card1X + 20, row1Y + 32);
  drawTrophyIcon(ctx, card1X + card1W - 38, row1Y + 18, 16, THEME.accentGold);

  // Pilule Rang Messages
  drawPill(ctx, card1X + 16, row1Y + 48, card1W - 32, 50);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Message', card1X + 32, row1Y + 80);
  ctx.fillStyle = THEME.accentCyan;
  ctx.font = `bold 18px ${FONT_BOLD}`;
  ctx.textAlign = 'right';
  ctx.fillText(data.ranks.message, card1X + card1W - 32, row1Y + 80);
  ctx.textAlign = 'left';

  // Pilule Rang Vocal
  drawPill(ctx, card1X + 16, row1Y + 108, card1W - 32, 50);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Voice', card1X + 32, row1Y + 140);
  ctx.fillStyle = THEME.accentPink;
  ctx.font = `bold 18px ${FONT_BOLD}`;
  ctx.textAlign = 'right';
  ctx.fillText(data.ranks.voice, card1X + card1W - 32, row1Y + 140);
  ctx.textAlign = 'left';

  // ── CARTE 2 : Messages ─────────────────────────────────────────────────────
  drawPanel(ctx, card2X, row1Y, card2W, card1H);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Messages', card2X + 20, row1Y + 32);
  ctx.fillStyle = THEME.accentBlue;
  ctx.font = `bold 18px ${FONT_BOLD}`;
  ctx.fillText('#', card2X + card2W - 36, row1Y + 32);

  const drawMetricPill = (x, y, w, h, period, valStr, unit) => {
    drawPill(ctx, x, y, w, h);
    ctx.fillStyle = THEME.textWhite;
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText(period, x + 16, y + 23);

    ctx.textAlign = 'right';
    ctx.fillStyle = THEME.textWhite;
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText(valStr, x + w - 16 - ctx.measureText(` ${unit}`).width, y + 23);
    ctx.fillStyle = THEME.textMuted;
    ctx.font = `italic 13px ${FONT_PRIMARY}`;
    ctx.fillText(` ${unit}`, x + w - 16, y + 23);
    ctx.textAlign = 'left';
  };

  drawMetricPill(card2X + 16, row1Y + 48, card2W - 32, 34, '1d', data.messages.d1.toLocaleString('fr-FR'), 'messages');
  drawMetricPill(card2X + 16, row1Y + 88, card2W - 32, 34, '7d', data.messages.d7.toLocaleString('fr-FR'), 'messages');
  drawMetricPill(card2X + 16, row1Y + 128, card2W - 32, 34, '14d', data.messages.d14.toLocaleString('fr-FR'), 'messages');

  // ── CARTE 3 : Voice Activity ───────────────────────────────────────────────
  drawPanel(ctx, card3X, row1Y, card3W, card1H);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Voice Activity', card3X + 20, row1Y + 32);
  drawSpeakerIcon(ctx, card3X + card3W - 38, row1Y + 18, 16, THEME.accentPink);

  drawMetricPill(card3X + 16, row1Y + 48, card3W - 32, 34, '1d', data.voice.d1, 'hours');
  drawMetricPill(card3X + 16, row1Y + 88, card3W - 32, 34, '7d', data.voice.d7, 'hours');
  drawMetricPill(card3X + 16, row1Y + 128, card3W - 32, 34, '14d', data.voice.d14, 'hours');

  // ── LIGNE 2 : 2 CARTES (Top Channels & Charts) ──────────────────────────────
  const row2Y = 308;
  const card4W = 460;
  const card5W = width - 40 * 2 - card4W - cardGap;
  const card2H = 215;

  const card4X = 40;
  const card5X = card4X + card4W + cardGap;

  // ── CARTE 4 : Top Channels & Applications ──────────────────────────────────
  drawPanel(ctx, card4X, row2Y, card4W, card2H);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Top Channels & Applications', card4X + 20, row2Y + 32);
  drawTrendIcon(ctx, card4X + card4W - 38, row2Y + 18, 16, THEME.accentCyan);

  const drawChannelPill = (x, y, w, h, iconType, name, statVal, unit) => {
    drawPill(ctx, x, y, w, h);

    if (iconType === 'hash') {
      ctx.fillStyle = THEME.accentBlue;
      ctx.font = `bold 16px ${FONT_BOLD}`;
      ctx.fillText('#', x + 16, y + 27);
    } else if (iconType === 'voice') {
      drawSpeakerIcon(ctx, x + 14, y + 14, 14, THEME.accentPink);
    } else if (iconType === 'app') {
      ctx.fillStyle = THEME.accentPurple;
      ctx.font = `15px ${FONT_PRIMARY}`;
      ctx.fillText('📱', x + 14, y + 27);
    }

    ctx.fillStyle = THEME.textWhite;
    ctx.font = `bold 14px ${FONT_BOLD}`;
    let safeName = name;
    if (safeName.length > 22) safeName = safeName.substring(0, 20) + '...';
    ctx.fillText(safeName, x + 44, y + 26);

    if (statVal !== null) {
      ctx.textAlign = 'right';
      ctx.fillStyle = THEME.textWhite;
      ctx.font = `bold 14px ${FONT_BOLD}`;
      ctx.fillText(statVal, x + w - 16 - ctx.measureText(` ${unit}`).width, y + 26);
      ctx.fillStyle = THEME.textMuted;
      ctx.font = `italic 13px ${FONT_PRIMARY}`;
      ctx.fillText(` ${unit}`, x + w - 16, y + 26);
      ctx.textAlign = 'left';
    }
  };

  drawChannelPill(card4X + 16, row2Y + 48, card4W - 32, 42, 'hash', data.topChannels.text.name, data.topChannels.text.count.toLocaleString('fr-FR'), 'messages');
  drawChannelPill(card4X + 16, row2Y + 100, card4W - 32, 42, 'voice', data.topChannels.voice.name, data.topChannels.voice.hours, 'hours');
  drawChannelPill(card4X + 16, row2Y + 152, card4W - 32, 42, 'app', data.topChannels.app, null, '');

  // ── CARTE 5 : Charts (Courbes 14 Jours) ─────────────────────────────────────
  drawPanel(ctx, card5X, row2Y, card5W, card2H);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Charts', card5X + 20, row2Y + 32);

  // Légende graphique (Message = Cyan, Voice = Rose néon)
  ctx.beginPath();
  ctx.arc(card5X + card5W - 170, row2Y + 28, 5, 0, Math.PI * 2);
  ctx.fillStyle = THEME.accentCyan;
  ctx.fill();
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 13px ${FONT_BOLD}`;
  ctx.fillText('Message', card5X + card5W - 158, row2Y + 32);

  ctx.beginPath();
  ctx.arc(card5X + card5W - 80, row2Y + 28, 5, 0, Math.PI * 2);
  ctx.fillStyle = THEME.accentPink;
  ctx.fill();
  ctx.fillStyle = THEME.textWhite;
  ctx.fillText('Voice', card5X + card5W - 68, row2Y + 32);

  // Tracé des courbes
  const chartX = card5X + 24;
  const chartY = row2Y + 54;
  const chartW = card5W - 48;
  const chartH = 140;

  // Lignes de repère horizontales
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.04)';
  ctx.lineWidth = 1;
  for (let l = 0; l <= 3; l++) {
    const yLine = chartY + (chartH / 3) * l;
    ctx.beginPath();
    ctx.moveTo(chartX, yLine);
    ctx.lineTo(chartX + chartW, yLine);
    ctx.stroke();
  }

  // Calcul du max pour la mise à l'échelle
  const maxMsg = Math.max(1, ...data.chartDays.map(d => d.msgs));
  const maxVoice = Math.max(0.1, ...data.chartDays.map(d => d.voiceHours));

  const numPoints = data.chartDays.length;
  const stepX = chartW / (numPoints - 1);

  // Fonction de tracé courbe Bézier avec dégradé d'aire
  const drawSplineArea = (values, maxVal, color, fillColor) => {
    if (values.length < 2) return;

    const points = values.map((val, idx) => ({
      x: chartX + idx * stepX,
      y: chartY + chartH - (val / maxVal) * (chartH - 15)
    }));

    // Aire sous la courbe
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(points[0].x, chartY + chartH);
    ctx.lineTo(points[0].x, points[0].y);

    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const midX = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(midX, p0.y, midX, p1.y, p1.x, p1.y);
    }

    ctx.lineTo(points[points.length - 1].x, chartY + chartH);
    ctx.closePath();

    const areaGrad = ctx.createLinearGradient(0, chartY, 0, chartY + chartH);
    areaGrad.addColorStop(0, fillColor);
    areaGrad.addColorStop(1, 'transparent');
    ctx.fillStyle = areaGrad;
    ctx.fill();
    ctx.restore();

    // Ligne principale
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = 2.5;
    ctx.shadowColor = color;
    ctx.shadowBlur = 8;
    ctx.beginPath();
    ctx.moveTo(points[0].x, points[0].y);

    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const midX = (p0.x + p1.x) / 2;
      ctx.bezierCurveTo(midX, p0.y, midX, p1.y, p1.x, p1.y);
    }
    ctx.stroke();

    // Point final lumineux
    const lastP = points[points.length - 1];
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(lastP.x, lastP.y, 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Messages (Cyan)
  drawSplineArea(
    data.chartDays.map(d => d.msgs),
    maxMsg,
    THEME.accentCyan,
    'rgba(0, 245, 212, 0.20)'
  );

  // Vocal (Rose)
  drawSplineArea(
    data.chartDays.map(d => d.voiceHours),
    maxVoice,
    THEME.accentPink,
    'rgba(255, 0, 127, 0.18)'
  );

  // ── PIED DE PAGE ────────────────────────────────────────────────────────────
  const footerY = height - 20;
  ctx.fillStyle = THEME.textDimmed;
  ctx.font = `500 12px ${FONT_PRIMARY}`;
  ctx.fillText('Server Lookback: Last 14 days — Timezone: UTC', 40, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.accentCyan;
  ctx.font = `bold 12px ${FONT_BOLD}`;
  ctx.fillText('🛡️ Powered by Sentinel', width - 40, footerY);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}

/**
 * Génère la carte complète des Top Statistiques du serveur (Image 2).
 * @param {Object} data 
 * @returns {Promise<Buffer>}
 */
async function generateServerTopStatsCard(data) {
  const width = 1040;
  const height = 620;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Fond d'ambiance avec asset_01.jpg
  const bgImg = await getAssetBgImage();
  drawCardBackground(ctx, width, height, bgImg, 0.70);

  // Halo central doux
  const halo = ctx.createRadialGradient(width / 2, 70, 20, width / 2, 70, 420);
  halo.addColorStop(0, 'rgba(56, 189, 248, 0.10)');
  halo.addColorStop(1, 'transparent');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, 300);

  // 2. En-tête : Icône du serveur & Titre
  const iconX = 40;
  const iconY = 32;
  const iconSize = 60;

  let guildIconImg = null;
  if (data.guild.iconUrl) {
    try {
      guildIconImg = await loadImage(data.guild.iconUrl);
    } catch (_) {}
  }

  // Icône serveur circulaire
  ctx.save();
  ctx.beginPath();
  ctx.arc(iconX + iconSize / 2, iconY + iconSize / 2, iconSize / 2, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (guildIconImg) {
    ctx.drawImage(guildIconImg, iconX, iconY, iconSize, iconSize);
  } else {
    ctx.fillStyle = THEME.pillBg;
    ctx.fill();
    drawShieldIcon(ctx, iconX + 16, iconY + 16, 28, THEME.accentBlue);
  }
  ctx.restore();

  // Contour lumineux
  ctx.save();
  ctx.strokeStyle = THEME.accentBlue;
  ctx.lineWidth = 2;
  ctx.shadowColor = THEME.accentBlue;
  ctx.shadowBlur = 8;
  ctx.beginPath();
  ctx.arc(iconX + iconSize / 2, iconY + iconSize / 2, iconSize / 2, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Titres
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 24px ${FONT_BOLD}`;
  ctx.fillText(data.guild.name, 116, 56);

  drawTrophyIcon(ctx, 116, 68, 16, THEME.accentGold);
  ctx.fillStyle = THEME.textMuted;
  ctx.font = `bold 15px ${FONT_BOLD}`;
  ctx.fillText('Top Statistics', 140, 82);

  // Fonction de dessin d'une ligne de classement avec badge de rang
  const drawRankItem = (x, y, w, h, rank, name, value, active = true) => {
    drawPill(ctx, x, y, w, h, 8);

    // Badge de rang (1, 2, 3)
    const badgeSize = 28;
    const badgeX = x + 10;
    const badgeY = y + (h - badgeSize) / 2;

    drawRoundedRect(ctx, badgeX, badgeY, badgeSize, badgeSize, 6);
    let badgeColor = THEME.panelBg;
    let textColor = THEME.textMuted;

    if (rank === 1 && active) {
      badgeColor = 'rgba(245, 158, 11, 0.22)';
      textColor = THEME.accentGold;
    } else if (rank === 2 && active) {
      badgeColor = 'rgba(148, 163, 184, 0.22)';
      textColor = THEME.accentSilver;
    } else if (rank === 3 && active) {
      badgeColor = 'rgba(180, 83, 9, 0.22)';
      textColor = THEME.accentBronze;
    }

    ctx.fillStyle = badgeColor;
    ctx.fill();

    ctx.fillStyle = textColor;
    ctx.font = `bold 15px ${FONT_BOLD}`;
    ctx.textAlign = 'center';
    ctx.fillText(`${rank}`, badgeX + badgeSize / 2, badgeY + 19);
    ctx.textAlign = 'left';

    // Nom / Titre
    ctx.fillStyle = active ? THEME.textWhite : THEME.textDimmed;
    ctx.font = `bold 14px ${FONT_BOLD}`;
    let safeName = name;
    if (safeName.length > 24) safeName = safeName.substring(0, 22) + '...';
    ctx.fillText(safeName, x + 48, y + 26);

    // Valeur
    ctx.textAlign = 'right';
    ctx.fillStyle = active ? THEME.textWhite : THEME.textDimmed;
    ctx.font = `bold 14px ${FONT_BOLD}`;
    ctx.fillText(value, x + w - 16, y + 26);
    ctx.textAlign = 'left';
  };

  // ── SECTION 1 : # Messages (2 colonnes) ────────────────────────────────────
  const colW = (width - 40 * 2 - 16) / 2;
  const col1X = 40;
  const col2X = col1X + colW + 16;
  const sec1Y = 120;

  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 18px ${FONT_BOLD}`;
  ctx.fillText('# Messages', col1X, sec1Y + 16);

  const sec1ListY = sec1Y + 32;
  const itemH = 44;
  const itemGap = 8;

  // Colonne 1 : Top 3 Membres Messages
  data.topMessageUsers.forEach((item, idx) => {
    drawRankItem(col1X, sec1ListY + idx * (itemH + itemGap), colW, itemH, item.rank, item.name, item.value, item.active);
  });

  // Colonne 2 : Top 3 Salons Messages
  data.topMessageChannels.forEach((item, idx) => {
    drawRankItem(col2X, sec1ListY + idx * (itemH + itemGap), colW, itemH, item.rank, item.name, item.value, item.active);
  });

  // ── SECTION 2 : 🔊 Voice Activity (2 colonnes) ──────────────────────────────
  const sec2Y = sec1ListY + 3 * (itemH + itemGap) + 24;

  drawSpeakerIcon(ctx, col1X, sec2Y + 2, 18, THEME.accentPink);
  ctx.fillStyle = THEME.textWhite;
  ctx.font = `bold 18px ${FONT_BOLD}`;
  ctx.fillText('Voice Activity', col1X + 26, sec2Y + 16);

  const sec2ListY = sec2Y + 32;

  // Colonne 1 : Top 3 Membres Vocal
  data.topVoiceUsers.forEach((item, idx) => {
    drawRankItem(col1X, sec2ListY + idx * (itemH + itemGap), colW, itemH, item.rank, item.name, item.value, item.active);
  });

  // Colonne 2 : Top 3 Salons Vocal
  data.topVoiceChannels.forEach((item, idx) => {
    drawRankItem(col2X, sec2ListY + idx * (itemH + itemGap), colW, itemH, item.rank, item.name, item.value, item.active);
  });

  // ── PIED DE PAGE ────────────────────────────────────────────────────────────
  const footerY = height - 20;
  ctx.fillStyle = THEME.textDimmed;
  ctx.font = `500 12px ${FONT_PRIMARY}`;
  ctx.fillText('Server Lookback: Last 14 days — Timezone: UTC', 40, footerY);

  ctx.textAlign = 'right';
  ctx.fillStyle = THEME.accentCyan;
  ctx.font = `bold 12px ${FONT_BOLD}`;
  ctx.fillText('🛡️ Powered by Sentinel', width - 40, footerY);
  ctx.textAlign = 'left';

  return canvas.toBuffer('image/png');
}

module.exports = {
  generateUserStatsCard,
  generateServerTopStatsCard
};
