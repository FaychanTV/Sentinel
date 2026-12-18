const express = require('express');
const fs = require('fs');
const path = require('path');
const { Events } = require('discord.js');
const logger = require('../utils/logger');
const { createClient } = require('../client');
const registerEvents = require('../events');
const loadCommands = require('../commands');
const { onClientReady } = require('../events/ready');
const { initNetworkWatcher } = require('../utils/networkWatcher');
const startDesignerJob = require('../jobs/designer-apply.job');
const { startStatChannelsCron } = require('../jobs/statChannelsCron');

const app = express();
app.use(express.json());

let localServerInstance = null;

/**
 * Lance l'API locale de contrôle
 * @param {Array} activeClients - Le tableau des clients Discord
 */
function startDashboardApi(activeClients) {
    if (localServerInstance) return localServerInstance;

    const PORT = 4000;
    const DISCORD_TOKEN_REGEX = /^[A-Za-z0-9_-]{24,30}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,40}$/;

    // Middleware de sécurité : Vérification IP locale et API Key si configurée
    app.use((req, res, next) => {
        const remoteIp = req.socket.remoteAddress;
        const isLocal = remoteIp === '127.0.0.1' || remoteIp === '::1' || remoteIp === '::ffff:127.0.0.1';
        if (!isLocal) {
            return res.status(403).json({ error: 'Accès interdit hors boucle locale' });
        }

        const requiredKey = process.env.DASHBOARD_API_KEY;
        if (requiredKey) {
            const authHeader = req.headers['authorization'] || req.headers['x-api-key'];
            const tokenProvided = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : authHeader;
            if (tokenProvided !== requiredKey) {
                return res.status(401).json({ error: 'Authentification requise pour l\'API Dashboard' });
            }
        }
        next();
    });

    // Route: Status des bots
    app.get('/status', (req, res) => {
        const statusList = activeClients.map((client) => {
            return {
                id: client.user ? client.user.id : 'N/A',
                tag: client.user ? client.user.tag : 'Connexion en cours...',
                readyAt: client.readyAt,
                guilds: client.guilds?.cache?.size || 0,
                ping: client.ws?.ping ?? -1,
                status: client.isReady() ? 'En ligne' : 'Déconnecté'
            };
        });
        res.json(statusList);
    });

    // Route: Ajouter un bot à chaud
    app.post('/add-bot', async (req, res) => {
        const rawToken = req.body?.token;
        if (!rawToken || typeof rawToken !== 'string') {
            return res.status(400).json({ error: 'Token manquant ou invalide' });
        }

        const token = rawToken.trim();

        // Sécurité SEC-05 : Validation stricte du format de token Discord (interdit CRLF et injection .env)
        if (!DISCORD_TOKEN_REGEX.test(token)) {
            logger.warn(`[Dashboard API] ⚠️ Format de token Discord invalide ou tentative d'injection détectée.`);
            return res.status(400).json({ error: 'Format de token Discord invalide.' });
        }

        // Vérifier si le token n'est pas déjà actif
        if (activeClients.some(c => c.token === token)) {
            return res.status(400).json({ error: 'Ce bot est déjà actif.' });
        }

        logger.system(`[Dashboard API] Demande d'ajout d'un nouveau bot reçue.`);

        let client = null;
        try {
            // 1. Instanciation
            client = createClient();
            client.token = token;

            registerEvents(client);
            loadCommands(client);
            
            startDesignerJob(client);
            startStatChannelsCron(client);

            initNetworkWatcher(client, token);

            // 2. Connexion
            await client.login(token);

            if (!client.isReady()) {
                await new Promise((resolve) => client.once(Events.ClientReady, resolve));
            }
            
            await onClientReady(client);

            // On ajoute aux clients actifs uniquement APRES confirmation de connexion
            activeClients.push(client);

            logger.system(`[Dashboard API] Nouveau bot ajouté avec succès : ${client.user.tag}`);

            // 3. Sauvegarder dans le .env
            const envPath = path.join(__dirname, '..', '..', '.env');
            if (fs.existsSync(envPath)) {
                let envContent = fs.readFileSync(envPath, 'utf8');
                const tokensRegex = /^DISCORD_TOKENS=(.*)$/m;
                const match = envContent.match(tokensRegex);
                if (match) {
                    const currentTokens = match[1].trim();
                    const newTokens = currentTokens ? `${currentTokens},${token}` : token;
                    envContent = envContent.replace(tokensRegex, `DISCORD_TOKENS=${newTokens}`);
                    fs.writeFileSync(envPath, envContent, 'utf8');
                    logger.system(`[Dashboard API] Token ajouté au fichier .env.`);
                }
            }

            res.json({ success: true, tag: client.user.tag });
        } catch (error) {
            logger.error(`[Dashboard API] Erreur lors de l'ajout du bot :`, error.message);
            if (client) {
                try { client.destroy(); } catch (_) {}
                const index = activeClients.findIndex(c => c.token === token);
                if (index !== -1) activeClients.splice(index, 1);
            }

            res.status(500).json({ error: 'Échec de la connexion du bot.' });
        }
    });

    localServerInstance = app.listen(PORT, '127.0.0.1', () => {
        logger.server(`🖥️  [Dashboard API] Écoute locale sur http://127.0.0.1:${PORT}`);
    });

    return localServerInstance;
}

module.exports = { startDashboardApi };
