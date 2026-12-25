// Offline demo: no cross-origin requests, so CORS is a no-op.
module.exports = () => (req, res, next) => next();
