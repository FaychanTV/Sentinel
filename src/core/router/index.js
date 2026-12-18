// ─────────────────────────────────────────────────────────────────────────────
//  INDEX ROUTER — Singleton du routeur de composants centralisé
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const ComponentRouter = require('./ComponentRouter');

const router = new ComponentRouter();

module.exports = router;
