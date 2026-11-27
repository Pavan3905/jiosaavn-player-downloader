import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSongPayload } from '../../../songs/helpers/index.js';
export class SearchSongsUseCase {
    constructor() { }
    async execute({ query, limit, page }) {
        const apiPage = Math.max(0, Number(page) || 0) + 1;
        const { data } = await useFetch({
            endpoint: Endpoints.search.songs,
            params: {
                q: query,
                p: apiPage,
                n: limit
            }
        });
        if (!data) {
            return { total: 0, start: 0, results: [] };
        }
        return {
            total: Number(data.total) || 0,
            start: Number(data.start) || 0,
            results: Array.isArray(data.results) ? data.results.map(createSongPayload).slice(0, limit) : []
        };
    }
}
