import { access } from "node:fs/promises";
import { prisma } from "../config/prisma.js";
import { resolveUploadPath } from "../shared/upload-path.js";

type CountRow = { table_name: string; row_count: bigint };
type IntegrityRow = { check_name: string; invalid_count: bigint };

async function main() {
  console.info("Starting read-only Django-to-Node migration rehearsal.");
  const counts = await prisma.$queryRawUnsafe<CountRow[]>(`
    SELECT 'auth_user' AS table_name, COUNT(*)::bigint AS row_count FROM auth_user
    UNION ALL SELECT 'authtoken_token', COUNT(*)::bigint FROM authtoken_token
    UNION ALL SELECT 'documents_document', COUNT(*)::bigint FROM documents_document
    UNION ALL SELECT 'documents_documentchunk', COUNT(*)::bigint FROM documents_documentchunk
    UNION ALL SELECT 'chat_chatmessage', COUNT(*)::bigint FROM chat_chatmessage
    UNION ALL SELECT 'evaluation_evaluationcase', COUNT(*)::bigint FROM evaluation_evaluationcase
    UNION ALL SELECT 'evaluation_evaluationresult', COUNT(*)::bigint FROM evaluation_evaluationresult
  `);
  console.info("Restored row counts:");
  for (const row of counts) console.info(`  ${row.table_name}: ${row.row_count.toString()}`);

  const integrity = await prisma.$queryRawUnsafe<IntegrityRow[]>(`
    SELECT 'orphan DRF tokens' AS check_name, COUNT(*)::bigint AS invalid_count
      FROM authtoken_token t LEFT JOIN auth_user u ON u.id = t.user_id WHERE u.id IS NULL
    UNION ALL SELECT 'documents without owners', COUNT(*)::bigint
      FROM documents_document d LEFT JOIN auth_user u ON u.id = d.user_id WHERE u.id IS NULL
    UNION ALL SELECT 'chunks without documents', COUNT(*)::bigint
      FROM documents_documentchunk c LEFT JOIN documents_document d ON d.id = c.document_id WHERE d.id IS NULL
    UNION ALL SELECT 'chat messages without owners', COUNT(*)::bigint
      FROM chat_chatmessage m LEFT JOIN auth_user u ON u.id = m.user_id WHERE u.id IS NULL
    UNION ALL SELECT 'evaluation cases without owners', COUNT(*)::bigint
      FROM evaluation_evaluationcase c LEFT JOIN auth_user u ON u.id = c.user_id WHERE u.id IS NULL
    UNION ALL SELECT 'evaluation results without cases', COUNT(*)::bigint
      FROM evaluation_evaluationresult r LEFT JOIN evaluation_evaluationcase c ON c.id = r.evaluation_case_id WHERE c.id IS NULL
    UNION ALL SELECT 'documents with invalid status', COUNT(*)::bigint
      FROM documents_document WHERE status NOT IN ('pending', 'processing', 'processed', 'failed', 'deleting')
  `);
  const failed = integrity.filter(row => row.invalid_count > 0n);
  console.info("Referential integrity checks:");
  for (const row of integrity) console.info(`  ${row.check_name}: ${row.invalid_count.toString()}`);

  let missingMedia = 0;
  let invalidPaths = 0;
  let checkedMedia = 0;
  let cursor: bigint | undefined;
  while (true) {
    const batch = await prisma.document.findMany({
      ...(cursor === undefined ? {} : { cursor: { id: cursor }, skip: 1 }),
      orderBy: { id: "asc" }, take: 200, select: { id: true, file: true }
    });
    if (!batch.length) break;
    for (const document of batch) {
      checkedMedia += 1;
      try { await access(resolveUploadPath(document.file)); }
      catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "ENOENT") missingMedia += 1;
        else invalidPaths += 1;
        console.error(`  media check failed for document ${document.id.toString()}: ${String(error)}`);
      }
    }
    cursor = batch[batch.length - 1]!.id;
  }
  console.info(`Media files checked: ${checkedMedia}; missing: ${missingMedia}; invalid paths/unreadable: ${invalidPaths}`);

  if (failed.length || missingMedia || invalidPaths) {
    console.error("Migration rehearsal FAILED. Resolve all integrity/media issues before production cutover.");
    process.exitCode = 1;
  } else {
    console.info("Migration rehearsal PASSED. This is a read-only check, not a production cutover.");
  }
}

main().catch(error => { console.error("Migration rehearsal failed unexpectedly", error); process.exitCode = 1; })
  .finally(async () => { await prisma.$disconnect(); });
