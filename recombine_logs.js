// ─────────────────────────────────────────────────────────────────────────────
//  SCRIPT DE RECOMBINAISON DES LOGS HISTORIQUES
//  Fusionne tous les fichiers de logs entre Septembre et le 15/10/2026 en 1 seul fichier
//  Usage : node recombine_logs.js [--dry-run] [--archive] [--delete] [--start YYYY-MM-DD] [--end YYYY-MM-DD]
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const fs = require('fs');
const path = require('path');

const LOGS_BASE_DIR = path.resolve(__dirname, 'logs');
const ARCHIVES_DIR  = path.resolve(LOGS_BASE_DIR, 'archives');

// Parsing des arguments CLI
const args = process.argv.slice(2);
const isDryRun  = args.includes('--dry-run');
const doDelete  = args.includes('--delete');
const doArchive = args.includes('--archive');

function getArgValue(flag) {
  const index = args.indexOf(flag);
  return (index !== -1 && args[index + 1]) ? args[index + 1] : null;
}

const startDateStr = getArgValue('--start') || '2026-09-01';
const endDateStr   = getArgValue('--end')   || '2026-10-15';
const customOut    = getArgValue('--out');

const defaultOutFile = path.join(ARCHIVES_DIR, `LOGS_recombine_${startDateStr}_au_${endDateStr}.log`);
const outputFile     = customOut ? path.resolve(customOut) : defaultOutFile;

/**
 * Recherche récursive de tous les fichiers .log
 */
function findAllLogFiles(dir) {
  let results = [];
  if (!fs.existsSync(dir)) return results;

  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      // Ignorer le dossier d'archives lui-même pour ne pas s'auto-inclure
      if (entry.name === 'archives') continue;
      results = results.concat(findAllLogFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith('.log')) {
      results.push(fullPath);
    }
  }
  return results;
}

async function run() {
  console.log('\n\x1b[36;1m======================================================================\x1b[0m');
  console.log('\x1b[36;1m      🔄 SENTINEL — RECOMBINAISON DES LOGS HISTORIQUES               \x1b[0m');
  console.log('\x1b[36;1m======================================================================\x1b[0m\n');

  console.log(`📅 Période cible       : \x1b[33m${startDateStr}\x1b[0m au \x1b[33m${endDateStr}\x1b[0m`);
  console.log(`📂 Dossier source      : ${LOGS_BASE_DIR}`);
  console.log(`📄 Fichier de sortie   : \x1b[32m${outputFile}\x1b[0m`);
  if (isDryRun)  console.log(`🔍 Mode                : \x1b[35m--dry-run (Simulation seule)\x1b[0m`);
  if (doDelete)  console.log(`⚠️ Option suppression  : \x1b[31m--delete (Suppression des originaux après fusion)\x1b[0m`);
  if (doArchive) console.log(`📦 Option archivage    : \x1b[34m--archive (Déplacement des originaux dans archives/anciens/)\x1b[0m`);
  console.log('');

  // 1. Recherche et filtrage chronologique
  const allFiles = findAllLogFiles(LOGS_BASE_DIR);
  const targetFiles = [];

  for (const filePath of allFiles) {
    const base = path.basename(filePath);
    // Format attendu : LOGS-YYYY-MM-DD_HH-mm.log
    const match = base.match(/^LOGS-(\d{4})-(\d{2})-(\d{2})_(\d{2})-(\d{2})\.log$/);
    if (!match) continue;

    const [_, y, m, d, hh, mm] = match;
    const fileDateStr = `${y}-${m}-${d}`;

    if (fileDateStr >= startDateStr && fileDateStr <= endDateStr) {
      const stat = fs.statSync(filePath);
      targetFiles.push({
        path: filePath,
        name: base,
        dateStr: fileDateStr,
        timeStr: `${hh}:${mm}`,
        sortKey: `${fileDateStr}_${hh}-${mm}`,
        size: stat.size
      });
    }
  }

  // Tri chronologique strict (du plus ancien au plus récent)
  targetFiles.sort((a, b) => a.sortKey.localeCompare(b.sortKey));

  if (targetFiles.length === 0) {
    console.log('⚠️ Aucun fichier de log trouvé correspondant à la période spécifiée.');
    return;
  }

  const totalBytes = targetFiles.reduce((acc, f) => acc + f.size, 0);
  console.log(`✅ \x1b[32m${targetFiles.length} fichiers trouvés\x1b[0m représentant \x1b[33m${(totalBytes / 1024 / 1024).toFixed(2)} MB\x1b[0m de logs.\n`);

  targetFiles.forEach((f, idx) => {
    const sizeKb = (f.size / 1024).toFixed(1).padStart(7, ' ');
    console.log(`  [${String(idx + 1).padStart(2, '0')}/${targetFiles.length}] ${f.name} (${sizeKb} KB) — Date: ${f.dateStr} ${f.timeStr}`);
  });

  if (isDryRun) {
    console.log('\n\x1b[35m[Simulation terminée]\x1b[0m Aucun fichier n\'a été modifié. Relancez sans --dry-run pour exécuter la recombinaison.\n');
    return;
  }

  // 2. Préparation du dossier de destination
  const outDir = path.dirname(outputFile);
  if (!fs.existsSync(outDir)) {
    fs.mkdirSync(outDir, { recursive: true });
  }

  // S'assurer que le fichier de sortie est vide ou réinitialisé
  fs.writeFileSync(outputFile, '', 'utf8');

  // En-tête global du fichier combiné
  const headerGlobal =
    `====================================================================================================\n` +
    `  SENTINEL — ARCHIVE COMBINÉE DE LOGS SYSTÈME\n` +
    `  Période couverte : Du ${startDateStr} au ${endDateStr}\n` +
    `  Nombre de sessions/fichiers fusionnés : ${targetFiles.length}\n` +
    `  Date de génération : ${new Date().toLocaleString('fr-FR')}\n` +
    `====================================================================================================\n\n`;

  fs.appendFileSync(outputFile, headerGlobal, 'utf8');

  // 3. Fusion chronologique
  console.log('\n⏳ Fusion des fichiers en cours...');
  let mergedLinesCount = 0;

  for (let i = 0; i < targetFiles.length; i++) {
    const file = targetFiles[i];
    const content = fs.readFileSync(file.path, 'utf8');
    const lines = content.split('\n');
    mergedLinesCount += lines.length;

    const fileHeader =
      `\n----------------------------------------------------------------------------------------------------\n` +
      `>>> [SESSION ${i + 1}/${targetFiles.length}] Source : ${file.name} | Date : ${file.dateStr} à ${file.timeStr}\n` +
      `----------------------------------------------------------------------------------------------------\n`;

    fs.appendFileSync(outputFile, fileHeader, 'utf8');
    fs.appendFileSync(outputFile, content.trimEnd() + '\n', 'utf8');
  }

  const finalStat = fs.statSync(outputFile);
  console.log('\n\x1b[32;1m🎉 Recombinaison terminée avec succès !\x1b[0m');
  console.log(`📄 Fichier généré       : \x1b[32m${outputFile}\x1b[0m`);
  console.log(`📊 Taille finale        : \x1b[33m${(finalStat.size / 1024 / 1024).toFixed(2)} MB\x1b[0m`);
  console.log(`📑 Total lignes de logs : \x1b[36m${mergedLinesCount.toLocaleString('fr-FR')}\x1b[0m`);

  // 4. Gestion des fichiers d'origine (Optionnel : --archive ou --delete)
  if (doArchive) {
    const backupDir = path.join(ARCHIVES_DIR, `anciens_logs_${startDateStr}_au_${endDateStr}`);
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    console.log(`\n📦 Déplacement des ${targetFiles.length} fichiers d'origine vers : ${backupDir}`);
    for (const f of targetFiles) {
      const dest = path.join(backupDir, f.name);
      fs.renameSync(f.path, dest);
    }
    console.log('✅ Déplacement terminé avec succès.');
  } else if (doDelete) {
    console.log(`\n🗑️ Suppression des ${targetFiles.length} fichiers d'origine...`);
    for (const f of targetFiles) {
      fs.unlinkSync(f.path);
    }
    console.log('✅ Anciens fichiers supprimés avec succès.');
  } else {
    console.log('\n\x1b[33m💡 Note :\x1b[0m Les fichiers d\'origine ont été conservés.');
    console.log('  Pour les archiver dans un sous-dossier : relancez avec \x1b[36m--archive\x1b[0m');
    console.log('  Pour les supprimer après fusion        : relancez avec \x1b[31m--delete\x1b[0m\n');
  }
}

run().catch(err => {
  console.error('\x1b[31m❌ Erreur critique lors de la recombinaison :\x1b[0m', err);
  process.exit(1);
});
