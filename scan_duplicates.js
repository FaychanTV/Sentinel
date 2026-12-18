const fs = require('fs');
const path = require('path');

function walk(dir) {
  let results = [];
  const list = fs.readdirSync(dir);
  for (const file of list) {
    const fullPath = path.join(dir, file);
    const stat = fs.statSync(fullPath);
    if (stat && stat.isDirectory()) {
      if (!fullPath.includes('node_modules') && !fullPath.includes('.git')) {
        results = results.concat(walk(fullPath));
      }
    } else if (file.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

const files = walk(path.join(__dirname, 'src'));
const duplicateIssues = [];

for (const f of files) {
  const content = fs.readFileSync(f, 'utf8');

  // Match new ActionRowBuilder().addComponents(...)
  const rowRegex = /new\s+ActionRowBuilder\(\)[\s\S]*?\.addComponents\([\s\S]*?\);/g;
  let match;
  while ((match = rowRegex.exec(content)) !== null) {
    const snippet = match[0];
    const idMatches = [...snippet.matchAll(/\.setCustomId\(\s*(['"`])(.*?)\1\s*\)/g)].map(m => m[2]);
    const seen = new Set();
    for (const id of idMatches) {
      if (seen.has(id)) {
        duplicateIssues.push({
          file: path.relative(__dirname, f),
          duplicateId: id,
          allIds: idMatches
        });
      }
      seen.add(id);
    }
  }
}

console.log('Duplicate custom_id issues found:', JSON.stringify(duplicateIssues, null, 2));
