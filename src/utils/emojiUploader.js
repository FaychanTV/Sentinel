// ─────────────────────────────────────────────────────────────────────────────
//  EMOJI UPLOADER — Upload des emojis personnalisés vers un serveur Discord
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs   = require('fs');
const path = require('path');
const logger = require('./logger');

const EMOJI_DIR    = path.join(__dirname, '..', '..', 'emoji_cus', 'My_emoji');
const TARGET_GUILD = process.env.SERVER_ID || '1526069555720618085';

const VALID_EXTENSIONS = ['.png', '.jpg', '.jpeg', '.gif', '.webp'];

/**
 * Convertit un nom de fichier en nom d'emoji valide pour Discord.
 * Règles : 2–32 caractères, uniquement [a-zA-Z0-9_].
 * @param {string} filename - Nom du fichier sans extension
 * @returns {string}
 */
function toEmojiName(filename) {
  return filename
    .replace(/^\d+-/, '')                    // retire le préfixe numérique (ex: 1205-)
    .replace(/[^a-zA-Z0-9_]/g, '_')          // remplace les caractères invalides
    .replace(/_+/g, '_')                     // fusionne les underscores consécutifs
    .replace(/^_|_$/g, '')                   // retire les underscores en début/fin
    .substring(0, 32)                        // limite à 32 caractères
    || 'emoji';
}

/**
 * Liste tous les fichiers images valides du dossier emoji.
 * @returns {{ file: string, name: string, ext: string }[]}
 */
function listEmojiFiles() {
  if (!fs.existsSync(EMOJI_DIR)) {
    logger.warn(`[EmojiUploader] Dossier introuvable : ${EMOJI_DIR}`);
    return [];
  }

  const files = fs.readdirSync(EMOJI_DIR);
  const seen  = new Map(); // name => count pour dédoublonner

  return files
    .filter(f => VALID_EXTENSIONS.includes(path.extname(f).toLowerCase()))
    .map(f => {
      const ext  = path.extname(f).toLowerCase();
      const base = path.basename(f, ext);
      let   name = toEmojiName(base);

      // Déduplication : si le nom existe déjà, ajouter un suffixe
      if (seen.has(name)) {
        seen.set(name, seen.get(name) + 1);
        name = `${name}_${seen.get(name)}`;
      } else {
        seen.set(name, 1);
      }

      return { file: f, name, ext };
    });
}

/**
 * Upload tous les emojis du dossier vers le serveur cible.
 * Ignore les emojis déjà présents (même nom).
 *
 * @param {Client} client   Instance Discord.js
 * @param {string} [guildId] ID du serveur cible (défaut : SERVER_ID)
 * @returns {Promise<{ added: string[], skipped: string[], failed: string[] }>}
 */
async function uploadEmojis(client, guildId = TARGET_GUILD) {
  const result = { added: [], skipped: [], failed: [] };

  const guild = client.guilds.cache.get(guildId)
    ?? await client.guilds.fetch(guildId).catch(() => null);

  if (!guild) {
    logger.error(`[EmojiUploader] Serveur introuvable : ${guildId}`);
    return result;
  }

  // Rafraîchir la liste des emojis existants
  const existing = await guild.emojis.fetch().catch(() => guild.emojis.cache);
  const existingNames = new Set(existing.map(e => e.name));

  const emojiFiles = listEmojiFiles();
  if (!emojiFiles.length) {
    logger.warn('[EmojiUploader] Aucune image trouvée dans le dossier.');
    return result;
  }

  logger.debug(`[EmojiUploader] ${emojiFiles.length} image(s) trouvée(s) — serveur : "${guild.name}"`);

  for (const { file, name } of emojiFiles) {
    if (existingNames.has(name)) {
      logger.debug(`[EmojiUploader] ⏭️  Ignoré (déjà présent) : :${name}:`);
      result.skipped.push(name);
      continue;
    }

    const filePath   = path.join(EMOJI_DIR, file);
    const attachment = `attachment://${file}`;

    try {
      const created = await guild.emojis.create({
        attachment: filePath,
        name,
        reason: 'Upload automatique via EmojiUploader'
      });
      logger.debug(`[EmojiUploader] ✅ Ajouté : <:${created.name}:${created.id}>`);
      result.added.push(name);

      // Petite pause pour éviter le rate-limit de l'API
      await new Promise(r => setTimeout(r, 500));
    } catch (err) {
      logger.error(`[EmojiUploader] ❌ Échec pour "${name}" (${file}) :`, err.message);
      result.failed.push(`${name} (${err.message})`);
    }
  }

  logger.debug(`[EmojiUploader] Terminé — ✅ ${result.added.length} ajouté(s), ⏭️ ${result.skipped.length} ignoré(s), ❌ ${result.failed.length} échoué(s).`);
  return result;
}

module.exports = { uploadEmojis, listEmojiFiles, toEmojiName };
