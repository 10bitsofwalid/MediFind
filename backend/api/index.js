// backend/api/index.js
// Standalone Vercel serverless entrypoint when deploying backend/ directly.
const vercelModule = require('../dist/vercel.js');
const handler = typeof vercelModule === 'function' ? vercelModule : vercelModule.default;

module.exports = function vercelHandler(req, res) {
  return handler(req, res);
};
