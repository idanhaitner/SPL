import type { Completion, CompletionContext, CompletionResult } from "@codemirror/autocomplete";
import { STDLIB } from "./editor-stdlib";
import { REFERENCES, type LibraryFunction } from "./function-reference";
import type { ExerciseLang } from "./types";

const IMPORT_LINE: Record<ExerciseLang, RegExp> = {
  cpp: /^\s*#\s*include\s*<$/,
  java: /^\s*import\s+(static\s+)?[\w.]*$/,
  python: /^\s*(import\s+[\w., ]*|from\s+[\w.]*)$/,
};

// Words of SQL too small for an entry of their own, offered inside Python strings.
const SQL_WORDS = ["FROM", "WHERE", "VALUES", "SET", "ON", "AS", "AND", "OR", "NOT", "NULL", "IN", "LIKE", "LIMIT", "ASC", "DESC", "INTEGER", "TEXT", "REAL", "PRAGMA foreign_keys = ON"];

// Classes whose everyday methods are documented under the interface they implement.
const SAME_METHODS: Record<string, string> = { ArrayList: "List", LinkedList: "List", HashMap: "Map", TreeMap: "Map", ConcurrentHashMap: "Map", LinkedBlockingQueue: "BlockingQueue", ArrayBlockingQueue: "BlockingQueue" };

type Doc = { label: string; owner?: string; signature: string; entry: LibraryFunction };

// "String.length" documents length on String, and "std::strlen" documents a plain strlen. Names that are not one word, such as new[], are left to the finder.
function docsOf(lang: ExerciseLang): Doc[] {
  return REFERENCES[lang].entries.filter((entry) => entry.header !== "SQL").flatMap((entry) => {
    const names = entry.name.split(" / ");
    const signatures = entry.signature.split("  ");
    return names.flatMap((name, i): Doc[] => {
      const m = /^(?:std::)?(?:(\w+)(?:\.|::))?(\w+)$/.exec(name);
      return m ? [{ label: m[2], owner: m[1], signature: signatures.length === names.length ? signatures[i] : entry.signature, entry }] : [];
    });
  });
}

// The panel beside the list: how to call it, then what it does.
function infoOf(docs: { signature: string; entry: LibraryFunction }[]) {
  return () => {
    const dom = document.createElement("div");
    for (const { signature, entry } of docs) {
      const code = dom.appendChild(document.createElement("code"));
      code.textContent = signature;
      const text = dom.appendChild(document.createElement("p"));
      text.textContent = entry.does;
    }
    return dom;
  };
}

// The type of what stands before the dot, read from the nearest declaration above the cursor. It only decides what is listed first, so a miss costs nothing.
function receiverType(lang: ExerciseLang, before: string, above: string, owners: Set<string>): string | undefined {
  if (/["']\.$/.test(before)) return lang === "java" ? "String" : lang === "python" ? "str" : undefined;
  const m = /([A-Za-z_]\w*)(\[[^\]]*\])?(?:\.|->)$/.exec(before);
  if (!m) return undefined;
  const [, name, indexed] = m;
  if (lang === "python") {
    const bare = name.replace(/^_+/, "");
    if (owners.has(bare)) return bare;
    const value = [...above.matchAll(new RegExp(`\\b${name}\\s*=\\s*(.*)`, "g"))].at(-1)?.[1] ?? "";
    return /^f?["']/.test(value) ? "str" : /^(\[|sorted\()|\.fetchall\(\)$/.test(value) ? "list" : value.startsWith("{") ? "dict" : undefined;
  }
  if (owners.has(name)) return name;
  let type: string | undefined;
  for (const [, declared, brackets] of above.matchAll(new RegExp(`\\b([A-Za-z_]\\w*)(?:<[^;(){}=]*>)?(\\s*\\[\\])?[\\s&*]+${name}\\b`, "g"))) {
    const known = SAME_METHODS[declared] ?? declared;
    if (brackets && !indexed) type = "array";
    else if (owners.has(known)) type = known;
  }
  return type;
}

// Suggests the names written in this file (a word followed by ( is a function, any other word a variable)
// together with the language's keywords and standard library. What is offered depends on where the cursor is:
// after . or -> only members, after std:: only the standard library, on an include or import line only modules,
// and in a Python string SQL. Functions in the finder's reference come with their signature and what they do.
export function nameCompletions(lang: ExerciseLang) {
  const std = STDLIB[lang];
  const docs = docsOf(lang);
  const owners = new Set(docs.flatMap((doc) => doc.owner ?? []));
  const describe = (completion: Completion, found: Doc[]): Completion =>
    found.length ? { ...completion, detail: [...new Set(found.flatMap((doc) => doc.owner ?? []))].join(", ") || undefined, info: infoOf(found) } : completion;
  const as = (type: string, list: string[]) => list.map((label): Completion => describe({ label, type }, docs.filter((doc) => !doc.owner && doc.label === label)));
  const general = [...as("keyword", std.keywords), ...as("class", std.types), ...as("function", std.functions)];
  const modules = std.modules.map((label): Completion => ({ label, type: "namespace" }));
  const library = [...as("class", std.types), ...as("function", std.functions)];

  const memberDocs = new Map<string, Doc[]>(std.members.map((label) => [label, []]));
  for (const doc of docs) if (doc.owner) memberDocs.set(doc.label, [...(memberDocs.get(doc.label) ?? []), doc]);
  const membersOf = (type: string | undefined) =>
    [...memberDocs].map(([label, all]): Completion => {
      const own = all.filter((doc) => doc.owner === type);
      return own.length ? { ...describe({ label, type: "method" }, own), boost: 10 } : describe({ label, type: "method" }, all);
    });

  const sql = [
    ...REFERENCES[lang].entries.filter((entry) => entry.header === "SQL").flatMap((entry) =>
      entry.name.replace(/ \(.*/, "").split(" / ").map((label): Completion => ({ label, type: "keyword", info: infoOf([{ signature: entry.signature, entry }]) }))),
    ...SQL_WORDS.map((label): Completion => ({ label, type: "keyword" })),
  ];

  return (ctx: CompletionContext): CompletionResult | null => {
    const word = ctx.matchBefore(/[A-Za-z_]\w*/);
    const from = word ? word.from : ctx.pos;
    const line = ctx.state.doc.lineAt(from);
    const before = line.text.slice(0, from - line.from);
    const result = (options: Completion[]): CompletionResult => ({ from, options, validFor: /^\w*$/ });

    if (IMPORT_LINE[lang].test(before)) return result(modules);
    if (lang === "cpp" && /\bstd\s*::$/.test(before)) return result(library);
    // A dot after a number is a decimal point, not a member access.
    const afterDot = /(\.|->)$/.test(before) && !/\b\d+\.$/.test(before);
    if (!word && !afterDot && !ctx.explicit) return null;

    const text = ctx.state.doc.toString();
    const inString = lang === "python" && ctx.tokenBefore(["String"]) !== null;
    const offered = inString ? sql : afterDot ? membersOf(receiverType(lang, before, text.slice(0, from), owners)) : general;
    // Keywords in the file are never a member, so after a dot they are left out altogether.
    const known = new Set([...offered.map((c) => c.label), ...std.keywords]);
    const seen = new Map<string, Completion>();
    for (const m of text.matchAll(/[A-Za-z_]\w*/g)) {
      // Skip the word being typed right now, or it would suggest itself.
      if (m.index === from) continue;
      const name = m[0];
      if (seen.has(name) || known.has(name)) continue;
      const isFn = /^\s*\(/.test(text.slice(m.index + name.length, m.index + name.length + 8));
      seen.set(name, { label: name, type: isFn ? "function" : "variable", boost: 1 });
    }
    return result([...seen.values(), ...offered]);
  };
}
