import { pbkdf2Sync, randomBytes } from 'node:crypto';

const temporaryPassword = randomBytes(24).toString('base64url');
const salt = randomBytes(16).toString('base64url');
const hash = pbkdf2Sync(temporaryPassword, Buffer.from(salt, 'base64url'), 210000, 32, 'sha256').toString('base64url');

process.stdout.write('Temporary password (share only through the trusted channel used for identity review):\n');
process.stdout.write(temporaryPassword + '\n\n');
process.stdout.write('PBKDF2 hash for the Cloudflare D1 users.password_hash field:\n');
process.stdout.write('pbkdf2-sha256$210000$' + salt + '$' + hash + '\n');
