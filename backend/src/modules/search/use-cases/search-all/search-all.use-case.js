import { Endpoints } from '../../../../common/constants/index.js';
import { useFetch } from '../../../../common/helpers/index.js';
import { createSearchPayload } from '../../helpers/index.js';
import { HTTPException } from 'hono/http-exception';
export class SearchAllUseCase {
    async execute(query) {
        const { data, ok } = await useFetch({
            endpoint: Endpoints.search.all,
            params: { query }
        });
        if (!ok || !data)
            throw new HTTPException(502, { message: 'Search provider unavailable' });
        return createSearchPayload(data);
    }
}
