import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSearchAlbumPayload } from '../../helpers/index.js';
import { rankAlbums } from '../../helpers/search-rank.helper.js';
import { HTTPException } from 'hono/http-exception';
export class SearchAlbumsUseCase {
    constructor() { }
    async execute({ query, limit, page }) {
        const apiPage = Math.max(0, Number(page) || 0) + 1;
        const { data, ok } = await useFetch({
            endpoint: Endpoints.search.albums,
            params: {
                q: query,
                p: apiPage,
                n: limit
            }
        });
        if (!ok || !data) {
            throw new HTTPException(502, { message: 'Search provider unavailable' });
        }
        const payload = createSearchAlbumPayload(data);
        if (apiPage === 1) {
            payload.results = rankAlbums(payload.results, query);
        }
        return payload;
    }
}
