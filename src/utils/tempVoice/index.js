const presetDb = require('./presetDb');
const panelEmbed = require('./panelEmbed');
const activeChannels = require('./activeChannels');
const panelHandlers = require('./panelHandlers');
const waitingRoom = require('./waitingRoom');

module.exports = {
  ...presetDb,
  ...panelEmbed,
  ...activeChannels,
  ...panelHandlers,
  ...waitingRoom
};
