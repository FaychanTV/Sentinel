'use strict';

const generators = require('./generators');
const handlers = require('./handlers');
require('./botconfigRouter');

module.exports = {
  ...generators,
  ...handlers
};
