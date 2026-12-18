# 📑 Journal Récapitulatif des Modifications — 16 Octobre 2026
**Projet :** Sentinel (Discord.js v14, CommonJS, Multi-Instances)  
**Auteur :** Assistant IA (Pair Programming avec l'administrateur)

---

## 🎯 Vue d'ensemble des Chantiers Réalisés

Au cours de cette journée, quatre chantiers majeurs d'architecture, de sécurisation et de résorption de la dette technique ont été menés à bien sur le projet Sentinel :

1. **Migration Anti-Raid & Défense Active V2** : Remplacement du moteur V1 par un système basé sur `GuildAuditLogEntryCreate`, snapshots RAM d'auto-heal, et interconnexion avec tous les modules métiers.
2. **Refonte Intégrale des Templates V2** : Migration sur `ComponentRouter`, dissociation structure Discord vs configuration bot, système d'Auto-Backup / Rollback 1-clic, 4 modes de déploiement et import par fichier `.json`.
3. **Refonte Salons & Logs V2** : Abandon des variables d'environnement statiques au profit d'une table MySQL `guild_channels_config` avec Cache L1, routeur de logs multi-catégories avec batching anti-rate-limit et signatures HMAC SHA-256.
4. **Optimisation Finale des Tickets V2, Correction des Scripts & Dette Technique (Chantier 5)** : Table MySQL `guild_tickets_config`, transcriptions HTML modernes, support multi-instances dans `deploy-commands.js` et `updatePanels.js`, persistance du mode conférence et synchronisation MySQL/SQLite des Autoroles.

---

## 🛡️ CHANTIER 1 : Anti-Raid & Défense Active V2

### Objectif
Supprimer définitivement l'ancien Anti-Nuke V1 (lourd, basé sur des événements séparés non unifiés) et déployer le moteur réactif V2 basé sur les entrées d'audit logs Discord en temps réel.

### Fichiers Modifiés & Créés
- `src/features/antiraid/antiNukeV2.service.js` :
  - Écoute unifiée de `Events.GuildAuditLogEntryCreate`.
  - Prise d'empreinte (snapshot) périodique et à chaud des rôles, permissions et salons.
  - Détection ultra-rapide des actions malveillantes (suppression massive de salons, rôles, bannissements non autorisés, webhooks pirates).
  - Mécanisme d'Auto-Heal (recréation automatique et restauration des permissions en cas d'attaque).
  - Export de la fonction `removeChannelSnapshot(channelId)` pour exclure les salons supprimés légitimement (ex: fermeture de tickets, salons temporaires).
- `src/events/index.js` :
  - Retrait des anciens écouteurs V1 `antiNuke.js` et `antiWebhook.js`.
  - Enregistrement de l'initialisation du service Anti-Nuke V2.
- `src/events/antiNuke.js` & `src/events/antiWebhook.js` : Archivés/désactivés au profit du moteur V2.
- Interconnexion avec les modules métiers :
  - **Tickets V2** : les salons de tickets fermés sont retirés du snapshot pour ne pas être restaurés.
  - **TempVoice** : exclusion des créations/suppressions dynamiques de salons vocaux éphémères.
  - **Templates** : mise en pause sécurisée de l'Anti-Nuke pendant les opérations de restauration/déploiement.

---

## 📦 CHANTIER 2 : Système de Templates V2

### Objectif
Rénover complètement le module `/template` pour le découpler des paramètres du bot, le brancher à 100 % sur `ComponentRouter`, et proposer une expérience utilisateur fluide et sécurisée.

### Réalisations Techniques
- **Découplage Structure vs Métier :**
  - Un template exporte et importe désormais strictement la structure Discord (rôles, catégories, salons, permissions).
  - La configuration métier (tickets, antiraid, sanctions, logs) reste intacte sur le serveur cible.
- **Auto-Backup & Rollback 1-Clic :**
  - Avant tout chargement destructif de template, un instantané d'urgence (snapshot de secours) du serveur est automatiquement généré.
  - Possibilité de restaurer l'état précédent en un clic en cas d'erreur.
- **4 Modes de Déploiement dans `loadHelper.js` :**
  1. *Complet* : Remplace intégralement salons et rôles.
  2. *Fusion (Merge)* : Conserve l'existant et ajoute les éléments manquants.
  3. *Rôles uniquement* : Ne touche qu'aux rôles et permissions.
  4. *Salons uniquement* : Ne structure que les catégories et salons textuels/vocaux.
  - Prévisualisation (Preview) avant confirmation et barre de progression interactive en direct (`progressBar.js`).
- **Import direct par Fichier `.json` :**
  - Possibilité d'importer un template en déposant directement un fichier `.json` dans le salon.
- **Accès Centralisé :**
  - Commande `/template` interactive.
  - Bouton dédié "Template Hub" directement intégré dans le panneau d'administration `/botconfig`.

---

## 📋 CHANTIER 3 : Salons & Logs V2

### Objectif
Remplacer les anciennes variables d'environnement rigides (`BIENVENUE_CHANNEL`, `DEPART_CHANNEL`, `CLEAR_CHANEL`) par une architecture dynamique en base de données avec Cache L1, et stabiliser le flux de logs Discord.

### Réalisations Techniques
- **Nouvelle Table MySQL `guild_channels_config` :**
  - Schéma complet avec clés primaires composites (`bot_id`, `guild_id`), colonnes dédiées pour chaque type de salon (`welcome_channel_id`, `leave_channel_id`, `logs_channel_id`, `tickets_channel_id`, `temp_voice_channel_id`, `rules_channel_id`, etc.).
- **DAO & Cache L1 (`src/data/channels.db.js`) :**
  - Lecture ultra-rapide en mémoire RAM indexée par `${botId}:${guildId}`.
  - Écriture asynchrone MySQL avec invalidation et mise à jour immédiate du cache.
- **Mise à jour de `src/utils/channelResolver.js` :**
  - Priorité absolue au Cache L1 MySQL pour résoudre les salons fonctionnels, avec repli transparent sur la configuration historique si non initialisé.
- **File d'Attente Anti-Rate-Limit (`src/utils/systemLogger.js`) :**
  - Regroupement des logs (batching) en file d'attente pour éviter les blocages de l'API Discord lors d'événements simultanés.
  - Conservation des signatures HMAC SHA-256 dans `src/utils/logger.js` pour l'intégrité et la traçabilité des logs d'audit.
- **Hub `/botconfig` sur `ComponentRouter` :**
  - Section interactive "📋 Salons & Logs" dans `/botconfig`.
  - Bouton "⚡ Auto-Configuration" créant et configurant automatiquement les catégories et salons recommandés.

---

## 🎟️ CHANTIER 4 & 5 : Optimisation Finale des Tickets V2 & Dette Technique

### 1. Tickets V2 (Persistance, Routage et Transcriptions)
- **Table MySQL `guild_tickets_config` :**
  - Découplage complet de la configuration des tickets du JSON des templates.
  - Champs : `bot_id`, `guild_id`, `enabled`, `panel_channel_id`, `panel_message_id`, `transcript_channel_id`, `max_open_per_user`, `require_cgu`, `cgu_text`, `categories_json`.
  - Cache RAM L1 dans `src/data/tickets.db.js` et `src/utils/ticketConfig.js` avec migration automatique des anciennes données.
- **Unification sur `ComponentRouter` :**
  - Toutes les routes de boutons, menus de sélection et modales sont déclarées dans `src/features/tickets/index.js` avec acquittement automatique (`defer`) pour garantir 0 timeout Discord (10054/10062).
  - Nettoyage des anciens branchements dispersés dans `src/handlers/button.js`, `src/handlers/selectMenu.js` et `src/handlers/modal.js`.
  - TTL de nettoyage automatique de **15 minutes** sur `shared.ticketPendingForms` pour éradiquer tout risque de fuite de mémoire.
- **Transcriptions HTML & Anti-Nuke :**
  - Nouveau générateur de transcription HTML stylisé en mode sombre (`generateHtmlTranscript`) dans `ticketLifecycle.service.js` incluant l'historique complet des messages, les avatars, badges, horodatages et pièces jointes.
  - Envoi de la transcription au format `.html` et d'un embed récapitulatif dans le salon des logs de tickets et en MP au créateur du ticket.
  - Retrait préventif du snapshot Anti-Nuke (`removeChannelSnapshot`) avant `channel.delete()` pour éviter que l'Auto-Heal ne recrée le ticket fermé.
  - Protection anti-rate-limit sur le renommage de salon (limité à 2 renommages par 10 minutes par salon).

### 2. Correction des Scripts Autonomes
- **`deploy-commands.js` :**
  - Réécriture pour supporter le tableau multi-instances `config.tokens`.
  - Résolution dynamique de l'identifiant de chaque bot via `Routes.oauth2CurrentApplication()`.
  - Purge automatique des commandes locales de guilde pour éviter les doublons avec les commandes globales.
- **`updatePanels.js` :**
  - Remplacement de l'import défaillant par `{ createClient } = require('./src/client')`.
  - Initialisation explicite de MySQL (`initDatabase()`).
  - Boucle d'initialisation, mise à jour des panneaux actifs, et fermeture propre des connexions client et MySQL.

### 3. Résorption de la Dette Technique
- **Mode Conférence TempVoice (`temp_voice_muted_users`) :**
  - Table MySQL dédiée pour tracer les membres mutés serveur par le mode conférence.
  - Réconciliation au démarrage (`reconcileMutedUsersOnReady` dans `src/events/ready.js`) : si le bot redémarre pendant qu'un membre était muté en conférence, le bot le démute automatiquement pour éviter tout blocage permanent.
- **Autoroles (`src/data/autoroles.db.js`) :**
  - Utilisation de MySQL comme source de vérité principale.
  - L'`insertId` de MySQL est désormais explicitement réinjecté dans la base SQLite locale pour garantir une cohérence absolue des identifiants d'interaction.

---

## 🎛️ CHANTIER 6 : Harmonisation des Boutons BotConfig, Embed & Commandes Help

### 1. Refonte du Panneau `/botconfig` (Embed & Boutons)
- **Description de l'Embed enrichie :**
  - Affichage détaillé des 4 piliers de Sentinel (Sécurité & Défense Active V2, Traçabilité & Salons V2, Support Tickets & TempVoice V2, Administration & Outils Système).
  - Intégration du badge de souscription, identifiant serveur, compteur de membres et statut opérationnel.
- **Grille de Boutons Réorganisée en 5 Lignes Thématiques :**
  - **Ligne 1 (Sécurité) :** `🛡️ Anti-Raid V2` (Danger), `🍯 Honeypot` (Danger), `🔐 Permissions` (Primary).
  - **Ligne 2 (Infrastructure & Support) :** `📋 Salons & Logs` (Primary), `🎫 Tickets V2` (Primary), `📁 Templates V2` (Primary).
  - **Ligne 3 (Modération & Membres) :** `⚖️ Sanctions` (Primary), `👥 Mass Role` (Success), `📜 Règlement` (Success).
  - **Ligne 4 (Général & Rôles) :** `⚙️ Général & Auto-Rôle` (Primary), `🎭 Menus de Rôles` (Success), `📊 Stat Channels` (Primary).
  - **Ligne 5 (Équipe, Cosmétique & Guide) :** `🤝 Recrutement & Grades` (Primary), `🖼️ Canvas Gold` (Secondary), `📖 Guide & Commandes` (Secondary).
- **Raccordement intégral sur `ComponentRouter` :**
  - Tous les boutons du Hub BotConfig sont enregistrés avec `defer: 'update'` pour un acquittement instantané et zéro délai d'interaction.

### 2. Refonte Complète de la Commande `/help` et Création de `+help`
- **Mise à niveau de `/help` (`src/commands/help.js`) :**
  - Présentation complète des 4 commandes Slash actives (`/help`, `/botconfig`, `/template`, `/grantplan`).
  - Liste intégrale des commandes avec préfixe (`+` et `!`) : statistiques Canvas HD (`!s`, `!topstats`), modération (`+logs`, `+clear`, `+snipe`, `+lock`, `+lockall`, `+view`, `+say`), et gestion vocale (`+find`, `+drag`, `+moveall`, `+muteall`, `+nick`).
  - Présentation détaillée des panneaux et systèmes interactifs V2.
  - Boutons de navigation rapide exclusifs pour les administrateurs (`⚙️ Ouvrir BotConfig`, `📁 Hub Templates V2`, `🛡️ Anti-Raid V2`, `🎫 Tickets V2`).
- **Création de la Commande Prefix `+help` / `!help` :**
  - Nouveau module autonome `src/prefixCommands/commands/help.js` avec alias `aide` et `h`.
  - Intégration dans `src/prefixCommands/index.js` garantissant une exécution immédiate lorsque l'utilisateur tape `+help`, `!help`, `*help`, etc.
- **Mise à jour des Guides Internes de BotConfig :**
  - Actualisation des sections d'aide `logs`, `templates`, `tickets` et `antinuke` dans `src/commands/botconfig/generators.js`.

---

---

## 🎨 CHANTIER 7 : Refonte Visuelle Épurée & Ergonomique du Dashboard (/botconfig)

### 1. Conservation de l'Architecture Moderne Components V2 (`container.components`)
- **Structure V2 Native (`type: 17`) :** Préservation intégrale du conteneur Discord Components V2 (`container = { type: 17, components: [] }`) avec drapeaux `FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral` (32832), garantissant une transition fluide et sans erreur avec tous les sous-panneaux.
- **En-tête & Identité Serveur (`type: 10`) :** `🛸 CENTRE DE CONTRÔLE — SENTINEL — {GUILD_NAME}` avec ligne de métadonnées (`🆔 ID Serveur` | `👥 Membres` | `🤖 Statut : 🟢 Opérationnel`).
- **Séparateur Élégant (`type: 14`) :** Séparateurs natifs V2 assurant un rendu aéré.
- **Synthèse des 4 Piliers (`type: 10`) :**
  1. `🛡️ Sécurité & Défense` : Anti-Raid V2, Honeypot Anti-Hack, Permissions Dynamiques.
  2. `📋 Salons & Logs` : 6 Salons de Logs Dédiés, Salons Spéciaux & Auto-Setup.
  3. `🎫 Support & Communauté` : Tickets Support V2, Salons Vocaux TempVoice, Règlement & Role Menus.
  4. `⚙️ Administration` : Templates JSON V2, Mass Role & Sanctions, Stat Channels Dynamiques.

### 2. Transition de la Grille de 13 Boutons vers un Menu Déroulant
- **Ligne 1 (`StringSelectMenuBuilder`) :**
  - Placeholder : `📂 Sélectionner un module à configurer...`
  - 12 options complètes avec descriptions techniques résumées (< 100 car.) et emojis distinctifs.
  - Conservation stricte des `customId` d'origine pour assurer une compatibilité ascendante totale sans casser les handlers.
- **Ligne 2 (`ActionRowBuilder`) :**
  - `📖 Guide & Commandes` (ButtonStyle.Secondary)
  - `🔄 Actualiser` (ButtonStyle.Primary)

---

## 📁 CHANTIER 8 : Refonte de la Rotation des Logs (1 Dossier par Semaine & Séparateur de Redémarrage)

### Objectif
Éviter l'accumulation excessive de fichiers de logs à chaque redémarrage (anciennement 1 nouveau fichier `.log` par minute de démarrage) en regroupant tous les logs dans un unique dossier hebdomadaire (`logs/YYYY/semaine-WW/`) avec un unique fichier journal (`LOGS-YYYY-semaine-WW.log`) complété au fil de l'eau.

### Réalisations Techniques dans `src/utils/fileLogger.js`
- **Organisation Hebdomadaire (ISO-8601) :**
  - Dossier : `logs/YYYY/semaine-WW/` (ex : `logs/2026/semaine-42/`).
  - Fichier : `LOGS-YYYY-semaine-WW.log` (ex : `LOGS-2026-semaine-42.log`).
- **Gestion Intelligente des Redémarrages :**
  - En cas de redémarrage au cours de la même semaine, le bot n'écrase pas et ne crée pas de nouveau fichier : il se positionne immédiatement après la dernière ligne de logs existante.
  - Écriture automatique d'un séparateur horodaté proéminent :
    ```text
    ====================================================================================================
    [JJ/MM/AAAA HH:MM:SS] [            SYSTEM            ] [         RESTART          ] 🔄 REDÉMARRAGE DU BOT — Date & Heure : JJ/MM/AAAA à HH:MM:SS
    ====================================================================================================
    ```
- **Rotation Dynamique & Rétro-compatibilité :**
  - Rotation automatique de flux si le bot reste actif d'une semaine sur l'autre (fermeture propre et bascule vers la semaine suivante).
  - Maintien intégral de la fonction de recherche `searchFileLogs` utilisée par la commande prefix `+logs`.

---

## 🔍 Validation et Tests Réalisés

| Test / Script | Commande | Résultat |
| :--- | :--- | :--- |
| **Vérification des doublons `customId`** | `node scan_duplicates.js` | ✅ `Duplicate custom_id issues found: []` (0 collision) |
| **Déploiement des commandes Slash** | `node deploy-commands.js` | ✅ Succès sur les 2 instances (Sentinel & Lune) |
| **Validation Syntaxique Générale** | `node -c <fichiers modifiés>` | ✅ 0 erreur de syntaxe |
| **Test d'exécution du Hub V2** | `node -e <generateHubPayload>` | ✅ `components: [container (type: 17)], subcomponents: 6, flags: 32832` |
| **Test des Logs Hebdomadaires & Restart** | `node -e <test fileLogger restart>` | ✅ Dossier `semaine-42`, bandeau de restart horodaté généré |

---
*Ce document sert de référence technique pour les versions déployées le 16 et 17 octobre 2026.*

