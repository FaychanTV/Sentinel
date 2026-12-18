// ─────────────────────────────────────────────────────────────────────────────
//  INTERACTIVE AUTOROLES SERVICE — Gestionnaire des clics boutons et sélecteurs
//  pour les panneaux de règlement et de sélection de rôles
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { MessageFlags } = require('discord.js');
const { getInteractivePanelById, getInteractivePanelByMessageId, getRulesPanel } = require('../../data/autoroles.db');
const roleQueue = require('../../utils/roleQueue');
const logger = require('../../utils/logger');
const { syncMemberVoiceChannels } = require('../../utils/roleVoiceSync');

/**
 * Gère l'interaction du clic sur le bouton de validation du règlement
 * customId format : reglement_btn_accept ou reglement_btn_accept_{panelId}
 * 
 * @param {import('discord.js').ButtonInteraction} interaction 
 */
async function handleReglementButton(interaction) {
  const { customId, member, guild } = interaction;
  logger.info(`[Règlement] Clic de validation reçu par ${member.user.tag} (${member.id}) sur ${guild.name}`);

  let panel = null;
  const parts = customId.split('_');
  if (parts.length >= 4 && parts[3]) {
    panel = await getInteractivePanelById(parts[3]);
  }
  if (!panel && interaction.message) {
    panel = await getInteractivePanelByMessageId(interaction.message.id);
  }
  if (!panel) {
    panel = await getRulesPanel(guild.id);
  }

  const roleIds = panel?.options?.[0]?.role_ids || [];
  if (roleIds.length === 0) {
    return await interaction.reply({
      content: '✅ **Règlement validé !** Merci d\'avoir pris connaissance des règles du serveur.',
      flags: MessageFlags.Ephemeral
    });
  }

  const botMember = guild.members.me;
  const rolesToAdd = [];
  const missingHierarchy = [];

  for (const rid of roleIds) {
    const role = guild.roles.cache.get(rid);
    if (!role) continue;

    if (role.position >= botMember.roles.highest.position) {
      missingHierarchy.push(role.name);
      continue;
    }

    if (!member.roles.cache.has(role.id)) {
      rolesToAdd.push(role);
    }
  }

  if (missingHierarchy.length > 0) {
    logger.warn(`[Règlement] Impossible d'attribuer certains rôles supérieurs au bot : ${missingHierarchy.join(', ')}`);
  }

  if (rolesToAdd.length === 0) {
    return await interaction.reply({
      content: 'ℹ️ **Vous avez déjà validé le règlement.** Tous les rôles associés vous ont déjà été attribués !',
      flags: MessageFlags.Ephemeral
    });
  }

  // Attribution via la file d'attente globale anti rate-limit
  await roleQueue.addRoles(member, rolesToAdd, 'Validation du Règlement');

  // Synchronisation des salons vocaux si configuré
  try {
    await syncMemberVoiceChannels(member);
  } catch (err) {
    logger.warn(`[Règlement] Erreur syncMemberVoiceChannels pour ${member.user.tag} :`, err.message);
  }

  const rolesMention = rolesToAdd.map(r => `<@&${r.id}>`).join(', ');
  return await interaction.reply({
    content: `✅ **Règlement accepté avec succès !**\nMerci de respecter les règles du serveur. Vos accès ont été débloqués :\n${rolesMention}`,
    flags: MessageFlags.Ephemeral
  });
}

/**
 * Gère l'interaction d'un clic sur un bouton d'auto-rôle interactif
 * customId format : autorole_btn_{panelId}_{optionId}
 * 
 * @param {import('discord.js').ButtonInteraction} interaction 
 */
async function handleInteractiveButton(interaction) {
  const { customId, member, guild } = interaction;

  if (customId.startsWith('reglement_btn_accept') || customId.endsWith('_accept')) {
    return await handleReglementButton(interaction);
  }

  const parts = customId.replace('autorole_btn_', '').split('_');
  const panelId = parts[0];
  const optionId = parts.slice(1).join('_');

  logger.info(`[AutoRoleInteractif] Clic bouton reçu sur panneau #${panelId} (opt: ${optionId}) par ${member.user.tag} sur ${guild.name}`);

  let panel = await getInteractivePanelById(panelId);
  if (!panel && interaction.message) {
    panel = await getInteractivePanelByMessageId(interaction.message.id);
  }

  if (!panel) {
    return await interaction.reply({
      content: '❌ Ce panneau de configuration de rôles n\'existe plus ou n\'a pas été retrouvé en base de données.',
      flags: MessageFlags.Ephemeral
    });
  }

  const option = panel.options?.find(o => String(o.id) === String(optionId));
  if (!option || !option.role_ids || option.role_ids.length === 0) {
    return await interaction.reply({
      content: '❌ Aucune attribution de rôle n\'est associée à cette option.',
      flags: MessageFlags.Ephemeral
    });
  }

  const botMember = guild.members.me;
  const addedNames = [];
  const removedNames = [];
  const errorNames = [];

  for (const roleId of option.role_ids) {
    const role = guild.roles.cache.get(roleId);
    if (!role) {
      errorNames.push(`\`${roleId}\` *(inconnu)*`);
      continue;
    }

    // Vérification de la hiérarchie des rôles
    if (role.position >= botMember.roles.highest.position) {
      logger.warn(`[AutoRoleInteractif] Rôle "${role.name}" supérieur ou égal au rôle du bot sur ${guild.name}. Impossible de modifier.`);
      errorNames.push(`**${role.name}** *(permissions insuffisantes)*`);
      continue;
    }

    if (member.roles.cache.has(role.id)) {
      // Retrait du rôle
      const ok = await roleQueue.removeRole(member, role, `Auto-Role Interactif (Panneau #${panelId})`);
      if (ok) removedNames.push(role.name);
      else errorNames.push(role.name);
    } else {
      // Attribution du rôle
      const ok = await roleQueue.addRole(member, role, `Auto-Role Interactif (Panneau #${panelId})`);
      if (ok) addedNames.push(role.name);
      else errorNames.push(role.name);
    }
  }

  // Construction du message de confirmation éphémère
  const responseParts = [];
  if (addedNames.length > 0) {
    responseParts.push(`✅ **Rôle(s) attribué(s) :** ${addedNames.map(n => `\`${n}\``).join(', ')}`);
  }
  if (removedNames.length > 0) {
    responseParts.push(`➖ **Rôle(s) retiré(s) :** ${removedNames.map(n => `\`${n}\``).join(', ')}`);
  }
  if (errorNames.length > 0) {
    responseParts.push(`⚠️ **Erreur sur certains rôles :** ${errorNames.join(', ')}`);
  }

  const finalMessage = responseParts.join('\n') || 'ℹ️ Aucune modification de rôle effectuée.';

  return await interaction.reply({
    content: finalMessage,
    flags: MessageFlags.Ephemeral
  });
}

/**
 * Gère l'interaction d'une sélection dans un menu déroulant d'auto-rôle interactif
 * customId format : autorole_select_{panelId}
 * 
 * @param {import('discord.js').StringSelectMenuInteraction} interaction 
 */
async function handleInteractiveSelect(interaction) {
  const { customId, member, guild, values } = interaction;
  const panelId = customId.replace('autorole_select_', '');

  logger.info(`[AutoRoleInteractif] Sélection menu déroulant reçue sur panneau #${panelId} (valeurs: [${values.join(', ')}]) par ${member.user.tag} sur ${guild.name}`);

  let panel = await getInteractivePanelById(panelId);
  if (!panel && interaction.message) {
    panel = await getInteractivePanelByMessageId(interaction.message.id);
  }

  if (!panel) {
    return await interaction.reply({
      content: '❌ Ce panneau de configuration de rôles n\'existe plus ou n\'a pas été retrouvé en base de données.',
      flags: MessageFlags.Ephemeral
    });
  }

  const botMember = guild.members.me;
  const addedNames = [];
  const removedNames = [];
  const errorNames = [];

  // Rassembler tous les rôles gérés par ce panneau
  const allPanelOptions = panel.options || [];
  const selectedOptionIds = new Set(values);

  for (const option of allPanelOptions) {
    const isSelected = selectedOptionIds.has(String(option.id));
    for (const roleId of (option.role_ids || [])) {
      const role = guild.roles.cache.get(roleId);
      if (!role) continue;

      if (role.position >= botMember.roles.highest.position) {
        errorNames.push(`**${role.name}** *(permissions insuffisantes)*`);
        continue;
      }

      const hasRole = member.roles.cache.has(role.id);

      if (isSelected && !hasRole) {
        const ok = await roleQueue.addRole(member, role, `Auto-Role Menu (Panneau #${panelId})`);
        if (ok) addedNames.push(role.name);
      } else if (!isSelected && hasRole) {
        const ok = await roleQueue.removeRole(member, role, `Auto-Role Menu Décoché (Panneau #${panelId})`);
        if (ok) removedNames.push(role.name);
      }
    }
  }

  const responseParts = [];
  if (addedNames.length > 0) {
    responseParts.push(`✅ **Rôle(s) attribué(s) :** ${addedNames.map(n => `\`${n}\``).join(', ')}`);
  }
  if (removedNames.length > 0) {
    responseParts.push(`➖ **Rôle(s) retiré(s) :** ${removedNames.map(n => `\`${n}\``).join(', ')}`);
  }
  if (errorNames.length > 0) {
    responseParts.push(`⚠️ **Erreur hiérarchie :** ${errorNames.join(', ')}`);
  }

  const finalMessage = responseParts.join('\n') || 'ℹ️ Vos rôles sont déjà à jour selon vos sélections.';

  return await interaction.reply({
    content: finalMessage,
    flags: MessageFlags.Ephemeral
  });
}

module.exports = {
  handleReglementButton,
  handleInteractiveButton,
  handleInteractiveSelect
};
