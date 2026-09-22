import { DatabaseSync } from 'node:sqlite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dbPath = path.resolve(__dirname, '../telemetry.db');

try {
  const db = new DatabaseSync(dbPath);
  const delTel = db.prepare("DELETE FROM telemetry WHERE node_id != 'ASSAM-001'").run();
  const delAlt = db.prepare("DELETE FROM alerts WHERE node_id != 'ASSAM-001'").run();
  console.log(`Successfully purged false nodes! Telemetry deleted: ${delTel.changes}, Alerts deleted: ${delAlt.changes}`);
  
  const remaining = db.prepare("SELECT DISTINCT node_id, count(*) as count FROM telemetry GROUP BY node_id").all();
  console.log('Active verified nodes:', remaining);
} catch (err) {
  console.error('Error cleaning DB:', err.message);
}
