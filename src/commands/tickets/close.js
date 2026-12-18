const { PermissionsBitField } = require('discord.js');
const { getGuildTicketConfig } = require('../../utils/ticketConfig');
const ticketStore = require('../../data/tickets.db');
const { hasBotPermissions } = require('../../utils/botPermissions');
const logger = require('../../utils/logger');

async function closeTicket(interaction) {
    try { await interaction.deferReply().catch(() => {}); } catch (e) {}
    
    // Vérification de sécurité des permissions du bot
    const required = [
        PermissionsBitField.Flags.ManageChannels,
        PermissionsBitField.Flags.ManageRoles
    ];
    if (!hasBotPermissions(interaction.channel, required)) {
        return interaction.editReply({
            content: '❌ **Permissions du bot insuffisantes** : Le bot doit posséder les permissions `Gérer les salons` et `Gérer les rôles` dans ce salon pour traiter la fermeture du ticket.'
        }).catch(() => {});
    }

    const { ticketCategories, ticketSettings } = await getGuildTicketConfig(interaction.guild?.id);
    let ticketData = null;
    try { ticketData = await ticketStore.getTicket(interaction.channelId); } catch (e) { console.error("Erreur lecture tickets DB (close):", e); }

    // Récupération si pas en DB
    if (!ticketData) {
        let ownerId = null;
        let recoveredCategory = 'unknown';
        const embed = interaction.message?.embeds?.[0];
        if (embed) {
            const creatorField = embed.fields.find(f => f.name === '👤 Créateur');
            if (creatorField) {
                const mention = creatorField.value;
                const userIdMatch = mention.match(/<@!?(\d+)>/);
                if (userIdMatch) ownerId = userIdMatch[1];
                const categoryField = embed.fields.find(f => f.name === '📂 Catégorie');
                if (categoryField) recoveredCategory = categoryField.value.replace(/`/g, '');
            }
        } else {
            try {
                const rawMessage = await interaction.client.rest.get(`/channels/${interaction.channelId}/messages/${interaction.message?.id}`);
                if (rawMessage.components && rawMessage.components[0]?.type === 17) {
                    const container = rawMessage.components[0];
                    for (const comp of container.components) {
                        if (comp.type === 10 && comp.content && comp.content.includes('👤 **Créateur:**')) {
                            const userIdMatch = comp.content.match(/👤 \*\*Créateur:\*\* <@!?(\d+)>/);
                            if (userIdMatch) ownerId = userIdMatch[1];
                            const categoryMatch = comp.content.match(/📂 \*\*Catégorie:\*\* `([^`]+)`/);
                            if (categoryMatch) recoveredCategory = categoryMatch[1];
                            break;
                        }
                    }
                }
            } catch (e) {}
        }

        if (ownerId) {
            try {
                await ticketStore.saveTicket({ channelId: interaction.channelId, ownerId, category: recoveredCategory, createdAt: Date.now() });
                ticketData = await ticketStore.getTicket(interaction.channelId);
                logger.debug(`[RECOVERY] Ticket ${interaction.channelId} récupéré en DB avec ownerId ${ownerId}, category ${recoveredCategory}`);
            } catch (e) { console.error("Erreur sauvegarde tickets DB (recovery)", e); }
        }
    }

    const channel = interaction.channel || await interaction.guild.channels.fetch(interaction.channelId).catch(() => null);
    if (!channel) return;

    const cat = (ticketData && ticketCategories) ? ticketCategories[ticketData.category] : null;

    // Retrait des accès
    if (ticketData) {
        try {
            if (ticketData.owner_id) await channel.permissionOverwrites.delete(ticketData.owner_id);
            if (ticketData.claimed_by) await channel.permissionOverwrites.delete(ticketData.claimed_by);
        } catch (e) {}
    }

    // Retrait des rôles configurés
    const rolesToRemoveOnClose = cat?.removeRoleOnClose || [];
    if (Array.isArray(rolesToRemoveOnClose)) {
        for (const roleId of rolesToRemoveOnClose) {
            if (!roleId) continue;
            try { await channel.permissionOverwrites.delete(roleId); } 
            catch (e) { console.error(`[Fermeture] Erreur retrait rôle ${roleId}:`, e.message); }
        }
    }

    const member = interaction.member || interaction.guild?.members.cache.get(interaction.user.id);
    const closeMsg = `🔒 **${member ? member.displayName : interaction.user.username}** a fermé le ticket.`;
    try {
        if (interaction.deferred || interaction.replied) {
            await interaction.editReply({ content: closeMsg });
        } else {
            await interaction.reply({ content: closeMsg });
        }
    } catch (e) {
        try { await channel.send(closeMsg); } catch (err) { console.error("Erreur envoi message fermeture ticket:", err); }
    }

    // Déplacement vers les archives
    if (ticketSettings?.closeCategory) {
        try { await channel.setParent(ticketSettings.closeCategory, { lockPermissions: false }); } 
        catch (e) { console.error("Erreur lors du déplacement du ticket vers les archives:", e); }
    }

    if (ticketData) {
        try { await ticketStore.updateTicket(interaction.channelId, { isClosed: 1 }); } 
        catch(e) { console.error("Erreur maj tickets DB (close)", e); }
    }

}

module.exports = { closeTicket };
