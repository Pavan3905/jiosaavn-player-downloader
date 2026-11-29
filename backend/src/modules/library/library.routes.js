import { Hono } from 'hono';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { getDb, isDbConfigured } from '../../common/db/mongo.js';
import { isFirebaseConfigured, verifyFirebaseToken } from '../../common/auth/firebase.js';

const MAX_PLAYLISTS_PER_USER = 100;
const MAX_TRACKS_PER_PLAYLIST = 500;

const OptionalHttpsUrl = z.string().max(1000).refine(
    (val) => {
        if (!val) return true;
        try {
            const parsed = new URL(val);
            return parsed.protocol === 'https:';
        } catch {
            return false;
        }
    },
    { message: 'URL must use https://' }
).optional();

export const TrackSnapshotSchema = z.object({
    id: z.string().min(1).max(128),
    name: z.string().min(1).max(300),
    artist: z.string().max(300).optional().default('Various Artists'),
    album: z.object({
        id: z.string().nullable().optional(),
        name: z.string().max(300).optional(),
        url: OptionalHttpsUrl
    }).optional(),
    duration: z.number().nonnegative().optional().default(0),
    year: z.union([z.string(), z.number()]).optional(),
    releaseDate: z.string().optional(),
    language: z.string().optional(),
    explicitContent: z.boolean().optional(),
    url: OptionalHttpsUrl,
    image: OptionalHttpsUrl,
    coverImage: OptionalHttpsUrl,
    hasLyrics: z.boolean().optional(),
    lyricsId: z.string().nullable().optional()
});

const serializePlaylist = (doc) => ({
    id: String(doc._id),
    name: doc.name,
    trackCount: doc.trackCount || 0,
    cover: doc.cover || '',
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt
});

const ensurePlaylistCounter = async (db, userId) => {
    const counters = db.collection('user_library_counters');
    const existing = await counters.findOne({ _id: userId }, { projection: { _id: 1 } });
    if (existing) return;

    const playlistCount = await db.collection('playlists').countDocuments({ userId });
    try {
        await counters.updateOne(
            { _id: userId },
            { $setOnInsert: { playlistCount } },
            { upsert: true }
        );
    } catch (error) {
        if (error?.code !== 11000) throw error;
    }
};

const reservePlaylistSlot = async (db, userId) => {
    await ensurePlaylistCounter(db, userId);
    return db.collection('user_library_counters').findOneAndUpdate(
        { _id: userId, playlistCount: { $lt: MAX_PLAYLISTS_PER_USER } },
        { $inc: { playlistCount: 1 } },
        { returnDocument: 'after' }
    );
};

const releasePlaylistSlot = async (db, userId) => {
    await db.collection('user_library_counters').updateOne(
        { _id: userId, playlistCount: { $gt: 0 } },
        { $inc: { playlistCount: -1 } }
    );
};

export const createLibraryRoutes = ({
    isConfigured = () => isFirebaseConfigured() && isDbConfigured(),
    verifyToken = verifyFirebaseToken,
    getDatabase = getDb
} = {}) => {
    const router = new Hono();

    router.use('*', async (c, next) => {
        const authHeader = c.req.header('authorization') || '';
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!token) {
            return c.json({ success: false, message: 'Authentication required' }, 401);
        }
        if (!isConfigured()) {
            return c.json({
                success: false,
                code: 'LIBRARY_NOT_CONFIGURED',
                message: 'MongoDB & Firebase are not configured on the server yet.'
            }, 503);
        }
        let user;
        try {
            user = await verifyToken(token);
        } catch {
            return c.json({ success: false, message: 'Invalid or expired authentication token' }, 401);
        }
        c.set('user', user);
        await next();
    });

    router.get('/library', async (c) => {
        const user = c.get('user');
        const db = await getDatabase();
        const [likedDocs, playlistDocs] = await Promise.all([
            db.collection('liked_songs')
                .find({ userId: user.uid })
                .sort({ createdAt: -1 })
                .limit(500)
                .toArray(),
            db.collection('playlists')
                .find({ userId: user.uid })
                .sort({ updatedAt: -1 })
                .limit(100)
                .toArray()
        ]);

        return c.json({
            success: true,
            data: {
                user,
                likes: likedDocs.map((d) => d.track),
                playlists: playlistDocs.map(serializePlaylist)
            }
        });
    });

    router.post('/likes', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ track: TrackSnapshotSchema }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid track payload' }, 400);
        }

        const track = parsed.data.track;
        const db = await getDatabase();
        await db.collection('liked_songs').updateOne(
            { userId: user.uid, trackId: track.id },
            {
                $setOnInsert: {
                    userId: user.uid,
                    trackId: track.id,
                    createdAt: new Date()
                },
                $set: { track }
            },
            { upsert: true }
        );
        return c.json({ success: true, data: track });
    });

    router.delete('/likes/:trackId', async (c) => {
        const user = c.get('user');
        const trackId = c.req.param('trackId');
        const db = await getDatabase();
        await db.collection('liked_songs').deleteOne({ userId: user.uid, trackId });
        return c.json({ success: true });
    });

    router.post('/playlists', async (c) => {
        const user = c.get('user');
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({
            name: z.string().trim().min(1).max(80),
            track: TrackSnapshotSchema.optional()
        }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Playlist name is required (max 80 chars)' }, 400);
        }

        const db = await getDatabase();
        const reservation = await reservePlaylistSlot(db, user.uid);
        if (!reservation) {
            return c.json({ success: false, message: `Playlist limit reached (${MAX_PLAYLISTS_PER_USER})` }, 400);
        }

        const now = new Date();
        const initialTrack = parsed.data.track;
        const playlistDoc = {
            userId: user.uid,
            name: parsed.data.name,
            trackCount: initialTrack ? 1 : 0,
            cover: initialTrack ? (initialTrack.coverImage || initialTrack.image || '') : '',
            createdAt: now,
            updatedAt: now
        };
        let inserted;
        try {
            inserted = await db.collection('playlists').insertOne(playlistDoc);
        } catch (error) {
            await releasePlaylistSlot(db, user.uid);
            throw error;
        }

        if (initialTrack) {
            try {
                await db.collection('playlist_tracks').insertOne({
                    playlistId: inserted.insertedId,
                    userId: user.uid,
                    trackId: initialTrack.id,
                    track: initialTrack,
                    order: 0,
                    addedAt: now
                });
            } catch (error) {
                try {
                    const rollback = await db.collection('playlists').deleteOne({
                        _id: inserted.insertedId,
                        userId: user.uid
                    });
                    if (!rollback.deletedCount) {
                        throw new Error('Created playlist could not be rolled back');
                    }
                    await releasePlaylistSlot(db, user.uid);
                } catch (rollbackError) {
                    throw new AggregateError(
                        [error, rollbackError],
                        'Playlist creation failed and its rollback also failed'
                    );
                }
                throw error;
            }
        }

        return c.json({
            success: true,
            data: serializePlaylist({ ...playlistDoc, _id: inserted.insertedId })
        }, 201);
    });

    router.get('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDatabase();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        const tracks = await db.collection('playlist_tracks')
            .find({ playlistId, userId: user.uid })
            .sort({ order: 1, addedAt: 1 })
            .toArray();

        return c.json({
            success: true,
            data: {
                ...serializePlaylist(playlist),
                songs: tracks.map((t) => t.track)
            }
        });
    });

    router.patch('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ name: z.string().trim().min(1).max(80) }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Playlist name is required' }, 400);
        }

        const db = await getDatabase();
        const result = await db.collection('playlists').findOneAndUpdate(
            { _id: new ObjectId(id), userId: user.uid },
            { $set: { name: parsed.data.name, updatedAt: new Date() } },
            { returnDocument: 'after' }
        );
        if (!result) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }
        return c.json({ success: true, data: serializePlaylist(result) });
    });

    router.delete('/playlists/:id', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDatabase();
        const playlistId = new ObjectId(id);
        const deleted = await db.collection('playlists').deleteOne({ _id: playlistId, userId: user.uid });
        if (!deleted.deletedCount) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }
        await releasePlaylistSlot(db, user.uid);
        await db.collection('playlist_tracks').deleteMany({ playlistId, userId: user.uid });
        return c.json({ success: true });
    });

    router.post('/playlists/:id/tracks', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }
        const body = await c.req.json().catch(() => null);
        const parsed = z.object({ track: TrackSnapshotSchema }).safeParse(body);
        if (!parsed.success) {
            return c.json({ success: false, message: 'Invalid track payload' }, 400);
        }

        const db = await getDatabase();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        const track = parsed.data.track;
        const now = new Date();
        const nextCover = playlist.cover || track.coverImage || track.image || '';
        const tracks = db.collection('playlist_tracks');
        const existingTrack = await tracks.findOne(
            { playlistId, userId: user.uid, trackId: track.id },
            { projection: { _id: 1 } }
        );

        let alreadyExists = Boolean(existingTrack);
        let nextPlaylist;
        if (existingTrack) {
            await tracks.updateOne(
                { playlistId, userId: user.uid, trackId: track.id },
                { $set: { track } }
            );
            nextPlaylist = await db.collection('playlists').findOneAndUpdate(
                { _id: playlistId, userId: user.uid },
                { $set: { cover: nextCover, updatedAt: now } },
                { returnDocument: 'after' }
            );
        } else {
            nextPlaylist = await db.collection('playlists').findOneAndUpdate(
                {
                    _id: playlistId,
                    userId: user.uid,
                    trackCount: { $lt: MAX_TRACKS_PER_PLAYLIST }
                },
                {
                    $inc: { trackCount: 1 },
                    $set: { cover: nextCover, updatedAt: now }
                },
                { returnDocument: 'after' }
            );
            if (!nextPlaylist) {
                return c.json({ success: false, message: `Playlist track limit reached (${MAX_TRACKS_PER_PLAYLIST})` }, 400);
            }

            try {
                await tracks.insertOne({
                    playlistId,
                    userId: user.uid,
                    trackId: track.id,
                    track,
                    order: now.getTime(),
                    addedAt: now
                });
            } catch (error) {
                await db.collection('playlists').updateOne(
                    { _id: playlistId, userId: user.uid },
                    { $inc: { trackCount: -1 } }
                );
                if (error?.code !== 11000) throw error;

                await tracks.updateOne(
                    { playlistId, userId: user.uid, trackId: track.id },
                    { $set: { track } }
                );
                alreadyExists = true;
                nextPlaylist = await db.collection('playlists').findOneAndUpdate(
                    { _id: playlistId, userId: user.uid },
                    { $set: { cover: nextCover, updatedAt: now } },
                    { returnDocument: 'after' }
                );
            }
        }

        return c.json({
            success: true,
            alreadyExists,
            data: serializePlaylist(nextPlaylist)
        });
    });

    router.delete('/playlists/:id/tracks/:trackId', async (c) => {
        const user = c.get('user');
        const id = c.req.param('id');
        const trackId = c.req.param('trackId');
        if (!ObjectId.isValid(id)) {
            return c.json({ success: false, message: 'Invalid playlist ID' }, 400);
        }

        const db = await getDatabase();
        const playlistId = new ObjectId(id);
        const playlist = await db.collection('playlists').findOne({ _id: playlistId, userId: user.uid });
        if (!playlist) {
            return c.json({ success: false, message: 'Playlist not found' }, 404);
        }

        const deleted = await db.collection('playlist_tracks').deleteOne({ playlistId, userId: user.uid, trackId });
        const remaining = await db.collection('playlist_tracks')
            .find({ playlistId, userId: user.uid })
            .sort({ order: 1, addedAt: 1 })
            .toArray();
        const nextCover = remaining[0]?.track?.coverImage || remaining[0]?.track?.image || '';
        const now = new Date();
        const updated = await db.collection('playlists').findOneAndUpdate(
            { _id: playlistId, userId: user.uid },
            {
                ...(deleted.deletedCount ? { $inc: { trackCount: -1 } } : {}),
                $set: { cover: nextCover, updatedAt: now }
            },
            { returnDocument: 'after' }
        );

        return c.json({
            success: true,
            data: serializePlaylist(updated)
        });
    });

    return router;
};
