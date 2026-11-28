import { createRemoteJWKSet, jwtVerify } from 'jose';

const FIREBASE_JWKS = createRemoteJWKSet(
    new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com')
);

export const getFirebaseProjectId = () =>
    (process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '').trim();

export const isFirebaseConfigured = () => Boolean(getFirebaseProjectId());

export const verifyFirebaseToken = async (token) => {
    const projectId = getFirebaseProjectId();
    if (!projectId) {
        throw new Error('FIREBASE_PROJECT_ID is not configured');
    }
    const { payload } = await jwtVerify(token, FIREBASE_JWKS, {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId
    });
    if (!payload?.sub || typeof payload.sub !== 'string') {
        throw new Error('Invalid Firebase token subject');
    }
    return {
        uid: payload.sub,
        email: typeof payload.email === 'string' ? payload.email : '',
        name: typeof payload.name === 'string' ? payload.name : '',
        picture: typeof payload.picture === 'string' ? payload.picture : ''
    };
};
