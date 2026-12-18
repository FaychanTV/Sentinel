const express = require('express');
const crypto = require('crypto');
const logger = require('../utils/logger');
const { addSubscription } = require('../data/subscriptionsDb');

const app = express();
const PORT = process.env.PORT || 3000;
const SELLAUTH_SECRET = process.env.SELLAUTH_SECRET;
const SERVER_ID = process.env.SERVER_ID;

// Middleware pour parser la requête en raw body (nécessaire pour HMAC)
app.use(express.raw({ type: 'application/json' }));


let serverInstance = null;

function startWebhookServer(clients) {
    if (serverInstance) {
        logger.warn('[Webhook] Le serveur Express est déjà démarré, skip.');
        return serverInstance;
    }

    if (!SELLAUTH_SECRET) {
        logger.warn('[Webhook] SELLAUTH_SECRET non défini dans le .env. Le Webhook Sellauth ne sera pas sécurisé/activé.');
    }

    app.post('/webhook/sellauth', async (req, res) => {
        const signature = req.headers['x-sellauth-signature'];
        
        if (!signature || !SELLAUTH_SECRET) {
            return res.status(401).send('Signature manquante ou non configurée.');
        }

        // 1. Validation de la signature HMAC-SHA256
        const hash = crypto.createHmac('sha256', SELLAUTH_SECRET).update(req.body).digest('hex');
        const sigBuf = Buffer.from(signature);
        const hashBuf = Buffer.from(hash);
        
        try {
            if (sigBuf.length !== hashBuf.length || !crypto.timingSafeEqual(sigBuf, hashBuf)) {
                logger.warn('[Webhook] Signature Sellauth invalide reçue.');
                return res.status(401).send('Signature invalide.');
            }
        } catch (e) {
            logger.warn('[Webhook] Erreur lors de la vérification de la signature Sellauth.');
            return res.status(401).send('Signature invalide.');
        }

        // 2. Parse du JSON après validation
        let payload;
        try {
            payload = JSON.parse(req.body.toString());
        } catch (e) {
            return res.status(400).send('Invalid JSON');
        }

        // 3. Traitement de l'événement 'order.completed'
        if (payload.event === 'order.completed') {
            const data = payload.data;
            if (!data) return res.status(400).send('Data missing');

            // Extraction sécurisée des champs personnalisés de Sellauth
            const customFields = data.custom_fields || {};
            const discordId = customFields.discord_id;
            const durationDays = parseInt(customFields.duration, 10) || 30; // 30 jours par défaut

            if (!discordId) {
                logger.warn(`[Webhook] Commande terminée mais 'discord_id' manquant dans custom_fields. Order ID: ${data.id}`);
                return res.status(200).send('OK'); // Renvoie 200 pour éviter que Sellauth ne réessaie
            }

            // Sécurité SEC-02 : Mapping strict des rôles autorisés (jamais de rôle arbitraire depuis le client)
            const ALLOWED_SUBSCRIPTION_ROLES = new Set([
                process.env.ROLE_PREMIUM,
                process.env.ROLE_GOLD
            ].filter(Boolean));

            const PRODUCT_ROLE_MAPPING = {};
            if (process.env.SELLAUTH_PRODUCT_PREMIUM && process.env.ROLE_PREMIUM) {
                PRODUCT_ROLE_MAPPING[process.env.SELLAUTH_PRODUCT_PREMIUM] = process.env.ROLE_PREMIUM;
            }
            if (process.env.SELLAUTH_PRODUCT_GOLD && process.env.ROLE_GOLD) {
                PRODUCT_ROLE_MAPPING[process.env.SELLAUTH_PRODUCT_GOLD] = process.env.ROLE_GOLD;
            }

            const productId = data.product_id ? String(data.product_id) : null;
            let roleId = (productId && PRODUCT_ROLE_MAPPING[productId]) ? PRODUCT_ROLE_MAPPING[productId] : process.env.ROLE_PREMIUM;

            // Support optionnel du nom de plan vérifié (ex: plan: 'gold' ou 'premium')
            if (customFields.plan) {
                const planKey = String(customFields.plan).toLowerCase().trim();
                if (planKey === 'gold' && process.env.ROLE_GOLD) {
                    roleId = process.env.ROLE_GOLD;
                } else if (planKey === 'premium' && process.env.ROLE_PREMIUM) {
                    roleId = process.env.ROLE_PREMIUM;
                }
            }

            // Vérification formelle dans la whitelist
            if (!roleId || !ALLOWED_SUBSCRIPTION_ROLES.has(roleId)) {
                logger.warn(`[Webhook] ⚠️ Tentative d'attribution d'un rôle non autorisé ou manquant pour Order ID: ${data.id}. Bloqué.`);
                return res.status(200).send('OK');
            }

            logger.info(`[Webhook] Commande validée pour Discord ID: ${discordId}, Role: ${roleId}, Durée: ${durationDays} jours.`);

            const startDate = new Date();
            const endDate = new Date(startDate.getTime() + durationDays * 24 * 60 * 60 * 1000);

            // Ajout du rôle sur le serveur Discord
            try {
                let memberAdded = false;
                for (const client of clients) {
                    const guild = client.guilds.cache.get(SERVER_ID);
                    if (guild) {
                        const member = await guild.members.fetch(discordId).catch(() => null);
                        if (member) {
                            await member.roles.add(roleId);
                            logger.info(`[Webhook] Rôle ${roleId} ajouté avec succès à ${member.user.tag} via le bot ${client.user.tag}`);
                            memberAdded = true;
                            break;
                        }
                    }
                }
                
                if (!memberAdded) {
                    logger.warn(`[Webhook] Utilisateur ${discordId} introuvable sur le serveur ${SERVER_ID} via aucun des bots actifs.`);
                }
            } catch (error) {
                logger.error(`[Webhook] Erreur lors de l'ajout du rôle: ${error.message}`);
            }

            // Enregistrement dans SQLite
            addSubscription(discordId, roleId, startDate, endDate);
        }

        res.status(200).send('OK');
    });

    serverInstance = app.listen(PORT, () => {
        logger.server(`🚀 [Webhook] Serveur Express en écoute sur le port ${PORT}`);
    });
    return serverInstance;
}

module.exports = { startWebhookServer };

// NOTE : La communication avec le site PHP (faychan.fr) se fait
// exclusivement via la BDD MySQL (guild_settings.template_content).
// Le job src/jobs/designer-apply.job.js surveille le flag pending_apply.

