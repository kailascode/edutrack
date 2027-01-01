import { spawnSync } from 'node:child_process';

const DATABASE_ID = 'edutrack_db';
const TABLE_ID = 'file_attachments';
const REVIEW_ID = 'EDUTRACK-SCHEMA-20261230-01';
const COLUMN = Object.freeze({ key: 'subject_id', type: 'varchar', size: 36, required: false });

function appwrite(args) {
  const executable = process.platform === 'win32' ? 'rtk.exe' : 'rtk';
  const result = spawnSync(executable, ['appwrite', ...args], {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024,
  });
  if (result.error) throw new Error(`Could not run the authenticated Appwrite CLI: ${result.error.message}`);
  if (result.status !== 0) throw new Error(`Appwrite command failed (exit ${result.status}). ${String(result.stderr || result.stdout).trim()}`);
  return String(result.stdout).trim();
}

function getTable() {
  return JSON.parse(appwrite([
    'tablesdb', 'get-table', '--database-id', DATABASE_ID, '--table-id', TABLE_ID, '--raw',
  ]));
}

function columnMatches(column) {
  return column.type === COLUMN.type && column.size === COLUMN.size && column.required === COLUMN.required;
}

async function main() {
  const args = process.argv.slice(2);
  const applying = args.includes('--apply-reviewed-schema');
  const reviewArg = args[args.indexOf('--review-id') + 1];

  if (!applying) {
    console.log(JSON.stringify({
      mode: 'plan only; no cloud writes',
      reviewId: REVIEW_ID,
      databaseId: DATABASE_ID,
      additiveChanges: [{ tableId: TABLE_ID, column: COLUMN, reason: 'Keep subject association for attachment authorization and filtering.' }],
      storage: 'Reuse the existing private file-secured assignment_files bucket; no bucket or permission changes in this migration.',
      applyCommand: `rtk node backend/database/migrate.mjs --apply-reviewed-schema --review-id ${REVIEW_ID}`,
    }, null, 2));
    return;
  }

  if (reviewArg !== REVIEW_ID) {
    throw new Error(`Refusing cloud writes. Review the plan and pass --review-id ${REVIEW_ID} after approval.`);
  }

  let table = getTable();
  const found = (table.columns ?? []).find((item) => item.key === COLUMN.key);
  if (found && !columnMatches(found)) {
    throw new Error(`Refusing to alter existing ${TABLE_ID}.${COLUMN.key}; current definition differs from the additive plan.`);
  }
  if (!found) {
    appwrite([
      'tablesdb', 'create-varchar-column',
      '--database-id', DATABASE_ID,
      '--table-id', TABLE_ID,
      '--key', COLUMN.key,
      '--size', String(COLUMN.size),
      '--required=false',
      '--description', 'Subject association for authorized attachment access',
      '--json',
      '--reason', `Approved EduTrack additive migration ${REVIEW_ID}`,
    ]);
  }

  for (let attempt = 0; attempt < 30; attempt += 1) {
    table = getTable();
    const current = (table.columns ?? []).find((item) => item.key === COLUMN.key);
    if (current && columnMatches(current) && current.status === 'available') {
      console.log(JSON.stringify({ result: found ? 'already present and verified' : 'created and verified', tableId: TABLE_ID, column: COLUMN }, null, 2));
      return;
    }
    if (current && !columnMatches(current)) throw new Error(`Created column ${COLUMN.key} does not match the reviewed definition.`);
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Timed out waiting for ${TABLE_ID}.${COLUMN.key} to become available.`);
}

main().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
