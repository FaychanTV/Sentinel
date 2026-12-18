// ─────────────────────────────────────────────────────────────────────────────
//  COMMANDE PREFIX : +help / !help
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { generateHelpPayload } = require('../../commands/help');

module.exports = {
  name: 'help',
  aliases: ['aide', 'h'],
  description: 'Affiche le guide d\'aide et la liste des commandes de Sentinel',
  async execute(message, args, client) {
    const payload = generateHelpPayload(message.guild, message.member);
    const { convertV2PayloadForTextMessage } = require('../../events/messageCreate');
    const textPayload = convertV2PayloadForTextMessage(payload);
    return await message.reply(textPayload).catch(() => message.channel.send(textPayload));
  }
};
