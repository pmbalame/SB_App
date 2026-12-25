// Offline demo: no push service (alerts still appear in the app's 🔔 inbox).
module.exports = { getMessaging: () => ({ sendEachForMulticast: async ({ tokens = [] }) => ({ successCount: 0, failureCount: tokens.length, responses: [] }) }) };
