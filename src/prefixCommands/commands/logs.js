// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +logs [recherche / filtre]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { EmbedBuilder, PermissionFlagsBits, MessageFlags } = require('discord.js');
const { searchFileLogs } = require('../../utils/fileLogger');

module.exports = {
  name: 'logs',
  aliases: ['log', 'searchlogs', 'logsearch'],
  description: 'Recherche et filtre les logs système par date (jour/mois/année), type, ID ou mot-clé',

  async execute(message, args, client) {
    // Vérification des permissions du membre (Modérateur / Admin)
    const isStaff = message.member?.permissions.has(PermissionFlagsBits.ManageMessages) ||
                    message.member?.permissions.has(PermissionFlagsBits.ModerateMembers) ||
                    message.member?.permissions.has(PermissionFlagsBits.Administrator);

    if (!isStaff) {
      return message.reply({
        content: '❌ **Permission refusée** : Vous devez posséder la permission `Gérer les messages` ou `Modérer les membres` pour consulter les logs.',
        flags: MessageFlags.Ephemeral
      });
    }

    const query = args.join(' ').trim();
    let targetDate = null;
    let targetType = null;
    let targetQuery = null;

    // Détection de filtre de date (ex: 28/09/2026 ou 28-09-2026 ou 2026-09-28)
    const dateMatch = query.match(/\b(\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}|\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2})\b/);
    if (dateMatch) {
      targetDate = dateMatch[1];
    }

    // Détection d'un type de log (ex: SECURITY, DISCORD, COMMAND, DATABASE, etc.)
    const typesList = ['SECURITY', 'DISCORD', 'COMMAND', 'BUTTON', 'MODAL', 'SELECT_MENU', 'DATABASE', 'NETWORK', 'SYSTEM', 'SERVER', 'INFO', 'WARN', 'ERROR', 'BOT_ACTION', 'ANTI_SPAM'];
    for (const t of typesList) {
      const typeRegex = new RegExp(`\\b${t}\\b`, 'i');
      if (typeRegex.test(query)) {
        targetType = t;
        break;
      }
    }

    // Extraction d'ID utilisateur ou mention
    const idMatch = query.match(/<@!?(\d{17,20})>|(\b\d{17,20}\b)/);
    const targetUserId = idMatch ? (idMatch[1] || idMatch[2]) : null;

    // Reste de la recherche textuelle
    if (targetUserId) {
      targetQuery = targetUserId;
    } else if (!targetDate && !targetType && query) {
      targetQuery = query;
    }

    // Exécution de la recherche dans les fichiers de logs
    const results = searchFileLogs({
      date: targetDate,
      type: targetType,
      query: targetQuery,
      limit: 15
    });

    const now = new Date();
    const todayStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;

    const embed = new EmbedBuilder()
      .setColor('#5865F2')
      .setTitle('📋 Recherche & Filtres dans les Logs')
      .setFooter({ text: `Demandé par ${message.author.tag} • Logs Sentinel`, iconURL: message.author.displayAvatarURL({ dynamic: true }) })
      .setTimestamp();

    let filterSummary = '';
    if (targetDate) filterSummary += `• 📅 **Date filtrée :** \`${targetDate}\`\n`;
    if (targetType) filterSummary += `• 🏷️ **Type filtré :** \`${targetType}\`\n`;
    if (targetQuery) filterSummary += `• 🔍 **Terme / ID :** \`${targetQuery}\`\n`;
    if (!filterSummary) filterSummary = `• ⚡ **Mode :** 15 derniers événements récents (Aujourd'hui : \`${todayStr}\`)\n`;

    if (results.length === 0) {
      embed.setDescription(
        `${filterSummary}\n` +
        `❌ **Aucun log trouvé correspondant aux critères.**\n\n` +
        `💡 *Exemples de recherche :*\n` +
        `• \`+logs 28/09/2026\` (Filtrer par date jour/mois/année)\n` +
        `• \`+logs SECURITY\` (Filtrer par catégorie)\n` +
        `• \`+logs @Membre\` ou \`+logs <ID>\` (Filtrer par utilisateur)\n` +
        `• \`+logs antinuke\` (Filtrer par mot-clé)`
      );
    } else {
      let contentBlock = '';
      for (const line of results) {
        // Tronquer les lignes trop longues pour l'affichage Discord
        const cleanLine = line.length > 200 ? line.substring(0, 197) + '...' : line;
        contentBlock += `\`${cleanLine}\`\n`;
      }

      embed.setDescription(
        `${filterSummary}\n` +
        `**${results.length} résultat(s) trouvé(s) :**\n\n` +
        contentBlock.substring(0, 3900)
      );
    }

    return await message.reply({ embeds: [embed] });
  }
};
