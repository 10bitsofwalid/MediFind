// backend/api/index.js
// Standalone Vercel serverless entrypoint when deploying backend/ directly.
let handler = null;
let initError = null;

try {
  const vercelModule = require('../dist/vercel.js');
  handler =
    typeof vercelModule === 'function'
      ? vercelModule
      : vercelModule && typeof vercelModule.default === 'function'
      ? vercelModule.default
      : null;
} catch (err) {
  initError = err;
  console.error('[Vercel Entry] Failed to load ../dist/vercel.js:', err);
}

module.exports = async function vercelHandler(req, res) {
  if (!handler) {
    console.error('[Vercel Entry] Handler unavailable:', initError || 'Missing default export');
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(
      JSON.stringify({
        error: {
          code: 'SERVER_MISCONFIGURED',
          message: 'Backend serverless handler failed to initialize.',
        },
      })
    );
    return;
  }

  try {
    await handler(req, res);
  } catch (err) {
    console.error('[Vercel Entry] Unhandled handler error:', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json');
      res.end(
        JSON.stringify({
          error: {
            code: 'SERVER_ERROR',
            message: 'An unexpected internal server error occurred.',
          },
        })
      );
    }
  }
};
