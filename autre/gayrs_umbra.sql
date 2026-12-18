-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Hôte : 127.0.0.1
-- Généré le : dim. 09 août 2026 à 20:07
-- Version du serveur : 10.4.32-MariaDB
-- Version de PHP : 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Base de données : `gayrs_umbra`
--

-- --------------------------------------------------------

--
-- Structure de la table `bm_bot_stats`
--

CREATE TABLE `bm_bot_stats` (
  `id` int(10) UNSIGNED NOT NULL,
  `guild_id` varchar(20) NOT NULL,
  `alerts_count` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `actions_count` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `ping_ms` smallint(5) UNSIGNED NOT NULL DEFAULT 0,
  `uptime_pct` decimal(5,2) NOT NULL DEFAULT 99.90,
  `messages_today` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `commands_run` int(10) UNSIGNED NOT NULL DEFAULT 0,
  `recorded_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Snapshots de métriques du bot par serveur';

--
-- Déchargement des données de la table `bm_bot_stats`
--

INSERT INTO `bm_bot_stats` (`id`, `guild_id`, `alerts_count`, `actions_count`, `ping_ms`, `uptime_pct`, `messages_today`, `commands_run`, `recorded_at`) VALUES
(1, '1526069555720618085', 2, 890, 38, 99.98, 2100, 540, '2026-07-31 09:21:54'),
(2, '748291047362519040', 7, 1482, 42, 99.97, 3241, 819, '2026-07-31 09:21:54'),
(3, '819302847561920381', 12, 387, 88, 98.40, 741, 203, '2026-07-31 09:21:54');

-- --------------------------------------------------------

--
-- Structure de la table `bm_guilds`
--

CREATE TABLE `bm_guilds` (
  `id` int(10) UNSIGNED NOT NULL,
  `guild_id` varchar(20) NOT NULL COMMENT 'Discord Snowflake ID',
  `guild_name` varchar(100) NOT NULL,
  `guild_icon` varchar(200) DEFAULT NULL,
  `owner_id` varchar(20) DEFAULT NULL,
  `member_count` int(10) UNSIGNED DEFAULT 0,
  `is_premium` tinyint(1) NOT NULL DEFAULT 0,
  `premium_expiration` date DEFAULT NULL,
  `prefix` varchar(10) NOT NULL DEFAULT '!',
  `language` varchar(10) NOT NULL DEFAULT 'fr',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Serveurs Discord gérés par BOTMASTER';

--
-- Déchargement des données de la table `bm_guilds`
--

INSERT INTO `bm_guilds` (`id`, `guild_id`, `guild_name`, `guild_icon`, `owner_id`, `member_count`, `is_premium`, `premium_expiration`, `prefix`, `language`, `created_at`, `updated_at`) VALUES
(1, '1526069555720618085', 'Gayr\'s Umbra', NULL, NULL, 1200, 1, '2026-08-30', '!', 'fr', '2026-07-31 09:21:54', '2026-07-31 09:21:54'),
(2, '748291047362519040', 'My Awesome Community', NULL, NULL, 4821, 1, '2026-08-12', '!', 'fr', '2026-07-31 09:21:54', '2026-07-31 09:21:54'),
(3, '819302847561920381', 'Pixel Realm Gaming', NULL, NULL, 1337, 0, NULL, '?', 'en', '2026-07-31 09:21:54', '2026-07-31 09:21:54'),
(4, '1459242376097693822', 'Serveur Discord', NULL, NULL, 0, 1, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-08-01 13:25:16'),
(5, '1495759609347178496', 'czen', NULL, NULL, 0, 1, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-07-31 09:34:37'),
(7, '1529896104907378748', 'Akatsuki #comeback', NULL, NULL, 0, 1, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-07-31 09:34:37'),
(8, '1529932757621276833', 'Serveur Privé', NULL, NULL, 0, 0, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-07-31 09:34:37'),
(9, '1530302650325794957', 'Serveur #4957', NULL, NULL, 0, 0, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-07-31 09:34:37'),
(10, '993989359940419614', 'Serveur #9614', NULL, NULL, 0, 1, NULL, '!', 'fr', '2026-07-31 09:34:37', '2026-07-31 09:34:37');

-- --------------------------------------------------------

--
-- Structure de la table `bm_modules`
--

CREATE TABLE `bm_modules` (
  `id` int(10) UNSIGNED NOT NULL,
  `guild_id` varchar(20) NOT NULL,
  `module_name` varchar(60) NOT NULL,
  `module_slug` varchar(40) NOT NULL COMMENT 'Clé machine',
  `module_icon` varchar(10) NOT NULL DEFAULT '?',
  `description` varchar(255) DEFAULT NULL,
  `is_enabled` tinyint(1) NOT NULL DEFAULT 0,
  `is_premium_only` tinyint(1) NOT NULL DEFAULT 0,
  `settings_json` text DEFAULT NULL COMMENT 'Configuration JSON du module',
  `sort_order` tinyint(3) UNSIGNED NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Modules activables et paramétrables par serveur';

--
-- Déchargement des données de la table `bm_modules`
--

INSERT INTO `bm_modules` (`id`, `guild_id`, `module_name`, `module_slug`, `module_icon`, `description`, `is_enabled`, `is_premium_only`, `settings_json`, `sort_order`) VALUES
(131, '1495759609347178496', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(132, '1495759609347178496', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(133, '1495759609347178496', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(134, '1495759609347178496', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(135, '1495759609347178496', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(136, '1495759609347178496', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(137, '1495759609347178496', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(138, '1495759609347178496', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(139, '1495759609347178496', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(140, '1495759609347178496', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(141, '1529896104907378748', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(142, '1529896104907378748', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(143, '1529896104907378748', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(144, '1529896104907378748', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(145, '1529896104907378748', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(146, '1529896104907378748', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(147, '1529896104907378748', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(148, '1529896104907378748', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(149, '1529896104907378748', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(150, '1529896104907378748', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(151, '1529932757621276833', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(152, '1529932757621276833', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(153, '1529932757621276833', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(154, '1529932757621276833', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(155, '1529932757621276833', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(156, '1529932757621276833', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(157, '1529932757621276833', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(158, '1529932757621276833', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(159, '1529932757621276833', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(160, '1529932757621276833', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(161, '1530302650325794957', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(162, '1530302650325794957', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(163, '1530302650325794957', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(164, '1530302650325794957', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(165, '1530302650325794957', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(166, '1530302650325794957', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(167, '1530302650325794957', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(168, '1530302650325794957', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(169, '1530302650325794957', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(170, '1530302650325794957', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(171, '993989359940419614', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(172, '993989359940419614', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(173, '993989359940419614', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(174, '993989359940419614', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(175, '993989359940419614', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(176, '993989359940419614', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(177, '993989359940419614', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(178, '993989359940419614', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(179, '993989359940419614', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(180, '993989359940419614', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(181, '748291047362519040', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(182, '748291047362519040', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(183, '748291047362519040', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(184, '748291047362519040', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(185, '748291047362519040', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(186, '748291047362519040', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(187, '748291047362519040', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(188, '748291047362519040', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(189, '748291047362519040', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(190, '748291047362519040', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(191, '819302847561920381', 'Auto Modération', 'auto-mod', '🛡️', 'Détecte et supprime automatiquement les violations.', 1, 0, NULL, 1),
(192, '819302847561920381', 'Système de Tickets', 'tickets', '🎫', 'Ouvre, gère et ferme des tickets de support via Discord.', 1, 0, NULL, 2),
(193, '819302847561920381', 'Lecteur Musical', 'music', '🎵', 'Streaming musical haute qualité depuis YouTube et Spotify.', 1, 0, NULL, 3),
(194, '819302847561920381', 'Économie & XP', 'economy', '💰', 'Système de niveaux avec pièces, boutiques et classements.', 0, 0, NULL, 4),
(195, '819302847561920381', 'Bienvenue / Départ', 'welcome', '👋', 'Accueillez les nouveaux membres avec des embeds personnalisés.', 1, 0, NULL, 5),
(196, '819302847561920381', 'Gestionnaire Cadeaux', 'giveaways', '🎉', 'Planifiez et automatisez des tirages au sort.', 0, 0, NULL, 6),
(197, '819302847561920381', 'Nom Bot Personnalisé', 'custom-name', '✏️', 'Renommez votre bot pour votre serveur uniquement.', 1, 1, NULL, 7),
(198, '819302847561920381', 'Musique 24h/7j', '24-7-music', '🔁', 'Gardez le bot en vocal 24h sans déconnexion automatique.', 1, 1, NULL, 8),
(199, '819302847561920381', 'Analytics Avancés', 'analytics', '📊', 'Statistiques poussées : graphiques, top commandes, heatmaps.', 1, 1, NULL, 9),
(200, '819302847561920381', 'Bouclier Anti-Nuke', 'anti-nuke', '🔒', 'Prévient les bans massifs, suppressions et raids de permissions.', 0, 1, NULL, 10),
(201, '1526069555720618085', 'Configuration Générale', 'general-config', '⚙️', 'Préfixe des commandes, statut et langue du bot.', 1, 0, NULL, 1),
(202, '1526069555720618085', 'Système de Tickets', 'tickets', '🎫', 'Panneau de tickets, CGU, Formulaires et Support Staff.', 1, 0, '{\"setting_0\":\"1529933319200968745\",\"setting_1\":\"support_staff\",\"setting_2\":\"1\"}', 2),
(203, '1526069555720618085', 'Bouclier Anti-Nuke', 'anti-nuke', '🛡️', 'Protection contre les raids, bans massifs et liens.', 1, 1, NULL, 3),
(204, '1526069555720618085', 'Salons & Logs Système', 'logs', '📊', 'Configuration des 6 salons de logs système.', 1, 0, NULL, 4),
(205, '1526069555720618085', 'Bienvenue & Auto-Rôle', 'welcome', '👋', 'Salons de bienvenue, d\'au revoir et rôle automatique.', 1, 0, NULL, 5),
(206, '1526069555720618085', 'Canvas de Bienvenue Gold', 'canvas', '🎨', 'Image de bienvenue personnalisée pour serveurs Gold.', 1, 1, NULL, 6),
(207, '1526069555720618085', 'Recrutement Staff', 'recruitment', '📝', 'Gestion des candidatures et rôles de recrutement.', 1, 0, NULL, 7),
(208, '1526069555720618085', 'Panneau de Sanctions', 'sanctions', '⚖️', 'Panneau d\'administration Warn, Mute, Ban.', 1, 0, NULL, 8),
(209, '1526069555720618085', 'Permissions & Accès', 'permissions', '🔐', 'Attribution des 9 niveaux de permissions du bot.', 1, 0, NULL, 9),
(210, '1459242376097693822', 'Configuration Générale', 'general-config', '⚙️', 'Préfixe des commandes, statut et langue du bot.', 1, 0, NULL, 1),
(211, '1459242376097693822', 'Système de Tickets', 'tickets', '🎫', 'Panneau de tickets, CGU, Formulaires et Support Staff.', 1, 0, NULL, 2),
(212, '1459242376097693822', 'Bouclier Anti-Nuke', 'anti-nuke', '🛡️', 'Protection contre les raids, bans massifs et liens.', 1, 1, NULL, 3),
(213, '1459242376097693822', 'Salons & Logs Système', 'logs', '📊', 'Configuration des 6 salons de logs système.', 1, 0, NULL, 4),
(214, '1459242376097693822', 'Bienvenue & Auto-Rôle', 'welcome', '👋', 'Salons de bienvenue, d\'au revoir et rôle automatique.', 1, 0, NULL, 5),
(215, '1459242376097693822', 'Canvas de Bienvenue Gold', 'canvas', '🎨', 'Image de bienvenue personnalisée pour serveurs Gold.', 1, 1, NULL, 6),
(216, '1459242376097693822', 'Recrutement Staff', 'recruitment', '📝', 'Gestion des candidatures et rôles de recrutement.', 1, 0, NULL, 7),
(217, '1459242376097693822', 'Panneau de Sanctions', 'sanctions', '⚖️', 'Panneau d\'administration Warn, Mute, Ban.', 1, 0, NULL, 8),
(218, '1459242376097693822', 'Permissions & Accès', 'permissions', '🔐', 'Attribution des 9 niveaux de permissions du bot.', 1, 0, NULL, 9);

-- --------------------------------------------------------

--
-- Structure de la table `command_permissions`
--

CREATE TABLE `command_permissions` (
  `guild_id` varchar(30) NOT NULL,
  `command_name` varchar(50) NOT NULL,
  `role_id` varchar(30) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `command_permissions`
--

INSERT INTO `command_permissions` (`guild_id`, `command_name`, `role_id`) VALUES
('1526069555720618085', 'help', '1526108135868072090'),
('1526069555720618085', 'template', '1526108135868072090'),
('1526069555720618085', 'ticket', '1526108135868072090'),
('1526069555720618085', 'ticket', '1526108137042481202'),
('1526069555720618085', 'ticketconfig', '1526108135868072090'),
('1526069555720618085', 'ticketconfig', '1526108137042481202');

-- --------------------------------------------------------

--
-- Structure de la table `dashboard_startup`
--

CREATE TABLE `dashboard_startup` (
  `id` int(11) NOT NULL,
  `started_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `dashboard_startup`
--

INSERT INTO `dashboard_startup` (`id`, `started_at`) VALUES
(1, '2026-07-13 10:18:02');

-- --------------------------------------------------------

--
-- Structure de la table `dashboard_users`
--

CREATE TABLE `dashboard_users` (
  `id` int(11) NOT NULL,
  `username` varchar(100) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `role` varchar(50) DEFAULT 'admin',
  `preferences` text DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `access_overview` tinyint(4) DEFAULT 1,
  `access_tickets` tinyint(4) DEFAULT 1,
  `access_permissions` tinyint(4) DEFAULT 1,
  `access_commands` tinyint(4) DEFAULT 1,
  `access_factures` tinyint(4) DEFAULT 1,
  `access_config` tinyint(4) DEFAULT 1,
  `access_users` tinyint(4) DEFAULT 1,
  `access_infos_bot` tinyint(4) DEFAULT 1,
  `access_actions_bot` tinyint(4) DEFAULT 1,
  `access_employees` tinyint(4) DEFAULT 1,
  `access_agenda` tinyint(4) DEFAULT 1,
  `access_agenda_employer` tinyint(4) DEFAULT 1,
  `access_client_info` tinyint(4) DEFAULT 1,
  `write_overview` tinyint(4) DEFAULT 0,
  `write_tickets` tinyint(4) DEFAULT 0,
  `write_permissions` tinyint(4) DEFAULT 0,
  `write_commands` tinyint(4) DEFAULT 0,
  `write_factures` tinyint(4) DEFAULT 0,
  `write_config` tinyint(4) DEFAULT 0,
  `write_users` tinyint(4) DEFAULT 0,
  `write_infos_bot` tinyint(4) DEFAULT 0,
  `write_actions_bot` tinyint(4) DEFAULT 0,
  `write_employees` tinyint(4) DEFAULT 0,
  `write_agenda` tinyint(4) DEFAULT 0,
  `write_agenda_employer` tinyint(4) DEFAULT 0,
  `write_client_info` tinyint(4) DEFAULT 0,
  `can_write` tinyint(4) DEFAULT 0,
  `discord_id` varchar(100) DEFAULT NULL,
  `login_code` varchar(100) DEFAULT NULL,
  `last_login_at` timestamp NULL DEFAULT NULL,
  `last_login_ip` varchar(45) DEFAULT NULL,
  `last_login_method` varchar(50) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `dashboard_users`
--

INSERT INTO `dashboard_users` (`id`, `username`, `password_hash`, `role`, `preferences`, `created_at`, `access_overview`, `access_tickets`, `access_permissions`, `access_commands`, `access_factures`, `access_config`, `access_users`, `access_infos_bot`, `access_actions_bot`, `access_employees`, `access_agenda`, `access_agenda_employer`, `access_client_info`, `write_overview`, `write_tickets`, `write_permissions`, `write_commands`, `write_factures`, `write_config`, `write_users`, `write_infos_bot`, `write_actions_bot`, `write_employees`, `write_agenda`, `write_agenda_employer`, `write_client_info`, `can_write`, `discord_id`, `login_code`, `last_login_at`, `last_login_ip`, `last_login_method`) VALUES
(1, 'root', '$2y$10$KOGuv9Bx86J0c8uYxhKRXO5fm6MAsRlqrTtjEZKjef7cGjVA/aI4O', 'admin', NULL, '2026-07-13 10:18:01', 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, NULL, NULL, '2026-07-13 10:23:44', '2a01:cb00:8122:f300:551d:f2b:4f4c:604b', 'code');

-- --------------------------------------------------------

--
-- Structure de la table `discord_user_cache`
--

CREATE TABLE `discord_user_cache` (
  `user_id` varchar(64) NOT NULL,
  `username` varchar(255) NOT NULL,
  `avatar` varchar(255) NOT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Structure de la table `guild_sanctions`
--

CREATE TABLE `guild_sanctions` (
  `id` int(11) NOT NULL,
  `guild_id` varchar(30) NOT NULL,
  `target_id` varchar(30) NOT NULL,
  `target_tag` varchar(100) DEFAULT NULL,
  `moderator_id` varchar(30) NOT NULL,
  `moderator_tag` varchar(100) DEFAULT NULL,
  `type` varchar(20) NOT NULL,
  `reason` text NOT NULL,
  `duration` varchar(50) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `guild_sanctions`
--

INSERT INTO `guild_sanctions` (`id`, `guild_id`, `target_id`, `target_tag`, `moderator_id`, `moderator_tag`, `type`, `reason`, `duration`, `created_at`) VALUES
(2, '1526069555720618085', '1337216720833744927', 'czen89', '1261670689556140054', 'nyxvenant', 'WARN', 'proute', NULL, '2026-07-28 04:55:16'),
(3, '1526069555720618085', '1471468758622142686', 'elaine089993', '1261670689556140054', 'nyxvenant', 'WARN', 'PROUTE', NULL, '2026-08-03 13:29:13'),
(4, '1526069555720618085', '1471468758622142686', 'elaine089993', '1261670689556140054', 'nyxvenant', 'MUTE', 'caca', '2m', '2026-08-03 13:29:34'),
(5, '1526069555720618085', '1471468758622142686', 'elaine089993', '1261670689556140054', 'nyxvenant', 'BAN', 'TG', '1s', '2026-08-03 13:29:56');

-- --------------------------------------------------------

--
-- Structure de la table `guild_settings`
--

CREATE TABLE `guild_settings` (
  `guild_id` varchar(30) NOT NULL,
  `template_content` longtext NOT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `subscription_level` varchar(20) DEFAULT 'free',
  `subscription_expires_at` datetime DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `guild_settings`
--

INSERT INTO `guild_settings` (`guild_id`, `template_content`, `updated_at`, `subscription_level`, `subscription_expires_at`) VALUES
('1459242376097693822', '{}', '2026-07-17 14:39:10', 'premium', NULL),
('1495759609347178496', '{\"serverName\":\"czen\",\"roles\":[{\"key\":\"admin\",\"name\":\"Admin\",\"color\":\"#000000\",\"hoist\":true,\"permissions\":[\"ADMINISTRATOR\"],\"description\":\"Rôle d\'administration globale du serveur\"},{\"key\":\"modo\",\"name\":\"Modérateur\",\"color\":\"#1ABC9C\",\"hoist\":true,\"permissions\":[\"CREATE_INSTANT_INVITE\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_CHANNELS\",\"ADD_REACTIONS\",\"STREAM\",\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"MANAGE_MESSAGES\",\"EMBED_LINKS\",\"READ_MESSAGE_HISTORY\",\"MENTION_EVERYONE\",\"USE_EXTERNAL_EMOJIS\",\"CONNECT\",\"SPEAK\",\"MUTE_MEMBERS\",\"DEAFEN_MEMBERS\",\"MOVE_MEMBERS\",\"USE_VAD\",\"CHANGE_NICKNAME\",\"MANAGE_ROLES\",\"MANAGE_WEBHOOKS\",\"MANAGE_GUILD_EXPRESSIONS\",\"MANAGE_EVENTS\",\"MANAGE_THREADS\",\"CREATE_PUBLIC_THREADS\",\"CREATE_PRIVATE_THREADS\",\"SEND_MESSAGES_IN_THREADS\",\"MODERATE_MEMBERS\",\"CREATE_GUILD_EXPRESSIONS\",\"CREATE_EVENTS\",\"SET_VOICE_CHANNEL_STATUS\",\"SEND_POLLS\",\"PIN_MESSAGES\",\"BYPASS_SLOWMODE\"],\"description\":\"Rôle de modération du serveur\"},{\"key\":\"everyone\",\"name\":\"@everyone\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[\"CREATE_INSTANT_INVITE\",\"ADD_REACTIONS\",\"STREAM\",\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"EMBED_LINKS\",\"ATTACH_FILES\",\"READ_MESSAGE_HISTORY\",\"MENTION_EVERYONE\",\"USE_EXTERNAL_EMOJIS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\",\"CHANGE_NICKNAME\",\"USE_APPLICATION_COMMANDS\",\"REQUEST_TO_SPEAK\",\"CREATE_PUBLIC_THREADS\",\"CREATE_PRIVATE_THREADS\",\"USE_EXTERNAL_STICKERS\",\"SEND_MESSAGES_IN_THREADS\",\"USE_EMBEDDED_ACTIVITIES\",\"USE_SOUNDBOARD\",\"CREATE_GUILD_EXPRESSIONS\",\"CREATE_EVENTS\",\"USE_EXTERNAL_SOUNDS\",\"SEND_VOICE_MESSAGES\",\"SET_VOICE_CHANNEL_STATUS\",\"SEND_POLLS\",\"USE_EXTERNAL_APPS\"],\"description\":\"Rôle par défaut pour tous les membres\"}],\"categories\":[{\"name\":\"📌 ACCUEIL & INFORMATIONS\",\"permissions_override\":{},\"channels\":[{\"name\":\"👋bienvenue\",\"type\":\"text\",\"behavior\":\"welcome_channel\",\"description\":\"Salon pour accueillir les nouveaux arrivants\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"✈️départs\",\"type\":\"text\",\"behavior\":\"leave_channel\",\"description\":\"Salon affichant les départs des membres\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"📩recrutement\",\"type\":\"text\",\"behavior\":\"recruitment_channel\",\"description\":\"Formulaire ou demandes de recrutement\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"💬 SALONS TEXTUELS\",\"permissions_override\":{},\"channels\":[{\"name\":\"💬général\",\"type\":\"text\",\"behavior\":null,\"description\":\"Espace de discussion générale\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🐈animaux\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez les photos de vos animaux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🎶musique\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez et écoutez de la musique\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"📷clip\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez vos meilleurs clips vidéo\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🖼️photo\",\"type\":\"text\",\"behavior\":null,\"description\":\"Galerie photo de la communauté\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🎫ticket\",\"type\":\"text\",\"behavior\":null,\"description\":\"Salon pour ouvrir un ticket auprès du staff\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"🎮 GAMING\",\"permissions_override\":{},\"channels\":[{\"name\":\"🔎recherche-joueurs\",\"type\":\"text\",\"behavior\":null,\"description\":\"Trouvez des coéquipiers pour vos jeux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🕹️proposition-de-jeux\",\"type\":\"text\",\"behavior\":null,\"description\":\"Proposez de nouveaux jeux à la communauté\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true}]},{\"name\":\"🔊 SALONS VOCAUX\",\"permissions_override\":{},\"channels\":[{\"name\":\"➕ Créer un vocal\",\"type\":\"voice\",\"behavior\":\"create_vocale\",\"description\":\"Rejoignez pour créer un salon vocal personnalisé\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🔊 Général\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal principal\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🍿 Attente move\",\"type\":\"voice\",\"behavior\":null,\"description\":\"En attente d\'un déplacement par un modérateur\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"👑 VIP\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal réservé aux membres VIP\",\"permissions_override\":{\"everyone\":{\"deny\":[\"VIEW_CHANNEL\"]}},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"😴 Zzz\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon AFK\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"👥 ÉQUIPE\",\"permissions_override\":{},\"channels\":[{\"name\":\"🥈 Duo 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 2 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥈 Duo 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 2 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥉 Trio 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 3 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥉 Trio 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 3 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🎖️ Quatuor 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 4 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🎖️ Quatuor 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 4 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"🛡️ ADMINISTRATION & LOGS\",\"permissions_override\":{\"everyone\":{\"deny\":[\"VIEW_CHANNEL\"]}},\"channels\":[{\"name\":\"⚖️sanctions\",\"type\":\"text\",\"behavior\":\"sanction_panel\",\"description\":\"Panneau de gestion des sanctions\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🛡️log-moderation\",\"type\":\"text\",\"behavior\":\"log_moderation\",\"description\":\"Historique des actions de modération\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"💬log-messages\",\"type\":\"text\",\"behavior\":\"log_messages\",\"description\":\"Historique de suppression et modification des messages\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"⚙️log-serveur\",\"type\":\"text\",\"behavior\":\"log_serveur\",\"description\":\"Historique des modifications apportées au serveur\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"👤log-membres\",\"type\":\"text\",\"behavior\":\"log_membres\",\"description\":\"Historique des modifications de profils et rôles des membres\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🔑log-access\",\"type\":\"text\",\"behavior\":\"log_access\",\"description\":\"Historique des accès et des invitations utilisées\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🎙️log-vocal\",\"type\":\"text\",\"behavior\":\"log_vocal\",\"description\":\"Historique des connexions et déconnexions vocales\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false}]},{\"name\":\"🎮 VOCAL JEUX\",\"permissions_override\":{},\"channels\":[{\"name\":\"🎮 Catégorie Jeux\",\"type\":\"voice\",\"behavior\":\"role_category_voice\",\"description\":\"Salon dynamique basé sur les rôles de jeux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Valorant 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal dédié à Valorant\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Valorant 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal secondaire Valorant\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Overwatch\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Overwatch\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Rocket League\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Rocket League\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Fortnite\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Fortnite\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Autres jeux\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal pour tout autre jeu\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]}],\"settings\":{\"welcome_channel\":\"1531546301391568927\",\"leave_channel\":\"1531546302578692097\",\"sanction_panel\":\"1531547342287802499\",\"log_moderation\":\"1531547344833740800\",\"log_messages\":\"1531547346020728933\",\"log_serveur\":\"1531547347434082406\",\"log_membres\":\"1531547348478459904\",\"log_access\":\"1531547349581828196\",\"log_vocal\":\"1531547350554775653\"}}', '2026-07-28 06:22:24', 'gold', NULL),
('1526069555720618085', '{\"serverName\":\"Gayr\'s Umbra\",\"commandes_aide\":\"```\\nCommandes de gestion du serveur :\\n- \\/help        : Affiche l\'aide et la liste des commandes.\\n- \\/clear       : Efface un nombre spécifique de messages dans le salon courant.\\n- \\/permissions : Gère les accès aux commandes du bot pour les rôles.\\n- \\/template    : Gère la sauvegarde et la reconstruction totale du serveur.\\n- \\/ticket      : Affiche le panneau d\'ouverture de tickets de support.\\n- \\/ticketconfig: Configure en profondeur les salons, catégories et options de ticket.\\n```\",\"settings\":{\"auto_role\":{\"enabled\":true,\"default_role_key\":\"default_membre\",\"description\":\"Indique au bot d\'attribuer automatiquement ce rôle aux nouveaux membres dès leur arrivée.\"},\"welcome_channel\":\"1527609205031436360\",\"leave_channel\":\"1527609206960689223\",\"sanction_panel\":\"1529576830305177723\",\"log_moderation\":\"1527610599691780147\",\"log_messages\":\"1527609230230818836\",\"log_serveur\":\"1527610602263019532\",\"log_membres\":\"1527610603697471609\",\"log_access\":\"1527610605148835891\",\"log_vocal\":\"1527610606201339934\",\"antinuke\":{\"enabled\":true,\"action\":\"demote\",\"limits\":[],\"bypass_roles\":[\"1529818270822301726\"],\"bypass_users\":[],\"anti_link_mode\":\"all\"},\"music_channel\":\"1530773400816193657\"},\"roles\":[{\"key\":\"perm_admin\",\"name\":\"⚡ | Perm Admin\",\"color\":\"#FF0055\",\"hoist\":true,\"permissions\":[\"ADMINISTRATOR\"],\"description\":\"Rôle avec permissions administrateur globales.\"},{\"key\":\"fondateur\",\"name\":\"👑 | Fondateur\",\"color\":\"#00F5D4\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"VIEW_AUDIT_LOG\",\"MODERATE_MEMBERS\",\"MANAGE_WEBHOOKS\",\"MANAGE_NICKNAMES\",\"MANAGE_EVENTS\"],\"description\":\"Créateur et propriétaire légitime du projet.\"},{\"key\":\"developpeur\",\"name\":\"⚙️ | Développeur\",\"color\":\"#00E5FF\",\"hoist\":true,\"permissions\":[\"MANAGE_CHANNELS\",\"MANAGE_ROLES\",\"MANAGE_WEBHOOKS\",\"VIEW_AUDIT_LOG\"],\"description\":\"Responsable technique du développement et des bots.\"},{\"key\":\"administrateur\",\"name\":\"🛡️ | Administrateur\",\"color\":\"#00B4D8\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"VIEW_AUDIT_LOG\"],\"description\":\"Gère la configuration globale et l\'équipe.\"},{\"key\":\"moderateur\",\"name\":\"⚔️ | Modérateur\",\"color\":\"#0077B6\",\"hoist\":true,\"permissions\":[\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"MUTE_MEMBERS\",\"MOVE_MEMBERS\"],\"description\":\"Maintient l\'ordre et gère les spams.\"},{\"key\":\"acces_logs\",\"name\":\"📂 | Accès Logs\",\"color\":\"#1E3A8A\",\"hoist\":true,\"permissions\":[\"VIEW_AUDIT_LOG\"],\"description\":\"Rôle permettant d\'auditer et consulter les salons de logs système.\"},{\"key\":\"acces_recrutement\",\"name\":\"🤝 | Accès Recrutement\",\"color\":\"#2B4C7E\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Rôle permettant de gérer et de délibérer sur les recrutements du staff.\"},{\"key\":\"support_staff\",\"name\":\"🎫 | Support Staff\",\"color\":\"#4A5D78\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Rôle dédié aux membres gérant le support et l\'assistance utilisateur.\"},{\"key\":\"partenaire_vip\",\"name\":\"⭐ | Partenaire\",\"color\":\"#6B7C96\",\"hoist\":true,\"permissions\":[\"USE_EXTERNAL_EMOJIS\",\"EMBED_LINKS\"],\"description\":\"Membres ayant un accès privilégié ou partenaires.\"},{\"key\":\"ami\",\"name\":\"👥 | Ami\",\"color\":\"#8D9CB0\",\"hoist\":true,\"permissions\":[\"USE_EXTERNAL_EMOJIS\",\"EMBED_LINKS\"],\"description\":\"Proches et amis.\"},{\"key\":\"default_membre\",\"name\":\"👤 | Membre\",\"color\":\"#B0BAC9\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Rôle de base donné par l\'auto-role.\"},{\"key\":\"plan_free\",\"name\":\"🔘 | Free\",\"color\":\"#95A5A6\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Abonnement gratuit — accès aux fonctionnalités de base du bot.\"},{\"key\":\"plan_premium\",\"name\":\"🟡 | Premium\",\"color\":\"#F1C40F\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\",\"USE_EXTERNAL_EMOJIS\"],\"description\":\"Abonnement premium — limites étendues et Anti-Nuke personnalisable.\"},{\"key\":\"plan_gold\",\"name\":\"👑 | Gold\",\"color\":\"#FFD700\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\",\"USE_EXTERNAL_EMOJIS\",\"EMBED_LINKS\"],\"description\":\"Abonnement Gold — toutes les fonctionnalités + canvas de bienvenue personnalisé.\"},{\"key\":\"perm link\",\"name\":\"accès lien\",\"color\":\"#000000\",\"hoist\":true,\"permissions\":[\"EMBED_LINKS\",\"ATTACH_FILES\",\"USE_EXTERNAL_EMOJIS\",\"USE_EXTERNAL_STICKERS\"]},{\"key\":\"everyone\",\"name\":\"@everyone\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Permissions de base du serveur.\"}],\"categories\":[{\"name\":\"📢・INFORMATIONS\",\"channels\":[{\"name\":\"📢-annonces\",\"type\":\"announcement\",\"readonly_for_everyone\":true,\"description\":\"Les nouveautés et annonces officielles du serveur.\"},{\"name\":\"📜-règlement\",\"type\":\"text\",\"readonly_for_everyone\":true,\"description\":\"Le règlement du serveur et consignes d\'utilisation.\"},{\"name\":\"👋-bienvenue\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"welcome_channel\",\"description\":\"Ici sont accueillis les nouveaux membres.\"},{\"name\":\"🚪-au-revoir\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"leave_channel\",\"description\":\"Départs des membres.\"}]},{\"name\":\"💬・COMMUNAUTÉ\",\"channels\":[{\"name\":\"💬-général\",\"type\":\"text\",\"description\":\"Le salon principal de discussion de la communauté.\"},{\"name\":\"💡-suggestions\",\"type\":\"text\",\"description\":\"Partagez vos idées pour améliorer le serveur.\"}]},{\"name\":\"🛠️・SUPPORT & AIDE\",\"channels\":[{\"name\":\"❓-faq\",\"type\":\"text\",\"readonly_for_everyone\":true,\"description\":\"Foire aux questions et aide rapide.\"},{\"name\":\"🎫-ticket-support\",\"type\":\"text\",\"description\":\"Ouvrez un ticket pour contacter le staff.\"},{\"name\":\"➕-créer-vocal\",\"type\":\"voice\",\"behavior\":\"create_vocale\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",true,\"CONNECT\",true,\"SPEAK\",true,\"USE_VAD\",true]},\"description\":\"Créer un salon vocal temporaire.\"}]},{\"name\":\"🔒・ESPACE STAFF\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"developpeur\":[\"VIEW_CHANNEL\",true],\"moderateur\":[\"VIEW_CHANNEL\",true],\"administrateur\":[\"VIEW_CHANNEL\",true],\"support_staff\":[\"VIEW_CHANNEL\",true],\"acces_recrutement\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"💬-chat-staff\",\"type\":\"text\",\"description\":\"Discussion interne entre les membres du personnel.\"},{\"name\":\"⚖️-panneau-sanctions\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"sanction_panel\",\"description\":\"Panneau d\'administration et d\'application des sanctions de modération.\"},{\"name\":\"💻-commandes-admin\",\"type\":\"text\",\"description\":\"Salon pour exécuter les commandes d\'administration du bot.\"}]},{\"name\":\"💻・ESPACE DEV\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"developpeur\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"💬-chat-dev\",\"type\":\"text\",\"description\":\"Salon de discussion pour les développeurs.\"},{\"name\":\"🐛-bugs-reports\",\"type\":\"text\",\"description\":\"Rapports de bugs et suivi technique.\"},{\"name\":\"🤖-console-bot\",\"type\":\"text\",\"description\":\"Commandes de debug et logs en direct de la console.\"}]},{\"name\":\"📊・LOGS SYSTÈME\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"moderateur\":[\"VIEW_CHANNEL\",false],\"administrateur\":[\"VIEW_CHANNEL\",true],\"developpeur\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true],\"acces_logs\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"🛠️-logs-modération\",\"type\":\"text\",\"behavior\":\"log_moderation\",\"description\":\"Journal d\'audit pour les actions de modération.\"},{\"name\":\"📝-logs-messages\",\"type\":\"text\",\"behavior\":\"log_messages\",\"description\":\"Suivi des messages modifiés et supprimés.\"},{\"name\":\"⚙️-logs-serveur\",\"type\":\"text\",\"behavior\":\"log_serveur\",\"description\":\"Suivi des modifications de rôles, salons et structure du serveur.\"},{\"name\":\"👤-logs-membres\",\"type\":\"text\",\"behavior\":\"log_membres\",\"description\":\"Suivi des profils, pseudos et rôles attribués aux membres.\"},{\"name\":\"🚪-logs-accès\",\"type\":\"text\",\"behavior\":\"log_access\",\"description\":\"Suivi des connexions, déconnexions et invitations.\"},{\"name\":\"🎙️-logs-vocal\",\"type\":\"text\",\"behavior\":\"log_vocal\",\"description\":\"Suivi de l\'activité des salons vocaux.\"}]}],\"subscription_level\":\"gold\",\"subscription_expires_at\":null,\"ticketCategories\":{\"shop\":{\"id\":\"1529998840047075400\",\"viewRole\":[\"1527610533317185577\",\"1527610531626881024\",\"1527610536479559743\",\"1527610532448702475\",\"1527610530804535306\"],\"mentionRole\":[\"1527610536479559743\"],\"privateOnClaim\":false,\"claimable\":false,\"requireUserInfo\":false,\"ticketName\":\"💵 shop-{number}\",\"removeRoleOnClose\":[]},\"partenaria\":{\"id\":\"1529999618916618373\",\"viewRole\":\"\",\"mentionRole\":\"\",\"privateOnClaim\":false,\"claimable\":false,\"requireUserInfo\":false,\"ticketName\":\"🧾-{number}\",\"removeRoleOnClose\":[]},\"RC\":{\"id\":\"1529999543381528738\",\"viewRole\":\"\",\"mentionRole\":\"\",\"privateOnClaim\":false,\"claimable\":false,\"requireUserInfo\":false,\"ticketName\":\"📥 RC-{number}\",\"removeRoleOnClose\":[]}},\"ticketSettings\":{\"panelTitle\":\"Support\",\"panelDescription\":\"Cliquez sur le bouton ci-dessous pour ouvrir un ticket.\",\"buttonLabel\":\"Ouvrir un ticket\",\"maxTickets\":1,\"globalCategory\":\"\",\"closeCategory\":\"\",\"ticketWelcomeTitle\":\"Bienvenue dans votre ticket\",\"ticketWelcomeMessage\":\"Un membre de notre équipe va s\'occuper de vous d\'ici peu. N\'hésitez pas à décrire votre demande.\"},\"dashboard_settings\":{\"tickets\":{\"setting_0\":\"1529933319200968745\",\"setting_1\":\"support_staff\",\"setting_2\":\"1\"}}}', '2026-08-01 13:16:14', 'gold', NULL),
('1529896104907378748', '{\"serverName\":\"Akatsuki #comeback\",\"commandes_aide\":\"```\\nCommandes de gestion du serveur :\\n- /help        : Affiche l\'aide et la liste des commandes.\\n- /clear       : Efface un nombre spécifique de messages dans le salon courant.\\n- /permissions : Gère les accès aux commandes du bot pour les rôles.\\n- /template    : Gère la sauvegarde et la reconstruction totale du serveur.\\n- /planserver  : Affiche les informations d\'abonnement et le propriétaire du serveur.\\n- /ticket      : Affiche le panneau d\'ouverture de tickets de support.\\n- /ticketconfig: Configure en profondeur les salons, catégories et options de ticket.\\n```\",\"settings\":{\"auto_role\":{\"enabled\":true,\"default_role_key\":\"default_membre\",\"description\":\"Attribué automatiquement aux nouveaux membres dès leur arrivée.\"},\"sanction_panel\":\"1529948669338718278\",\"log_moderation\":\"1529948673956384929\",\"log_messages\":\"1529948675114270770\",\"log_serveur\":\"1529948676502589681\",\"log_membres\":\"1529948677685248171\",\"log_access\":\"1529948678696210583\",\"log_vocal\":\"1529948679862223038\"},\"roles\":[{\"key\":\"perm_admin\",\"name\":\"⚡\",\"color\":\"#FF0055\",\"hoist\":true,\"permissions\":[\"ADMINISTRATOR\"],\"description\":\"Accès Administrateur global au serveur.\"},{\"key\":\"fondateur\",\"name\":\"👑 | Fondateur\",\"color\":\"#00F5D4\",\"hoist\":true,\"role_category_voice\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"VIEW_AUDIT_LOG\",\"MODERATE_MEMBERS\",\"MANAGE_WEBHOOKS\",\"MANAGE_NICKNAMES\",\"MANAGE_EVENTS\"],\"description\":\"Créateur et propriétaire principal du projet.\"},{\"key\":\"co_fondateur\",\"name\":\"🔱 | Co-Fondateur\",\"color\":\"#00E5FF\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"VIEW_AUDIT_LOG\",\"MODERATE_MEMBERS\"],\"description\":\"Co-Gestionnaire principal du serveur privé.\"},{\"key\":\"administrateur\",\"name\":\"🛡️ | Administrateur\",\"color\":\"#00B4D8\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"VIEW_AUDIT_LOG\"],\"description\":\"Gestion globale de l\'administration et de l\'équipe.\"},{\"key\":\"moderateur\",\"name\":\"⚔️ | Modérateur\",\"color\":\"#0077B6\",\"hoist\":true,\"permissions\":[\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"MUTE_MEMBERS\",\"MOVE_MEMBERS\"],\"description\":\"Gestion de la modération et du respect des règles.\"},{\"key\":\"acces_logs\",\"name\":\"📂 | Accès Logs\",\"color\":\"#1E3A8A\",\"hoist\":true,\"permissions\":[\"VIEW_AUDIT_LOG\"],\"description\":\"Accès à la consultation des salons de logs système.\"},{\"key\":\"acces_recrutement\",\"name\":\"🤝 | Accès Recrutement\",\"color\":\"#2B4C7E\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Gestion et délibération sur les candidatures staff.\"},{\"key\":\"support_staff\",\"name\":\"🎫 | Support Staff\",\"color\":\"#4A5D78\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Prise en charge des tickets d\'assistance.\"},{\"key\":\"membre_vip\",\"name\":\"⭐ | Membre VIP\",\"color\":\"#FFD700\",\"hoist\":true,\"permissions\":[\"USE_EXTERNAL_EMOJIS\",\"EMBED_LINKS\",\"ATTACH_FILES\"],\"description\":\"Accès privilège VIP avec partage multimédia étendu.\"},{\"key\":\"perm_link\",\"name\":\"🔗 | Accès Lien\",\"color\":\"#9B59B6\",\"hoist\":true,\"permissions\":[\"EMBED_LINKS\",\"ATTACH_FILES\",\"USE_EXTERNAL_EMOJIS\",\"USE_EXTERNAL_STICKERS\"],\"description\":\"Autorise l\'envoi de liens, médias et emojis externes.\"},{\"key\":\"default_membre\",\"name\":\"👤 | Membre\",\"color\":\"#B0BAC9\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Rôle par défaut attribué automatiquement.\"},{\"key\":\"everyone\",\"name\":\"@everyone\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Permissions de base du serveur.\"}],\"categories\":[{\"name\":\"📌・INFORMATIONS\",\"channels\":[{\"name\":\"📢・annonces\",\"type\":\"announcement\",\"readonly_for_everyone\":true,\"description\":\"Annonces officielles du serveur privé.\"},{\"name\":\"📜・règlement\",\"type\":\"text\",\"readonly_for_everyone\":true,\"description\":\"Règlement intérieur et consignes.\"},{\"name\":\"👋・bienvenue\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"welcome_channel\",\"description\":\"Accueil automatique des nouveaux membres.\"},{\"name\":\"🚪・au-revoir\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"leave_channel\",\"description\":\"Notifications de départ.\"}]},{\"name\":\"💬・ESPACE PRINCIPAL\",\"channels\":[{\"name\":\"💬・général\",\"type\":\"text\",\"description\":\"Discussion générale entre les membres.\"},{\"name\":\"🖼️・médias\",\"type\":\"text\",\"description\":\"Partage de photos, images et vidéos.\"},{\"name\":\"🔗・liens-partages\",\"type\":\"text\",\"allow_links_for_everyone\":true,\"description\":\"Salon autorisé pour le partage de liens et réseaux.\"}]},{\"name\":\"🔒・ESPACE GESTION & MODÉRATION\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"moderateur\":[\"VIEW_CHANNEL\",true],\"administrateur\":[\"VIEW_CHANNEL\",true],\"support_staff\":[\"VIEW_CHANNEL\",true],\"acces_recrutement\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"💬・chat-staff\",\"type\":\"text\",\"description\":\"Discussion privée de l\'équipe de modération.\"},{\"name\":\"⚖️・panneau-sanctions\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"sanction_panel\",\"description\":\"Panneau d\'administration et d\'application des sanctions.\"},{\"name\":\"💻・commandes-admin\",\"type\":\"text\",\"description\":\"Exécution des commandes de gestion et configuration du bot.\"}]},{\"name\":\"📊・LOGS & TRAÇABILITÉ\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"administrateur\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true],\"acces_logs\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"🛠️・logs-modération\",\"type\":\"text\",\"behavior\":\"log_moderation\",\"description\":\"Historique des sanctions, expulsés, bannis et avertissements.\"},{\"name\":\"📝・logs-messages\",\"type\":\"text\",\"behavior\":\"log_messages\",\"description\":\"Historique des messages édités et supprimés.\"},{\"name\":\"⚙️・logs-serveur\",\"type\":\"text\",\"behavior\":\"log_serveur\",\"description\":\"Journal d\'audit des rôles, salons, emojis et webhooks.\"},{\"name\":\"👤・logs-membres\",\"type\":\"text\",\"behavior\":\"log_membres\",\"description\":\"Suivi des profils, surnoms et rôles membres.\"},{\"name\":\"🚪・logs-accès\",\"type\":\"text\",\"behavior\":\"log_access\",\"description\":\"Journal d\'arrivées, départs et invitations du serveur.\"},{\"name\":\"🎙️・logs-vocal\",\"type\":\"text\",\"behavior\":\"log_vocal\",\"description\":\"Suivi des mouvements et connexions vocales.\"}]},{\"name\":\"🎫・SUPPORT & RECRUTEMENT\",\"channels\":[{\"name\":\"🎫・support-tickets\",\"type\":\"text\",\"description\":\"Ouverture des tickets d\'assistance.\"},{\"name\":\"🤝・avis-recrutement\",\"type\":\"text\",\"behavior\":\"recruitment_channel\",\"description\":\"Salon central d\'avis et délibérations sur les candidatures.\"},{\"name\":\"➕・créer-vocal\",\"type\":\"voice\",\"behavior\":\"create_vocale\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",true,\"CONNECT\",true,\"SPEAK\",true,\"USE_VAD\",true]},\"description\":\"Rejoignez pour créer votre salon vocal privé temporaire.\"},{\"name\":\"👑・vocal-fondateur\",\"type\":\"voice\",\"behavior\":\"role_category_voice\",\"description\":\"Salon vocal synchronisé et verrouillé pour le rôle Fondateur.\"}]}],\"subscription_level\":\"gold\",\"subscription_expires_at\":null}', '2026-07-24 12:35:18', 'gold', NULL),
('1529932757621276833', '{\"serverName\":\"Serveur Privé\",\"commandes_aide\":\"```\\nCommandes de gestion du serveur :\\n- /help        : Affiche l\'aide et la liste des commandes.\\n- /clear       : Efface un nombre spécifique de messages dans le salon courant.\\n- /permissions : Gère les accès aux commandes du bot pour les rôles.\\n- /template    : Gère la sauvegarde et la reconstruction totale du serveur.\\n- /planserver  : Affiche les informations d\'abonnement et le propriétaire du serveur.\\n- /ticket      : Affiche le panneau d\'ouverture de tickets de support.\\n- /ticketconfig: Configure en profondeur les salons, catégories et options de ticket.\\n```\",\"settings\":{\"auto_role\":{\"enabled\":true,\"default_role_key\":\"default_membre\",\"description\":\"Attribué automatiquement aux nouveaux membres dès leur arrivée.\"},\"welcome_channel\":\"1529933299244601454\",\"leave_channel\":\"1529933300200771759\",\"sanction_panel\":\"1529933319200968745\",\"log_moderation\":\"1529933325245091890\",\"log_messages\":\"1529933326985593005\",\"log_serveur\":\"1529933331263656138\",\"log_membres\":\"1529933332455096340\",\"log_access\":\"1529933333423849557\",\"log_vocal\":\"1529933335219146924\"},\"roles\":[{\"key\":\"perm_admin\",\"name\":\"⚡ | Perm Admin\",\"color\":\"#FF0055\",\"hoist\":true,\"permissions\":[\"ADMINISTRATOR\"],\"description\":\"Accès Administrateur global au serveur.\"},{\"key\":\"fondateur\",\"name\":\"👑 | Fondateur\",\"color\":\"#00F5D4\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"VIEW_AUDIT_LOG\",\"MODERATE_MEMBERS\",\"MANAGE_WEBHOOKS\",\"MANAGE_NICKNAMES\",\"MANAGE_EVENTS\"],\"description\":\"Créateur et propriétaire du serveur.\"},{\"key\":\"administrateur\",\"name\":\"🛡️ | Administrateur\",\"color\":\"#00B4D8\",\"hoist\":true,\"permissions\":[\"MANAGE_GUILD\",\"MANAGE_ROLES\",\"MANAGE_CHANNELS\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"VIEW_AUDIT_LOG\"],\"description\":\"Gestion globale de l\'administration et de la modération.\"},{\"key\":\"moderateur\",\"name\":\"⚔️ | Modérateur\",\"color\":\"#0077B6\",\"hoist\":true,\"permissions\":[\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_MESSAGES\",\"MUTE_MEMBERS\",\"MOVE_MEMBERS\"],\"description\":\"Gestion de la modération et du respect du règlement.\"},{\"key\":\"acces_logs\",\"name\":\"📂 | Accès Logs\",\"color\":\"#1E3A8A\",\"hoist\":true,\"permissions\":[\"VIEW_AUDIT_LOG\"],\"description\":\"Accès à la consultation des salons de logs système.\"},{\"key\":\"acces_recrutement\",\"name\":\"🤝 | Accès Recrutement\",\"color\":\"#2B4C7E\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Gestion et délibération sur les candidatures staff.\"},{\"key\":\"support_staff\",\"name\":\"🎫 | Support Staff\",\"color\":\"#4A5D78\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\"],\"description\":\"Prise en charge des tickets de support.\"},{\"key\":\"membre_vip\",\"name\":\"⭐ | Membre VIP\",\"color\":\"#FFD700\",\"hoist\":true,\"permissions\":[\"USE_EXTERNAL_EMOJIS\",\"EMBED_LINKS\",\"ATTACH_FILES\"],\"description\":\"Accès privilégié avec envoi d\'images, liens et emojis.\"},{\"key\":\"default_membre\",\"name\":\"👤 | Membre\",\"color\":\"#B0BAC9\",\"hoist\":true,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Rôle par défaut attribué aux membres.\"},{\"key\":\"perm_link\",\"name\":\"🔗 | Accès Lien\",\"color\":\"#9B59B6\",\"hoist\":true,\"permissions\":[\"EMBED_LINKS\",\"ATTACH_FILES\",\"USE_EXTERNAL_EMOJIS\",\"USE_EXTERNAL_STICKERS\"],\"description\":\"Autorise l\'envoi de liens, médias et emojis externes.\"},{\"key\":\"everyone\",\"name\":\"@everyone\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"READ_MESSAGE_HISTORY\",\"USE_APPLICATION_COMMANDS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\"],\"description\":\"Permissions de base du serveur.\"}],\"categories\":[{\"name\":\"📌・INFORMATIONS\",\"channels\":[{\"name\":\"📢-annonces\",\"type\":\"announcement\",\"readonly_for_everyone\":true,\"description\":\"Annonces officielles du serveur privé.\"},{\"name\":\"📜-règlement\",\"type\":\"text\",\"readonly_for_everyone\":true,\"description\":\"Règlement intérieur et consignes.\"},{\"name\":\"👋-bienvenue\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"welcome_channel\",\"description\":\"Accueil automatique des nouveaux membres.\"},{\"name\":\"🚪-au-revoir\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"leave_channel\",\"description\":\"Notifications de départ.\"}]},{\"name\":\"💬・ESPACE PRINCIPAL\",\"channels\":[{\"name\":\"💬-général\",\"type\":\"text\",\"description\":\"Discussion générale entre les membres.\"},{\"name\":\"🖼️-médias\",\"type\":\"text\",\"description\":\"Partage de photos, images et vidéos.\"},{\"name\":\"🔗-liens-partages\",\"type\":\"text\",\"allow_links_for_everyone\":true,\"description\":\"Salon autorisé pour le partage de liens et réseaux.\"},{\"name\":\"🧹-auto-clear\",\"type\":\"text\",\"behavior\":\"clear_channel\",\"description\":\"Salon éphémère nettoyé automatiquement toutes les 3h.\"}]},{\"name\":\"🎫・SUPPORT & RECRUTEMENT\",\"channels\":[{\"name\":\"🎫-support-tickets\",\"type\":\"text\",\"description\":\"Ouverture des tickets d\'assistance.\"},{\"name\":\"🤝-avis-recrutement\",\"type\":\"text\",\"behavior\":\"recruitment_channel\",\"description\":\"Salon central d\'avis et délibérations sur les candidatures.\"},{\"name\":\"➕-créer-vocal\",\"type\":\"voice\",\"behavior\":\"create_vocale\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",true,\"CONNECT\",true,\"SPEAK\",true,\"USE_VAD\",true]},\"description\":\"Rejoignez pour créer votre salon vocal privé temporaire.\"}]},{\"name\":\"🔒・ESPACE GESTION & MODÉRATION\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"moderateur\":[\"VIEW_CHANNEL\",true],\"administrateur\":[\"VIEW_CHANNEL\",true],\"support_staff\":[\"VIEW_CHANNEL\",true],\"acces_recrutement\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"💬-chat-staff\",\"type\":\"text\",\"description\":\"Discussion privée de l\'équipe de modération.\"},{\"name\":\"⚖️-panneau-sanctions\",\"type\":\"text\",\"readonly_for_everyone\":true,\"behavior\":\"sanction_panel\",\"description\":\"Panneau d\'administration et d\'application des sanctions.\"},{\"name\":\"💻-commandes-admin\",\"type\":\"text\",\"description\":\"Exécution des commandes de gestion et configuration du bot.\"}]},{\"name\":\"📊・LOGS & TRAÇABILITÉ\",\"permissions_override\":{\"everyone\":[\"VIEW_CHANNEL\",false],\"administrateur\":[\"VIEW_CHANNEL\",true],\"fondateur\":[\"VIEW_CHANNEL\",true],\"acces_logs\":[\"VIEW_CHANNEL\",true]},\"channels\":[{\"name\":\"🛠️-logs-modération\",\"type\":\"text\",\"behavior\":\"log_moderation\",\"description\":\"Historique des sanctions, expulsés, bannis et avertissements.\"},{\"name\":\"📝-logs-messages\",\"type\":\"text\",\"behavior\":\"log_messages\",\"description\":\"Historique des messages édités et supprimés.\"},{\"name\":\"⚙️-logs-serveur\",\"type\":\"text\",\"behavior\":\"log_serveur\",\"description\":\"Journal d\'audit des rôles, salons, emojis et webhooks.\"},{\"name\":\"👤-logs-membres\",\"type\":\"text\",\"behavior\":\"log_membres\",\"description\":\"Suivi des profils, surnoms et rôles membres.\"},{\"name\":\"🚪-logs-accès\",\"type\":\"text\",\"behavior\":\"log_access\",\"description\":\"Journal d\'arrivées, départs et invitations du serveur.\"},{\"name\":\"🎙️-logs-vocal\",\"type\":\"text\",\"behavior\":\"log_vocal\",\"description\":\"Suivi des mouvements et connexions vocales.\"}]}]}', '2026-07-23 19:28:52', 'free', NULL),
('1530302650325794957', '{\"subscription_level\":\"free\",\"subscription_expires_at\":null,\"settings\":{\"welcome_channel\":\"1530309568880709743\",\"auto_role\":{\"enabled\":true,\"default_role_key\":\"_____membre\"},\"log_moderation\":\"1530322019650896084\",\"log_membres\":\"1530322322983092314\",\"log_serveur\":\"1530322179894411407\",\"log_messages\":\"1530322073078071347\",\"log_access\":\"1530322391723544717\",\"log_vocal\":\"1530322458551386294\",\"antinuke\":{\"enabled\":true,\"action\":\"demote\",\"limits\":{},\"bypass_roles\":[],\"bypass_users\":[]},\"recruitment\":{\"enabled\":true,\"staff_roles\":[\"1531655876048588841\"],\"grades\":{\"gestion staff\":[],\"ww\":[]},\"channel_id\":\"1530312978459525351\"}},\"ticketCategories\":{\"Ticket staff\":{\"id\":\"1530312750159368244\",\"viewRole\":[\"1530496681727234098\",\"1530314346268201092\"],\"mentionRole\":[\"1530496681727234098\",\"1530314346268201092\"],\"privateOnClaim\":true,\"claimable\":true,\"requireUserInfo\":false,\"ticketName\":\"Ticket staff-{number}\",\"removeRoleOnClose\":[\"1530496681727234098\",\"1530314346268201092\"],\"renameRole\":[],\"claimRole\":[\"1530314346268201092\",\"1530496681727234098\"]},\"👑Ticket owner\":{\"id\":\"1530312750159368244\",\"viewRole\":[\"1530313768855277748\",\"1530314092059951124\"],\"mentionRole\":[\"1530313768855277748\",\"1530314092059951124\"],\"privateOnClaim\":true,\"claimable\":true,\"requireUserInfo\":false,\"ticketName\":\"👑Ticket owner-{number}\",\"removeRoleOnClose\":[\"1530313768855277748\",\"1530314092059951124\"],\"renameRole\":[],\"claimRole\":[\"1530313768855277748\",\"1530314092059951124\"],\"removeRoleOnClaim\":[\"1530313768855277748\",\"1530314092059951124\"],\"style\":\"Success\"}},\"ticketSettings\":{\"panelTitle\":\"Support de 🤝❤Kaiser family😈⚫\",\"panelDescription\":\"Cliquez sur le bouton ci-dessous pour ouvrir un ticket.\",\"buttonLabel\":\"Ouvrir un ticket\",\"maxTickets\":200,\"globalCategory\":\"\",\"closeCategory\":\"1530312750159368244\",\"ticketWelcomeTitle\":\"Bienvenue dans votre ticket de 🤝❤Kaiser family😈⚫\",\"ticketWelcomeMessage\":\"Un membre de notre équipe va s\'occuper de vous d\'ici peu. N\'hésitez pas à décrire votre demande.\",\"ticketCount\":11},\"roles\":[{\"key\":\"_____membre\",\"name\":\"🧒 | Membre\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[]},{\"key\":\"_____co_crown\",\"name\":\"🌚 | Co crown\",\"color\":\"#2ecc71\",\"hoist\":false,\"permissions\":[]}]}', '2026-07-28 13:45:23', 'free', NULL),
('1531656212272381972', '{\"subscription_level\":\"free\",\"subscription_expires_at\":null,\"settings\":{\"auto_role\":{\"enabled\":false,\"default_role_key\":\"default_membre\"}},\"ticketCategories\":{},\"ticketSettings\":{\"panelTitle\":\"Support de NRT ESPORT\",\"panelDescription\":\"Cliquez sur le bouton de ton choix pour ouvrir un ticket.\",\"buttonLabel\":\"Ouvrir un ticket\",\"maxTickets\":100,\"globalCategory\":\"\",\"closeCategory\":\"\",\"ticketWelcomeTitle\":\"Bienvenue dans votre ticket\",\"ticketWelcomeMessage\":\"Un membre de notre équipe va s\'occuper de vous d\'ici peu. N\'hésitez pas à décrire votre demande.\"}}', '2026-08-06 15:20:07', 'free', NULL),
('993989359940419614', '{}', '2026-07-17 15:04:40', 'gold', NULL);

-- --------------------------------------------------------

--
-- Structure de la table `instances_status`
--

CREATE TABLE `instances_status` (
  `instance_name` varchar(100) NOT NULL,
  `last_heartbeat` timestamp NULL DEFAULT NULL,
  `started_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Structure de la table `leader_election`
--

CREATE TABLE `leader_election` (
  `id` int(11) NOT NULL,
  `leader_name` varchar(100) DEFAULT NULL,
  `is_active` tinyint(4) DEFAULT 0,
  `last_heartbeat` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Structure de la table `permissions`
--

CREATE TABLE `permissions` (
  `guild_id` varchar(30) NOT NULL,
  `perm_id` varchar(50) NOT NULL,
  `description` varchar(255) DEFAULT NULL,
  `roleid` varchar(255) DEFAULT NULL,
  `commands` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Structure de la table `temp_active_channels`
--

CREATE TABLE `temp_active_channels` (
  `guild_id` varchar(30) NOT NULL,
  `channel_id` varchar(30) NOT NULL,
  `owner_id` varchar(30) NOT NULL,
  `panel_message_id` varchar(30) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `temp_active_channels`
--

INSERT INTO `temp_active_channels` (`guild_id`, `channel_id`, `owner_id`, `panel_message_id`) VALUES
('1526069555720618085', '1530043125253537923', '654774722172813318', '1530043126272622845'),
('1526069555720618085', '1530210978082328618', '1261670689556140054', '1530210979361587284'),
('1529896104907378748', '1529947433000243200', '1392275356991619308', '1529947434308861953'),
('1529896104907378748', '1530161827508654112', '1400740949956493392', '1530161828762615979'),
('1529896104907378748', '1531052900707598409', '1530306913395277958', '1531052902167220305'),
('1529896104907378748', '1531054499077161091', '1530306913395277958', '1531054499953639577'),
('1529896104907378748', '1531355641845780531', '1515133989508223059', '1531355642705743894'),
('1529896104907378748', '1531416869196533832', '1426315048476737667', '1531416870002102414');

-- --------------------------------------------------------

--
-- Structure de la table `temp_voice_presets`
--

CREATE TABLE `temp_voice_presets` (
  `guild_id` varchar(30) NOT NULL,
  `user_id` varchar(30) NOT NULL,
  `preset_id` int(11) NOT NULL,
  `preset_name` varchar(100) DEFAULT NULL,
  `channel_name` varchar(255) DEFAULT NULL,
  `user_limit` int(11) DEFAULT 0,
  `locked` tinyint(1) DEFAULT 0,
  `hidden` tinyint(1) DEFAULT 0,
  `bitrate` int(11) DEFAULT 64000,
  `rtc_region` varchar(50) DEFAULT 'auto',
  `is_default` tinyint(1) DEFAULT 0,
  `whitelist` text DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `temp_voice_presets`
--

INSERT INTO `temp_voice_presets` (`guild_id`, `user_id`, `preset_id`, `preset_name`, `channel_name`, `user_limit`, `locked`, `hidden`, `bitrate`, `rtc_region`, `is_default`, `whitelist`) VALUES
('1526069555720618085', '1261670689556140054', 2, 'open', 'Salon de 20 | ティティ 🔪', 0, 0, 0, 64000, 'auto', 1, NULL);

-- --------------------------------------------------------

--
-- Structure de la table `tickets`
--

CREATE TABLE `tickets` (
  `channel_id` varchar(30) NOT NULL,
  `owner_id` varchar(30) NOT NULL,
  `category` varchar(100) NOT NULL,
  `is_closed` tinyint(1) DEFAULT 0,
  `claimed_by` varchar(30) DEFAULT NULL,
  `claimed_at` bigint(20) DEFAULT NULL,
  `mirror_channel_id` varchar(30) DEFAULT NULL,
  `created_at` bigint(20) NOT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `tickets`
--

INSERT INTO `tickets` (`channel_id`, `owner_id`, `category`, `is_closed`, `claimed_by`, `claimed_at`, `mirror_channel_id`, `created_at`) VALUES
('1533930286734381288', '654377768473067530', 'partenaria', 0, NULL, NULL, NULL, 1785787879575);

-- --------------------------------------------------------

--
-- Structure de la table `user_templates`
--

CREATE TABLE `user_templates` (
  `user_id` varchar(30) NOT NULL,
  `template_id` int(11) NOT NULL,
  `template_name` varchar(255) NOT NULL,
  `content` longtext NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Déchargement des données de la table `user_templates`
--

INSERT INTO `user_templates` (`user_id`, `template_id`, `template_name`, `content`, `created_at`) VALUES
('1261670689556140054', 1, 'czen2.json', '{\"serverName\":\"czen\",\"roles\":[{\"key\":\"admin\",\"name\":\"Admin\",\"color\":\"#000000\",\"hoist\":true,\"permissions\":[\"ADMINISTRATOR\"],\"description\":\"Rôle d\'administration globale du serveur\"},{\"key\":\"modo\",\"name\":\"Modérateur\",\"color\":\"#1ABC9C\",\"hoist\":true,\"permissions\":[\"CREATE_INSTANT_INVITE\",\"KICK_MEMBERS\",\"BAN_MEMBERS\",\"MANAGE_CHANNELS\",\"ADD_REACTIONS\",\"STREAM\",\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"MANAGE_MESSAGES\",\"EMBED_LINKS\",\"READ_MESSAGE_HISTORY\",\"MENTION_EVERYONE\",\"USE_EXTERNAL_EMOJIS\",\"CONNECT\",\"SPEAK\",\"MUTE_MEMBERS\",\"DEAFEN_MEMBERS\",\"MOVE_MEMBERS\",\"USE_VAD\",\"CHANGE_NICKNAME\",\"MANAGE_ROLES\",\"MANAGE_WEBHOOKS\",\"MANAGE_GUILD_EXPRESSIONS\",\"MANAGE_EVENTS\",\"MANAGE_THREADS\",\"CREATE_PUBLIC_THREADS\",\"CREATE_PRIVATE_THREADS\",\"SEND_MESSAGES_IN_THREADS\",\"MODERATE_MEMBERS\",\"CREATE_GUILD_EXPRESSIONS\",\"CREATE_EVENTS\",\"SET_VOICE_CHANNEL_STATUS\",\"SEND_POLLS\",\"PIN_MESSAGES\",\"BYPASS_SLOWMODE\"],\"description\":\"Rôle de modération du serveur\"},{\"key\":\"everyone\",\"name\":\"@everyone\",\"color\":\"#000000\",\"hoist\":false,\"permissions\":[\"CREATE_INSTANT_INVITE\",\"ADD_REACTIONS\",\"STREAM\",\"VIEW_CHANNEL\",\"SEND_MESSAGES\",\"EMBED_LINKS\",\"ATTACH_FILES\",\"READ_MESSAGE_HISTORY\",\"MENTION_EVERYONE\",\"USE_EXTERNAL_EMOJIS\",\"CONNECT\",\"SPEAK\",\"USE_VAD\",\"CHANGE_NICKNAME\",\"USE_APPLICATION_COMMANDS\",\"REQUEST_TO_SPEAK\",\"CREATE_PUBLIC_THREADS\",\"CREATE_PRIVATE_THREADS\",\"USE_EXTERNAL_STICKERS\",\"SEND_MESSAGES_IN_THREADS\",\"USE_EMBEDDED_ACTIVITIES\",\"USE_SOUNDBOARD\",\"CREATE_GUILD_EXPRESSIONS\",\"CREATE_EVENTS\",\"USE_EXTERNAL_SOUNDS\",\"SEND_VOICE_MESSAGES\",\"SET_VOICE_CHANNEL_STATUS\",\"SEND_POLLS\",\"USE_EXTERNAL_APPS\"],\"description\":\"Rôle par défaut pour tous les membres\"}],\"categories\":[{\"name\":\"📌 ACCUEIL & INFORMATIONS\",\"permissions_override\":{},\"channels\":[{\"name\":\"👋bienvenue\",\"type\":\"text\",\"behavior\":\"welcome_channel\",\"description\":\"Salon pour accueillir les nouveaux arrivants\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"✈️départs\",\"type\":\"text\",\"behavior\":\"leave_channel\",\"description\":\"Salon affichant les départs des membres\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"📩recrutement\",\"type\":\"text\",\"behavior\":\"recruitment_channel\",\"description\":\"Formulaire ou demandes de recrutement\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"💬 SALONS TEXTUELS\",\"permissions_override\":{},\"channels\":[{\"name\":\"💬général\",\"type\":\"text\",\"behavior\":null,\"description\":\"Espace de discussion générale\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🐈animaux\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez les photos de vos animaux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🎶musique\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez et écoutez de la musique\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"📷clip\",\"type\":\"text\",\"behavior\":null,\"description\":\"Partagez vos meilleurs clips vidéo\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🖼️photo\",\"type\":\"text\",\"behavior\":null,\"description\":\"Galerie photo de la communauté\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🎫ticket\",\"type\":\"text\",\"behavior\":null,\"description\":\"Salon pour ouvrir un ticket auprès du staff\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"🎮 GAMING\",\"permissions_override\":{},\"channels\":[{\"name\":\"🔎recherche-joueurs\",\"type\":\"text\",\"behavior\":null,\"description\":\"Trouvez des coéquipiers pour vos jeux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🕹️proposition-de-jeux\",\"type\":\"text\",\"behavior\":null,\"description\":\"Proposez de nouveaux jeux à la communauté\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true}]},{\"name\":\"🔊 SALONS VOCAUX\",\"permissions_override\":{},\"channels\":[{\"name\":\"➕ Créer un vocal\",\"type\":\"voice\",\"behavior\":\"create_vocale\",\"description\":\"Rejoignez pour créer un salon vocal personnalisé\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🔊 Général\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal principal\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":true},{\"name\":\"🍿 Attente move\",\"type\":\"voice\",\"behavior\":null,\"description\":\"En attente d\'un déplacement par un modérateur\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"👑 VIP\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal réservé aux membres VIP\",\"permissions_override\":{\"everyone\":{\"deny\":[\"VIEW_CHANNEL\"]}},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"😴 Zzz\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon AFK\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"🎮 VOCAL JEUX\",\"permissions_override\":{},\"channels\":[{\"name\":\"🎮 Catégorie Jeux\",\"type\":\"voice\",\"behavior\":\"role_category_voice\",\"description\":\"Salon dynamique basé sur les rôles de jeux\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Valorant 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal dédié à Valorant\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Valorant 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal secondaire Valorant\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Overwatch\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Overwatch\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Rocket League\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Rocket League\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Fortnite\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal Fortnite\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"Autres jeux\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal pour tout autre jeu\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"👥 ÉQUIPE\",\"permissions_override\":{},\"channels\":[{\"name\":\"🥈 Duo 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 2 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥈 Duo 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 2 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥉 Trio 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 3 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🥉 Trio 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 3 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🎖️ Quatuor 1\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 4 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false},{\"name\":\"🎖️ Quatuor 2\",\"type\":\"voice\",\"behavior\":null,\"description\":\"Salon vocal limité à 4 personnes\",\"permissions_override\":{},\"readonly_for_everyone\":false,\"allow_links_for_everyone\":false}]},{\"name\":\"🛡️ ADMINISTRATION & LOGS\",\"permissions_override\":{\"everyone\":{\"deny\":[\"VIEW_CHANNEL\"]}},\"channels\":[{\"name\":\"⚖️sanctions\",\"type\":\"text\",\"behavior\":\"sanction_panel\",\"description\":\"Panneau de gestion des sanctions\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🛡️log-moderation\",\"type\":\"text\",\"behavior\":\"log_moderation\",\"description\":\"Historique des actions de modération\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"💬log-messages\",\"type\":\"text\",\"behavior\":\"log_messages\",\"description\":\"Historique de suppression et modification des messages\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"⚙️log-serveur\",\"type\":\"text\",\"behavior\":\"log_serveur\",\"description\":\"Historique des modifications apportées au serveur\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"👤log-membres\",\"type\":\"text\",\"behavior\":\"log_membres\",\"description\":\"Historique des modifications de profils et rôles des membres\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🔑log-access\",\"type\":\"text\",\"behavior\":\"log_access\",\"description\":\"Historique des accès et des invitations utilisées\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false},{\"name\":\"🎙️log-vocal\",\"type\":\"text\",\"behavior\":\"log_vocal\",\"description\":\"Historique des connexions et déconnexions vocales\",\"permissions_override\":{},\"readonly_for_everyone\":true,\"allow_links_for_everyone\":false}]}]}', '2026-07-28 06:06:29'),
('1426826012330557532', 1, '___kaiser_family_____template.json', '{\n  \"serverName\": \"🤝❤Kaiser family 😈⚫\",\n  \"settings\": {\n    \"welcome_channel\": \"1530309568880709743\",\n    \"auto_role\": {\n      \"enabled\": true,\n      \"default_role_key\": \"_____membre\"\n    },\n    \"log_moderation\": \"1530322019650896084\",\n    \"log_membres\": \"1530322322983092314\",\n    \"log_serveur\": \"1530322179894411407\",\n    \"log_messages\": \"1530322073078071347\",\n    \"log_access\": \"1530322391723544717\",\n    \"log_vocal\": \"1530322458551386294\",\n    \"antinuke\": {\n      \"enabled\": true,\n      \"action\": \"demote\",\n      \"limits\": {},\n      \"bypass_roles\": [],\n      \"bypass_users\": []\n    },\n    \"recruitment\": {\n      \"enabled\": true,\n      \"staff_roles\": [\n        \"1530496681727234098\"\n      ],\n      \"grades\": {\n        \"gestion staff\": []\n      }\n    }\n  },\n  \"roles\": [\n    {\n      \"key\": \"____crown\",\n      \"name\": \"😈| Crown\",\n      \"color\": \"#3498DB\",\n      \"hoist\": false,\n      \"permissions\": [\n        \"CREATE_INSTANT_INVITE\",\n        \"KICK_MEMBERS\",\n        \"BAN_MEMBERS\",\n        \"ADMINISTRATOR\",\n        \"MANAGE_CHANNELS\",\n        \"MANAGE_GUILD\",\n        \"ADD_REACTIONS\",\n        \"VIEW_AUDIT_LOG\",\n        \"PRIORITY_SPEAKER\",\n        \"STREAM\",\n        \"VIEW_CHANNEL\",\n        \"SEND_MESSAGES\",\n        \"SEND_TTSMESSAGES\",\n        \"MANAGE_MESSAGES\",\n        \"EMBED_LINKS\",\n        \"ATTACH_FILES\",\n        \"READ_MESSAGE_HISTORY\",\n        \"MENTION_EVERYONE\",\n        \"USE_EXTERNAL_EMOJIS\",\n        \"CONNECT\",\n        \"SPEAK\",\n        \"MUTE_MEMBERS\",\n        \"DEAFEN_MEMBERS\",\n        \"MOVE_MEMBERS\",\n        \"USE_VAD\",\n        \"CHANGE_NICKNAME\",\n        \"MANAGE_NICKNAMES\",\n        \"MANAGE_ROLES\",\n        \"MANAGE_WEBHOOKS\",\n        \"MANAGE_GUILD_EXPRESSIONS\",\n        \"USE_APPLICATION_COMMANDS\",\n        \"REQUEST_TO_SPEAK\",\n        \"MANAGE_EVENTS\",\n        \"MANAGE_THREADS\",\n        \"CREATE_PUBLIC_THREADS\",\n        \"CREATE_PRIVATE_THREADS\",\n        \"USE_EXTERNAL_STICKERS\",\n        \"SEND_MESSAGES_IN_THREADS\",\n        \"USE_EMBEDDED_ACTIVITIES\",\n        \"MODERATE_MEMBERS\",\n        \"USE_SOUNDBOARD\",\n        \"CREATE_GUILD_EXPRESSIONS\",\n        \"CREATE_EVENTS\",\n        \"SEND_POLLS\",\n        \"USE_EXTERNAL_APPS\"\n      ],\n      \"description\": \"\"\n    },\n    {\n      \"key\": \"_____co_crown\",\n      \"name\": \"🌚 | Co crown\",\n      \"color\": \"#2ECC71\",\n      \"hoist\": false,\n      \"permissions\": [\n        \"CREATE_INSTANT_INVITE\",\n        \"KICK_MEMBERS\",\n        \"BAN_MEMBERS\",\n        \"MANAGE_CHANNELS\",\n        \"MANAGE_GUILD\",\n        \"ADD_REACTIONS\",\n        \"VIEW_AUDIT_LOG\",\n        \"PRIORITY_SPEAKER\",\n        \"STREAM\",\n        \"VIEW_CHANNEL\",\n        \"SEND_MESSAGES\",\n        \"SEND_TTSMESSAGES\",\n        \"MANAGE_MESSAGES\",\n        \"EMBED_LINKS\",\n        \"ATTACH_FILES\",\n        \"READ_MESSAGE_HISTORY\",\n        \"MENTION_EVERYONE\",\n        \"USE_EXTERNAL_EMOJIS\",\n        \"CONNECT\",\n        \"SPEAK\",\n        \"MUTE_MEMBERS\",\n        \"DEAFEN_MEMBERS\",\n        \"MOVE_MEMBERS\",\n        \"USE_VAD\",\n        \"CHANGE_NICKNAME\",\n        \"MANAGE_NICKNAMES\",\n        \"MANAGE_ROLES\",\n        \"MANAGE_WEBHOOKS\",\n        \"MANAGE_GUILD_EXPRESSIONS\",\n        \"USE_APPLICATION_COMMANDS\",\n        \"REQUEST_TO_SPEAK\",\n        \"MANAGE_THREADS\",\n        \"CREATE_PUBLIC_THREADS\",\n        \"CREATE_PRIVATE_THREADS\",\n        \"USE_EXTERNAL_STICKERS\",\n        \"SEND_MESSAGES_IN_THREADS\",\n        \"USE_EMBEDDED_ACTIVITIES\",\n        \"MODERATE_MEMBERS\",\n        \"USE_SOUNDBOARD\",\n        \"CREATE_GUILD_EXPRESSIONS\",\n        \"CREATE_EVENTS\",\n        \"SEND_POLLS\",\n        \"USE_EXTERNAL_APPS\"\n      ],\n      \"description\": \"\"\n    },\n    {\n      \"key\": \"_____gestion_ticket\",\n      \"name\": \"👹 | gestion ticket\",\n      \"color\": \"#3D769A\",\n      \"hoist\": false,\n      \"permissions\": [],\n      \"description\": \"\"\n    },\n    {\n      \"key\": \"_____membre\",\n      \"name\": \"🧒 | Membre\",\n      \"color\": \"#000000\",\n      \"hoist\": false,\n      \"permissions\": [\n        \"CREATE_INSTANT_INVITE\",\n        \"ADD_REACTIONS\",\n        \"STREAM\",\n        \"VIEW_CHANNEL\",\n        \"SEND_MESSAGES\",\n        \"EMBED_LINKS\",\n        \"ATTACH_FILES\",\n        \"READ_MESSAGE_HISTORY\",\n        \"MENTION_EVERYONE\",\n        \"USE_EXTERNAL_EMOJIS\",\n        \"CONNECT\",\n        \"SPEAK\",\n        \"USE_VAD\",\n        \"CHANGE_NICKNAME\",\n        \"USE_APPLICATION_COMMANDS\",\n        \"REQUEST_TO_SPEAK\",\n        \"CREATE_PUBLIC_THREADS\",\n        \"CREATE_PRIVATE_THREADS\",\n        \"USE_EXTERNAL_STICKERS\",\n        \"SEND_MESSAGES_IN_THREADS\",\n        \"USE_EMBEDDED_ACTIVITIES\",\n        \"USE_SOUNDBOARD\",\n        \"CREATE_GUILD_EXPRESSIONS\",\n        \"CREATE_EVENTS\",\n        \"SEND_POLLS\",\n        \"USE_EXTERNAL_APPS\"\n      ],\n      \"description\": \"\"\n    },\n    {\n      \"key\": \"_____gestion_staff\",\n      \"name\": \"👺 | gestion staff\",\n      \"color\": \"#3498DB\",\n      \"hoist\": false,\n      \"permissions\": [],\n      \"description\": \"\"\n    },\n    {\n      \"key\": \"everyone\",\n      \"name\": \"@everyone\",\n      \"color\": \"#000000\",\n      \"hoist\": false,\n      \"permissions\": [\n        \"CREATE_INSTANT_INVITE\",\n        \"ADD_REACTIONS\",\n        \"STREAM\",\n        \"VIEW_CHANNEL\",\n        \"SEND_MESSAGES\",\n        \"EMBED_LINKS\",\n        \"ATTACH_FILES\",\n        \"READ_MESSAGE_HISTORY\",\n        \"MENTION_EVERYONE\",\n        \"USE_EXTERNAL_EMOJIS\",\n        \"CONNECT\",\n        \"SPEAK\",\n        \"USE_VAD\",\n        \"CHANGE_NICKNAME\",\n        \"USE_APPLICATION_COMMANDS\",\n        \"REQUEST_TO_SPEAK\",\n        \"CREATE_PUBLIC_THREADS\",\n        \"CREATE_PRIVATE_THREADS\",\n        \"USE_EXTERNAL_STICKERS\",\n        \"SEND_MESSAGES_IN_THREADS\",\n        \"USE_EMBEDDED_ACTIVITIES\",\n        \"USE_SOUNDBOARD\",\n        \"CREATE_GUILD_EXPRESSIONS\",\n        \"CREATE_EVENTS\",\n        \"USE_EXTERNAL_SOUNDS\",\n        \"SEND_VOICE_MESSAGES\",\n        \"SET_VOICE_CHANNEL_STATUS\",\n        \"SEND_POLLS\",\n        \"USE_EXTERNAL_APPS\"\n      ],\n      \"description\": \"\"\n    }\n  ],\n  \"categories\": [\n    {\n      \"name\": \"💤 • INFORMATIONS\",\n      \"channels\": [\n        {\n          \"name\": \"📢・annonces\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"📜・règlement\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"👋・bienvenue\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"🤝・colab\",\n          \"type\": \"text\"\n        }\n      ]\n    },\n    {\n      \"name\": \"💬・ESPACE PRINCIPAL\",\n      \"channels\": [\n        {\n          \"name\": \"💬・général\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"📚・médias\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"💻・commandes\",\n          \"type\": \"text\"\n        }\n      ]\n    },\n    {\n      \"name\": \"🎫・SUPPORT & RECRUTEMENT\",\n      \"channels\": [\n        {\n          \"name\": \"🎫・support-tickets\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"🤝・avis-recrutement\",\n          \"type\": \"text\"\n        }\n      ]\n    },\n    {\n      \"name\": \"Ticket\",\n      \"channels\": []\n    },\n    {\n      \"name\": \"Logs\",\n      \"channels\": [\n        {\n          \"name\": \"logs-moderation\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"logs-message\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"logs-serveur\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"logs-membre\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"logs-acces\",\n          \"type\": \"text\"\n        },\n        {\n          \"name\": \"logs-vocal\",\n          \"type\": \"text\"\n        }\n      ],\n      \"permissions_override\": {\n        \"everyone\": [\n          \"VIEW_CHANNEL\",\n          false\n        ]\n      }\n    }\n  ]\n}', '2026-07-25 11:04:27');

--
-- Index pour les tables déchargées
--

--
-- Index pour la table `bm_bot_stats`
--
ALTER TABLE `bm_bot_stats`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_bs_guild` (`guild_id`);

--
-- Index pour la table `bm_guilds`
--
ALTER TABLE `bm_guilds`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `guild_id` (`guild_id`),
  ADD KEY `idx_guild_id` (`guild_id`);

--
-- Index pour la table `bm_modules`
--
ALTER TABLE `bm_modules`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `uq_guild_module` (`guild_id`,`module_slug`),
  ADD KEY `idx_mod_guild` (`guild_id`);

--
-- Index pour la table `command_permissions`
--
ALTER TABLE `command_permissions`
  ADD PRIMARY KEY (`guild_id`,`command_name`,`role_id`);

--
-- Index pour la table `dashboard_startup`
--
ALTER TABLE `dashboard_startup`
  ADD PRIMARY KEY (`id`);

--
-- Index pour la table `dashboard_users`
--
ALTER TABLE `dashboard_users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `username` (`username`);

--
-- Index pour la table `discord_user_cache`
--
ALTER TABLE `discord_user_cache`
  ADD PRIMARY KEY (`user_id`);

--
-- Index pour la table `guild_sanctions`
--
ALTER TABLE `guild_sanctions`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_guild_target` (`guild_id`,`target_id`);

--
-- Index pour la table `guild_settings`
--
ALTER TABLE `guild_settings`
  ADD PRIMARY KEY (`guild_id`);

--
-- Index pour la table `instances_status`
--
ALTER TABLE `instances_status`
  ADD PRIMARY KEY (`instance_name`);

--
-- Index pour la table `leader_election`
--
ALTER TABLE `leader_election`
  ADD PRIMARY KEY (`id`);

--
-- Index pour la table `permissions`
--
ALTER TABLE `permissions`
  ADD PRIMARY KEY (`guild_id`,`perm_id`);

--
-- Index pour la table `temp_active_channels`
--
ALTER TABLE `temp_active_channels`
  ADD PRIMARY KEY (`guild_id`,`channel_id`);

--
-- Index pour la table `temp_voice_presets`
--
ALTER TABLE `temp_voice_presets`
  ADD PRIMARY KEY (`guild_id`,`user_id`,`preset_id`);

--
-- Index pour la table `tickets`
--
ALTER TABLE `tickets`
  ADD PRIMARY KEY (`channel_id`);

--
-- Index pour la table `user_templates`
--
ALTER TABLE `user_templates`
  ADD PRIMARY KEY (`user_id`,`template_id`);

--
-- AUTO_INCREMENT pour les tables déchargées
--

--
-- AUTO_INCREMENT pour la table `bm_bot_stats`
--
ALTER TABLE `bm_bot_stats`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

--
-- AUTO_INCREMENT pour la table `bm_guilds`
--
ALTER TABLE `bm_guilds`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=106;

--
-- AUTO_INCREMENT pour la table `bm_modules`
--
ALTER TABLE `bm_modules`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=219;

--
-- AUTO_INCREMENT pour la table `dashboard_users`
--
ALTER TABLE `dashboard_users`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=2;

--
-- AUTO_INCREMENT pour la table `guild_sanctions`
--
ALTER TABLE `guild_sanctions`
  MODIFY `id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

--
-- Contraintes pour les tables déchargées
--

--
-- Contraintes pour la table `bm_bot_stats`
--
ALTER TABLE `bm_bot_stats`
  ADD CONSTRAINT `bm_bot_stats_ibfk_1` FOREIGN KEY (`guild_id`) REFERENCES `bm_guilds` (`guild_id`) ON DELETE CASCADE;

--
-- Contraintes pour la table `bm_modules`
--
ALTER TABLE `bm_modules`
  ADD CONSTRAINT `bm_modules_ibfk_1` FOREIGN KEY (`guild_id`) REFERENCES `bm_guilds` (`guild_id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
