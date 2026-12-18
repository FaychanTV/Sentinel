const mysql = require('mysql2/promise');
const config = require('../config');
const logger = require('../utils/logger');

let pool = global.dbPool || null;

if (!pool && (config.dbHost && config.dbUser && config.dbPassword && config.dbName)) {
  pool = mysql.createPool({
    host: config.dbHost,
    user: config.dbUser,
    password: config.dbPassword,
    database: config.dbName,
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0,
    enableKeepAlive: true,
    keepAliveInitialDelay: 0
  });
  global.dbPool = pool;
}

let isInitialized = false;

/**
 * Initialise les tables et teste la connexion MySQL
 */
async function initDatabase() {
  if (isInitialized) return pool;
  if (!pool) {
    logger.warn('[Database] ⚠️ Base de données non configurée ou manquante dans le fichier .env.');
    return null;
  }

  try {
    const connection = await pool.getConnection();
    connection.release();
    logger.database('✅ [Database] Connexion réussie au serveur MySQL.');

    // 1. Table user_templates
    await pool.query(`
      CREATE TABLE IF NOT EXISTS user_templates (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        user_id VARCHAR(30) NOT NULL,
        template_id INT NOT NULL,
        template_name VARCHAR(255) NOT NULL,
        content LONGTEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, user_id, template_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 1b. Table guild_template_backups (Auto-Backup instantané avant déploiement de template)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_template_backups (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        backup_content LONGTEXT NOT NULL,
        created_by VARCHAR(30) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_template_backups :', err.message);
    });

    // 2. Table guild_settings
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_settings (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        template_content LONGTEXT NOT NULL,
        subscription_level VARCHAR(20) DEFAULT 'free',
        subscription_expires_at DATETIME NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 3. Table command_permissions
    await pool.query(`
      CREATE TABLE IF NOT EXISTS command_permissions (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        command_name VARCHAR(50) NOT NULL,
        role_id VARCHAR(30) NOT NULL,
        PRIMARY KEY (bot_id, guild_id, command_name, role_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 4. Table permissions (legacy)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS permissions (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        perm_id VARCHAR(50) NOT NULL,
        description VARCHAR(255),
        roleid VARCHAR(255),
        commands TEXT,
        PRIMARY KEY (bot_id, guild_id, perm_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 4b. Table custom_permissions (Niveaux Dynamiques & Héritage Cumulatif)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS custom_permissions (
        guild_id VARCHAR(30) NOT NULL,
        level_id VARCHAR(50) NOT NULL,
        level_name VARCHAR(100) NOT NULL,
        priority INT NOT NULL DEFAULT 0,
        role_ids JSON,
        allowed_commands JSON,
        denied_commands JSON,
        PRIMARY KEY (guild_id, level_id),
        KEY idx_guild_priority (guild_id, priority)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 5. Table temp_voice_presets
    await pool.query(`
      CREATE TABLE IF NOT EXISTS temp_voice_presets (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        user_id VARCHAR(30) NOT NULL,
        preset_id INT NOT NULL,
        preset_name VARCHAR(100) DEFAULT NULL,
        channel_name VARCHAR(255) DEFAULT NULL,
        user_limit INT DEFAULT 0,
        locked TINYINT(1) DEFAULT 0,
        hidden TINYINT(1) DEFAULT 0,
        bitrate INT DEFAULT 64000,
        rtc_region VARCHAR(50) DEFAULT 'auto',
        is_default TINYINT(1) DEFAULT 0,
        whitelist TEXT DEFAULT NULL,
        PRIMARY KEY (bot_id, guild_id, user_id, preset_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 6. Table temp_active_channels
    await pool.query(`
      CREATE TABLE IF NOT EXISTS temp_active_channels (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        channel_id VARCHAR(30) NOT NULL,
        owner_id VARCHAR(30) NOT NULL,
        panel_message_id VARCHAR(30) DEFAULT NULL,
        PRIMARY KEY (bot_id, guild_id, channel_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 7. Table guild_sanctions
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_sanctions (
        id INT AUTO_INCREMENT PRIMARY KEY,
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        target_id VARCHAR(30) NOT NULL,
        target_tag VARCHAR(100) DEFAULT NULL,
        moderator_id VARCHAR(30) NOT NULL,
        moderator_tag VARCHAR(100) DEFAULT NULL,
        type VARCHAR(20) NOT NULL,
        reason TEXT NOT NULL,
        duration VARCHAR(50) DEFAULT NULL,
        proof TEXT DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_bot_guild_target (bot_id, guild_id, target_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});
    await pool.query(`ALTER TABLE guild_sanctions ADD COLUMN proof TEXT DEFAULT NULL;`).catch(() => {});

    // 7b. Table guild_tempbans (Débannissement automatique)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_tempbans (
        id INT AUTO_INCREMENT PRIMARY KEY,
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        target_id VARCHAR(30) NOT NULL,
        target_tag VARCHAR(100) DEFAULT NULL,
        moderator_id VARCHAR(30) NOT NULL,
        reason TEXT NOT NULL,
        expires_at BIGINT NOT NULL,
        unbanned TINYINT(1) DEFAULT 0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_tempban_exp (unbanned, expires_at)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 7c. Table guild_staff_notes (Notes privées du staff sur un membre)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_staff_notes (
        id INT AUTO_INCREMENT PRIMARY KEY,
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        target_id VARCHAR(30) NOT NULL,
        author_id VARCHAR(30) NOT NULL,
        author_tag VARCHAR(100) DEFAULT NULL,
        note TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        INDEX idx_notes_guild_target (guild_id, target_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 9. Table tickets
    await pool.query(`
      CREATE TABLE IF NOT EXISTS tickets (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        channel_id VARCHAR(30) NOT NULL,
        owner_id VARCHAR(30) NOT NULL,
        category VARCHAR(100) NOT NULL,
        is_closed TINYINT(1) DEFAULT 0,
        claimed_by VARCHAR(30) DEFAULT NULL,
        claimed_at BIGINT DEFAULT NULL,
        mirror_channel_id VARCHAR(30) DEFAULT NULL,
        created_at BIGINT NOT NULL,
        PRIMARY KEY (bot_id, channel_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch(() => {});

    // 10. Table interactive_autoroles (Panneaux de règlement et choix de rôles)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS interactive_autoroles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        guild_id VARCHAR(32) NOT NULL,
        channel_id VARCHAR(32) NOT NULL,
        message_id VARCHAR(32) DEFAULT NULL,
        title VARCHAR(255) DEFAULT NULL,
        description TEXT DEFAULT NULL,
        color VARCHAR(10) DEFAULT '#5865F2',
        is_plain_text TINYINT(1) DEFAULT 0,
        interaction_type VARCHAR(20) NOT NULL DEFAULT 'buttons',
        options_json LONGTEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_guild (guild_id),
        INDEX idx_message (message_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table interactive_autoroles :', err.message);
    });

    // 13. Table member_stats_daily (Statistiques quotidiennes messages & vocal par membre et salon)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS member_stats_daily (
        guild_id VARCHAR(32) NOT NULL,
        user_id VARCHAR(32) NOT NULL,
        channel_id VARCHAR(32) NOT NULL,
        log_date DATE NOT NULL,
        message_count INT UNSIGNED DEFAULT 0,
        voice_seconds INT UNSIGNED DEFAULT 0,
        PRIMARY KEY (guild_id, user_id, channel_id, log_date),
        INDEX idx_user_period (guild_id, user_id, log_date),
        INDEX idx_guild_date (guild_id, log_date),
        INDEX idx_channel (guild_id, channel_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table member_stats_daily :', err.message);
    });

    // 14. Tables pour le système de Grades SQL (packages de rôles)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_grades (
        id INT AUTO_INCREMENT PRIMARY KEY,
        guild_id VARCHAR(32) NOT NULL,
        grade_key VARCHAR(64) NOT NULL,
        name VARCHAR(100) NOT NULL,
        master_role_id VARCHAR(32) DEFAULT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_guild_grade (guild_id, grade_key),
        INDEX idx_guild (guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_grades :', err.message);
    });

    await pool.query(`
      ALTER TABLE guild_grades ADD COLUMN master_role_id VARCHAR(32) DEFAULT NULL;
    `).catch(() => {});

    // Migrations / Rétrocompatibilité : s'assurer que la colonne bot_id existe sur les tables existantes
    await pool.query(`ALTER TABLE user_templates ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE guild_settings ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE command_permissions ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE permissions ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE temp_voice_presets ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE temp_active_channels ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});
    await pool.query(`ALTER TABLE tickets ADD COLUMN bot_id VARCHAR(30) NOT NULL DEFAULT '' FIRST;`).catch(() => {});

    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_grade_roles (
        id INT AUTO_INCREMENT PRIMARY KEY,
        grade_id INT NOT NULL,
        role_id VARCHAR(32) NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        UNIQUE KEY uniq_grade_role (grade_id, role_id),
        INDEX idx_role (role_id),
        CONSTRAINT fk_grade_roles_grade FOREIGN KEY (grade_id) REFERENCES guild_grades (id) ON DELETE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_grade_roles :', err.message);
    });

    // 15. Table guild_antiraid_config (Système Anti-Raid & Défense Active V2)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_antiraid_config (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        enabled TINYINT(1) DEFAULT 1,
        join_raid_enabled TINYINT(1) DEFAULT 1,
        join_max_count INT DEFAULT 6,
        join_window_sec INT DEFAULT 10,
        join_action VARCHAR(20) DEFAULT 'kick',
        auto_pause_invites TINYINT(1) DEFAULT 1,
        pause_duration_min INT DEFAULT 30,
        auto_elevate_verification TINYINT(1) DEFAULT 0,
        min_account_age_days INT DEFAULT 3,
        block_default_avatar TINYINT(1) DEFAULT 0,
        block_invite_username TINYINT(1) DEFAULT 1,
        similar_name_detection TINYINT(1) DEFAULT 1,
        suspicious_action VARCHAR(20) DEFAULT 'captcha',
        captcha_mode VARCHAR(20) DEFAULT 'smart',
        captcha_timeout_sec INT DEFAULT 180,
        quarantine_role_id VARCHAR(30) DEFAULT NULL,
        verified_role_id VARCHAR(30) DEFAULT NULL,
        captcha_channel_id VARCHAR(30) DEFAULT NULL,
        antispam_enabled TINYINT(1) DEFAULT 1,
        max_msgs_window INT DEFAULT 5,
        msgs_window_sec INT DEFAULT 4,
        max_cross_channels INT DEFAULT 3,
        similarity_percent INT DEFAULT 85,
        max_emojis INT DEFAULT 12,
        max_lines INT DEFAULT 25,
        voice_antihop_enabled TINYINT(1) DEFAULT 1,
        voice_max_hops INT DEFAULT 5,
        antinuke_enabled TINYINT(1) DEFAULT 1,
        antinuke_action VARCHAR(30) DEFAULT 'strip_roles',
        antinuke_max_actions INT DEFAULT 3,
        antinuke_window_sec INT DEFAULT 10,
        antinuke_block_bots TINYINT(1) DEFAULT 1,
        antinuke_block_webhooks TINYINT(1) DEFAULT 1,
        antinuke_limits JSON DEFAULT NULL,
        auto_restore_channels TINYINT(1) DEFAULT 1,
        auto_restore_roles TINYINT(1) DEFAULT 1,
        emergency_slowmode_sec INT DEFAULT 15,
        alert_channel_id VARCHAR(30) DEFAULT NULL,
        whitelisted_users JSON DEFAULT NULL,
        whitelisted_roles JSON DEFAULT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_antiraid_config :', err.message);
    });

    // Migrations / Rétrocompatibilité Anti-Nuke V2 & Anti-Raid V2.1
    const antiraidMigrations = [
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_max_actions INT DEFAULT 3;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_window_sec INT DEFAULT 10;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_block_bots TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_block_webhooks TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_limits JSON DEFAULT NULL;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN raid_cooldown_min INT DEFAULT 10;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN captcha_attempts INT DEFAULT 3;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN captcha_fail_action VARCHAR(20) DEFAULT 'kick';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN captcha_delivery VARCHAR(20) DEFAULT 'channel_or_dm';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antispam_action VARCHAR(20) DEFAULT 'timeout';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antispam_timeout_min INT DEFAULT 10;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN voice_antihop_window_sec INT DEFAULT 10;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN voice_antihop_timeout_min INT DEFAULT 5;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN max_mentions INT DEFAULT 5;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN mass_mention_action VARCHAR(20) DEFAULT 'timeout';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antilink_mode VARCHAR(20) DEFAULT 'off';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antilink_action VARCHAR(20) DEFAULT 'delete';`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN blocked_link_prefixes JSON DEFAULT NULL;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN ignored_channels JSON DEFAULT NULL;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_protect_member_roles TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_protect_guild_update TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN antinuke_protect_emojis TINYINT(1) DEFAULT 1;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN trusted_nuke_users JSON DEFAULT NULL;`,
      `ALTER TABLE guild_antiraid_config ADD COLUMN trusted_nuke_roles JSON DEFAULT NULL;`
    ];
    for (const sql of antiraidMigrations) {
      await pool.query(sql).catch(() => {});
    }

    // 15b. Table guild_antiraid_state (Persistance des états critiques : lockdown, captchas, crise)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_antiraid_state (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        state_key VARCHAR(100) NOT NULL,
        state_value LONGTEXT DEFAULT NULL,
        expires_at BIGINT DEFAULT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id, state_key)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_antiraid_state :', err.message);
    });

    // 14. Table guild_channels_config (Salons Fonctionnels & Moteur de Logs V2)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_channels_config (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        -- Salons Fonctionnels Spéciaux
        welcome_channel_id VARCHAR(30) DEFAULT NULL,
        leave_channel_id VARCHAR(30) DEFAULT NULL,
        honeypot_channel_id VARCHAR(30) DEFAULT NULL,
        tempvoice_generator_id VARCHAR(30) DEFAULT NULL,
        tempvoice_category_id VARCHAR(30) DEFAULT NULL,
        sanction_panel_channel_id VARCHAR(30) DEFAULT NULL,
        boost_channel_id VARCHAR(30) DEFAULT NULL,
        -- Salons de Logs par Catégorie
        log_security_channel_id VARCHAR(30) DEFAULT NULL,
        log_moderation_channel_id VARCHAR(30) DEFAULT NULL,
        log_messages_channel_id VARCHAR(30) DEFAULT NULL,
        log_voice_channel_id VARCHAR(30) DEFAULT NULL,
        log_members_channel_id VARCHAR(30) DEFAULT NULL,
        log_server_channel_id VARCHAR(30) DEFAULT NULL,
        -- Interrupteurs d'activation des Logs
        enable_security_logs TINYINT(1) DEFAULT 1,
        enable_moderation_logs TINYINT(1) DEFAULT 1,
        enable_messages_logs TINYINT(1) DEFAULT 1,
        enable_voice_logs TINYINT(1) DEFAULT 1,
        enable_members_logs TINYINT(1) DEFAULT 1,
        enable_server_logs TINYINT(1) DEFAULT 1,
        -- Salons Ignorés par les logs de messages
        ignored_log_channels JSON DEFAULT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_channels_config :', err.message);
    });

    // 15. Table guild_tickets_config (Configuration Dédiée des Tickets V2)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS guild_tickets_config (
        bot_id VARCHAR(30) NOT NULL DEFAULT '',
        guild_id VARCHAR(30) NOT NULL,
        enabled TINYINT(1) DEFAULT 1,
        panel_channel_id VARCHAR(30) DEFAULT NULL,
        panel_message_id VARCHAR(30) DEFAULT NULL,
        transcript_channel_id VARCHAR(30) DEFAULT NULL,
        max_open_per_user INT DEFAULT 1,
        require_cgu TINYINT(1) DEFAULT 0,
        cgu_text TEXT DEFAULT NULL,
        categories_json LONGTEXT DEFAULT NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        PRIMARY KEY (bot_id, guild_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table guild_tickets_config :', err.message);
    });

    // 16. Table temp_voice_muted_users (Persistance Mode Conférence Anti-Blocage)
    await pool.query(`
      CREATE TABLE IF NOT EXISTS temp_voice_muted_users (
        bot_id VARCHAR(30) NOT NULL,
        guild_id VARCHAR(30) NOT NULL,
        user_id VARCHAR(30) NOT NULL,
        channel_id VARCHAR(30) NOT NULL,
        PRIMARY KEY (bot_id, guild_id, user_id)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    `).catch((err) => {
      logger.error('[Database] Erreur création table temp_voice_muted_users :', err.message);
    });

    logger.debug('[Database] Tables MySQL vérifiées avec succès.');
    isInitialized = true;
    return pool;

  } catch (err) {
    logger.error('❌ [Database] Impossible de se connecter à la base de données MySQL :', err.message);
    return null;
  }
}

pool.initDatabase = initDatabase;
module.exports = pool;