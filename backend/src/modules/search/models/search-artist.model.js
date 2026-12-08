import { DownloadLinkModel } from '../../../common/models/index.js';
import { z } from 'zod';
export const SearchArtistModel = z.object({
    total: z.number(),
    start: z.number(),
    results: z.array(z.object({
        id: z.string(),
        name: z.string(),
        role: z.string(),
        type: z.string(),
        image: z.array(DownloadLinkModel),
        url: z.string()
    }))
});
