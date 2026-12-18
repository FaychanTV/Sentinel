// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE SLASH PUBLIQUE : /help
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  SlashCommandBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  PermissionFlagsBits
} = require('discord.js');

const FLAG_COMPONENTS_V2 = 32768;

/**
 * Génère le payload d'aide complet et moderne pour Sentinel V2
 * @param {Guild} guild - Instance du serveur Discord
 * @param {GuildMember} member - Membre exécutant la commande
 * @returns {Object} Payload compatible Components V2
 */
function generateHelpPayload(guild, member) {
  const isAdmin = Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator) || member?.id === guild?.ownerId);
  const container = { type: 17, components: [] };

  // ── EN-TÊTE ───────────────────────────────────────────────────────────────
  container.components.push({
    type: 10,
    content:
      `📖 **CENTRE D'AIDE & DOCUMENTATION — SENTINEL BOT**\n\n` +
      `Bienvenue sur le guide officiel de **Sentinel**. Notre bot combine une **défense active temps réel**, des **panneaux interactifs V2** et un éventail de **commandes rapides** pour administrer votre serveur.`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 1. COMMANDES SLASH ────────────────────────────────────────────────────
  container.components.push({
    type: 10,
    content:
      `### 🚀 1. Commandes Slash (\`/\`)\n` +
      `• **\`/help\`** — Affiche ce centre d'aide interactif et le détail des commandes.\n` +
      `• **\`/botconfig\`** *(Admin)* — Centre de contrôle centralisé (Anti-Raid V2, Salons & Logs V2, Tickets V2, Mass Role, Sanctions, Permissions).\n` +
      `• **\`/template\`** *(Admin)* — Gestionnaire de templates V2 (Sauvegarder, Exporter, Charger avec Rollback 1-clic et Importation par fichier \`.json\`).`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 2. COMMANDES AVEC PRÉFIXE ─────────────────────────────────────────────
  container.components.push({
    type: 10,
    content:
      `### ⚡ 2. Commandes avec Préfixe (\`+\`, \`!\` ou préfixe configuré)\n\n` +
      `📊 **Statistiques & Cartes HD (Canvas) :**\n` +
      `• **\`!s [@membre]\`** / **\`!stats\`** (ou \`+s\`) — Carte graphique HD ultra-moderne avec stats messages/vocal, rangs et courbes.\n` +
      `• **\`!topstats\`** / **\`!serverstats\`** (ou \`+topstats\`) — Carte graphique HD du Top 3 membres et salons les plus actifs sur 14 jours.\n\n` +
      `🔨 **Modération & Salons :**\n` +
      `• **\`+logs [recherche]\`** — Recherche et filtre les logs du serveur par utilisateur, type ou date.\n` +
      `• **\`+clear [1-100]\`** — Supprime jusqu'à 100 messages récents dans le salon (sécurisé anti-vieux messages).\n` +
      `• **\`+snipe\`** — Affiche le contenu, l'auteur et l'heure du dernier message supprimé dans le salon.\n` +
      `• **\`+lock\`** / **\`+unlock\`** — Verrouille / Déverrouille l'envoi de messages dans le salon pour \`@everyone\`.\n` +
      `• **\`+lockall\`** / **\`+unlockall\`** — Verrouille / Déverrouille l'envoi de messages dans **tous les salons textuels**.\n` +
      `• **\`+view\`** / **\`+unview\`** — Masque / Rend visible le salon actuel pour \`@everyone\`.\n` +
      `• **\`+say [#salon] [texte]\`** — Envoie un message via le bot dans le salon ciblé.\n\n` +
      `• **\`+transfer\`** — Copie les emojis personnalisés et les sons de soundboard entre deux serveurs sélectionnés.\n\n` +
      `🔊 **Vocal & Gestion des Membres :**\n` +
      `• **\`+find [@membre]\`** — Localise un membre en vocal et fournit un lien direct pour le rejoindre.\n` +
      `• **\`+drag [@membre]\`** — Téléporte instantanément un membre connecté vers votre salon vocal.\n` +
      `• **\`+moveall [ID salon]\`** — Déplace tous les membres de votre vocal vers un autre salon vocal cible.\n` +
      `• **\`+muteall\`** — Rend muets tous les membres de votre vocal (*respecte la hiérarchie*).\n` +
      `• **\`+nick [@membre] [pseudo]\`** — Change le surnom d'un membre (\`reset\` pour réinitialiser).`
  });
  container.components.push({ type: 14, spacing: 1, divider: true });

  // ── 3. PANNEAUX INTERACTIFS & AUTOMATISATIONS ─────────────────────────────
  container.components.push({
    type: 10,
    content:
      `### 🛡️ 3. Modules & Panneaux Interactifs V2\n` +
      `• **🛡️ Centre Anti-Raid V2 :** WebSocket Audit Log natif, Captcha Canvas, Honeypot piège en position 0, anti-spam cross-channel et Auto-Heal instantané.\n` +
      `• **📋 Salons & 6 Logs Privés :** Traçabilité inviolable (Sécurité, Modération, Messages, Vocal, Membres, Serveur) avec file anti-rate-limit et signatures HMAC SHA-256.\n` +
      `• **🎫 Tickets Support V2 :** Panneaux multi-catégories, formulaires modaux, persistance MySQL, salons miroirs staff et transcriptions HTML sombres stylisées.\n` +
      `• **🎙️ Salons Vocaux Temporaires (TempVoice) :** Génération automatique de salons privés contrôlables via panneau avec Mode Conférence et persistance des mutes serveur.\n` +
      `• **📜 Règlement & Menus de Rôles :** Validation interactive du règlement et création de menus de rôles multiples (boutons ou listes déroulantes).`
  });

  // ── 4. ESPACE ADMINISTRATEUR & BOUTONS ─────────────────────────────────────
  if (isAdmin) {
    container.components.push({ type: 14, spacing: 1, divider: true });
    container.components.push({
      type: 10,
      content:
        `### 👑 Espace Administrateur\n` +
        `Accédez directement aux centres de configuration du serveur via les raccourcis ci-dessous :`
    });

    const adminRow = new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId('btn_help_nav_config')
        .setLabel('Ouvrir BotConfig')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('⚙️'),
      new ButtonBuilder()
        .setCustomId('btn_help_nav_template')
        .setLabel('Hub Templates V2')
        .setStyle(ButtonStyle.Secondary)
        .setEmoji('📁'),
      new ButtonBuilder()
        .setCustomId('botconfig:antiraid:hub')
        .setLabel('Anti-Raid V2')
        .setStyle(ButtonStyle.Danger)
        .setEmoji('🛡️'),
      new ButtonBuilder()
        .setCustomId('btn_config_hub_tickets')
        .setLabel('Tickets V2')
        .setStyle(ButtonStyle.Primary)
        .setEmoji('🎫')
    );
    container.components.push(adminRow.toJSON());
  }

  container.components.push({ type: 14, spacing: 2 });

  return {
    components: [container],
    flags: FLAG_COMPONENTS_V2 | MessageFlags.Ephemeral
  };
}

module.exports = {
  help: {
    data: new SlashCommandBuilder()
      .setName('help')
      .setDescription('📖 Afficher le guide d\'aide et la liste des commandes disponibles'),

    async execute(interaction) {
      const payload = generateHelpPayload(interaction.guild, interaction.member);
      return await interaction.reply(payload);
    }
  },
  generateHelpPayload
};
