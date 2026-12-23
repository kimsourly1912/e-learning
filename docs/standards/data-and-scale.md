# Data and scale standard

Keep every request small enough for D1 and one Worker. Tables are in [data-model.md](../data-model.md).

## Queries

- A new filter or sort on a table that grows has an index, or a written reason it may scan (as title search does in [data-model.md](../data-model.md)). Check: review.
- A new list read has a limit, or says what bounds it (a unique key, a cap elsewhere). Some older reads have neither: [open-questions.md](../open-questions.md). Check: review.
- A request never runs one query per row. Read the set with one query; a job may go row by row over a limited list. Check: review.
- Many ids travel as one JSON parameter, or in pieces under 100: D1 allows 100 bound parameters a query. Check: review.
- A batch with many rows is split into statements under D1's limits, inside the same `runBatch`. Check: the feature's `*.d1.test.ts`.
- Select the columns you need: a row may hold a long document. Check: review.

## Sizes

- Every string, list and file in an input has a maximum, shared with the form through `shared/`. Check: `test/unit/contracts.test.ts`.
- A reply stays small for the largest allowed data: page it, or cap the input that grows it. Check: review.
- Big files go to R2; D1 holds their key. Check: review.
- A parser gets a size cap before it runs, and its worst input is measured: a 20,000-key file once cost about 8 s of CPU ([0052](../decisions/0052-public-lesson-format-v1.md)). Check: the parser's tests.

## Platform limits (Workers Paid, checked 2026-12-23)

| Limit | Value |
| --- | --- |
| D1 queries per request | 1,000; one `db.batch` counts as one |
| D1 bound parameters per query | 100 |
| D1 SQL statement | 100 KB, also inside a batch |
| D1 row, string or BLOB | 2 MB |
| D1 `LIKE` pattern | 50 bytes: search with `instr` ([0022](../decisions/0022-title-search-with-instr.md)) |
| D1 query time, result size | 30 s, 50 MB |
| D1 database size | 10 GB, can't be raised |
| Worker CPU per request | 30 s by default, at most 5 min |
| Worker memory | 128 MB, shared by the requests in one copy |
| Worker startup | 1 s of CPU |
| Request body (our domain's plan) | 100 MB, so we cap far lower ([Files](../security.md#files)) |

Current values: [D1 limits](https://developers.cloudflare.com/d1/platform/limits/),
[Workers limits](https://developers.cloudflare.com/workers/platform/limits/). Check them before a design that comes near one.

## Start cost and client weight

- `server/middleware` and `server/plugins` load a feature or auth with `await import()` inside the handler ([0079](../decisions/0079-worker-files-stay-separate.md)). Check: `node scripts/check-worker-start.ts` in CI.
- No learner page loads the visual editor, Shiki or Mermaid at once. Check: `node scripts/check-client-chunks.ts` in CI.
- A new dependency is checked for what it adds to the Worker and the learner's page. Check: review.

## Before the pull request

- [ ] New filters and sorts have indexes; new lists have a limit or a written bound.
- [ ] No query runs once per row, and no statement can pass 100 parameters or 100 KB.
- [ ] Inputs and replies are bounded for the largest allowed data.
- [ ] CPU-heavy work is capped before it starts; nothing new loads at Worker start.
