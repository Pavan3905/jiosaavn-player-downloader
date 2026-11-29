import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSearchPlaylistPayload } from '../../helpers/index.js';
import { HTTPException } from 'hono/http-exception';
export class SearchPlaylistsUseCase {
    constructor() { }
    async execute({ query, limit, page }) {
        const apiPage = Math.max(0, Number(page) || 0) + 1;
        const { data, ok } = await useFetch({
            endpoint: Endpoints.search.playlists,
            params: {
                q: query,
                p: apiPage,
                n: limit
            }
        });
        if (!ok || !data) {
            throw new HTTPException(502, { message: 'Search provider unavailable' });
        }
        return createSearchPlaylistPayload(data);
    }
}
