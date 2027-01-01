import { spawnSync } from 'node:child_process';

const DATABASE_ID = 'edutrack_db';

function appwrite(args) {
  const executable = process.platform === 'win32' ? 'rtk.exe' : 'rtk';
  const result = spawnSync(executable, ['appwrite', ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run the authenticated Appwrite CLI: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`Appwrite command failed (exit ${result.status}). ${String(result.stderr || result.stdout).trim()}`);
  return JSON.parse(String(result.stdout).trim());
}

function main() {
  const tableList = appwrite(['tablesdb', 'list-tables', '--database-id', DATABASE_ID, '--json']);
  const tables = tableList.tables ?? [];
  const inventory = tables.map((item) => {
    const table = appwrite(['tablesdb', 'get-table', '--database-id', DATABASE_ID, '--table-id', item.$id, '--raw']);
    const rows = appwrite(['tablesdb', 'list-rows', '--database-id', DATABASE_ID, '--table-id', item.$id, '--limit', '1', '--select', '$id', '--json']);
    return {
      id: table.$id,
      name: table.name,
      enabled: table.enabled,
      rowSecurity: table.rowSecurity,
      tablePermissions: table.$permissions ?? [],
      columnCount: (table.columns ?? []).length,
      availableColumns: (table.columns ?? []).filter((column) => column.status === 'available').length,
      indexCount: (table.indexes ?? []).length,
      availableIndexes: (table.indexes ?? []).filter((index) => index.status === 'available').length,
      rowCount: rows.total,
    };
  });
  const buckets = appwrite(['storage', 'list-buckets', '--json']);
  const users = appwrite(['users', 'list', '--limit', '1', '--json']);
  const functions = appwrite(['functions', 'list', '--json']);

  console.log(JSON.stringify({
    databaseId: DATABASE_ID,
    tableCount: inventory.length,
    columnCount: inventory.reduce((total, table) => total + table.columnCount, 0),
    indexCount: inventory.reduce((total, table) => total + table.indexCount, 0),
    rowCount: inventory.reduce((total, table) => total + table.rowCount, 0),
    tables: inventory,
    bucketCount: buckets.total,
    buckets: (buckets.buckets ?? []).map((bucket) => ({ id: bucket.$id, enabled: bucket.enabled, fileSecurity: bucket.fileSecurity, permissions: bucket.$permissions ?? [], totalSize: bucket.totalSize })),
    authUserCount: users.total,
    functions: (functions.functions ?? []).map((fn) => ({ id: fn.$id, enabled: fn.enabled, live: fn.live, latestDeploymentStatus: fn.latestDeploymentStatus, execute: fn.execute, scopes: fn.scopes })),
  }, null, 2));
}

try {
  main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
