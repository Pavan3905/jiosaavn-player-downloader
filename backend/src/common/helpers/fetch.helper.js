import { userAgents } from '../constants/index.js';

const apiCache = new Map();
const CACHE_FRESH_TTL_MS = 10 * 60 * 1000; // 10 minutes fresh
const CACHE_STALE_TTL_MS = 60 * 60 * 1000; // 60 minutes stale-while-revalidate
const MAX_CACHE_SIZE = 1000;
const REQUEST_TIMEOUT_MS = 10000; // 10 seconds
const pendingRequests = new Map();

const setCache = (cacheKey, data) => {
    if (apiCache.has(cacheKey)) {
        apiCache.delete(cacheKey);
    } else if (apiCache.size >= MAX_CACHE_SIZE) {
        const firstKey = apiCache.keys().next().value;
        apiCache.delete(firstKey);
    }
    apiCache.set(cacheKey, { data, timestamp: Date.now() });
};

const fetchUpstream = (url, cacheKey) => {
    const existing = pendingRequests.get(cacheKey);
    if (existing) return existing;

    const request = (async () => {
        const randomUserAgent = userAgents[Math.floor(Math.random() * userAgents.length)];

        try {
            const response = await fetch(url.toString(), {
                headers: {
                    Accept: 'application/json',
                    'User-Agent': randomUserAgent
                },
                signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
            });

            const text = await response.text();
            let data = null;
            if (text) {
                try {
                    data = JSON.parse(text);
                } catch {
                    data = null;
                }
            }

            if (response.ok && data) {
                setCache(cacheKey, data);
            }

            return { data, ok: response.ok && Boolean(data), cached: false };
        } catch (err) {
            return { data: null, ok: false, error: err.message, cached: false };
        }
    })();

    pendingRequests.set(cacheKey, request);
    request.finally(() => {
        if (pendingRequests.get(cacheKey) === request) {
            pendingRequests.delete(cacheKey);
        }
    });

    return request;
};

export const useFetch = async ({ endpoint, params = {}, context, bypassCache = false }) => {
    const url = new URL('https://www.jiosaavn.com/api.php');
    url.searchParams.append('__call', endpoint.toString());
    url.searchParams.append('_format', 'json');
    url.searchParams.append('_marker', '0');
    url.searchParams.append('api_version', '4');
    url.searchParams.append('ctx', context || 'web6dot0');

    const sortedKeys = Object.keys(params).sort();
    sortedKeys.forEach((key) => url.searchParams.append(key, String(params[key])));

    const cacheKey = url.toString();
    const cached = !bypassCache ? apiCache.get(cacheKey) : null;

    if (cached) {
        const age = Date.now() - cached.timestamp;
        if (age < CACHE_FRESH_TTL_MS) {
            apiCache.delete(cacheKey);
            apiCache.set(cacheKey, cached);
            return { data: cached.data, ok: true, cached: true };
        }
        if (age < CACHE_STALE_TTL_MS) {
            // Serve stale immediately and refresh in the background
            fetchUpstream(url, cacheKey).catch(() => {});
            return { data: cached.data, ok: true, cached: true, stale: true };
        }
        apiCache.delete(cacheKey);
    }

    const result = await fetchUpstream(url, cacheKey);
    return result;
};
