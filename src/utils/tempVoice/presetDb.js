const { PermissionFlagsBits } = require('discord.js');
const db = require('../../data/db');
const logger = require('../logger');

/**
 * Resolves the plan level for a user ('free', 'premium', 'gold')
 */
async function getUserPlanLevel(client, userId, guild) {
  return 'gold';
}

// Multi-presets database helper functions (Utilisateur & Multi-serveur)
async function saveUserPreset(guildId, userId, presetId, presetName, settings) {
  if (!db) return;
  const wlJson = settings.whitelist ? JSON.stringify(Array.from(settings.whitelist)) : null;
  await db.query(
    `INSERT INTO temp_voice_presets (guild_id, user_id, preset_id, preset_name, channel_name, user_limit, locked, hidden, bitrate, rtc_region, whitelist) 
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) 
     ON DUPLICATE KEY UPDATE preset_name = ?, channel_name = ?, user_limit = ?, locked = ?, hidden = ?, bitrate = ?, rtc_region = ?, whitelist = ?`,
    [
      guildId, userId, presetId, presetName, settings.channel_name, settings.user_limit, settings.locked ? 1 : 0, settings.hidden ? 1 : 0, settings.bitrate, settings.rtc_region, wlJson,
      presetName, settings.channel_name, settings.user_limit, settings.locked ? 1 : 0, settings.hidden ? 1 : 0, settings.bitrate, settings.rtc_region, wlJson
    ]
  );
}

async function getUserPreset(guildId, userId, presetId) {
  if (!db) return null;
  const [rows] = await db.query('SELECT * FROM temp_voice_presets WHERE guild_id = ? AND user_id = ? AND preset_id = ?', [guildId, userId, presetId]);
  if (rows.length === 0) return null;
  return rows[0];
}

async function listUserPresets(guildId, userId) {
  if (!db) return [];
  const [rows] = await db.query('SELECT preset_id, preset_name, is_default FROM temp_voice_presets WHERE guild_id = ? AND user_id = ? ORDER BY preset_id ASC', [guildId, userId]);
  return rows;
}

async function setUserDefaultPreset(guildId, userId, presetId) {
  if (!db) return;
  await db.query('UPDATE temp_voice_presets SET is_default = 0 WHERE guild_id = ? AND user_id = ?', [guildId, userId]);
  await db.query('UPDATE temp_voice_presets SET is_default = 1 WHERE guild_id = ? AND user_id = ? AND preset_id = ?', [guildId, userId, presetId]);
}

async function removeUserDefaultPreset(guildId, userId) {
  if (!db) return;
  await db.query('UPDATE temp_voice_presets SET is_default = 0 WHERE guild_id = ? AND user_id = ?', [guildId, userId]);
}

async function getUserDefaultPreset(guildId, userId) {
  if (!db) return null;
  const [rows] = await db.query('SELECT * FROM temp_voice_presets WHERE guild_id = ? AND user_id = ? AND is_default = 1', [guildId, userId]);
  if (rows.length === 0) return null;
  return rows[0];
}

module.exports = {
  getUserPlanLevel,
  saveUserPreset,
  getUserPreset,
  listUserPresets,
  setUserDefaultPreset,
  removeUserDefaultPreset,
  getUserDefaultPreset
};
