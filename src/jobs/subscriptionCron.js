const cron = require('node-cron');
const logger = require('../utils/logger');
const { getExpiredSubscriptions, getActiveSubscription, markAsInactive } = require('../data/subscriptionsDb');
const { getLifetimeGrant } = require('../utils/subscriptionResolver');

const SERVER_ID = process.env.SERVER_ID;

function startSubscriptionCron(client) {
    // Cron job d'expiration des abonnements désactivé
    logger.info('[SubscriptionCron] Cron job d\'expiration des abonnements désactivé.');
}

module.exports = { startSubscriptionCron };
