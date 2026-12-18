const panelEmbed = require('./panelEmbed');
const handlers = require('./handlers');

module.exports = {
  ...panelEmbed,
  ...handlers
};
