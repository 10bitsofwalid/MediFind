// backend/src/app.ts
// Preserves standalone customerApp named export for unit/integration tests,
// while default-exporting the unified Express application for Vercel Express deployments.
export { customerApp as app, customerV1Router } from './customerRouter';
export { default } from './server';
