import { prisma } from "../config/prisma.js";

type ColumnInfo = { table_name: string; column_name: string; data_type: string };

// This is intentionally an explicit compatibility contract for the Django schema.
// CREATE TABLE IF NOT EXISTS cannot repair a pre-existing table with missing columns.
const required: Record<string, Record<string, string>> = {
  auth_user: {
    id: "bigint", password: "character varying", username: "character varying",
    email: "character varying", is_active: "boolean", date_joined: "timestamp with time zone"
  },
  authtoken_token: {
    key: "character varying", user_id: "bigint", created: "timestamp with time zone"
  },
  documents_document: {
    id: "bigint", user_id: "bigint", title: "character varying", file: "character varying",
    file_type: "character varying", status: "character varying", processing_token: "character varying",
    created_at: "timestamp with time zone", updated_at: "timestamp with time zone"
  },
  documents_documentchunk: {
    id: "bigint", document_id: "bigint", content: "text", chunk_index: "integer",
    page_number: "integer", metadata: "jsonb", created_at: "timestamp with time zone"
  },
  chat_chatmessage: {
    id: "bigint", user_id: "bigint", question: "text", answer: "text",
    created_at: "timestamp with time zone"
  },
  evaluation_evaluationcase: {
    id: "bigint", user_id: "bigint", question: "text", expected_answer: "text",
    expected_keywords: "jsonb", created_at: "timestamp with time zone"
  },
  evaluation_evaluationresult: {
    id: "bigint", evaluation_case_id: "bigint", generated_answer: "text",
    retrieved_chunks: "integer", keyword_score: "double precision",
    retrieval_score: "double precision", answer_token_f1: "double precision", answer_exact_match: "boolean",
    created_at: "timestamp with time zone"
  }
};

async function main() {
  const columns = await prisma.$queryRaw<ColumnInfo[]>`
    SELECT table_name, column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = current_schema()
  `;
  const actual = new Map(columns.map(column => [
    `${column.table_name}.${column.column_name}`,
    column.data_type
  ]));

  const problems: string[] = [];
  for (const [table, expectedColumns] of Object.entries(required)) {
    for (const [column, expectedType] of Object.entries(expectedColumns)) {
      const key = `${table}.${column}`;
      const actualType = actual.get(key);
      if (!actualType) problems.push(`Missing required column: ${key} (expected ${expectedType})`);
      else if (actualType !== expectedType) {
        problems.push(`Incompatible column type: ${key}; expected ${expectedType}, found ${actualType}`);
      }
    }
  }

  if (problems.length) {
    console.error("Database schema is incompatible with the Node.js application:");
    for (const problem of problems) console.error(` - ${problem}`);
    console.error("Reconcile the Django schema in staging; do not use prisma db push or a destructive reset.");
    process.exitCode = 1;
    return;
  }

  console.info(`Database schema compatibility verified (${Object.keys(required).length} tables).`);
}

main()
  .catch(error => {
    console.error("Database schema verification failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
