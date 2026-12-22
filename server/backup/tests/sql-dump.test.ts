import { describe, expect, it } from "vitest";
import { CHUNK_BYTES, LONG_VALUES_TABLE, MAX_STATEMENT_BYTES, parentsFirst, rowStatements, splitText, sqlLiteral } from "#server/backup/sql-dump";

const bytes = (text: string) => new TextEncoder().encode(text).length;

describe("sqlLiteral", () => {
  it("writes each D1 value so SQLite reads back the same value", () => {
    expect(sqlLiteral(null)).toBe("NULL");
    expect(sqlLiteral(42)).toBe("42");
    expect(sqlLiteral(-0.5)).toBe("-0.5");
    expect(sqlLiteral(1781222400000)).toBe("1781222400000");
    expect(sqlLiteral("it's; -- not a comment")).toBe("'it''s; -- not a comment'");
    expect(sqlLiteral("line\nbreak ☺")).toBe("'line\nbreak ☺'");
    expect(sqlLiteral("a\u0000b")).toBe("CAST(X'610062' AS TEXT)");
    expect(sqlLiteral([0, 255, 16])).toBe("X'00ff10'");
    expect(sqlLiteral(new Uint8Array([1, 2]).buffer)).toBe("X'0102'");
  });

  it("refuses values it can't write back exactly", () => {
    expect(() => sqlLiteral(2 ** 53 + 2)).toThrow("2^53");
    expect(() => sqlLiteral(Number.NaN)).toThrow();
    expect(() => sqlLiteral({ a: 1 })).toThrow();
  });
});

describe("splitText", () => {
  it("keeps every piece under the limit, counts quotes twice and never splits a character", () => {
    const text = "ab'☺😀".repeat(1000);
    const pieces = splitText({ text, maxBytes: 100 });
    expect(pieces.join("")).toBe(text);
    for (const piece of pieces) expect(bytes(sqlLiteral(piece)) - 2).toBeLessThanOrEqual(100);
    expect(pieces.every((piece) => !/[\uD800-\uDBFF]$/.test(piece))).toBe(true);
  });

  it("returns one empty piece for empty text", () => {
    expect(splitText({ text: "", maxBytes: 10 })).toEqual([""]);
  });
});

describe("rowStatements", () => {
  it("writes a normal row as one INSERT with quoted names", () => {
    expect(rowStatements({ table: "my table", columns: ["id", 'we"ird'], row: { id: 1, 'we"ird': "x" } })).toEqual([
      `INSERT INTO "my table" ("id", "we""ird") VALUES (1, 'x');`,
    ]);
  });

  it("builds a value too long for one statement in pieces, then inserts the row whole", () => {
    const body = JSON.stringify({ text: "Khmer ក ".repeat(60_000) });
    const statements = rowStatements({ table: "lessons", columns: ["id", "document_body"], row: { id: "l1", document_body: body } });
    for (const statement of statements) expect(bytes(statement)).toBeLessThanOrEqual(MAX_STATEMENT_BYTES);
    expect(statements[0]).toMatch(new RegExp(`^INSERT INTO "${LONG_VALUES_TABLE}" \\("id", "value"\\) VALUES \\(0, '`));
    expect(statements.filter((statement) => statement.startsWith(`UPDATE "${LONG_VALUES_TABLE}"`)).length).toBeGreaterThan(5);
    expect(statements.at(-2)).toBe(
      `INSERT INTO "lessons" ("id", "document_body") VALUES ('l1', (SELECT "value" FROM "${LONG_VALUES_TABLE}" WHERE "id" = 0));`,
    );
    expect(statements.at(-1)).toBe(`DELETE FROM "${LONG_VALUES_TABLE}";`);
    expect(CHUNK_BYTES).toBeLessThan(MAX_STATEMENT_BYTES);
  });

  it("moves values out until the row fits when many medium values add up", () => {
    const row = { a: "x".repeat(50_000), b: "y".repeat(50_000), c: "z".repeat(50_000), d: "short" };
    const statements = rowStatements({ table: "t", columns: ["a", "b", "c", "d"], row });
    const insert = statements.at(-2) ?? "";
    expect(insert).toContain("'short'");
    expect(insert.match(/SELECT "value"/g)?.length).toBe(2);
    for (const statement of statements) expect(bytes(statement)).toBeLessThanOrEqual(MAX_STATEMENT_BYTES);
  });

  it("refuses a row that can't fit even with its text moved out", () => {
    const blob = Array.from({ length: 50_000 }, () => 7);
    expect(() => rowStatements({ table: "t", columns: ["b"], row: { b: blob } })).toThrow("too long to back up");
  });
});

describe("parentsFirst", () => {
  it("orders tables so parents come before children, ignoring self references", () => {
    const order = parentsFirst([
      { name: "lessons", columns: [], parents: ["sections", "courses"] },
      { name: "sections", columns: [], parents: ["courses"] },
      { name: "courses", columns: [], parents: ["categories", "courses"] },
      { name: "categories", columns: [], parents: [] },
      { name: "audit", columns: [], parents: ["gone"] },
    ]).map((table) => table.name);
    expect(order).toEqual(["categories", "audit", "courses", "sections", "lessons"]);
  });

  it("keeps schema order for a cycle instead of looping", () => {
    const order = parentsFirst([
      { name: "a", columns: [], parents: ["b"] },
      { name: "b", columns: [], parents: ["a"] },
    ]).map((table) => table.name);
    expect(order).toEqual(["a", "b"]);
  });
});
