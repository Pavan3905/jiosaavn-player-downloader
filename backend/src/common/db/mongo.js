import { MongoClient } from 'mongodb';

let indexesInitialized = false;

export const isDbConfigured = () => Boolean(process.env.MONGODB_URI?.trim());

const ensureIndexes = async (db) => {
    if (indexesInitialized) return;
    await Promise.all([
        db.collection('liked_songs').createIndex({ userId: 1, trackId: 1 }, { unique: true }),
        db.collection('liked_songs').createIndex({ userId: 1, createdAt: -1 }),
        db.collection('playlists').createIndex({ userId: 1, updatedAt: -1 }),
        db.collection('playlist_tracks').createIndex({ playlistId: 1, trackId: 1 }, { unique: true }),
        db.collection('playlist_tracks').createIndex({ playlistId: 1, order: 1, addedAt: 1 }),
        db.collection('playback_devices').createIndex({ userId: 1, lastSeenAt: -1 }),
        db.collection('playback_commands').createIndex({ userId: 1, targetDeviceId: 1, seq: 1 }),
        db.collection('playback_commands').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    ]);
    indexesInitialized = true;
};

export const getDb = async () => {
    const uri = process.env.MONGODB_URI?.trim();
    if (!uri) {
        throw new Error('MONGODB_URI is not configured');
    }

    if (!globalThis.__musicMongoPromise) {
        const client = new MongoClient(uri, {
            maxPoolSize: 10,
            serverSelectionTimeoutMS: 5000
        });
        globalThis.__musicMongoPromise = client.connect().catch((err) => {
            globalThis.__musicMongoPromise = null;
            if (err?.name === 'MongoServerSelectionError' || err?.name === 'MongoNetworkError' || /SSL alert|ECONNREFUSED|ETIMEDOUT/i.test(err?.message || '')) {
                const friendly = new Error('Database unreachable — check MongoDB Atlas Network Access IP allowlist.');
                friendly.status = 503;
                throw friendly;
            }
            throw err;
        });
    }

    const client = await globalThis.__musicMongoPromise;
    const dbName = process.env.MONGODB_DB?.trim() || 'music';
    const db = client.db(dbName);
    await ensureIndexes(db);
    return db;
};
