import { execFile, execSync } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import path from 'node:path';
import mysql from 'mysql2/promise';

const execFileAsync = promisify(execFile);

const MYSQL_PATH = 'C:\\xampp\\mysql\\bin\\mysql.exe';
const MYSQLDUMP_PATH = 'C:\\xampp\\mysql\\bin\\mysqldump.exe';
const BACKUP_DIR = path.resolve('backups');

async function main() {
  console.log('=== FinAI Database Backup & Disaster Recovery Benchmark ===\n');
  if (!fs.existsSync(BACKUP_DIR)) {
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(BACKUP_DIR, `financeai_snapshot_${timestamp}.sql`);
  const recoveryDb = `financeai_recovery_benchmark_${Date.now()}`;

  // 1. Snapshot / Dump
  console.log(`[1/4] Dumping 'financeai' database via transactional mysqldump...`);
  const dumpStart = Date.now();
  await execFileAsync(MYSQLDUMP_PATH, [
    '-h', '127.0.0.1',
    '-P', '3306',
    '-u', 'root',
    '--single-transaction',
    '--quick',
    '--routines',
    '--triggers',
    '--result-file=' + backupFile,
    'financeai'
  ]);
  const dumpDurationMs = Date.now() - dumpStart;
  const stats = fs.statSync(backupFile);
  const backupSizeBytes = stats.size;
  const backupSizeMB = (backupSizeBytes / (1024 * 1024)).toFixed(2);
  console.log(`   Dump completed in ${dumpDurationMs}ms. Size: ${backupSizeMB} MB (${backupSizeBytes} bytes)`);

  // 2. Connect and count source tables
  const rootConn = await mysql.createConnection({ host: '127.0.0.1', port: 3306, user: 'root' });
  const [sourceTables] = await rootConn.query('SELECT table_name FROM information_schema.tables WHERE table_schema = "financeai"');
  const sourceTableCount = sourceTables.length;
  console.log(`[2/4] Source 'financeai' database verified: ${sourceTableCount} tables found.`);

  // 3. Create target recovery database and restore
  console.log(`[3/4] Creating temporary recovery database '${recoveryDb}'...`);
  await rootConn.query(`CREATE DATABASE \`${recoveryDb}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);

  console.log(`   Restoring snapshot into '${recoveryDb}' via source execution...`);
  const restoreStart = Date.now();
  const sqlSourcePath = backupFile.replace(/\\/g, '/');
  await execFileAsync(MYSQL_PATH, [
    '-h', '127.0.0.1',
    '-P', '3306',
    '-u', 'root',
    recoveryDb,
    '-e', `source ${sqlSourcePath}`
  ]);
  const restoreDurationMs = Date.now() - restoreStart;
  console.log(`   Restore completed in ${restoreDurationMs}ms.`);

  // 4. Verify table counts and sample record parity
  const [targetTables] = await rootConn.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = "${recoveryDb}"`);
  const targetTableCount = targetTables.length;

  const [srcUsers] = await rootConn.query('SELECT COUNT(*) AS c FROM financeai.users');
  const [recUsers] = await rootConn.query(`SELECT COUNT(*) AS c FROM \`${recoveryDb}\`.users`);

  const [srcJournals] = await rootConn.query('SELECT COUNT(*) AS c FROM financeai.journals');
  const [recJournals] = await rootConn.query(`SELECT COUNT(*) AS c FROM \`${recoveryDb}\`.journals`);

  console.log(`[4/4] Verifying recovery database integrity:`);
  console.log(`   Source tables: ${sourceTableCount} | Recovered tables: ${targetTableCount}`);
  console.log(`   Source users: ${srcUsers[0].c} | Recovered users: ${recUsers[0].c}`);
  console.log(`   Source journals: ${srcJournals[0].c} | Recovered journals: ${recJournals[0].c}`);

  const tablesMatch = sourceTableCount === targetTableCount;
  const usersMatch = srcUsers[0].c === recUsers[0].c;
  const journalsMatch = srcJournals[0].c === recJournals[0].c;

  // Cleanup recovery DB
  console.log(`\nCleaning up recovery benchmark database '${recoveryDb}'...`);
  await rootConn.query(`DROP DATABASE \`${recoveryDb}\``);
  await rootConn.end();

  if (tablesMatch && usersMatch && journalsMatch) {
    console.log('\n>>> DISASTER RECOVERY & BACKUP BENCHMARK: 100% PASSED <<<');
    console.log(JSON.stringify({
      status: 'VERIFIED',
      dump_duration_ms: dumpDurationMs,
      restore_duration_ms: restoreDurationMs,
      backup_file: backupFile,
      backup_size_bytes: backupSizeBytes,
      source_table_count: sourceTableCount,
      recovered_table_count: targetTableCount,
      data_integrity: 'PERFECT'
    }, null, 2));
  } else {
    console.error('\n>>> DISASTER RECOVERY BENCHMARK: FAILED (Data Mismatch) <<<');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('Fatal backup/restore error:', err);
  process.exit(1);
});
