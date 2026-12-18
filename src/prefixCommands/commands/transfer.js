// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +transfer — Copie d'emojis et de sons entre serveurs
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  PermissionFlagsBits,
  StringSelectMenuBuilder
} = require('discord.js');

const PAGE_SIZE = 25;
const SELECT_TIMEOUT_MS = 120000;
const MAX_SOUNDBOARD_FILE_SIZE = 512 * 1024;
const EXPRESSION_PERMISSIONS = [
  PermissionFlagsBits.CreateGuildExpressions,
  PermissionFlagsBits.ManageGuildExpressions
].filter(Boolean);

function canManageExpressions(member) {
  return Boolean(member?.permissions?.has(PermissionFlagsBits.Administrator) ||
    EXPRESSION_PERMISSIONS.some(permission => member?.permissions?.has(permission)));
}

function buildGuildSelectionRows(guilds, page, step) {
  const pageCount = Math.ceil(guilds.length / PAGE_SIZE);
  const pageGuilds = guilds.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selectRow = new ActionRowBuilder().addComponents(
    new StringSelectMenuBuilder()
      .setCustomId(`transfer:${step}:select`)
      .setPlaceholder('Choisissez un serveur')
      .addOptions(pageGuilds.map(guild => ({
        label: (guild.name || 'Serveur sans nom').slice(0, 100),
        value: guild.id,
        description: `ID : ${guild.id}`
      })))
  );

  const rows = [selectRow];
  if (pageCount > 1) {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`transfer:${step}:previous`)
        .setLabel('Précédent')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === 0),
      new ButtonBuilder()
        .setCustomId(`transfer:${step}:next`)
        .setLabel('Suivant')
        .setStyle(ButtonStyle.Secondary)
        .setDisabled(page === pageCount - 1),
      new ButtonBuilder()
        .setCustomId(`transfer:${step}:cancel`)
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Danger)
    ));
  } else {
    rows.push(new ActionRowBuilder().addComponents(
      new ButtonBuilder()
        .setCustomId(`transfer:${step}:cancel`)
        .setLabel('Annuler')
        .setStyle(ButtonStyle.Danger)
    ));
  }
  return rows;
}

async function selectGuild(promptChannel, userId, guilds, step, promptText) {
  let page = 0;
  const prompt = await promptChannel.send({
    content: `${promptText}\n*Page 1/${Math.ceil(guilds.length / PAGE_SIZE)}*`,
    components: buildGuildSelectionRows(guilds, page, step)
  });
  const deadline = Date.now() + SELECT_TIMEOUT_MS;

  while (Date.now() < deadline) {
    let interaction;
    try {
      interaction = await prompt.awaitMessageComponent({
        filter: component =>
          component.user.id === userId &&
          component.customId.startsWith(`transfer:${step}:`),
        time: deadline - Date.now()
      });
    } catch {
      await prompt.edit({ content: '⌛ Sélection expirée. Relancez `+transfer` pour recommencer.', components: [] }).catch(() => {});
      return null;
    }

    if (interaction.customId === `transfer:${step}:select`) {
      const selectedGuild = guilds.find(guild => guild.id === interaction.values[0]);
      await interaction.update({
        content: selectedGuild ? `✅ Serveur sélectionné : **${selectedGuild.name}**` : '❌ Serveur introuvable.',
        components: []
      });
      return selectedGuild || null;
    }

    if (interaction.customId === `transfer:${step}:cancel`) {
      await interaction.update({ content: '❌ Transfert annulé.', components: [] });
      return null;
    }

    const pageCount = Math.ceil(guilds.length / PAGE_SIZE);
    if (interaction.customId === `transfer:${step}:next`) page = Math.min(page + 1, pageCount - 1);
    if (interaction.customId === `transfer:${step}:previous`) page = Math.max(page - 1, 0);

    await interaction.update({
      content: `${promptText}\n*Page ${page + 1}/${pageCount}*`,
      components: buildGuildSelectionRows(guilds, page, step)
    });
  }

  return null;
}

function findMatchingEmoji(emoji, targetEmojis) {
  if (!emoji?.id) return { emojiName: emoji?.name };
  const matchingEmoji = targetEmojis.find(
    target => target.name.toLowerCase() === emoji.name?.toLowerCase()
  );
  return matchingEmoji ? { emojiId: matchingEmoji.id } : {};
}

async function copyEmojis(sourceGuild, targetGuild, onProgress) {
  const sourceEmojis = await sourceGuild.emojis.fetch();
  const targetEmojis = await targetGuild.emojis.fetch();
  const targetNames = new Set([...targetEmojis.values()].map(emoji => emoji.name.toLowerCase()));
  const result = { copied: 0, skipped: 0, failed: [] };

  for (const emoji of sourceEmojis.values()) {
    if (emoji.managed || targetNames.has(emoji.name.toLowerCase())) {
      result.skipped++;
    } else {
      try {
        await targetGuild.emojis.create({
          attachment: emoji.imageURL({ extension: emoji.animated ? 'gif' : 'png', size: 1024 }),
          name: emoji.name,
          reason: `Copie demandée par ${sourceGuild.name} vers ${targetGuild.name}`
        });
        targetNames.add(emoji.name.toLowerCase());
        result.copied++;
      } catch (error) {
        result.failed.push(`${emoji.name}: ${error.message}`);
      }
    }
    await onProgress();
  }

  return result;
}

async function copySoundboardSounds(sourceGuild, targetGuild, onProgress) {
  const sourceSounds = await sourceGuild.soundboardSounds.fetch();
  const targetSounds = await targetGuild.soundboardSounds.fetch();
  const targetNames = new Set([...targetSounds.values()].map(sound => sound.name.toLowerCase()));
  const targetEmojis = await targetGuild.emojis.fetch();
  const result = { copied: 0, skipped: 0, failed: [] };

  for (const sound of sourceSounds.values()) {
    if (!sound.available || targetNames.has(sound.name.toLowerCase())) {
      result.skipped++;
    } else {
      try {
        const response = await fetch(sound.url);
        if (!response.ok) throw new Error(`Téléchargement audio HTTP ${response.status}`);
        const buffer = Buffer.from(await response.arrayBuffer());
        if (buffer.length > MAX_SOUNDBOARD_FILE_SIZE) {
          result.failed.push(`${sound.name}: fichier supérieur à 512 Ko`);
          await onProgress();
          continue;
        }

        const emojiOptions = findMatchingEmoji(sound.emoji, [...targetEmojis.values()]);
        await targetGuild.soundboardSounds.create({
          file: buffer,
          contentType: response.headers.get('content-type')?.split(';')[0] || 'audio/mpeg',
          name: sound.name,
          volume: sound.volume ?? 1,
          ...emojiOptions,
          reason: `Copie demandée par ${sourceGuild.name} vers ${targetGuild.name}`
        });
        targetNames.add(sound.name.toLowerCase());
        result.copied++;
      } catch (error) {
        result.failed.push(`${sound.name}: ${error.message}`);
      }
    }
    await onProgress();
  }

  return result;
}

function formatResult(label, result) {
  const failures = result.failed.length
    ? `\n> Échecs : ${result.failed.slice(0, 5).map(failure => failure.slice(0, 120)).join(' • ')}${result.failed.length > 5 ? ` • +${result.failed.length - 5} autre(s)` : ''}`
    : '';
  return `**${label}** : ${result.copied} copié(s), ${result.skipped} ignoré(s), ${result.failed.length} échec(s)${failures}`;
}

module.exports = {
  name: 'transfer',
  aliases: [],
  description: 'Copie les emojis personnalisés et les sons de soundboard entre deux serveurs',

  async execute(message, args, client) {
    if (!message.guild) return message.reply('❌ Cette commande doit être utilisée dans un serveur.');

    const eligibleGuilds = [...client.guilds.cache.values()]
      .filter(guild => canManageExpressions(guild.members.cache.get(message.author.id)))
      .sort((a, b) => a.name.localeCompare(b.name));

    if (eligibleGuilds.length < 2) {
      return message.reply('❌ Il faut être présent avec la permission **Gérer les expressions** dans au moins deux serveurs où Sentinel est installé.');
    }

    const privateChannel = await message.author.createDM().catch(() => null);
    if (!privateChannel) {
      return message.reply('❌ Je ne peux pas t’envoyer le menu en message privé. Autorise les MP du serveur puis relance `+transfer`.');
    }

    try {
      await privateChannel.send('🔐 Sélection privée des serveurs pour `+transfer`.');
    } catch {
      return message.reply('❌ Je ne peux pas t’envoyer le menu en message privé. Autorise les MP du serveur puis relance `+transfer`.');
    }

    await message.reply('📬 Je t’ai envoyé en message privé les menus de sélection des serveurs.');
    const userId = message.author.id;
    const sourceGuild = await selectGuild(privateChannel, userId, eligibleGuilds, 'source', '📤 **Choisissez le serveur source.**');
    if (!sourceGuild) return;

    const targetChoices = eligibleGuilds.filter(guild => guild.id !== sourceGuild.id);
    const targetGuild = await selectGuild(privateChannel, userId, targetChoices, 'target', '📥 **Choisissez le serveur destination.**');
    if (!targetGuild) return;

    const sourceMember = await sourceGuild.members.fetch(message.author.id).catch(() => null);
    const targetMember = await targetGuild.members.fetch(message.author.id).catch(() => null);
    if (!canManageExpressions(sourceMember) || !canManageExpressions(targetMember)) {
      return privateChannel.send('❌ Vous devez avoir la permission **Gérer les expressions** dans les deux serveurs sélectionnés.');
    }

    const botMember = targetGuild.members.me || await targetGuild.members.fetchMe().catch(() => null);
    if (!canManageExpressions(botMember)) {
      return privateChannel.send(`❌ Sentinel n'a pas la permission **Gérer les expressions** sur **${targetGuild.name}**.`);
    }

    const status = await privateChannel.send(
      `⏳ Copie de **${sourceGuild.name}** vers **${targetGuild.name}** en cours...`
    );
    let processed = 0;
    const updateProgress = async () => {
      processed++;
      if (processed % 5 === 0) {
        await status.edit(
          `⏳ Copie en cours : **${processed}** élément(s) traité(s) de **${sourceGuild.name}** vers **${targetGuild.name}**...`
        ).catch(() => {});
      }
    };

    const emojis = await copyEmojis(sourceGuild, targetGuild, updateProgress)
      .catch(error => ({ copied: 0, skipped: 0, failed: [`Lecture des emojis impossible: ${error.message}`] }));
    const sounds = await copySoundboardSounds(sourceGuild, targetGuild, updateProgress)
      .catch(error => ({ copied: 0, skipped: 0, failed: [`Lecture des sons impossible: ${error.message}`] }));

    await status.edit(
      `✅ Copie terminée de **${sourceGuild.name}** vers **${targetGuild.name}**.\n` +
      `${formatResult('Emojis', emojis)}\n${formatResult('Soundboard', sounds)}`
    );
  }
};
