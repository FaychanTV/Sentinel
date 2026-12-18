// ─────────────────────────────────────────────────────────────────────────────
//  DÉPLOIEMENT REST DES COMMANDES SLASH — Architecture Multi-Instances
//  Commandes : /help (Public), /botconfig (Admin), /grantplan (Owner), /template
// ─────────────────────────────────────────────────────────────────────────────
'use strict';

const { REST, Routes } = require('discord.js');
const config = require('./src/config');
const { help } = require('./src/commands/help');
const { botconfig } = require('./src/commands/botconfig');
const { grantplan } = require('./src/commands/grantplan');
const { template } = require('./src/commands/template');
const {
  addTicketContextMenu,
  removeTicketContextMenu,
  addCommand,
  removeCommand
} = require('./src/commands/tickets/addRemove');
const {
  timeoutContextMenu,
  banContextMenu,
  moderationContextMenu
} = require('./src/commands/moderationContext');

const tokens = Array.isArray(config.tokens) && config.tokens.length > 0
  ? config.tokens
  : (config.token ? [config.token] : []);

if (tokens.length === 0) {
  console.error('❌ Erreur : Aucun token Discord trouvé dans la configuration (.env : DISCORD_TOKENS ou DISCORD_TOKEN).');
  process.exit(1);
}

const commands = [
  help.data.toJSON(),
  botconfig.data.toJSON(),
  grantplan.data.toJSON(),
  template.data.toJSON(),
  addCommand.data.toJSON(),
  removeCommand.data.toJSON(),
  addTicketContextMenu.data.toJSON(),
  removeTicketContextMenu.data.toJSON(),
  timeoutContextMenu.data.toJSON(),
  banContextMenu.data.toJSON(),
  moderationContextMenu.data.toJSON()
];

(async () => {
  try {
    console.log(`\n\x1b[36m=====================================================\x1b[0m`);
    console.log(`\x1b[1m🚀 DÉPLOIEMENT DES COMMANDES SLASH — ${tokens.length} INSTANCE(S)\x1b[0m`);
    console.log(`\x1b[36m=====================================================\x1b[0m\n`);
    const cmdNames = commands.map(c => c.name).join(', ');
    console.log(`🔄 Préparation de ${commands.length} commande(s) (${cmdNames})\n`);

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i];
      const rest = new REST({ version: '10' }).setToken(token);

      console.log(`▶ [Instance ${i + 1}/${tokens.length}] Connexion et identification de l'application...`);
      let clientId = config.clientId;
      try {
        const app = await rest.get(Routes.oauth2CurrentApplication());
        if (app && app.id) {
          clientId = app.id;
          console.log(`   🤖 Bot identifié : ${app.name} (Client ID: ${clientId})`);
        }
      } catch (err) {
        console.warn(`   ⚠️ Impossible d'identifier l'application via OAuth2 (${err.message}), fallback sur Client ID config.`);
      }

      if (!clientId) {
        console.error(`   ❌ Client ID introuvable pour l'instance ${i + 1}.`);
        continue;
      }

      // 1. Purge des commandes locales de guilde pour éliminer TOUT doublon
      if (config.serverId) {
        try {
          console.log(`   🧹 Purge des commandes de guilde locales sur le serveur (${config.serverId})...`);
          await rest.put(
            Routes.applicationGuildCommands(clientId, config.serverId),
            { body: [] }
          );
          console.log('   ✅ Commandes locales purgées (0 doublon) !');
        } catch (err) {
          console.warn(`   ⚠️ Échec purge commandes locales : ${err.message}`);
        }
      }

      // 2. Déploiement Global unique
      console.log('   🌐 Déploiement GLOBAL sur l\'ensemble des serveurs...');
      await rest.put(
        Routes.applicationCommands(clientId),
        { body: commands }
      );
      console.log(`   ✅ Commandes globales déployées avec succès pour ${clientId} !\n`);
    }

    console.log('\x1b[32m✨ Déploiement multi-instances terminé avec succès.\x1b[0m\n');
    process.exit(0);
  } catch (error) {
    console.error('❌ Erreur critique lors du déploiement :', error);
    process.exit(1);
  }
})();
