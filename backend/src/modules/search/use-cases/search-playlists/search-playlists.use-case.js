import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSearchPlaylistPayload } from '../../helpers/index.js';
export class SearchPlaylistsUseCase {
    constructor() { }
    async execute({ query, limit, page }) {
        const apiPage = Math.max(0, Number(page) || 0) + 1;
        const { data } = await useFetch({
            endpoint: Endpoints.search.playlists,
            params: {
                q: query,
                p: apiPage,
                n: limit
            }
        });
        if (!data) {
            return { total: 0, start: 0, results: [] };
        }
        return createSearchPlaylistPayload(data);
    }
}
