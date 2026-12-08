import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import app from './app.js';
import { warmHomeCache } from './common/helpers/index.js';
import { warmDatabase } from './common/db/mongo.js';

// Allow Vercel Node runtime up to 60s on Hobby plan for live SSE connections
export const maxDuration = 60;

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const envPath = resolve(rootDir, '.env');
if (!process.env.VERCEL && existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    try {
        process.loadEnvFile(envPath);
    } catch {
        // Ignore unreadable local env files (e.g. serverless read-only environments)
    }
}

warmHomeCache();
warmDatabase().catch(() => {});

if (!process.env.VERCEL) {
    const port = Number(process.env.PORT) || 3000;
    serve({
        fetch: app.fetch,
        port
    }, (info) => {
        console.log(`music API running on http://localhost:${info.port}`);
    });
}

export default app;
