import { Hono } from 'hono';
import { streamSSE } from 'hono/streaming';
import { ObjectId } from 'mongodb';
import { z } from 'zod';
import { getDb, isDbConfigured } from '../../common/db/mongo.js';
import { isFirebaseConfigured, verifyFirebaseToken } from '../../common/auth/firebase.js';
import { playbackBus } from './playback-bus.js';
import { createHistoryRoutes, fetchUserHistoryState } from './history.routes.js';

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

const OptionalSaavnHttpsUrl = z.string().max(1200).refine(
    (val) => {
        if (!val) return true;
        try {
            const parsed = new URL(val);
            return parsed.protocol === 'https:' &&
                (parsed.hostname === 'saavncdn.com' || parsed.hostname.endsWith('.saavncdn.com'));
        } catch {
            return false;
        }
    },
    { message: 'resolvedUrl must be a trusted HTTPS saavncdn.com URL' }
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
    resolvedUrl: OptionalSaavnHttpsUrl,
    hasLyrics: z.boolean().optional(),
    lyricsId: z.string().nullable().optional()
});

const PlaybackStateSchema = z.object({
    activeDeviceId: z.string().uuid(),
    deviceName: z.string().min(1).max(80),
    queue: z.array(TrackSnapshotSchema).max(40),
    currentIndex: z.number().int().min(-1).max(39),
    currentTrack: TrackSnapshotSchema.nullable(),
    isPlaying: z.boolean(),
    position: z.number().finite().nonnegative().max(86400),
    duration: z.number().finite().nonnegative().max(86400),
    volume: z.number().min(0).max(1),
    shuffle: z.boolean(),
    repeat: z.enum(['none', 'all', 'one']),
    playbackRate: z.number().min(0.5).max(2).optional(),
    transferId: z.string().uuid().optional(),
    takeover: z.boolean().optional()
});
const DeviceSchema = z.object({
    deviceId: z.string().uuid(),
    name: z.string().min(1).max(80),
    kind: z.enum(['phone', 'tablet', 'computer', 'other'])
});
const ControlCommandSchema = z.object({
    targetDeviceId: z.string().uuid(),
    kind: z.enum(['toggle', 'next', 'previous', 'seek', 'shuffle', 'repeat', 'volume', 'setQueue', 'playQueue', 'transfer', 'cancelTransfer']),
    payload: z.object({
        seconds: z.number().finite().nonnegative().max(86400).optional(),
        volume: z.number().min(0).max(1).optional(),
        queue: z.array(TrackSnapshotSchema).max(40).optional(),
        currentIndex: z.number().int().min(0).max(39).optional(),
        position: z.number().finite().nonnegative().max(86400).optional(),
        isPlaying: z.boolean().optional(),
        shuffle: z.boolean().optional(),
        enabled: z.boolean().optional(),
        repeat: z.enum(['none', 'all', 'one']).optional(),
        playbackRate: z.number().min(0.5).max(2).optional(),
        track: TrackSnapshotSchema.optional(),
        deviceName: z.string().min(1).max(80).optional(),
        transferId: z.string().uuid().optional(),
        fromDeviceId: z.string().uuid().optional(),
        sentAt: z.number().finite().positive().optional(),
        reason: z.string().max(120).optional()
    }).default({})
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
    getDatabase = getDb,
    bus = playbackBus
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

    // Consolidated startup bootstrap: single JWT check + parallel DB queries for Library, Playback & Account History.
    router.get('/bootstrap', async (c) => {
        const user = c.get('user');
        const deviceId = c.req.query('deviceId') || '';
        const afterRaw = c.req.query('after');
        const after = afterRaw === undefined ? null : Number(afterRaw);
        if (deviceId && (!z.string().uuid().safeParse(deviceId).success || (after !== null && (!Number.isSafeInteger(after) || after < 0)))) {
            return c.json({ success: false, message: 'Invalid device cursor' }, 400);
        }

        const db = await getDatabase();
        const now = Date.now();
        const [likedDocs, playlistDocs, session, devices, commands, historyState] = await Promise.all([
            db.collection('liked_songs')
                .find({ userId: user.uid })
                .sort({ createdAt: -1 })
                .limit(500)
                .toArray(),
            db.collection('playlists')
                .find({ userId: user.uid })
                .sort({ updatedAt: -1 })
                .limit(100)
                .toArray(),
            db.collection('playback_sessions').findOne({ _id: user.uid }),
            db.collection('playback_devices')
                .find({ userId: user.uid, lastSeenAt: { $gt: new Date(now - 45_000) } })
                .project({ _id: 0, deviceId: 1, name: 1, kind: 1, lastSeenAt: 1 })
                .sort({ lastSeenAt: -1 })
                .limit(12)
                .toArray(),
            deviceId && after !== null
                ? db.collection('playback_commands')
                    .find({ userId: user.uid, targetDeviceId: deviceId, seq: { $gt: after }, expiresAt: { $gt: new Date(now) } })
                    .sort({ seq: 1 })
                    .limit(20)
                    .project({ _id: 0, seq: 1, kind: 1, payload: 1 })
                    .toArray()
                : Promise.resolve([]),
            fetchUserHistoryState(db, user.uid)
        ]);

        return c.json({
            success: true,
            data: {
                user,
                serverTime: now,
                library: {
                    likes: likedDocs.map((d) => d.track),
                    playlists: playlistDocs.map(serializePlaylist)
                },
                playback: {
                    commandSeq: session?.commandSeq || 0,
                    session: session || null,
                    devices,
                    commands
                },
                history: historyState
            }
        });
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

    router.post('/playback/devices', async (c) => {
        const body = await c.req.json().catch(() => null);
        const parsed = DeviceSchema.safeParse(body);
        if (!parsed.success) return c.json({ success: false, message: 'Invalid device details' }, 400);
        const user = c.get('user');
        const db = await getDatabase();
        const { deviceId, name, kind } = parsed.data;
        const now = new Date();
        await db.collection('playback_devices').updateOne(
            { userId: user.uid, deviceId },
            { $set: { userId: user.uid, deviceId, name, kind, lastSeenAt: now } },
            { upsert: true }
        );
        bus?.emitUserEvent(user.uid, 'devices', { deviceId, action: 'heartbeat' });
        return c.json({ success: true, data: { serverTime: now.getTime() } });
    });

    router.delete('/playback/devices/:deviceId', async (c) => {
        const deviceId = c.req.param('deviceId');
        if (!z.string().uuid().safeParse(deviceId).success) {
            return c.json({ success: false, message: 'Invalid device ID' }, 400);
        }
        const user = c.get('user');
        const db = await getDatabase();
        await db.collection('playback_devices').deleteOne({ userId: user.uid, deviceId });
        bus?.emitUserEvent(user.uid, 'devices', { deviceId, action: 'disconnect' });
        return c.json({ success: true });
    });

    // Real-time authenticated SSE push stream for playback state, commands, devices & account history
    router.get('/playback/events', (c) => {
        const user = c.get('user');
        c.header('Cache-Control', 'no-cache, no-transform');
        c.header('X-Accel-Buffering', 'no');
        return streamSSE(c, async (stream) => {
            let closed = false;
            const cleanup = () => { closed = true; };
            stream.onAbort(cleanup);

            await stream.writeSSE({
                event: 'ready',
                data: JSON.stringify({ serverTime: Date.now() })
            });

            const unsub = bus.subscribeUserEvents(user.uid, (evt) => {
                if (closed) return;
                stream.writeSSE({
                    event: evt.type,
                    data: JSON.stringify(evt)
                }).catch(() => { closed = true; });
            });

            const keepAlive = setInterval(() => {
                if (closed) return;
                stream.writeSSE({
                    event: 'ping',
                    data: String(Date.now())
                }).catch(() => { closed = true; });
            }, 15_000);

            try {
                // Close gracefully at 45s so serverless gateways never terminate abruptly; client seamlessly reconnects.
                const deadline = Date.now() + 45_000;
                while (!closed && Date.now() < deadline) {
                    await stream.sleep(1000);
                }
            } finally {
                clearInterval(keepAlive);
                unsub();
            }
        });
    });

    const loadPlaybackSnapshot = async (db, uid, deviceId, afterRaw) => {
        const now = Date.now();
        const hasDeviceCursor = Boolean(deviceId && afterRaw !== undefined);
        const explicitAfter = hasDeviceCursor ? Number(afterRaw) : null;
        const [session, devices, directCommands] = await Promise.all([
            db.collection('playback_sessions').findOne({ _id: uid }),
            db.collection('playback_devices')
                .find({ userId: uid, lastSeenAt: { $gt: new Date(now - 45_000) } })
                .project({ _id: 0, deviceId: 1, name: 1, kind: 1, lastSeenAt: 1 })
                .sort({ lastSeenAt: -1 })
                .limit(12)
                .toArray(),
            hasDeviceCursor
                ? db.collection('playback_commands')
                    .find({ userId: uid, targetDeviceId: deviceId, seq: { $gt: explicitAfter }, expiresAt: { $gt: new Date(now) } })
                    .sort({ seq: 1 })
                    .limit(20)
                    .project({ _id: 0, seq: 1, kind: 1, payload: 1 })
                    .toArray()
                : Promise.resolve(null)
        ]);
        const after = afterRaw === undefined ? (session?.commandSeq || 0) : Number(afterRaw);
        const commands = directCommands !== null
            ? directCommands
            : (deviceId
                ? await db.collection('playback_commands')
                    .find({ userId: uid, targetDeviceId: deviceId, seq: { $gt: after }, expiresAt: { $gt: new Date(now) } })
                    .sort({ seq: 1 })
                    .limit(20)
                    .project({ _id: 0, seq: 1, kind: 1, payload: 1 })
                    .toArray()
                : []);
        return {
            serverTime: now,
            commandSeq: session?.commandSeq || 0,
            session: session || null,
            devices,
            commands
        };
    };

    router.get('/playback', async (c) => {
        const user = c.get('user');
        const deviceId = c.req.query('deviceId') || '';
        const afterRaw = c.req.query('after');
        const afterCheck = afterRaw === undefined ? 0 : Number(afterRaw);
        if (deviceId && (!z.string().uuid().safeParse(deviceId).success || !Number.isSafeInteger(afterCheck) || afterCheck < 0)) {
            return c.json({ success: false, message: 'Invalid playback cursor' }, 400);
        }
        const waitMsRaw = Number(c.req.query('waitMs') || 0);
        const waitMs = Number.isFinite(waitMsRaw) && waitMsRaw > 0 ? Math.min(4000, waitMsRaw) : 0;

        const db = await getDatabase();
        let data = await loadPlaybackSnapshot(db, user.uid, deviceId, afterRaw);
        if (waitMs > 0 && data.commands.length === 0 && !c.req.raw.signal?.aborted) {
            const evt = await bus.waitForUserEvent(user.uid, waitMs, c.req.raw.signal);
            if (evt && !c.req.raw.signal?.aborted) {
                data = await loadPlaybackSnapshot(db, user.uid, deviceId, afterRaw);
            }
        }
        return c.json({ success: true, data });
    });

    router.put('/playback', async (c) => {
        const body = await c.req.json().catch(() => null);
        const parsed = PlaybackStateSchema.safeParse(body);
        if (!parsed.success) return c.json({ success: false, message: 'Invalid playback state' }, 400);
        const user = c.get('user');
        const db = await getDatabase();
        const now = new Date();
        const playback = db.collection('playback_sessions');
        const { activeDeviceId, deviceName, transferId, takeover, ...state } = parsed.data;
        const isClaim = Boolean(transferId || takeover);
        const filter = takeover
            ? { _id: user.uid }
            : {
                _id: user.uid,
                $or: [
                    { activeDeviceId },
                    { activeUntil: { $lte: now } },
                    { activeDeviceId: { $exists: false } },
                    { pendingTransferDeviceId: activeDeviceId, pendingTransferUntil: { $gt: now } }
                ]
            };
        try {
            const update = {
                $set: {
                    activeDeviceId,
                    deviceName,
                    ...state,
                    updatedAt: now,
                    activeUntil: new Date(now.getTime() + 30_000),
                    ...(transferId ? { lastTransferAckId: transferId } : {})
                }
            };
            if (isClaim) {
                update.$unset = {
                    pendingTransferDeviceId: '',
                    pendingTransferFromDeviceId: '',
                    pendingTransferId: '',
                    pendingTransferUntil: ''
                };
            }
            const result = await playback.findOneAndUpdate(
                filter,
                update,
                { upsert: true, returnDocument: 'after' }
            );
            bus?.emitUserEvent(user.uid, 'playback', {
                activeDeviceId: result?.activeDeviceId || activeDeviceId,
                transferId: transferId || null,
                isPlaying: state.isPlaying,
                position: state.position,
                trackId: state.currentTrack?.id || '',
                serverTime: now.getTime()
            });
            return c.json({
                success: true,
                data: {
                    updatedAt: result?.updatedAt || now,
                    serverTime: now.getTime(),
                    activeDeviceId: result?.activeDeviceId || activeDeviceId,
                    pendingTransferDeviceId: result?.pendingTransferDeviceId || null,
                    pendingTransferId: result?.pendingTransferId || null
                }
            });
        } catch (error) {
            if (error?.code === 11000) {
                return c.json({ success: false, code: 'DEVICE_ACTIVE_ELSEWHERE', message: 'Playback is active on another device' }, 409);
            }
            throw error;
        }
    });

    router.post('/playback/commands', async (c) => {
        const body = await c.req.json().catch(() => null);
        const parsed = ControlCommandSchema.safeParse(body);
        if (!parsed.success) return c.json({ success: false, message: 'Invalid playback command' }, 400);
        const user = c.get('user');
        const db = await getDatabase();
        const sessions = db.collection('playback_sessions');
        const now = new Date();
        const { targetDeviceId, kind, payload } = parsed.data;

        const [session, target] = await Promise.all([
            sessions.findOne({ _id: user.uid, activeUntil: { $gt: now } }),
            kind === 'transfer'
                ? db.collection('playback_devices').findOne({
                    userId: user.uid,
                    deviceId: targetDeviceId,
                    lastSeenAt: { $gt: new Date(now.getTime() - 45_000) }
                })
                : Promise.resolve(null)
        ]);
        if (!session) return c.json({ success: false, code: 'NO_ACTIVE_DEVICE', message: 'No active player is connected' }, 409);

        if (kind === 'transfer') {
            if (!target) return c.json({ success: false, code: 'DEVICE_OFFLINE', message: 'That device is no longer available' }, 409);
            await sessions.updateOne(
                { _id: user.uid, activeDeviceId: session.activeDeviceId },
                {
                    $set: {
                        pendingTransferDeviceId: targetDeviceId,
                        pendingTransferFromDeviceId: session.activeDeviceId,
                        pendingTransferId: payload.transferId || null,
                        pendingTransferUntil: new Date(now.getTime() + 15_000)
                    }
                }
            );
        } else if (kind === 'cancelTransfer') {
            await sessions.updateOne(
                { _id: user.uid },
                {
                    $unset: {
                        pendingTransferDeviceId: '',
                        pendingTransferFromDeviceId: '',
                        pendingTransferId: '',
                        pendingTransferUntil: ''
                    }
                }
            );
        } else if (targetDeviceId !== session.activeDeviceId) {
            return c.json({ success: false, code: 'DEVICE_NOT_ACTIVE', message: 'Playback is active on another device' }, 409);
        }

        const updated = await sessions.findOneAndUpdate(
            { _id: user.uid },
            { $inc: { commandSeq: 1 } },
            { returnDocument: 'after' }
        );
        const seq = updated?.commandSeq || 1;
        await db.collection('playback_commands').insertOne({
            userId: user.uid,
            targetDeviceId,
            seq,
            kind,
            payload,
            createdAt: now,
            expiresAt: new Date(now.getTime() + 60_000)
        });
        bus?.emitUserEvent(user.uid, 'command', { targetDeviceId, seq, kind });
        if (kind === 'transfer' || kind === 'cancelTransfer') {
            bus?.emitUserEvent(user.uid, 'playback', { pendingTransferDeviceId: kind === 'transfer' ? targetDeviceId : null });
        }
        return c.json({ success: true, data: { seq } }, 202);
    });

    router.get('/playback/commands', async (c) => {
        const deviceId = c.req.query('deviceId') || '';
        const after = Number(c.req.query('after') || 0);
        if (!z.string().uuid().safeParse(deviceId).success || !Number.isSafeInteger(after) || after < 0) {
            return c.json({ success: false, message: 'Invalid command cursor' }, 400);
        }
        const user = c.get('user');
        const db = await getDatabase();
        const commands = await db.collection('playback_commands')
            .find({ userId: user.uid, targetDeviceId: deviceId, seq: { $gt: after }, expiresAt: { $gt: new Date() } })
            .sort({ seq: 1 })
            .limit(20)
            .project({ _id: 0, seq: 1, kind: 1, payload: 1 })
            .toArray();
        return c.json({ success: true, data: { commands } });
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
        await Promise.all([
            releasePlaylistSlot(db, user.uid),
            db.collection('playlist_tracks').deleteMany({ playlistId, userId: user.uid })
        ]);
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
        const firstTrack = await db.collection('playlist_tracks').findOne(
            { playlistId, userId: user.uid },
            { sort: { order: 1, addedAt: 1 }, projection: { 'track.image': 1, 'track.coverImage': 1 } }
        );
        const nextCover = firstTrack?.track?.coverImage || firstTrack?.track?.image || '';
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

    router.route('/', createHistoryRoutes({ getDatabase, bus }));

    return router;
};
