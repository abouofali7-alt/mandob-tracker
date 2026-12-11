/**
 * Dumps every table of the Turso database to JSON files.
 *
 * Used by .github/workflows/backup.yml on a daily schedule, but it can also be run locally:
 *   TURSO_DATABASE_URL=... TURSO_AUTH_TOKEN=... node scripts/dump-turso.js
 *
 * Read-only: the script never writes to the database.
 */
const path = require('path');
const fs = require('fs');

const url = process.env.TURSO_DATABASE_URL;
const token = process.env.TURSO_AUTH_TOKEN;

if (!url || !token) {
  console.error('TURSO_DATABASE_URL and TURSO_AUTH_TOKEN must be set.');
  process.exit(1);
}

const { createClient } = require('@libsql/client');
const client = createClient({
  url: url.replace(/^libsql:\/\//, 'https://'),
  authToken: token
});

const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const outDir = path.join(__dirname, '..', 'backups', `turso-${stamp}`);
fs.mkdirSync(outDir, { recursive: true });

(async () => {
  const tablesRes = await client.execute(
    "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
  );

  const manifest = {
    createdAt: new Date().toISOString(),
    tables: {},
    schemaVersion: null,
    totalRows: 0
  };
  let totalRows = 0;

  for (const { name } of tablesRes.rows) {
    const res = await client.execute(`SELECT * FROM "${name}"`);
    const rows = res.rows.map((row) => ({ ...row }));
    fs.writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(rows, null, 1), 'utf8');
    manifest.tables[name] = rows.length;
    totalRows += rows.length;
  }

  if (manifest.tables.system_settings !== undefined) {
    const ver = await client.execute("SELECT value FROM system_settings WHERE key = 'db_schema_version'");
    manifest.schemaVersion = ver.rows[0] ? ver.rows[0].value : null;
  }

  manifest.totalRows = totalRows;
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8');

  const size = fs.readdirSync(outDir).reduce((sum, f) => sum + fs.statSync(path.join(outDir, f)).size, 0);
  console.log(`tables: ${tablesRes.rows.length}`);
  console.log(`rows:   ${totalRows}`);
  console.log(`schema: ${manifest.schemaVersion}`);
  console.log(`size:   ${(size / 1024).toFixed(1)} KB`);
  console.log(`dir:    ${outDir}`);

  await client.close();
})().catch(async (err) => {
  console.error('BACKUP FAILED:', err.message);
  try {
    await client.close();
  } catch (_) {
    // ignore
  }
  process.exit(1);
});
