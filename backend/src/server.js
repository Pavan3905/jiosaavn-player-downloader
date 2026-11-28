import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import app from './app.js';
import { warmHomeCache } from './common/helpers/index.js';

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
for (const filename of ['.env', 'atlas-credentials.env']) {
    const filePath = resolve(rootDir, filename);
    if (existsSync(filePath) && typeof process.loadEnvFile === 'function') {
        try {
            process.loadEnvFile(filePath);
        } catch {
            // Ignore unreadable local env files (e.g. serverless read-only environments)
        }
    }
}

const port = Number(process.env.PORT) || 3000;

serve({
    fetch: app.fetch,
    port
}, (info) => {
    console.log(`music API running on http://localhost:${info.port}`);
    warmHomeCache();
});

export default app;
