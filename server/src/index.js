import { createApp } from './app.js';
import { getEnv } from './config/env.js';
import { defaultRegistry } from './adapters/registry.js';

const env = getEnv();
const app = createApp();

const host = env.nodeEnv === 'production' ? '0.0.0.0' : '127.0.0.1';
const server = app.listen(env.port, host, () => {
  const configured = defaultRegistry
    .list()
    .filter((a) => a.isConfigured())
    .map((a) => a.name);
  console.log('==============================================');
  console.log('  OMNIA AI Backend Server Running');
  console.log(`  URL: http://${host}:${env.port}`);
  console.log(`  Configured providers: ${configured.length ? configured.join(', ') : 'None yet (add keys in .env)'}`);
  console.log('==============================================');
});

function shutdown(signal) {
  console.log(`Received ${signal}. Closing server...`);
  server.close(() => process.exit(0));
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
