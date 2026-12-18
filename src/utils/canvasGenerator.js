const { createCanvas, loadImage } = require('@napi-rs/canvas');
const path = require('path');
const fs = require('fs');
const { getGuildSettings } = require('./guildSettingsCache');

let lastGenerationTime = 0;

/**
 * Attente asynchrone pour respecter le cooldown de 2 secondes
 */
async function waitCooldown() {
  const now = Date.now();
  const timeSinceLast = now - lastGenerationTime;
  if (timeSinceLast < 2000) {
    const delay = 2000 - timeSinceLast;
    lastGenerationTime = now + delay; // Réserve le slot
    await new Promise(resolve => setTimeout(resolve, delay));
  } else {
    lastGenerationTime = now;
  }
}

/**
 * Dessine un dégradé linéaire sur le fond
 */
function drawGradientBackground(ctx, width, height, start, end) {
  const gradient = ctx.createLinearGradient(0, 0, width, 0);
  gradient.addColorStop(0, start);
  gradient.addColorStop(0.5, end);
  gradient.addColorStop(1, start);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, width, height);
}

const DEFAULT_ASSET_BG = path.join(__dirname, '..', 'asset', 'asset_01.jpg');

/**
 * Dessine l'image de fond asset_01.jpg si disponible avec un voile sombre, sinon dégradé
 */
async function drawDefaultBackground(ctx, width, height, start, end, overlayColor = 'rgba(10, 10, 15, 0.65)') {
  if (fs.existsSync(DEFAULT_ASSET_BG)) {
    try {
      const bgImg = await loadImage(DEFAULT_ASSET_BG);
      const scale = Math.max(width / bgImg.width, height / bgImg.height);
      const drawW = bgImg.width * scale;
      const drawH = bgImg.height * scale;
      const drawX = (width - drawW) / 2;
      const drawY = (height - drawH) / 2;
      ctx.drawImage(bgImg, drawX, drawY, drawW, drawH);
      ctx.fillStyle = overlayColor;
      ctx.fillRect(0, 0, width, height);
      return;
    } catch (_) {}
  }
  drawGradientBackground(ctx, width, height, start, end);
}

/**
 * Génère une bannière horizontale pour l'arrivée d'un membre avec le texte incrusté.
 * @param {GuildMember} member 
 * @returns {Promise<Buffer>}
 */
async function createWelcomeBanner(member) {
  // Appliquer le cooldown de 2 secondes
  await waitCooldown();

  const width = 800;
  const height = 280;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // Chargement des paramètres Canvas Welcome
  const guildSettings = await getGuildSettings(member.guild.id);

  let gradientStart = '#0a0a0f';
  let gradientEnd = '#201135';
  let neonLeft = '#9b59b6';
  let neonRight = '#3498db';
  let backgroundUrl = null;

  if (guildSettings?.settings?.canvas) {
    const canvasConfig = guildSettings.settings.canvas;
    gradientStart = canvasConfig.gradient_start || gradientStart;
    gradientEnd = canvasConfig.gradient_end || gradientEnd;
    neonLeft = canvasConfig.neon_left || neonLeft;
    neonRight = canvasConfig.neon_right || neonRight;
    backgroundUrl = canvasConfig.background_url || null;
  }

  // 1. Fond
  if (backgroundUrl) {
    try {
      const bgImg = await loadImage(backgroundUrl);
      ctx.drawImage(bgImg, 0, 0, width, height);
    } catch (err) {
      console.error("[Canvas] Erreur chargement image de fond personnalisée, fallback dégradé :", err.message);
      await drawDefaultBackground(ctx, width, height, gradientStart, gradientEnd);
    }
  } else {
    await drawDefaultBackground(ctx, width, height, gradientStart, gradientEnd);
  }

  // 2. Cercles d'ambiance en arrière-plan (Style néon futuriste)
  ctx.strokeStyle = 'rgba(155, 89, 182, 0.15)';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, 120, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(52, 152, 219, 0.1)';
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, 135, 0, Math.PI * 2);
  ctx.stroke();

  // 3. Charger le logo du serveur futuriste (à gauche)
  const logoPath = path.join(__dirname, '..', '..', 'image-removebg-preview.png');
  const fallbackLogoPath = path.join(__dirname, '..', '..', 'image-removebg-preview (1).png');
  let serverLogo;
  if (fs.existsSync(logoPath)) {
    serverLogo = await loadImage(logoPath);
  } else if (fs.existsSync(fallbackLogoPath)) {
    serverLogo = await loadImage(fallbackLogoPath);
  } else {
    const guildIcon = member.guild.iconURL({ extension: 'png', size: 256 });
    if (guildIcon) serverLogo = await loadImage(guildIcon);
  }

  if (serverLogo) {
    // Ombre sous le logo
    ctx.save();
    ctx.shadowColor = neonLeft;
    ctx.shadowBlur = 20;
    
    // Cercle de fond
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.arc(120, height / 2, 75, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dessiner le logo clippé
    ctx.save();
    ctx.beginPath();
    ctx.arc(120, height / 2, 75, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(serverLogo, 45, height / 2 - 75, 150, 150);
    ctx.restore();

    // Bordure néon gauche
    ctx.strokeStyle = neonLeft;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(120, height / 2, 75, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4. Charger l'avatar de l'utilisateur (à droite)
  const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 256 });
  let avatar;
  try {
    avatar = await loadImage(avatarUrl);
  } catch (err) {
    avatar = await loadImage(member.user.defaultAvatarURL);
  }

  if (avatar) {
    // Ombre sous l'avatar
    ctx.save();
    ctx.shadowColor = neonRight;
    ctx.shadowBlur = 20;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
    ctx.beginPath();
    ctx.arc(680, height / 2, 75, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Dessiner l'avatar clippé
    ctx.save();
    ctx.beginPath();
    ctx.arc(680, height / 2, 75, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 605, height / 2 - 75, 150, 150);
    ctx.restore();

    // Bordure néon droite
    ctx.strokeStyle = neonRight;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(680, height / 2, 75, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5. Barres de séparation
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(215, 50);
  ctx.lineTo(215, height - 50);
  ctx.moveTo(585, 50);
  ctx.lineTo(585, height - 50);
  ctx.stroke();

  // 6. Textes du milieu (Incrustés sur l'image)
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // "BIENVENUE" (En-tête néon)
  ctx.save();
  ctx.shadowColor = neonLeft;
  ctx.shadowBlur = 10;
  ctx.fillStyle = '#e0aaff';
  ctx.font = 'bold 20px sans-serif';
  ctx.fillText('BIENVENUE', 400, 65);
  ctx.restore();

  // Nom d'utilisateur
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  let username = member.user.username;
  if (username.length > 14) username = username.substring(0, 12) + '...';
  ctx.fillText(username, 400, 115);

  // Message d'accueil avec le nom dynamique du serveur
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '14px sans-serif';
  let welcomeMsg = `Bienvenue sur ${member.guild.name} !`;
  if (welcomeMsg.length > 32) welcomeMsg = welcomeMsg.substring(0, 30) + '...';
  ctx.fillText(welcomeMsg, 400, 165);
  ctx.fillText('Que l\'ombre vous guide.', 400, 195);

  // Numéro de membre (Violet)
  ctx.fillStyle = '#b388ff';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`VOYAGEUR #${member.guild.memberCount}`, 400, 235);

  return canvas.toBuffer('image/png');
}

/**
 * Génère une bannière horizontale pour le départ d'un membre avec le texte incrusté (modèle asymétrique).
 * @param {GuildMember} member 
 * @returns {Promise<Buffer>}
 */
async function createLeaveBanner(member) {
  const width = 800;
  const height = 280;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  // 1. Fond
  await drawDefaultBackground(ctx, width, height, '#0f0f12', '#251212', 'rgba(15, 12, 18, 0.75)');

  // 2. Éléments technologiques en arrière-plan (Lignes de circuits rouges discrètes)
  ctx.strokeStyle = 'rgba(231, 76, 60, 0.08)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, 50);
  ctx.lineTo(width, 100);
  ctx.moveTo(0, 230);
  ctx.lineTo(width, 180);
  ctx.stroke();

  // 3. Charger le logo du serveur futuriste (à gauche)
  const logoPath = path.join(__dirname, '..', '..', 'futuristic_logo.png');
  const fallbackLogoPath = path.join(__dirname, '..', '..', 'image-removebg-preview (1).png');
  let serverLogo;
  if (fs.existsSync(logoPath)) {
    serverLogo = await loadImage(logoPath);
  } else if (fs.existsSync(fallbackLogoPath)) {
    serverLogo = await loadImage(fallbackLogoPath);
  } else {
    const guildIcon = member.guild.iconURL({ extension: 'png', size: 256 });
    if (guildIcon) serverLogo = await loadImage(guildIcon);
  }

  if (serverLogo) {
    ctx.save();
    ctx.shadowColor = '#e74c3c';
    ctx.shadowBlur = 15;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.beginPath();
    ctx.arc(90, height / 2, 55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(90, height / 2, 55, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(serverLogo, 35, height / 2 - 55, 110, 110);
    ctx.restore();

    ctx.strokeStyle = 'rgba(231, 76, 60, 0.4)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(90, height / 2, 55, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4. Charger l'avatar de l'utilisateur (à côté du logo)
  const avatarUrl = member.user.displayAvatarURL({ extension: 'png', size: 256 });
  let avatar;
  try {
    avatar = await loadImage(avatarUrl);
  } catch (err) {
    avatar = await loadImage(member.user.defaultAvatarURL);
  }

  if (avatar) {
    ctx.save();
    ctx.shadowColor = '#7f8c8d';
    ctx.shadowBlur = 15;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
    ctx.beginPath();
    ctx.arc(200, height / 2, 55, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.save();
    ctx.beginPath();
    ctx.arc(200, height / 2, 55, 0, Math.PI * 2);
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(avatar, 145, height / 2 - 55, 110, 110);
    ctx.restore();

    ctx.strokeStyle = '#7f8c8d';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(200, height / 2, 55, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 5. Barre verticale de séparation rouge néon
  ctx.save();
  ctx.shadowColor = '#e74c3c';
  ctx.shadowBlur = 10;
  ctx.strokeStyle = '#e74c3c';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(290, 50);
  ctx.lineTo(290, height - 50);
  ctx.stroke();
  ctx.restore();

  // 6. Textes alignés à gauche sur la partie droite
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';

  // "DEPART"
  ctx.save();
  ctx.shadowColor = '#e74c3c';
  ctx.shadowBlur = 8;
  ctx.fillStyle = '#ff8a80';
  ctx.font = 'bold 18px sans-serif';
  let leaveHeader = `DÉPART DE ${member.guild.name.toUpperCase()}`;
  if (leaveHeader.length > 25) leaveHeader = leaveHeader.substring(0, 23) + '...';
  ctx.fillText(leaveHeader, 330, 65);
  ctx.restore();

  // Nom d'utilisateur
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 30px sans-serif';
  let username = member.user.username;
  if (username.length > 18) username = username.substring(0, 16) + '...';
  ctx.fillText(username, 330, 115);

  // Message de départ
  ctx.fillStyle = '#cfd8dc';
  ctx.font = '14px sans-serif';
  ctx.fillText('A quitté notre univers.', 330, 165);
  ctx.fillText('Nous lui souhaitons une bonne continuation.', 330, 195);

  // Âmes restantes
  ctx.fillStyle = '#ffcdd2';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText(`${member.guild.memberCount} ÂMES RESTANTES DANS L'OMBRE`, 330, 235);

  return canvas.toBuffer('image/png');
}

module.exports = {
  createWelcomeBanner,
  createLeaveBanner
};
