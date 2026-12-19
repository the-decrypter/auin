import { cp, mkdir, readFile } from 'node:fs/promises';
import {buildPages} from './workspaces.mjs';
import postgres from 'postgres';

if (process.env.VERCEL_ENV === 'production') {
  const connection = process.env.POSTGRES_URL_NON_POOLING || process.env.POSTGRES_URL;
  if (!connection) throw new Error('Connect the AUIN Supabase resource before deploying device activation.');
  const database = postgres(connection, { ssl: 'require', max: 1, connect_timeout: 15, prepare: false, onnotice: () => {} });
  try {
    const sql = await readFile(new URL('./device-schema.sql', import.meta.url), 'utf8');
    await database.begin(async tx => {
      await tx`select pg_advisory_xact_lock(1800202706)`;
      await tx.unsafe(sql).simple();
    });
    console.log('AUIN device schema is ready.');
  } finally {
    await database.end({ timeout: 5 });
  }
}

await mkdir('dist', { recursive: true });
for (const asset of ['index.html', 'directory.js', 'navigation.js', 'studio.js', 'studio.css', 'site.css', 'online.html', 'online.js', 'worker-protocol.js', 'activate.html', 'devices.js', 'model-downloads.html', 'model-downloads.js', 'chat.html', 'chat.js', 'website-preview.js', 'model-catalog.mjs', 'weekly.html', 'weekly.js', 'image-models.json', 'model-plan.json', '3070-model-plan.json', 'install.html', 'assets']) {
  await cp(asset, 'dist/' + asset, { recursive: true });
}

await buildPages();
