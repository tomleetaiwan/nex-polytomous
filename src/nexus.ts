import type { Character, Diagnostic, Locale, NexusMatrix } from "./types.ts";

export class NexusError extends Error {
  readonly diagnostic: Diagnostic;
  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "NexusError";
    this.diagnostic = diagnostic;
  }
}

interface Token {
  value: string;
  quoted: boolean;
  line: number;
  column: number;
  endLine: number;
  offset: number;
  endOffset: number;
}
interface Command {
  name: string;
  token: Token;
  args: Token[];
}
interface Block {
  name: string;
  token: Token;
  commands: Command[];
}

function fail(locale: Locale, code: string, en: string, zh: string, token?: Pick<Token, "line" | "column">): never {
  throw new NexusError({
    severity: "error", code, message: locale === "zh-Hant" ? zh : en,
    ...(token ? { line: token.line, column: token.column } : {}),
  });
}

export function decodeNexus(bytes: Uint8Array, locale: Locale = "en"): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return fail(locale, "E_UTF8", "The file is not valid UTF-8.", "檔案不是有效的 UTF-8。");
  }
}

function lex(text: string, locale: Locale): Token[] {
  const tokens: Token[] = [];
  let i = 0, line = 1, column = 1;
  const advance = (): string => {
    const char = text[i++]!;
    if (char === "\n") { line++; column = 1; } else { column++; }
    return char;
  };
  while (i < text.length) {
    if (/\s/u.test(text[i]!)) { advance(); continue; }
    const start = { line, column, offset: i };
    if (text[i] === "[") {
      let depth = 0;
      do {
        const char = advance();
        if (char === "[") depth++;
        if (char === "]") depth--;
      } while (i < text.length && depth > 0);
      if (depth) fail(locale, "E_UNCLOSED_COMMENT", "Unclosed comment.", "註解未閉合。", start);
      continue;
    }
    let value = "", quoted = false;
    const quote = text[i];
    if (quote === "'" || quote === '"') {
      quoted = true;
      advance();
      let closed = false;
      while (i < text.length) {
        const char = advance();
        if (char === quote) {
          if (quote === "'" && text[i] === "'") { advance(); value += "'"; }
          else { closed = true; break; }
        } else { value += char; }
      }
      if (!closed) fail(locale, "E_UNCLOSED_QUOTE", "Unclosed quoted text.", "引號文字未閉合。", start);
    } else if (";,=(){}]".includes(text[i]!)) {
      value = advance();
    } else {
      while (i < text.length && !/[\s[\]'";,=(){}]/u.test(text[i]!)) value += advance();
    }
    tokens.push({ ...start, value, quoted, endLine: line, endOffset: i });
  }
  return tokens;
}

function keyword(token: Token | undefined, word: string): boolean {
  return !!token && !token.quoted && token.value.toUpperCase() === word;
}

function blocksFrom(tokens: Token[], locale: Locale): Block[] {
  if (!keyword(tokens[0], "#NEXUS")) fail(locale, "E_HEADER", "Expected #NEXUS header.", "必須有 #NEXUS 標頭。", tokens[0]);
  const blocks: Block[] = [];
  let i = 1, current: Block | undefined;
  while (i < tokens.length) {
    const token = tokens[i++]!;
    if (token.quoted || ";,=(){}]".includes(token.value)) fail(locale, "E_SYNTAX", "Expected a command.", "預期為指令。", token);
    const args: Token[] = [];
    while (i < tokens.length && !keyword(tokens[i], ";")) args.push(tokens[i++]!);
    if (i === tokens.length) fail(locale, "E_MISSING_SEMICOLON", `Command ${token.value} has no terminating semicolon.`, `指令 ${token.value} 缺少結尾分號。`, token);
    i++;
    const name = token.value.toUpperCase();
    if (name === "BEGIN") {
      if (current || args.length !== 1 || args[0]!.quoted) fail(locale, "E_BLOCK", "Invalid or nested BEGIN block.", "BEGIN 區塊無效或巢狀。", token);
      current = { name: args[0]!.value.toUpperCase(), token, commands: [] };
      blocks.push(current);
    } else if (name === "END" || name === "ENDBLOCK") {
      if (!current || args.length) fail(locale, "E_BLOCK", "Unexpected block ending.", "區塊結尾位置無效。", token);
      current = undefined;
    } else {
      if (!current) fail(locale, "E_BLOCK", "Command outside a block.", "指令位於區塊外。", token);
      current.commands.push({ name, token, args });
    }
  }
  if (current) fail(locale, "E_UNCLOSED_BLOCK", `Block ${current.name} is not closed.`, `區塊 ${current.name} 未閉合。`, current.token);
  return blocks;
}

function settings(command: Command, locale: Locale, flags: ReadonlySet<string> = new Set(), allowed?: ReadonlySet<string>): Map<string, Token> {
  const result = new Map<string, Token>();
  for (let i = 0; i < command.args.length;) {
    const name = command.args[i++]!;
    const upper = name.value.toUpperCase();
    if (name.quoted || !/^[A-Z]+$/u.test(upper)) fail(locale, "E_SYNTAX", "Invalid setting name.", "設定名稱無效。", name);
    if (allowed && !allowed.has(upper)) fail(locale, "E_UNSUPPORTED_FORMAT", `Unsupported ${command.name} setting ${upper}.`, `不支援 ${command.name} 設定 ${upper}。`, name);
    if (result.has(upper)) fail(locale, "E_DUPLICATE_COMMAND", `Duplicate setting ${upper}.`, `設定 ${upper} 重複。`, name);
    let value: Token;
    if (keyword(command.args[i], "=")) {
      i++;
      const next = command.args[i++];
      if (!next || (!next.quoted && ";,=(){}]".includes(next.value))) fail(locale, "E_SYNTAX", `Missing value for ${upper}.`, `設定 ${upper} 缺少值。`, name);
      value = next;
    } else if (flags.has(upper)) {
      value = { ...name, value: "YES" };
    } else {
      fail(locale, "E_SYNTAX", `Expected ${upper}=value.`, `預期為 ${upper}=值。`, name);
    }
    result.set(upper, value);
  }
  return result;
}

export function isPolymorphicState(state: string): boolean {
  return state.startsWith("(") && state.endsWith(")");
}

export function isUncertainState(state: string): boolean {
  return state.startsWith("{") && state.endsWith("}");
}

export function parseNexus(text: string, locale: Locale = "en"): NexusMatrix {
  const normalized = text.replace(/^\uFEFF/u, "").replace(/\r\n?/gu, "\n");
  const blocks = blocksFrom(lex(normalized, locale), locale);
  const diagnostics: Diagnostic[] = [];
  const warn = (code: string, en: string, zh: string, token?: Token): void => {
    diagnostics.push({ severity: "warning", code, message: locale === "zh-Hant" ? zh : en,
      ...(token ? { line: token.line, column: token.column } : {}) });
  };
  const matrixBlocks = blocks.filter(block => block.name === "CHARACTERS" || block.name === "DATA");
  if (matrixBlocks.length !== 1) fail(locale, "E_MATRIX_COUNT", "Exactly one CHARACTERS or DATA block is required.", "必須有且只有一個 CHARACTERS 或 DATA 區塊。", matrixBlocks[1]?.token);
  const source = matrixBlocks[0]!;
  const taxaBlocks = blocks.filter(block => block.name === "TAXA");
  if (taxaBlocks.length > 1 || (source.name === "DATA" && taxaBlocks.length)) fail(locale, "E_AMBIGUOUS_SOURCE", "Multiple taxon sources are unsupported.", "不支援多個物種來源。", taxaBlocks[0]?.token);
  const declarations = new Map<string, Command>();
  const counts = new Map<string, number>();
  for (const block of blocks) {
    if (!["TAXA", "CHARACTERS", "DATA"].includes(block.name)) {
      warn("W_IGNORED_BLOCK", `Ignored analysis block ${block.name}.`, `已忽略分析區塊 ${block.name}。`, block.token);
      continue;
    }
    const seen = new Set<string>();
    for (const command of block.commands) {
      if (seen.has(command.name)) fail(locale, "E_DUPLICATE_COMMAND", `Duplicate ${command.name} command.`, `指令 ${command.name} 重複。`, command.token);
      seen.add(command.name);
      if (command.name === "DIMENSIONS") {
        const dimensions = settings(command, locale, new Set(), new Set(["NTAX", "NCHAR"]));
        for (const [name, token] of dimensions) {
          if (!["NTAX", "NCHAR"].includes(name) || (block.name === "TAXA" && name === "NCHAR")) fail(locale, "E_UNSUPPORTED_FORMAT", `Unsupported DIMENSIONS setting ${name}.`, `不支援 DIMENSIONS 設定 ${name}。`, token);
          if (!/^[1-9]\d*$/u.test(token.value) || !Number.isSafeInteger(Number(token.value))) fail(locale, `E_${name}`, `${name} must be a positive integer.`, `${name} 必須為正整數。`, token);
          const count = Number(token.value);
          if (counts.has(name) && counts.get(name) !== count) fail(locale, `E_${name}`, `Conflicting ${name} declarations.`, `${name} 宣告不一致。`, token);
          counts.set(name, count);
        }
      } else if (["TAXLABELS", "FORMAT", "CHARLABELS", "STATELABELS", "MATRIX"].includes(command.name)) {
        if ((block.name === "TAXA" && command.name !== "TAXLABELS") || (block.name === "CHARACTERS" && command.name === "TAXLABELS")) fail(locale, "E_BLOCK_SCOPE", `${command.name} is in the wrong block.`, `${command.name} 位於錯誤區塊。`, command.token);
        if (declarations.has(command.name)) fail(locale, "E_DUPLICATE_COMMAND", `Duplicate ${command.name} command.`, `指令 ${command.name} 重複。`, command.token);
        declarations.set(command.name, command);
      } else {
        fail(locale, "E_UNSUPPORTED_FORMAT", `Unsupported command ${command.name}.`, `不支援指令 ${command.name}。`, command.token);
      }
    }
  }
  const required = (name: string): Command => {
    const command = declarations.get(name);
    if (!command) fail(locale, "E_REQUIRED_COMMAND", `Required declaration ${name} is missing.`, `缺少必要宣告 ${name}。`, source.token);
    return command;
  };
  const taxaCommand = required("TAXLABELS");
  const charCommand = required("CHARLABELS");
  const stateCommand = required("STATELABELS");
  const matrixCommand = required("MATRIX");
  const formatCommand = required("FORMAT");
  const nchar = counts.get("NCHAR");
  if (nchar === undefined) fail(locale, "E_REQUIRED_COMMAND", "Required declaration NCHAR is missing.", "缺少必要宣告 NCHAR。", source.token);
  const labels = (command: Command): string[] => command.args.map(token => {
    if (!token.value.trim() || (!token.quoted && /[;,=(){}[\]]/u.test(token.value))) fail(locale, "E_LABEL", `Invalid ${command.name} label.`, `${command.name} 名稱無效。`, token);
    return token.value;
  });
  const taxa = labels(taxaCommand);
  if (!taxa.length) fail(locale, "E_TAXLABELS", "At least one taxon is required.", "至少需要一個物種。", taxaCommand.token);
  const taxonLookup = new Map<string, number>();
  taxa.forEach((taxon, index) => {
    if (taxonLookup.has(taxon)) fail(locale, "E_DUPLICATE_TAXON", `Duplicate taxon ${taxon}.`, `物種 ${taxon} 重複。`, taxaCommand.args[index]);
    taxonLookup.set(taxon, index);
  });
  if (counts.has("NTAX") && counts.get("NTAX") !== taxa.length) fail(locale, "E_NTAX", `NTAX=${counts.get("NTAX")} but TAXLABELS contains ${taxa.length} taxa.`, `NTAX=${counts.get("NTAX")}，但 TAXLABELS 有 ${taxa.length} 個物種。`, taxaCommand.token);
  const characterNames = labels(charCommand);
  if (characterNames.length !== nchar) fail(locale, "E_NCHAR", `CHARLABELS has ${characterNames.length} labels but NCHAR=${nchar}.`, `CHARLABELS 有 ${characterNames.length} 個名稱，但 NCHAR=${nchar}。`, charCommand.token);
  const format = settings(formatCommand, locale, new Set(["INTERLEAVE", "TRANSPOSE", "TOKENS"]), new Set(["INTERLEAVE", "TRANSPOSE", "TOKENS", "DATATYPE", "SYMBOLS", "MISSING", "GAP"]));
  for (const [name, value] of format) {
    if (["INTERLEAVE", "TRANSPOSE", "TOKENS"].includes(name) && /^(NO|FALSE|0)$/iu.test(value.value)) continue;
    if (!["DATATYPE", "SYMBOLS", "MISSING", "GAP"].includes(name)) fail(locale, "E_UNSUPPORTED_FORMAT", `Unsupported FORMAT setting ${name}.`, `不支援 FORMAT 設定 ${name}。`, value);
  }
  if ((format.get("DATATYPE")?.value.toUpperCase() ?? "STANDARD") !== "STANDARD") fail(locale, "E_UNSUPPORTED_FORMAT", "Only DATATYPE=STANDARD is supported.", "僅支援 DATATYPE=STANDARD。", format.get("DATATYPE"));
  const symbolText = format.get("SYMBOLS")?.value ?? "01";
  if (!/^[0-9]+$/u.test(symbolText) || new Set(symbolText).size !== symbolText.length) fail(locale, "E_SYMBOLS", "SYMBOLS must contain unique single ASCII digits 0–9.", "SYMBOLS 必須為不重複的單字元 ASCII 數字 0–9。", format.get("SYMBOLS") ?? formatCommand.token);
  const symbols = [...symbolText];
  const missingSymbol = format.get("MISSING")?.value ?? "?";
  const gapSymbol = format.get("GAP")?.value ?? "-";
  if ([missingSymbol, gapSymbol].some(value => value.length !== 1 || /\s/u.test(value) || "[]'\";,=(){}".includes(value) || symbols.includes(value)) || missingSymbol === gapSymbol) fail(locale, "E_SYMBOL_CONFLICT", "MISSING and GAP must be distinct single characters, separate from SYMBOLS and syntax delimiters.", "MISSING 與 GAP 必須為互異單字元，且不可與 SYMBOLS 或語法分隔符號衝突。", formatCommand.token);
  const stateMaps = characterNames.map(() => new Map<number, string>());
  const seenStateIds = new Set<number>();
  if (!stateCommand.args.length) fail(locale, "E_STATELABELS", "STATELABELS must not be empty.", "STATELABELS 不可為空。", stateCommand.token);
  for (let i = 0; i < stateCommand.args.length;) {
    const idToken = stateCommand.args[i++]!;
    const id = Number(idToken.value) - 1;
    if (idToken.quoted || !/^[1-9]\d*$/u.test(idToken.value) || !Number.isSafeInteger(id) || id < 0 || id >= nchar || seenStateIds.has(id)) fail(locale, "E_STATELABELS", `Invalid or duplicate STATELABELS character ${idToken.value}.`, `STATELABELS 特徵編號 ${idToken.value} 無效或重複。`, idToken);
    seenStateIds.add(id);
    const map = stateMaps[id]!;
    while (i < stateCommand.args.length && !keyword(stateCommand.args[i], ",")) {
      const token = stateCommand.args[i++]!;
      if (!token.value.trim() || (!token.quoted && (/[=(){}[\]]/u.test(token.value) || /^\d+$/u.test(token.value))) || map.size >= 10) fail(locale, "E_STATELABELS", `Invalid or ambiguous state label for character ${id + 1}; quote numeric descriptions and separate characters with commas.`, `特徵 ${id + 1} 的狀態說明無效或有歧義；數字說明須加引號，特徵之間須以逗號分隔。`, token);
      map.set(map.size, token.value);
    }
    if (!map.size) fail(locale, "E_STATELABELS", `Character ${id + 1} has no state labels.`, `特徵 ${id + 1} 沒有狀態說明。`, idToken);
    if (i < stateCommand.args.length) i++;
  }
  const characters: Character[] = characterNames.map((name, id) => ({ id, name, stateLabels: stateMaps[id]! }));
  const rows: (string[] | undefined)[] = Array.from({ length: taxa.length });
  for (let i = 0; i < matrixCommand.args.length;) {
    const name = matrixCommand.args[i++]!;
    const taxonIndex = taxonLookup.get(name.value);
    if (taxonIndex === undefined) fail(locale, "E_UNKNOWN_TAXON", `Undeclared MATRIX taxon ${name.value}.`, `MATRIX 物種 ${name.value} 未宣告。`, name);
    if (rows[taxonIndex]) fail(locale, "E_DUPLICATE_TAXON", `Duplicate MATRIX taxon ${name.value}.`, `MATRIX 物種 ${name.value} 重複。`, name);
    const row: string[] = [];
    while (i < matrixCommand.args.length && matrixCommand.args[i]!.line === name.endLine) {
      const token = matrixCommand.args[i++]!;
      if (keyword(token, "(") || keyword(token, "{")) {
        const uncertain = token.value === "{";
        const closingDelimiter = uncertain ? "}" : ")";
        const code = uncertain ? "E_UNCERTAIN_STATE" : "E_POLYMORPHIC_STATE";
        const kind = uncertain ? "uncertain" : "polymorphic";
        const zhKind = uncertain ? "不確定" : "多態";
        const members: string[] = [];
        let closing: Token | undefined;
        while (i < matrixCommand.args.length && matrixCommand.args[i]!.line === name.endLine) {
          const member = matrixCommand.args[i++]!;
          if (keyword(member, closingDelimiter)) { closing = member; break; }
          if (member.quoted || !/^[0-9]+$/u.test(member.value)) {
            fail(locale, code, `Invalid ${kind} state for taxon ${name.value}, character ${row.length + 1}; use declared numeric states inside ${token.value}${closingDelimiter}.`, `物種 ${name.value} 的特徵 ${row.length + 1} ${zhKind}狀態無效；括號內只能使用已宣告的數字狀態。`, member);
          }
          for (const state of member.value) {
            if (!symbols.includes(state)) fail(locale, "E_MATRIX_STATE", `Undeclared ${kind} state ${state} for taxon ${name.value}, character ${row.length + 1}.`, `物種 ${name.value} 的特徵 ${row.length + 1} ${zhKind}狀態 ${state} 未宣告。`, member);
            members.push(state);
          }
        }
        if (!closing) fail(locale, code, `Unclosed ${kind} state for taxon ${name.value}, character ${row.length + 1}.`, `物種 ${name.value} 的特徵 ${row.length + 1} ${zhKind}狀態括號未閉合。`, token);
        if (members.length < 2 || new Set(members).size !== members.length) {
          fail(locale, code, `${uncertain ? "Uncertain" : "Polymorphic"} states must contain at least two distinct states for taxon ${name.value}, character ${row.length + 1}.`, `物種 ${name.value} 的特徵 ${row.length + 1} ${zhKind}狀態須包含至少兩個互異狀態。`, token);
        }
        row.push(normalized.slice(token.offset, closing.endOffset));
        continue;
      }
      if (token.quoted || /[(){}]/u.test(token.value)) fail(locale, "E_UNSUPPORTED_FORMAT", `Unsupported compound or quoted MATRIX state for ${name.value}.`, `物種 ${name.value} 的複合或引號狀態不受支援。`, token);
      for (const state of token.value) {
        if (!symbols.includes(state) && state !== missingSymbol && state !== gapSymbol) fail(locale, "E_MATRIX_STATE", `Invalid state ${state} for taxon ${name.value}, character ${row.length + 1}.`, `物種 ${name.value} 的特徵 ${row.length + 1} 有無效狀態 ${state}。`, token);
        row.push(state);
      }
    }
    if (row.length !== nchar) fail(locale, "E_MATRIX_LENGTH", `Taxon ${name.value} has ${row.length} states but NCHAR=${nchar}.`, `物種 ${name.value} 有 ${row.length} 個狀態，但 NCHAR=${nchar}。`, name);
    rows[taxonIndex] = row;
  }
  const missingIndex = rows.findIndex(row => row === undefined);
  if (missingIndex >= 0) fail(locale, "E_MISSING_TAXON", `MATRIX is missing taxon ${taxa[missingIndex]}.`, `MATRIX 缺少物種 ${taxa[missingIndex]}。`, matrixCommand.token);
  const completeRows = rows as string[][];
  for (const character of characters) {
    const observed = new Set(completeRows.map(row => row[character.id]!).filter(state => symbols.includes(state)).map(Number));
    for (const state of [...observed].sort((a, b) => a - b)) {
      if (!character.stateLabels.has(state)) warn("W_MISSING_STATE_LABEL", `Character ${character.id + 1}, state ${state} has no description; the numeric state will be displayed.`, `特徵 ${character.id + 1} 的狀態 ${state} 沒有說明，將顯示數字。`, charCommand.args[character.id]);
    }
  }
  return { taxa, characters, rows: completeRows, symbols, missingSymbol, gapSymbol, diagnostics };
}
