import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSongPayload } from '../../../songs/helpers/index.js';
import { rankSongs } from '../../helpers/search-rank.helper.js';
export class SearchSongsUseCase {
    constructor() { }
    async execute({ query, limit, page, sort = 'smart' }) {
        const apiPage = Math.max(0, Number(page) || 0) + 1;
        const fetchLimit = apiPage === 1 ? Math.max(limit, 25) : limit;
        const { data } = await useFetch({
            endpoint: Endpoints.search.songs,
            params: {
                q: query,
                p: apiPage,
                n: fetchLimit
            }
        });
        if (!data) {
            return { total: 0, start: 0, results: [] };
        }
        const mapped = Array.isArray(data.results) ? data.results.map(createSongPayload) : [];
        const results = (apiPage === 1 ? rankSongs(mapped, query, sort) : mapped).slice(0, limit);
        return {
            total: Number(data.total) || 0,
            start: Number(data.start) || 0,
            results
        };
    }
}
