# Frantic #154 — Independent CSV parser audit

**Target:** [noisy-fly/csv-reader-speed-01 at `96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a`](https://github.com/noisy-fly/csv-reader-speed-01/tree/96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a), `solve.js` and `main.ts`.

**Verdict:** 21 of 26 inputs matched the published npm `csv-reader@1.0.0`. Five mismatches disprove byte-identical output against that package for the tested boundaries. They do not establish whether the submission matches the separate make.fun house implementation described by `main.ts`, or whether its practice-set speed claim holds. Neither was measured here.

## Run

From the directory containing `audit.test.js`, with Node.js 22.18+ (tested on Linux with Node.js `v24.22.3`, npm `10.8.3`):

```sh
git clone https://github.com/noisy-fly/csv-reader-speed-01.git ../csv-reader-speed-01
git -C ../csv-reader-speed-01 checkout --detach 96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a
npm install --no-audit --no-fund --no-save --package-lock=false csv-reader@1.0.0
node audit.test.js
```

Skip the clone if the pinned checkout already exists, or pass a different checkout path as `node audit.test.js /path/to/checkout`. Exit `1` is expected at the audited commit: the test prints every mismatch before exiting.

Each parser receives the same complete decoded string, with comma delimiters, quote and multiline support, no trimming or type coercion, and no header. The npm run uses `skipEmptyLines: true` to match the target's documented omission of blank lines; this option also affects quoted empty records, as shown below. Streaming chunk splits are not tested. npm emits row arrays rather than a `{columns, rows, errors}` result, so its rows are wrapped with `columns: null` and `errors: []` for exact JSON comparison. No field values, line endings, or row widths are normalized. The test also runs `main.ts` with the same 26 cases and compares its `answers.json` bytes to the direct `solve.js` results.

## Acceptance results

| # | Check | Result | Matched / inputs | Finding |
|---|---|---|---:|---|
| 1 | Escaped double quotes | PASS | 4 / 4 | Interior, adjacent and terminal doubled quotes agree. |
| 2 | Newlines inside quoted fields | FAIL | 2 / 4 | LF agrees; embedded CRLF and bare CR become LF in the target. |
| 3 | CRLF record endings | PASS | 4 / 4 | Ordinary, quoted, blank and mixed-ending record cases agree. |
| 4 | Empty fields, including quoted empties | FAIL | 4 / 6 | Both single-field quoted empty records are retained only by the target under the aligned options. |
| 5 | Trailing delimiter and trailing newline | FAIL | 4 / 5 | A trailing delimiter that widens a later record loses the extra empty field in the target. |
| 6 | Oversized single fields | PASS | 3 / 3 | Exact agreement for 64 KiB and 1 MiB ASCII and a quoted UTF-8 field with a 1 MiB payload plus an escaped quote. |
| 7 | Per-item pass/fail report | PASS | — | All six categories are reported separately. |
| 8 | Runnable Node.js test | PASS | 26 inputs exercised | `audit.test.js` ran all checks; `main.ts` serialized 26/26 target answers exactly as `solve.js` returned them. |
| 9 | Minimal repros with expected and actual output | PASS | 5 / 5 | Every mismatch is reproduced below and printed by the test. |

## Minimal repros

Inputs and answers are JSON; the backslashes in the quoted strings denote literal line-ending characters in the CSV passed to the parsers. Expected means the observed npm answer, wrapped as described above.

### Embedded CRLF and bare CR

`solve.js` [`readQuoted`](https://github.com/noisy-fly/csv-reader-speed-01/blob/96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a/solve.js#L124-L128) appends LF for either CR form. npm preserves the characters inside quotes. The LF and unquoted CRLF controls matched, isolating the difference to embedded CR.

```text
Input:    {"text":"\"\r\n\"","header":false}
Expected: {"columns":null,"rows":[["\r\n"]],"errors":[]}
Actual:   {"columns":null,"rows":[["\n"]],"errors":[]}

Input:    {"text":"\"\r\"","header":false}
Expected: {"columns":null,"rows":[["\r"]],"errors":[]}
Actual:   {"columns":null,"rows":[["\n"]],"errors":[]}
```

### A one-field record containing a quoted empty string

The target's [blank-record filter](https://github.com/noisy-fly/csv-reader-speed-01/blob/96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a/solve.js#L182-L190) preserves a quoted empty. npm suppresses the EOF case even with `skipEmptyLines: false`; with the LF terminator it emits `[""]` only when that option is `false`. That setting also emits `[""]` for an unquoted blank line, which the target skips. The two-field quoted-empty control matched.

```text
Input:    {"text":"\"\"","header":false}
Expected: {"columns":null,"rows":[],"errors":[]}
Actual:   {"columns":null,"rows":[[""]],"errors":[]}

Input:    {"text":"\"\"\n","header":false}
Expected: {"columns":null,"rows":[],"errors":[]}
Actual:   {"columns":null,"rows":[[""]],"errors":[]}
```

### A trailing delimiter that widens a later record

The target [enforces first-record width](https://github.com/noisy-fly/csv-reader-speed-01/blob/96bd7fdc4992d4366c5dfa13c4b0aee08b692c9a/solve.js#L192-L203) and moves the extra empty string into `long_row.extra`. npm emits the full row. The isolated trailing delimiter `a,` matched, so the difference is width enforcement, not recognition of the delimiter.

```text
Input:    {"text":"a\na,","header":false}
Expected: {"columns":null,"rows":[["a"],["a",""]],"errors":[]}
Actual:   {"columns":null,"rows":[["a"],["a"]],"errors":[{"code":"long_row","line":2,"row":1,"extra":[""]}]}
```
