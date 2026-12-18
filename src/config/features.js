// -----------------------------------------------------------------------------
//  FEATURE FLAGS LOADER
//  Lit features.json a la racine et expose une API simple :
//    isEnabled('jobs.statChannelsCron')  => true | false
//    printTree()                         => affiche l arborescence dans la console
// -----------------------------------------------------------------------------
'use strict';

const fs   = require('fs');
const path = require('path');

const PRIMARY_FEATURES_PATH = path.join(__dirname, '..', '..', 'json', 'features.json');
const FALLBACK_FEATURES_PATH = path.join(__dirname, '..', '..', 'features.json');
const FEATURES_PATH = fs.existsSync(PRIMARY_FEATURES_PATH) ? PRIMARY_FEATURES_PATH : FALLBACK_FEATURES_PATH;

let features = {};

try {
  const raw = fs.readFileSync(FEATURES_PATH, 'utf8');
  features = JSON.parse(raw);
  // Supprimer les cles de meta
  delete features._comment;
  delete features._version;
} catch (err) {
  console.error('[FeatureFlags] ❌ Impossible de lire features.json :', err.message);
  console.error('[FeatureFlags] ⚠️  Tous les modules seront consideres comme ACTIFS par defaut.');
}

// ── API publique ──────────────────────────────────────────────────────────────

/**
 * Verifie si un module est actif.
 * @param {string} dotPath  ex: 'jobs.statChannelsCron'
 * @param {boolean} [defaultVal=true]  valeur si la cle est absente
 * @returns {boolean}
 */
function isEnabled(dotPath, defaultVal = true) {
  const parts = dotPath.split('.');
  let node = features;
  for (const p of parts) {
    if (node == null || typeof node !== 'object') return defaultVal;
    node = node[p];
  }
  if (typeof node !== 'boolean') return defaultVal;
  return node;
}

/**
 * Retourne toutes les features (objet plat ou imbriqué).
 */
function getAll() {
  return features;
}

// ── Affichage en arborescence ─────────────────────────────────────────────────

const COLORS = {
  reset:   '\x1b[0m',
  cyan:    '\x1b[36m',
  bold:    '\x1b[1m',
  green:   '\x1b[32m',
  red:     '\x1b[31m',
  yellow:  '\x1b[33m',
  dim:     '\x1b[2m',
  magenta: '\x1b[35m',
};

const CATEGORY_ICONS = {
  system:   '⚙️ ',
  database: '💾',
  network:  '🌐',
  jobs:     '⏱️ ',
  server:   '🚀',
  features: '✨',
};

function printTree() {
  const categories = Object.keys(features);
  const totalModules = categories.reduce((acc, cat) => acc + Object.keys(features[cat]).length, 0);
  const activeModules = categories.reduce((acc, cat) =>
    acc + Object.values(features[cat]).filter(Boolean).length, 0);

  console.log(`\n${COLORS.bold}${COLORS.cyan}┌─────────────────────────────────────────────┐${COLORS.reset}`);
  console.log(`${COLORS.bold}${COLORS.cyan}│        🧩  FEATURE FLAGS — SENTINEL         │${COLORS.reset}`);
  console.log(`${COLORS.bold}${COLORS.cyan}└─────────────────────────────────────────────┘${COLORS.reset}`);

  categories.forEach((category, ci) => {
    const modules  = features[category];
    const keys     = Object.keys(modules);
    const isLastCat = ci === categories.length - 1;
    const catPrefix = isLastCat ? '└──' : '├──';
    const icon = CATEGORY_ICONS[category] || '📦';

    const activeCount = Object.values(modules).filter(Boolean).length;
    const catColor = activeCount === keys.length
      ? COLORS.cyan
      : activeCount === 0
        ? COLORS.red
        : COLORS.yellow;

    console.log(`${catColor}${catPrefix} ${icon} ${COLORS.bold}${category.toUpperCase()}${COLORS.reset}${COLORS.dim} (${activeCount}/${keys.length} actifs)${COLORS.reset}`);

    keys.forEach((mod, mi) => {
      const isLastMod  = mi === keys.length - 1;
      const treeBar    = isLastCat ? '    ' : '│   ';
      const modPrefix  = isLastMod ? '└── ' : '├── ';
      const enabled    = modules[mod];
      const statusIcon = enabled ? `${COLORS.green}●${COLORS.reset}` : `${COLORS.red}○${COLORS.reset}`;
      const label      = enabled
        ? `${COLORS.green}${mod}${COLORS.reset}`
        : `${COLORS.dim}${mod}${COLORS.reset}`;
      const badge      = enabled
        ? `${COLORS.green}[ON] ${COLORS.reset}`
        : `${COLORS.red}[OFF]${COLORS.reset}`;

      console.log(`${catColor}${treeBar}${COLORS.reset}${modPrefix}${statusIcon} ${label} ${badge}`);
    });
  });

  const pct = Math.round((activeModules / totalModules) * 100);
  const barFilled = Math.round(pct / 5);
  const bar = `${'█'.repeat(barFilled)}${'░'.repeat(20 - barFilled)}`;
  const barColor = pct === 100 ? COLORS.green : pct >= 50 ? COLORS.yellow : COLORS.red;

  console.log(`\n${barColor}  ${bar} ${pct}%${COLORS.reset} — ${activeModules}/${totalModules} modules actifs\n`);
}

module.exports = { isEnabled, getAll, printTree };
