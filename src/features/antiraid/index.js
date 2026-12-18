// ─────────────────────────────────────────────────────────────────────────────
//  FEATURE : ANTI-RAID & DÉFENSE ACTIVE V2 — Index du Module
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const joinProtection = require('./joinProtection.service');
const captcha = require('./captcha.service');
const chatAndVoiceSpam = require('./chatAndVoiceSpam.service');
const antiNukeV2 = require('./antiNukeV2.service');
const crisisPanel = require('./crisisPanel.ui');
const antiRaidConfig = require('./antiRaidConfig.ui');

module.exports = {
  ...joinProtection,
  ...captcha,
  ...chatAndVoiceSpam,
  ...antiNukeV2,
  ...crisisPanel,
  ...antiRaidConfig
};
