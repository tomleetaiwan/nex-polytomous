import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { decodeNexus, NexusError, parseNexus } from "../src/nexus.ts";
import { buildKey, filterMatrix } from "../src/key.ts";
import type { Locale } from "../src/types.ts";

const bytes = readFileSync(new URL("../2009-early-and-middle-devonian-phacopidae-of-south-moroccan.nex", import.meta.url));
const source = decodeNexus(bytes);
const sample = `#NEXUS
BEGIN TAXA;
DIMENSIONS NTAX=2;
TAXLABELS 'Taxon A' 'Taxon B';
END;
BEGIN CHARACTERS;
DIMENSIONS NCHAR=2;
FORMAT DATATYPE=STANDARD SYMBOLS="01" MISSING=? GAP=-;
CHARLABELS 'First [literal]' 'Second';
STATELABELS 1 'zero' 'one', 2 'absent' 'present';
MATRIX
'Taxon A' 0 1
'Taxon B' 10
;
END;
`;

function rejects(text: string, code: string, locale: Locale = "en"): NexusError {
  let error: unknown;
  try { parseNexus(text, locale); } catch (caught) { error = caught; }
  assert.ok(error instanceof NexusError, `Expected ${code}`);
  assert.equal(error.diagnostic.code, code);
  assert.equal(error.diagnostic.severity, "error");
  assert.ok(error.message.length > 0);
  return error;
}

test("R01–R02: checksum, original dimensions, order, literal quotes and labels", () => {
  assert.equal(createHash("sha256").update(bytes).digest("hex"), "5367ecb038b2943f1e25b0845e55819544610de60e39f48db1a469afe0009c33");
  const matrix = parseNexus(source);
  assert.equal(matrix.taxa.length, 29);
  assert.equal(matrix.characters.length, 40);
  assert.ok(matrix.rows.every(row => row.length === 40));
  assert.equal(matrix.taxa[0], "Calyptaulax glabella");
  assert.equal(matrix.taxa[28], "Ananaspis fecunda");
  assert.equal(matrix.characters[0]!.name, "Glabellar width [1 modified]");
  assert.equal(matrix.characters[0]!.stateLabels.get(0), "51-55.9%");
  assert.equal(matrix.characters[31]!.name, "'Marginulation'");
  assert.equal(matrix.rows[1]!.join(""), "0200300000013000012000010300000000000100");
  assert.equal(matrix.rows[3]!.join(""), "2313121100103112110010012100011000202000");
  assert.ok(matrix.characters[28]!.stateLabels.get(0)!.includes("first segment's"));
  assert.equal(matrix.characters[30]!.stateLabels.get(0), 'low, <60"?');
  assert.deepEqual(matrix.diagnostics.map(diagnostic => diagnostic.code), ["W_IGNORED_BLOCK"]);
});

test("P01: case insensitive commands, nested comments, quoted punctuation, underscore and reversed MATRIX order", () => {
  const text = sample.replace("#NEXUS", "\uFEFF \n#nexus [outer [nested] comment]")
    .replaceAll("'Taxon A'", "'Taxon_A,; (x)''s [literal]'")
    .replace("'Taxon_A,; (x)''s [literal]' 0 1\n'Taxon B' 10", "'Taxon B' 10\n'Taxon_A,; (x)''s [literal]' 0 [a [b]] 1")
    .replace("CHARLABELS", "charlabels");
  const matrix = parseNexus(text);
  assert.deepEqual(matrix.taxa, ["Taxon_A,; (x)'s [literal]", "Taxon B"]);
  assert.deepEqual(matrix.rows, [["0", "1"], ["1", "0"]]);
  assert.equal(matrix.characters[0]!.name, "First [literal]");
});

test("P02: all required declarations and structural mismatches fail", () => {
  for (const name of ["TAXLABELS", "CHARLABELS", "STATELABELS", "FORMAT", "MATRIX"]) {
    rejects(sample.replace(new RegExp(`${name}\\b[^;]*;`, "u"), ""), "E_REQUIRED_COMMAND");
  }
  rejects(sample.replace("DIMENSIONS NCHAR=2;", ""), "E_REQUIRED_COMMAND");
  rejects(sample.replace("NTAX=2", "NTAX=3"), "E_NTAX");
  rejects(sample.replace("NCHAR=2", "NCHAR=3"), "E_NCHAR");
  rejects(sample.replace("'Taxon B' 10", "'Unknown' 10"), "E_UNKNOWN_TAXON");
  rejects(sample.replace("'Taxon B' 10", "'Taxon A' 10"), "E_DUPLICATE_TAXON");
  rejects(sample.replace("'Taxon B' 10", ""), "E_MISSING_TAXON");
  rejects(sample.replace("TAXLABELS 'Taxon A' 'Taxon B'", "TAXLABELS 'Taxon A' 'Taxon A'"), "E_DUPLICATE_TAXON");
  rejects(sample.replace("TAXLABELS 'Taxon A' 'Taxon B'", "TAXLABELS '' 'Taxon B'"), "E_LABEL");
  rejects(sample.replace("'First [literal]'", "''"), "E_LABEL");
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' 0"), "E_MATRIX_LENGTH");
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' 012"), "E_MATRIX_STATE");
  rejects(sample.replace("NCHAR=2", "NCHAR=0"), "E_NCHAR");
});

test("P03: unsupported interpretation options and quoted states are rejected explicitly", () => {
  for (const option of ["INTERLEAVE", "INTERLEAVE=YES", "INTERLEAVE=TRUE", "INTERLEAVE=1", "TRANSPOSE", "TOKENS", "MATCHCHAR=.", 'EQUATE="A=0"', "RESPECTCASE", "LABELS=NO"]) {
    const error = rejects(sample.replace("DATATYPE=STANDARD", `DATATYPE=STANDARD ${option}`), "E_UNSUPPORTED_FORMAT");
    assert.ok(error.message.includes(option.split("=")[0]!));
  }
  for (const option of ["INTERLEAVE=NO", "TRANSPOSE=FALSE", "TOKENS=0"]) {
    assert.deepEqual(parseNexus(sample.replace("DATATYPE=STANDARD", `DATATYPE=STANDARD ${option}`)).rows, [["0", "1"], ["1", "0"]]);
  }
  rejects(sample.replace("STANDARD", "DNA"), "E_UNSUPPORTED_FORMAT");
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' '01'"), "E_UNSUPPORTED_FORMAT");
  for (const command of ["CHARSTATELABELS 1 'x';", "ELIMINATE 1;", "OPTIONS GAPMODE=NEWSTATE;"]) {
    rejects(sample.replace("MATRIX", `${command}\nMATRIX`), "E_UNSUPPORTED_FORMAT");
  }
  rejects(sample + "BEGIN DATA; END;", "E_MATRIX_COUNT");
  rejects(sample.replace("CHARLABELS", "FORMAT SYMBOLS=\"01\";\nCHARLABELS"), "E_DUPLICATE_COMMAND");
  rejects(sample.replace("NCHAR=2", "NCHAR=2 NCHAR=2"), "E_DUPLICATE_COMMAND");
  rejects(sample.replace("GAP=-", "GAP=- GAP=-"), "E_DUPLICATE_COMMAND");
});

test("polymorphic and uncertain cells preserve source content and count as one character", () => {
  for (const group of ["(01)", "(0 1)", "(1 0)", "(0 [nested [comment]] 1)", "{01}", "{0 1}", "{1 0}", "{0 [nested [comment]] 1}"]) {
    const matrix = parseNexus(sample.replace("'Taxon A' 0 1", `'Taxon A' ${group}1`));
    assert.deepEqual(matrix.rows, [[group, "1"], ["1", "0"]]);
    assert.equal(matrix.characters.length, 2);
  }
  for (const group of ["()", "(0)", "(00)", "(0 0)", "(0 ?)", "(0,1)", "(0(1))", "(01"]) {
    rejects(sample.replace("'Taxon A' 0 1", `'Taxon A' ${group}1`), "E_POLYMORPHIC_STATE");
  }
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' (02)1"), "E_MATRIX_STATE");
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' (01)"), "E_MATRIX_LENGTH");
  for (const group of ["{}", "{0}", "{00}", "{0 0}", "{0 ?}", "{0 -}", "{0,1}", "{0{1}}", "{0(1)}", "{01)", "{'01'}", "{01", "{0\n1}"]) {
    for (const locale of ["en", "zh-Hant"] as const) {
      const error = rejects(sample.replace("'Taxon A' 0 1", `'Taxon A' ${group}1`), "E_UNCERTAIN_STATE", locale);
      assert.ok(error.diagnostic.line);
      assert.ok(error.diagnostic.column);
    }
  }
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' {02}1"), "E_MATRIX_STATE");
  rejects(sample.replace("'Taxon A' 0 1", "'Taxon A' {01}"), "E_MATRIX_LENGTH");
});

test("2019 Austerops matrix imports all 24 × 63 cells without flattening its 52 polymorphic cells", () => {
  const original = readFileSync(new URL("../2019-Phylogeny of some Devonian trilobites Austerops.nex", import.meta.url));
  assert.equal(createHash("sha256").update(original).digest("hex"), "954199c3928cb1860ec45624860d73f1c7a2de05b9c75ffe8e2ccb8245bdeb6a");
  const matrix = parseNexus(decodeNexus(original, "zh-Hant"), "zh-Hant");
  assert.equal(matrix.taxa.length, 24);
  assert.equal(matrix.characters.length, 63);
  assert.ok(matrix.rows.every(row => row.length === 63));
  assert.equal(matrix.rows[0]![36], "(0 1)");
  assert.equal(matrix.rows.flat().filter(state => state.startsWith("(")).length, 52);
  assert.deepEqual(matrix.diagnostics.map(d => d.code), ["W_IGNORED_BLOCK", "W_IGNORED_BLOCK"]);
});

test("P04–P05: encoding, symbol validation, incomplete syntax, and source line preservation", () => {
  assert.deepEqual(parseNexus("\uFEFF" + sample.replaceAll("\n", "\r\n")).rows, parseNexus(sample).rows);
  for (const replacement of ['SYMBOLS="0A"', 'SYMBOLS="00"', 'SYMBOLS="0 1"', 'SYMBOLS=""']) rejects(sample.replace('SYMBOLS="01"', replacement), "E_SYMBOLS");
  for (const replacement of ["MISSING=??", "MISSING=0", "MISSING=-", "MISSING=' '", "MISSING='('"]) rejects(sample.replace("MISSING=?", replacement), "E_SYMBOL_CONFLICT");
  rejects("", "E_HEADER");
  rejects("this is not nexus", "E_HEADER");
  rejects(sample + "[outer [inner]", "E_UNCLOSED_COMMENT");
  rejects(sample + "'unclosed", "E_UNCLOSED_QUOTE");
  rejects(sample.replace(/END;\n$/u, ""), "E_UNCLOSED_BLOCK");
  rejects(sample.replace(/END;\n$/u, "END"), "E_MISSING_SEMICOLON");
  rejects(sample.replace("BEGIN CHARACTERS;", "BEGIN CHARACTERS;\nBEGIN TAXA;"), "E_BLOCK");
  const malformed = sample.replace("'Taxon A' 0 1", "[comment\n[nested]\n]\n'Taxon A' 0");
  const error = rejects(malformed, "E_MATRIX_LENGTH", "zh-Hant");
  const originalLine = malformed.split("\n").findIndex(line => line === "'Taxon A' 0") + 1;
  assert.equal(error.diagnostic.line, originalLine);
  assert.equal(error.diagnostic.column, 1);
  assert.ok(error.message.includes("物種 Taxon A"));
  assert.throws(() => decodeNexus(Uint8Array.of(0xc3, 0x28), "zh-Hant"), (error: unknown) => error instanceof NexusError && error.diagnostic.code === "E_UTF8" && error.message.includes("UTF-8"));
  assert.throws(() => decodeNexus(Uint8Array.of(0xef, 0xbb)), NexusError);
});

test("P06: complete DATA, optional NTAX and default STANDARD symbols; block scoping", () => {
  const data = sample.replace("BEGIN TAXA;", "BEGIN DATA;").replace("DIMENSIONS NTAX=2;", "DIMENSIONS NTAX=2 NCHAR=2;")
    .replace("END;\nBEGIN CHARACTERS;\nDIMENSIONS NCHAR=2;\n", "")
    .replace('DATATYPE=STANDARD SYMBOLS="01" ', "");
  assert.deepEqual(parseNexus(data).rows, parseNexus(sample).rows);
  assert.deepEqual(parseNexus(data.replace("NTAX=2 ", "")).taxa, ["Taxon A", "Taxon B"]);
});

test("P06: DATA declarations must be unique and TAXLABELS cannot leak from unrelated blocks", () => {
  const data = sample.replace("BEGIN TAXA;", "BEGIN DATA;").replace("DIMENSIONS NTAX=2;", "DIMENSIONS NTAX=2 NCHAR=2;")
    .replace("END;\nBEGIN CHARACTERS;\nDIMENSIONS NCHAR=2;\n", "");
  assert.deepEqual(parseNexus(data).rows, parseNexus(sample).rows);
  rejects(data.replace("TAXLABELS 'Taxon A' 'Taxon B';", ""), "E_REQUIRED_COMMAND");
  rejects(sample.replace("BEGIN TAXA;", "BEGIN TREES;"), "E_REQUIRED_COMMAND");
  rejects(sample.replace("BEGIN TAXA;", "BEGIN CHARACTERS;").replace("BEGIN CHARACTERS;\nDIMENSIONS NCHAR", "BEGIN TAXA;\nDIMENSIONS NCHAR"), "E_BLOCK_SCOPE");
  rejects(data.replace("NCHAR=2;", "NCHAR=2;\nDIMENSIONS NCHAR=2;"), "E_DUPLICATE_COMMAND");
});

test("P07: sequential numeric state labels independent of SYMBOLS order; missing descriptions warn", () => {
  const matrix = parseNexus(sample.replace('SYMBOLS="01"', 'SYMBOLS="20"').replace("'Taxon A' 0 1", "'Taxon A' 0 2").replace("'Taxon B' 10", "'Taxon B' 20"));
  assert.equal(matrix.characters[0]!.stateLabels.get(0), "zero");
  assert.equal(matrix.characters[0]!.stateLabels.get(1), "one");
  assert.ok(matrix.diagnostics.some(diagnostic => diagnostic.code === "W_MISSING_STATE_LABEL" && diagnostic.message.includes("state 2")));
  for (const replacement of ["STATELABELS;", "STATELABELS 0 'x';", "STATELABELS 3 'x';", "STATELABELS 1 'x', 1 'y';", "STATELABELS 1;", "STATELABELS 1 'x',, 2 'y';", "STATELABELS 1 'x' 2 'y';"]) {
    rejects(sample.replace(/STATELABELS[^;]*;/u, replacement), "E_STATELABELS");
  }
  assert.equal(parseNexus(sample.replace(/STATELABELS[^;]*;/u, "STATELABELS 1 '0' '1',;")).characters[0]!.stateLabels.get(0), "0");
});

test("R10: source dataset malformed variants have precise fatal diagnostics", () => {
  rejects(source.replace("NTAX=29", "NTAX=30"), "E_NTAX");
  rejects(source.replace("NCHAR=40", "NCHAR=41"), "E_NCHAR");
  rejects(source.replace(/STATELABELS[\s\S]*?;\s*MATRIX/u, "MATRIX"), "E_REQUIRED_COMMAND");
  rejects(source.replace("'Acernaspis orestes'                            0200", "'Calyptaulax glabella'                            0200"), "E_DUPLICATE_TAXON");
  rejects(source.replace("DATATYPE=STANDARD", "DATATYPE=STANDARD INTERLEAVE"), "E_UNSUPPORTED_FORMAT");
});

test("R11: BOM, LF/CRLF and custom MISSING changes only FORMAT and MATRIX", () => {
  const original = parseNexus(source);
  const originalSelection = filterMatrix(original, original.taxa.map((_, index) => index));
  const originalKey = buildKey(original, originalSelection);
  const custom = source.replace("MISSING=?", "MISSING=X").replace(/(MATRIX[\s\S]*?);/u, segment => segment.replaceAll("?", "X"));
  for (const variant of ["\uFEFF" + source, source.replace(/\r\n?/gu, "\n"), source.replace(/\r\n?|\n/gu, "\r\n"), custom]) {
    const matrix = parseNexus(variant);
    const selection = filterMatrix(matrix, matrix.taxa.map((_, index) => index));
    assert.deepEqual(matrix.taxa, original.taxa);
    assert.deepEqual(matrix.characters, original.characters);
    assert.deepEqual(selection, originalSelection);
    assert.deepEqual(buildKey(matrix, selection), originalKey);
    assert.equal(matrix.characters[30]!.stateLabels.get(0), 'low, <60"?');
  }
  const customized = parseNexus(custom);
  assert.equal(customized.missingSymbol, "X");
  assert.equal(customized.rows[0]![4], "X");
});
