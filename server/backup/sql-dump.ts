// Turns the D1 database into SQL that rebuilds it in an empty database: `wrangler d1 execute <db> --file <dump.sql>`.
// All rows are read in one D1 batch, which is one transaction, so the dump is one consistent moment (decision 0038).
//
// D1 refuses any statement over 100 KB, but a document lesson may hold 500,000 characters, and its JSON check
// (json_valid) forbids inserting it in parts. So a row that doesn't fit has its longest text values built up first in a
// helper table, in pieces, and the row's INSERT reads them from there. Tables and indexes come first (a foreign key to
// columns other than the primary key needs its unique index to exist), then rows (parents before children), then views
// and triggers: a trigger must not fire while old rows are put back.
import type { BackupDb } from "./backup.types.ts";

/** Room under D1's 100 KB statement limit (D1 counts bytes). */
export const MAX_STATEMENT_BYTES = 90_000;
/** The most bytes of one piece of a long text value. */
export const CHUNK_BYTES = 60_000;
/** Holds long text values while a restore runs; dropped at its end. */
export const LONG_VALUES_TABLE = "_backup_long_values";

const SCHEMA_SQL =
  "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\' " +
  "AND name NOT LIKE '\\_cf\\_%' ESCAPE '\\' AND name <> '" +
  LONG_VALUES_TABLE +
  "' ORDER BY rowid";

interface SchemaRow {
  type: string;
  name: string;
  tbl_name: string;
  sql: string;
}

interface TableInfo {
  name: string;
  columns: string[];
  parents: string[];
}

export interface DatabaseDump {
  /** One SQL statement each, every one under MAX_STATEMENT_BYTES. */
  statements: string[];
  tables: number;
  rows: number;
}

const encoder = new TextEncoder();

function byteLength(text: string) {
  return encoder.encode(text).length;
}

export function quoteIdentifier(name: string) {
  return `"${name.replaceAll('"', '""')}"`;
}

function hex(bytes: Uint8Array) {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

/** A text value as SQL. A NUL would end the statement early, so text holding one is written as UTF-8 bytes. */
function textLiteral(text: string) {
  if (text.includes("\u0000")) return `CAST(X'${hex(encoder.encode(text))}' AS TEXT)`;
  return `'${text.replaceAll("'", "''")}'`;
}

function blobBytes(value: unknown) {
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  if (Array.isArray(value) && value.every((item) => Number.isInteger(item) && item >= 0 && item <= 255)) {
    return Uint8Array.from(value as number[]);
  }
  return undefined;
}

/** One value read from D1, written as a SQL literal that gives back the same value. */
export function sqlLiteral(value: unknown) {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`Can't back up the number ${value}`);
    // D1 hands integers to JavaScript as numbers: one above 2^53 has already lost digits, so stop instead of saving it.
    if (Number.isInteger(value) && !Number.isSafeInteger(value)) throw new Error("Can't back up an integer above 2^53");
    return String(value);
  }
  if (typeof value === "string") return textLiteral(value);
  const bytes = blobBytes(value);
  if (bytes) return `X'${hex(bytes)}'`;
  throw new Error(`Can't back up a value of type ${typeof value}`);
}

interface SplitTextOptions {
  text: string;
  maxBytes: number;
}

/** Splits text into pieces whose SQL literals each stay under maxBytes. Never splits a character. */
export function splitText(options: SplitTextOptions) {
  const { text, maxBytes } = options;
  const hexWritten = text.includes("\u0000");
  const pieces: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const character of text) {
    const characterBytes = byteLength(character) * (hexWritten ? 2 : 1) + (character === "'" ? 1 : 0);
    if (currentBytes + characterBytes > maxBytes && current.length > 0) {
      pieces.push(current);
      current = "";
      currentBytes = 0;
    }
    current += character;
    currentBytes += characterBytes;
  }
  if (current.length > 0 || pieces.length === 0) pieces.push(current);
  return pieces;
}

interface RowStatementsOptions {
  table: string;
  columns: string[];
  row: Record<string, unknown>;
}

/** The statements that put one row back. Usually one INSERT; a row too long for one statement takes several. */
export function rowStatements(options: RowStatementsOptions) {
  const { table, columns, row } = options;
  const values = columns.map((column) => sqlLiteral(row[column]));
  const columnList = columns.map(quoteIdentifier).join(", ");
  const insert = () => `INSERT INTO ${quoteIdentifier(table)} (${columnList}) VALUES (${values.join(", ")});`;
  if (byteLength(insert()) <= MAX_STATEMENT_BYTES) return [insert()];

  const longValues = quoteIdentifier(LONG_VALUES_TABLE);
  const statements: string[] = [];
  const longest = columns
    .map((column, index) => ({ index, value: row[column] }))
    .filter((entry): entry is { index: number; value: string } => typeof entry.value === "string")
    .sort((a, b) => byteLength(sqlLiteral(b.value)) - byteLength(sqlLiteral(a.value)));
  for (const [id, entry] of longest.entries()) {
    const [first = "", ...rest] = splitText({ text: entry.value, maxBytes: CHUNK_BYTES });
    statements.push(`INSERT INTO ${longValues} ("id", "value") VALUES (${id}, ${textLiteral(first)});`);
    for (const piece of rest) {
      statements.push(`UPDATE ${longValues} SET "value" = "value" || ${textLiteral(piece)} WHERE "id" = ${id};`);
    }
    values[entry.index] = `(SELECT "value" FROM ${longValues} WHERE "id" = ${id})`;
    if (byteLength(insert()) <= MAX_STATEMENT_BYTES) break;
  }
  if (byteLength(insert()) > MAX_STATEMENT_BYTES) throw new Error(`A row of ${table} is too long to back up`);
  statements.push(insert(), `DELETE FROM ${longValues};`);
  return statements;
}

/** Parents before children, so foreign keys hold as rows go in. A cycle keeps schema order (foreign keys are deferred). */
export function parentsFirst(tables: TableInfo[]) {
  const ordered: TableInfo[] = [];
  const placed = new Set<string>();
  let remaining = [...tables];
  while (remaining.length > 0) {
    const ready = remaining.filter((table) =>
      table.parents.every((parent) => parent === table.name || placed.has(parent) || !tables.some((t) => t.name === parent)),
    );
    const next = ready.length > 0 ? ready : remaining.slice(0, 1);
    for (const table of next) {
      ordered.push(table);
      placed.add(table.name);
    }
    remaining = remaining.filter((table) => !placed.has(table.name));
  }
  return ordered;
}

interface TableInfoOptions {
  db: BackupDb;
  name: string;
}

async function tableInfo(options: TableInfoOptions): Promise<TableInfo> {
  const { db, name } = options;
  const [columns, foreignKeys] = await Promise.all([
    db.prepare(`PRAGMA table_info(${quoteIdentifier(name)})`).all<{ name: string }>(),
    db.prepare(`PRAGMA foreign_key_list(${quoteIdentifier(name)})`).all<{ table: string }>(),
  ]);
  return {
    name,
    columns: columns.results.map((column) => column.name),
    parents: [...new Set(foreignKeys.results.map((key) => key.table))],
  };
}

/** Reads the whole database in one transaction and returns the SQL that rebuilds it. */
export async function dumpDatabase(db: BackupDb): Promise<DatabaseDump> {
  const schema = (await db.prepare(SCHEMA_SQL).all<SchemaRow>()).results;
  const tableRows = schema.filter((entry) => entry.type === "table");
  const tables = await Promise.all(tableRows.map((entry) => tableInfo({ db, name: entry.name })));

  const selects = tables.map((table) =>
    db.prepare(`SELECT ${table.columns.map(quoteIdentifier).join(", ")} FROM ${quoteIdentifier(table.name)}`),
  );
  const [schemaAgain, ...rowsByTable] = await db.batch([db.prepare(SCHEMA_SQL), ...selects]);
  // The column lists were read before the batch: a migration in between would make them wrong, so try again tomorrow.
  if (JSON.stringify(schemaAgain?.results) !== JSON.stringify(schema)) throw new Error("The schema changed during the backup");

  const rowsOf = new Map(tables.map((table, index) => [table.name, rowsByTable[index]?.results ?? []]));
  const statements = ["PRAGMA defer_foreign_keys = true;"];
  for (const entry of tableRows) statements.push(`${entry.sql};`);
  for (const entry of schema.filter((item) => item.type === "index")) statements.push(`${entry.sql};`);
  statements.push(`CREATE TABLE ${quoteIdentifier(LONG_VALUES_TABLE)} ("id" INTEGER PRIMARY KEY, "value" TEXT NOT NULL);`);
  let rows = 0;
  for (const table of parentsFirst(tables)) {
    for (const row of rowsOf.get(table.name) ?? []) {
      statements.push(...rowStatements({ table: table.name, columns: table.columns, row }));
      rows += 1;
    }
  }
  statements.push(`DROP TABLE ${quoteIdentifier(LONG_VALUES_TABLE)};`);
  for (const type of ["view", "trigger"]) {
    for (const entry of schema.filter((item) => item.type === type)) statements.push(`${entry.sql};`);
  }
  return { statements, tables: tables.length, rows };
}
