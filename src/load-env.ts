import { existsSync } from 'node:fs';

/** Load ./.env (git-ignored) into process.env if present. Import this first in entrypoints. */
if (existsSync('.env')) process.loadEnvFile('.env');
