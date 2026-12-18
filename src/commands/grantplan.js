// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE /grantplan — [OWNER ONLY] Gérer les attributions de plan d'abonnement
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  SlashCommandBuilder,
  EmbedBuilder,
  MessageFlags
} = require('discord.js');
const { setGrant, removeGrant, listGrants, getLifetimeGrant, syncUserSubscriptionRole } = require('../utils/subscriptionResolver');
const { syncSubscriptionLevel } = require('../utils/guildSettingsCache');

const BOT_OWNER_ID = '1261670689556140054';

const DURATIONS = {
  'lifetime': null,
  '7d':       7,
  '30d':      30,
  '90d':      90,
  '180d':     180,
  '365d':     365
};

function computeExpiry(durationKey) {
  const days = DURATIONS[durationKey];
  if (days === null || days === undefined) return null; // lifetime
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toISOString();
}

function formatDate(isoStr) {
  if (!isoStr) return '♾️ À vie';
  return new Date(isoStr).toLocaleDateString('fr-FR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit'
  });
}

const PLAN_COLORS = { free: '#2b2d31', premium: '#FEE75C', gold: '#FEE75C' };
const PLAN_EMOJI  = { free: '⚪', premium: '🟡', gold: '👑' };

module.exports = {
  grantplan: {
    data: new SlashCommandBuilder()
      .setName('grantplan')
      .setDescription('🔑 [OWNER] Gérer les attributions de plan d\'abonnement')
      .setDefaultMemberPermissions(0) // Masqué par défaut pour tous les membres
      .addSubcommand(sub =>
        sub
          .setName('set')
          .setDescription('Attribuer un plan à un utilisateur (propriétaire de serveurs)')
          .addUserOption(opt =>
            opt
              .setName('user')
              .setDescription('Propriétaire cible')
              .setRequired(true)
          )
          .addStringOption(opt =>
            opt
              .setName('plan')
              .setDescription('Niveau du plan')
              .setRequired(true)
              .addChoices(
                { name: '⚪ Free',    value: 'free'    },
                { name: '🟡 Premium', value: 'premium' },
                { name: '👑 Gold',    value: 'gold'    }
              )
          )
          .addStringOption(opt =>
            opt
              .setName('duree')
              .setDescription('Durée de l\'attribution (défaut : Lifetime)')
              .setRequired(false)
              .addChoices(
                { name: '♾️ Lifetime (À vie)', value: 'lifetime' },
                { name: '7 jours',             value: '7d'       },
                { name: '30 jours (1 mois)',   value: '30d'      },
                { name: '90 jours (3 mois)',   value: '90d'      },
                { name: '180 jours (6 mois)',  value: '180d'     },
                { name: '365 jours (1 an)',    value: '365d'     }
              )
          )
          .addStringOption(opt =>
            opt
              .setName('note')
              .setDescription('Note interne (ex: Client #1234, Vente Sellauth)')
              .setRequired(false)
          )
      )
      .addSubcommand(sub =>
        sub
          .setName('remove')
          .setDescription('Retirer un grant attribué à un utilisateur')
          .addUserOption(opt =>
            opt
              .setName('user')
              .setDescription('Utilisateur cible')
              .setRequired(true)
          )
      )
      .addSubcommand(sub =>
        sub
          .setName('list')
          .setDescription('Lister tous les grants actifs')
      )
      .addSubcommand(sub =>
        sub
          .setName('info')
          .setDescription('Consulter le grant d\'un utilisateur spécifique')
          .addUserOption(opt =>
            opt
              .setName('user')
              .setDescription('Utilisateur cible')
              .setRequired(true)
          )
      ),

    async execute(interaction) {
      // Restriction stricte : bot owner uniquement
      if (interaction.user.id !== BOT_OWNER_ID) {
        return interaction.reply({
          content: '❌ **Accès refusé** : Cette commande est strictement réservée au propriétaire du bot.',
          flags: MessageFlags.Ephemeral
        });
      }

      const sub = interaction.options.getSubcommand();

      // ── SET ──────────────────────────────────────────────────────────────────
      if (sub === 'set') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const target      = interaction.options.getUser('user');
        const plan        = interaction.options.getString('plan');
        const durationKey = interaction.options.getString('duree') || 'lifetime';
        const note        = interaction.options.getString('note') || null;
        const expiresAt   = computeExpiry(durationKey);

        setGrant(target.id, {
          level: plan,
          granted_by: interaction.user.id,
          granted_at: new Date().toISOString(),
          expires_at: expiresAt,
          note
        });

        // Synchroniser tous les serveurs dont cet utilisateur est owner
        try {
          for (const guild of interaction.client.guilds.cache.values()) {
            if (guild.ownerId === target.id) {
              await syncSubscriptionLevel(interaction.client, guild);
            }
          }
        } catch { /* non bloquant */ }

        // Synchroniser le rôle Discord d'abonnement sur le serveur principal
        try {
          await syncUserSubscriptionRole(interaction.client, target.id);
        } catch { /* ignore */ }

        const embed = new EmbedBuilder()
          .setTitle('✅ Grant Attribué avec Succès')
          .setColor('#57F287')
          .addFields(
            { name: '👤 Utilisateur',  value: `<@${target.id}> (\`${target.tag}\`)`,         inline: true },
            { name: '⭐ Plan',         value: `${PLAN_EMOJI[plan]} **${plan.toUpperCase()}**`, inline: true },
            { name: '⏱️ Expire le',    value: formatDate(expiresAt),                     inline: true },
            { name: '📝 Note',         value: note || '*Aucune*',                         inline: false }
          )
          .setFooter({ text: 'Les serveurs clients et rôles ont été synchronisés avec succès.' })
          .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
      }

      // ── REMOVE ───────────────────────────────────────────────────────────────
      if (sub === 'remove') {
        await interaction.deferReply({ flags: MessageFlags.Ephemeral });

        const target = interaction.options.getUser('user');

        removeGrant(target.id);

        try {
          for (const guild of interaction.client.guilds.cache.values()) {
            if (guild.ownerId === target.id) {
              await syncSubscriptionLevel(interaction.client, guild);
            }
          }
        } catch { /* ignore */ }

        try {
          await syncUserSubscriptionRole(interaction.client, target.id);
        } catch { /* ignore */ }

        const embed = new EmbedBuilder()
          .setTitle('🗑️ Grant Retiré')
          .setColor('#ED4245')
          .setDescription(`L'attribution de <@${target.id}> a été supprimée.\nSes serveurs repasseront en **Free** sauf s'il possède une souscription en BDD ou rôle Discord.`)
          .setTimestamp();

        return interaction.editReply({ embeds: [embed] });
      }

      // ── LIST ─────────────────────────────────────────────────────────────────
      if (sub === 'list') {
        const grants = listGrants();
        const entries = Object.entries(grants).filter(([k]) => !k.startsWith('_'));

        if (entries.length === 0) {
          return interaction.reply({
            content: '📭 Aucun grant actif pour le moment.',
            flags: MessageFlags.Ephemeral
          });
        }

        const lines = entries.map(([uid, g]) => {
          const expiry = g.expires_at ? formatDate(g.expires_at) : '♾️ Lifetime';
          const expired = g.expires_at && new Date(g.expires_at) <= new Date();
          return `${expired ? '⛔' : PLAN_EMOJI[g.level] || '❓'} <@${uid}> → **${g.level}** — ${expiry}${g.note ? ` *(${g.note})*` : ''}`;
        });

        const embed = new EmbedBuilder()
          .setTitle(`🗂️ Grants Actifs (${entries.length})`)
          .setDescription(lines.join('\n'))
          .setColor('#5865F2')
          .setTimestamp();

        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }

      // ── INFO ─────────────────────────────────────────────────────────────────
      if (sub === 'info') {
        const target = interaction.options.getUser('user');
        const grant = getLifetimeGrant(target.id);

        if (!grant) {
          return interaction.reply({
            content: `❌ Aucun grant trouvé pour <@${target.id}>.`,
            flags: MessageFlags.Ephemeral
          });
        }

        const expired = grant.expires_at && new Date(grant.expires_at) <= new Date();
        const embed = new EmbedBuilder()
          .setTitle(`🔍 Grant de ${target.tag}`)
          .setColor(expired ? '#ED4245' : '#5865F2')
          .addFields(
            { name: '⭐ Plan',          value: `${PLAN_EMOJI[grant.level] || '❓'} **${grant.level}**`, inline: true },
            { name: '⏱️ Expire le',     value: formatDate(grant.expires_at),                            inline: true },
            { name: '📊 Statut',        value: expired ? '⛔ Expiré' : '✅ Actif',                      inline: true },
            { name: '🛡️ Accordé par',   value: `<@${grant.granted_by}>`,                               inline: true },
            { name: '📅 Accordé le',    value: formatDate(grant.granted_at),                            inline: true },
            { name: '📝 Note',          value: grant.note || '*Aucune*',                                inline: false }
          )
          .setTimestamp();

        return interaction.reply({ embeds: [embed], flags: MessageFlags.Ephemeral });
      }
    }
  }
};
