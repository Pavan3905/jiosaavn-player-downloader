import { serve } from '@hono/node-server';
import app from './app.js';
import { warmHomeCache } from './common/helpers/index.js';

const port = Number(process.env.PORT) || 3000;

serve({
    fetch: app.fetch,
    port
}, (info) => {
    console.log(`JioSaavn API Server running on http://localhost:${info.port}`);
    warmHomeCache();
});

export default app;
