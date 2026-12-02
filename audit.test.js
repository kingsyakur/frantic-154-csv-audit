const { execFileSync } = require('node:child_process');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { Readable } = require('node:stream');
const { pathToFileURL } = require('node:url');
const CsvReader = require('csv-reader');

const groups = [
  ['Quote escaping', [
    ['interior doubled quote', '"a""b",c\n'],
    ['field consisting of a literal quote at EOF', '""""'],
    ['adjacent escaped quotes and a quoted comma', '"a""""b","c,d"'],
    ['terminal escaped quote before CRLF', '"a"""\r\n'],
  ]],
  ['Embedded newlines', [
    ['embedded LF and a following record', '"a\nb",c\nx,y\n'],
    ['embedded consecutive LF', '"\n\n"'],
    ['embedded CRLF', '"\r\n"'],
    ['embedded lone CR', '"\r"'],
  ]],
  ['CRLF record endings', [
    ['two CRLF records', 'a,b\r\nc,d\r\n'],
    ['quoted fields terminated by CRLF', '"a",b\r\nc,"d"\r\n'],
    ['leading, intervening and trailing blank CRLF lines', '\r\na\r\n\r\nb\r\n\r\n'],
    ['mixed CRLF and LF without a final terminator', 'a\r\nb\nc'],
  ]],
  ['Empty fields', [
    ['leading and interior empty fields', ',a,,b\n'],
    ['two empty quoted fields', '"",""\n'],
    ['single quoted empty field at EOF', '""'],
    ['single quoted empty field before LF', '""\n'],
    ['empty document', ''],
    ['blank line', '\n'],
  ]],
  ['Trailing delimiter and newline', [
    ['terminal delimiter at EOF', 'a,'],
    ['terminal delimiter before LF', 'a,\n'],
    ['terminal delimiters before CRLF', 'a,,\r\n'],
    ['trailing blank LF lines', 'a\n\n'],
    ['delimiter widening a record', 'a\na,'],
  ]],
  ['Oversized fields', [
    ['64 KiB unquoted ASCII at EOF', 'x'.repeat(64 * 1024)],
    ['1 MiB unquoted ASCII followed by a delimiter', `${'x'.repeat(1024 * 1024)},end\n`],
    ['1 MiB quoted UTF-8 payload with a doubled quote', `"${'é'.repeat(512 * 1024)}""x",end\r\n`],
  ]],
];

async function referenceAnswer(text) {
  const source = Readable.from([text]);
  const reader = new CsvReader({
    delimiter: ',',
    multiline: true,
    allowQuotes: true,
    skipEmptyLines: true,
    parseNumbers: false,
    parseBooleans: false,
    trim: false,
  });
  const rows = [];
  source.pipe(reader);
  for await (const row of reader) rows.push(row);
  return { columns: null, rows, errors: [] };
}

function checkDriver(target, cases, answers) {
  const dir = mkdtempSync(join(tmpdir(), 'frantic-154-'));
  try {
    writeFileSync(join(dir, 'cases.json'), JSON.stringify(cases));
    execFileSync(process.execPath, [join(target, 'main.ts')], {
      env: { ...process.env, MAKEFUN_INPUT_DIR: dir, MAKEFUN_OUTPUT_DIR: dir },
    });
    const actual = readFileSync(join(dir, 'answers.json'));
    if (!actual.equals(Buffer.from(JSON.stringify(answers)))) {
      throw new Error('answers.json is not byte-identical to the direct solve.js results');
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main() {
  const version = require('csv-reader/package.json').version;
  if (version !== '1.0.0') throw new Error(`Install csv-reader@1.0.0 (found ${version})`);
  const target = resolve(process.argv[2] ?? join(__dirname, '..', 'csv-reader-speed-01'));
  const { run } = await import(pathToFileURL(join(target, 'solve.js')).href);
  const cases = [];
  const answers = [];
  let failures = 0;
  console.log(`Node ${process.version}; npm reference csv-reader@${version}`);

  for (const [group, inputs] of groups) {
    const mismatches = [];
    for (const [id, text] of inputs) {
      const input = { text, header: false };
      const expected = JSON.stringify(await referenceAnswer(text));
      const answer = run(input);
      const actual = JSON.stringify(answer);
      cases.push({ id, input });
      answers.push(answer);
      if (actual !== expected) mismatches.push({ id, input, expected, actual });
    }
    failures += mismatches.length;
    console.log(`${mismatches.length ? 'FAIL' : 'PASS'} ${group}: ${inputs.length - mismatches.length}/${inputs.length} match`);
    for (const { id, input, expected, actual } of mismatches) {
      console.log(`  ${id}\n    input    ${JSON.stringify(input)}\n    expected ${expected}\n    actual   ${actual}`);
    }
  }

  checkDriver(target, cases, answers);
  console.log(`PASS main.ts driver: ${cases.length}/${cases.length} answers serialized exactly as solve.js returned them`);
  console.log(`${cases.length - failures}/${cases.length} inputs match npm csv-reader; ${failures} mismatches`);
  process.exitCode = failures ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
