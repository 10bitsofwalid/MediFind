// api/index.js
// Unified Vercel serverless entrypoint for monorepo deployments (root vercel.json).
import vercelModule from '../backend/dist/vercel.js';

const handler =
  typeof vercelModule === 'function'
    ? vercelModule
    : vercelModule && typeof vercelModule.default === 'function'
    ? vercelModule.default
    : null;

export default function vercelHandler(req, res) {
  if (!handler) {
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
  return handler(req, res);
}
