import { DownloadLinkModel } from '../../../common/models/index.js';
import { z } from 'zod';
const SearchResponseModel = (model) => z.object({
    results: model,
    position: z.number()
});
export const SearchModel = z.object({
    albums: SearchResponseModel(z.array(z.object({
        id: z.string(),
        title: z.string(),
        image: z.array(DownloadLinkModel),
        artist: z.string(),
        url: z.string(),
        type: z.string(),
        description: z.string(),
        year: z.string(),
        language: z.string(),
        songIds: z.string()
    }))),
    songs: SearchResponseModel(z.array(z.object({
        id: z.string(),
        title: z.string(),
        image: z.array(DownloadLinkModel),
        album: z.string(),
        url: z.string(),
        type: z.string(),
        description: z.string(),
        primaryArtists: z.string(),
        singers: z.string(),
        language: z.string()
    }))),
    artists: SearchResponseModel(z.array(z.object({
        id: z.string(),
        title: z.string(),
        image: z.array(DownloadLinkModel),
        type: z.string(),
        description: z.string(),
        position: z.number()
    }))),
    playlists: SearchResponseModel(z.array(z.object({
        id: z.string(),
        title: z.string(),
        image: z.array(DownloadLinkModel),
        url: z.string(),
        language: z.string(),
        type: z.string(),
        description: z.string()
    }))),
    topQuery: SearchResponseModel(z.array(z.object({
        id: z.string(),
        title: z.string(),
        image: z.array(DownloadLinkModel),
        album: z.string(),
        url: z.string(),
        type: z.string(),
        description: z.string(),
        primaryArtists: z.string(),
        singers: z.string(),
        language: z.string()
    })))
});
