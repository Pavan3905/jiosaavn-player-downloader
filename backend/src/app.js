import { OpenAPIHono } from '@hono/zod-openapi';
import { apiReference } from '@scalar/hono-api-reference';
import { cors } from 'hono/cors';
import { logger } from 'hono/logger';
import { compress } from 'hono/compress';
import { AlbumController, ArtistController, SearchController, SongController } from './modules/index.js';
import { PlaylistController } from './modules/playlists/controllers/index.js';
import { createLibraryRoutes } from './modules/library/library.routes.js';
import { SearchService } from './modules/search/services/index.js';
import { pickTopResult } from './modules/search/helpers/search-rank.helper.js';
import { getHomeFeed } from './common/helpers/index.js';

const isAllowedMediaUrl = (value) => {
    if (!value || typeof value !== 'string') return false;
    try {
        const url = new URL(value);
        return (url.protocol === 'https:' &&
            (url.hostname === 'saavncdn.com' || url.hostname.endsWith('.saavncdn.com')));
    } catch {
        return false;
    }
};

const rateLimitMap = new Map();
const RATE_LIMIT_WINDOW = 60 * 1000;
const MAX_API_REQUESTS_PER_WINDOW = 120;
const MAX_STREAM_REQUESTS_PER_WINDOW = 600;
const MEDIA_REQUEST_TIMEOUT_MS = 15 * 1000;

const getClientIp = (c) => {
    if (process.env.VERCEL === '1') {
        return c.req.header('x-forwarded-for')?.split(',')[0]?.trim() || 'anonymous';
    }
    return c.env?.incoming?.socket?.remoteAddress || 'anonymous';
};

const fetchMedia = async (url, headers, requestSignal) => {
    const timeoutController = new AbortController();
    const timeout = setTimeout(() => timeoutController.abort(), MEDIA_REQUEST_TIMEOUT_MS);
    const signals = [timeoutController.signal];
    if (requestSignal) {
        signals.push(requestSignal);
    }
    try {
        return await fetch(url, {
            headers,
            signal: AbortSignal.any(signals)
        });
    } finally {
        clearTimeout(timeout);
    }
};

const rateLimiter = async (c, next) => {
    const ip = getClientIp(c);
    const isMediaStream = c.req.path === '/api/stream' || c.req.path === '/api/download';
    const bucketKey = isMediaStream ? `stream:${ip}` : `api:${ip}`;
    const maxRequests = isMediaStream ? MAX_STREAM_REQUESTS_PER_WINDOW : MAX_API_REQUESTS_PER_WINDOW;
    const now = Date.now();
    const clientData = rateLimitMap.get(bucketKey) || { count: 0, resetTime: now + RATE_LIMIT_WINDOW };

    if (now > clientData.resetTime) {
        clientData.count = 1;
        clientData.resetTime = now + RATE_LIMIT_WINDOW;
    } else {
        clientData.count++;
    }

    if (rateLimitMap.size > 5000) {
        const firstKey = rateLimitMap.keys().next().value;
        rateLimitMap.delete(firstKey);
    }
    rateLimitMap.set(bucketKey, clientData);

    if (clientData.count > maxRequests) {
        c.header('Retry-After', '60');
        return c.json({ success: false, message: 'Too many requests. Please slow down.' }, 429);
    }

    await next();
};
export class App {
    app;
    constructor(routes) {
        this.app = new OpenAPIHono();
        this.initializeGlobalMiddlewares();
        this.initializeRoutes(routes);
        this.initializeSwaggerUI();
        this.initializeRouteFallback();
        this.initializeErrorHandler();
    }
    initializeRoutes(routes) {
        routes.forEach((route) => {
            route.initRoutes();
            this.app.route('/api', route.controller);
        });
        // Authenticated user library (Firebase Auth + MongoDB)
        this.app.route('/api/me', createLibraryRoutes());
        // Aggregated & cached home discovery feed
        this.app.get('/api/home', async (c) => {
            try {
                const refresh = c.req.query('refresh') === '1';
                let data = await getHomeFeed({ forceRefresh: refresh });
                if (!data?.shelves?.some((shelf) => shelf.items?.length)) {
                    data = await getHomeFeed({ forceRefresh: true });
                }
                if (!data?.shelves?.some((shelf) => shelf.items?.length)) {
                    return c.json({ success: false, message: 'Music feed is temporarily unavailable. Please try again.' }, 503);
                }
                c.header('Cache-Control', refresh ? 'no-store' : 'public, max-age=60, s-maxage=300, stale-while-revalidate=1800');
                return c.json({ success: true, data });
            } catch (error) {
                console.error('Home feed failed:', error);
                return c.json({ success: false, message: 'Music feed is temporarily unavailable. Please try again.' }, 503);
            }
        });
        // Unified Spotify-style intelligent search overview
        const searchService = new SearchService();
        this.app.get('/api/search/overview', async (c) => {
            const query = (c.req.query('query') || '').trim();
            if (!query) {
                return c.json({ success: false, message: 'query is required' }, 400);
            }
            const sort = c.req.query('sort') === 'latest' ? 'latest' : 'smart';
            const [allRes, songs, albums, artists, playlists] = await Promise.all([
                searchService.searchAll(query),
                searchService.searchSongs({ query, page: 0, limit: 25, sort }),
                searchService.searchAlbums({ query, page: 0, limit: 10 }),
                searchService.searchArtists({ query, page: 0, limit: 10 }),
                searchService.searchPlaylists({ query, page: 0, limit: 10 })
            ]);

            const songList = (songs.results || []).slice(0, 8);
            const albumList = albums.results || [];
            const artistList = artists.results || [];
            const playlistList = playlists.results || [];

            const topResult = pickTopResult({
                query,
                topQuery: allRes?.topQuery?.results || [],
                songs: songList,
                albums: albumList,
                artists: artistList,
                playlists: playlistList
            });

            c.header('Cache-Control', 'public, max-age=60, s-maxage=300');
            return c.json({
                success: true,
                data: {
                    topResult,
                    songs: songList,
                    albums: albumList.slice(0, 8),
                    artists: artistList.slice(0, 8),
                    playlists: playlistList.slice(0, 8),
                    totals: {
                        songs: songs.total || 0,
                        albums: albums.total || 0,
                        artists: artists.total || 0,
                        playlists: playlists.total || 0
                    }
                }
            });
        });
        // Audio streaming proxy with HTTP 206 Partial Content range support
        this.app.get('/api/stream', async (c) => {
            const targetUrl = c.req.query('url');
            if (!targetUrl)
                return c.text('Missing url parameter', 400);
            try {
                if (!isAllowedMediaUrl(targetUrl))
                    return c.text('Forbidden host', 403);
                const rangeHeader = c.req.header('range');
                const requestHeaders = {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                };
                if (rangeHeader) {
                    requestHeaders['Range'] = rangeHeader;
                }
                const upstream = await fetchMedia(targetUrl, requestHeaders, c.req.raw.signal);
                const headers = new Headers();
                const forwardHeaders = [
                    'content-type',
                    'content-length',
                    'content-range',
                    'accept-ranges',
                    'cache-control',
                    'last-modified',
                    'etag'
                ];
                forwardHeaders.forEach((h) => {
                    const val = upstream.headers.get(h);
                    if (val)
                        headers.set(h, val);
                });
                if (!headers.has('content-type')) {
                    headers.set('content-type', 'audio/mp4');
                }
                headers.set('accept-ranges', 'bytes');
                headers.set('access-control-allow-origin', '*');
                headers.set('access-control-allow-headers', '*');
                return new Response(upstream.body, {
                    status: upstream.status,
                    headers
                });
            }
            catch (error) {
                const message = error instanceof Error ? error.message : 'unknown error';
                return c.text(`Streaming error: ${message}`, 502);
            }
        });
        // Media download proxy
        this.app.get('/api/download', async (c) => {
            const targetUrl = c.req.query('url');
            const filename = c.req.query('filename') || 'track.m4a';
            if (!targetUrl)
                return c.text('Missing url parameter', 400);
            try {
                if (!isAllowedMediaUrl(targetUrl))
                    return c.text('Forbidden host', 403);
                const upstream = await fetchMedia(targetUrl, {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                }, c.req.raw.signal);
                if (!upstream.ok) {
                    return new Response(`Upstream media request failed (${upstream.status})`, {
                        status: upstream.status
                    });
                }
                const headers = new Headers();
                const pathname = new URL(targetUrl).pathname.toLowerCase();
                const fallbackContentType = pathname.endsWith('.png')
                    ? 'image/png'
                    : /\.jpe?g$/.test(pathname)
                        ? 'image/jpeg'
                        : 'audio/mp4';
                headers.set('content-type', upstream.headers.get('content-type') || fallbackContentType);
                const cl = upstream.headers.get('content-length');
                if (cl)
                    headers.set('content-length', cl);
                const safeFilename = filename.replaceAll(/[\\/\r\n"]/g, '_');
                headers.set('content-disposition', `attachment; filename="${safeFilename.replaceAll(/[^\u0020-\u007E]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(safeFilename)}`);
                headers.set('access-control-allow-origin', '*');
                return new Response(upstream.body, {
                    status: upstream.status,
                    headers
                });
            }
            catch (error) {
                const message = error instanceof Error ? error.message : 'unknown error';
                return c.text(`Download error: ${message}`, 502);
            }
        });
        this.app.get('/', (c) => {
            return c.json({
                success: true,
                message: 'music API is running',
                docs: '/docs',
                openapi: '/swagger'
            });
        });
    }
    initializeGlobalMiddlewares() {
        this.app.use(compress());
        this.app.use(logger());
        this.app.use(cors());
        this.app.use(rateLimiter);

        this.app.use('/api/*', async (c, next) => {
            await next();
            if (c.req.path === '/api/me' || c.req.path.startsWith('/api/me/')) {
                const existing = c.res.headers.get('cache-control') || '';
                if (/\bno-transform\b/i.test(existing)) {
                    c.header('Cache-Control', 'private, no-cache, no-transform');
                } else {
                    c.header('Cache-Control', 'private, no-store');
                }
                return;
            }
            if (c.req.method === 'GET' && c.res.status === 200 && !c.res.headers.has('cache-control')) {
                c.header('Cache-Control', 'public, max-age=60, s-maxage=3600, stale-while-revalidate=86400');
            }
        });
    }
    initializeSwaggerUI() {
        this.app.doc31('/swagger', (c) => {
            const { protocol: urlProtocol, hostname, port } = new URL(c.req.url);
            const protocol = c.req.header('x-forwarded-proto') ? `${c.req.header('x-forwarded-proto')}:` : urlProtocol;
            return {
                openapi: '3.1.0',
                info: {
                    version: '1.0.0',
                    title: 'music API',
                    description: 'Music streaming, search, lyrics, and download API.'
                },
                servers: [{ url: `${protocol}//${hostname}${port ? `:${port}` : ''}`, description: 'Current environment' }]
            };
        });
        this.app.get('/docs', apiReference({
            pageTitle: 'music API',
            theme: 'deepSpace',
            isEditable: false,
            layout: 'modern',
            darkMode: true,
            metaData: {
                applicationName: 'music API',
                robots: 'noindex, nofollow',
                description: 'Music streaming, search, lyrics, and download API.'
            },
            url: '/swagger'
        }));
    }
    initializeRouteFallback() {
        this.app.notFound((ctx) => {
            return ctx.json({ success: false, message: 'Route not found' }, 404);
        });
    }
    initializeErrorHandler() {
        this.app.onError((err, ctx) => {
            console.error('Unhandled API error:', err);
            const status = Number.isInteger(err.status) && err.status >= 400 && err.status <= 599
                ? err.status
                : 500;
            const message = status === 503
                ? 'Service temporarily unavailable'
                : 'Internal server error';
            return ctx.json({ success: false, message }, status);
        });
    }
    getApp() {
        return this.app;
    }
}

export const createApp = () => {
    return new App([
        new SearchController(),
        new SongController(),
        new AlbumController(),
        new ArtistController(),
        new PlaylistController()
    ]).getApp();
};

const app = createApp();

export default app;
