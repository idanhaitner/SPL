import { CompletionContext, type Completion } from "@codemirror/autocomplete";
import { java } from "@codemirror/lang-java";
import { cpp } from "@codemirror/lang-cpp";
import { python } from "@codemirror/lang-python";
import { EditorState } from "@codemirror/state";
import { describe, expect, it } from "vitest";
import { nameCompletions } from "./completions";
import type { ExerciseLang } from "./types";

const LANGUAGES = { cpp, java, python };

// The suggestions with the cursor at the | in the code.
function at(lang: ExerciseLang, code: string): Completion[] {
  const pos = code.indexOf("|");
  const state = EditorState.create({ doc: code.replace("|", ""), extensions: [LANGUAGES[lang]()] });
  return [...(nameCompletions(lang)(new CompletionContext(state, pos, false))?.options ?? [])];
}
const labels = (list: Completion[]) => list.map((c) => c.label);
// What the variable's own type puts at the top of the list.
const first = (lang: ExerciseLang, code: string) => labels(at(lang, code).filter((c) => (c.boost ?? 0) > 1));

describe("nameCompletions", () => {
  it("lists a Java type's own methods first", () => {
    expect(first("java", "void f(String text) { text.| }")).toEqual(expect.arrayContaining(["split", "lastIndexOf", "substring", "length"]));
    expect(first("java", "void f(String text) { text.| }")).not.toContain("add");
    expect(first("java", "List<String> names = new ArrayList<>(); names.|")).toEqual(expect.arrayContaining(["add", "get", "size"]));
    expect(first("java", "HashMap<String, Integer> m; m.|")).toContain("put");
    expect(first("java", "int[] a = {1}; a.|")).toEqual(["length"]);
    expect(first("java", 'String[] parts = text.split(":"); parts[0].|')).toContain("substring");
    expect(first("java", "Arrays.|")).toEqual(expect.arrayContaining(["sort", "copyOf", "toString"]));
    expect(first("java", '"a,b".|')).toContain("split");
  });

  it("uses the nearest declaration, and does not read a type out of a comment", () => {
    expect(first("java", "void f(List<String> x) {} void g(String x) { x.| }")).toContain("charAt");
    expect(first("java", "void f(String text) { // split the text\n text.| }")).toContain("charAt");
  });

  it("knows C++ and Python types too", () => {
    expect(first("cpp", "void f(const std::string& s) { s.| }")).toEqual(expect.arrayContaining(["size", "substr"]));
    expect(first("cpp", "std::vector<int> v; v.|")).toContain("push_back");
    expect(first("python", "names = []\nnames.|")).toEqual(["append"]);
    expect(first("python", "self._conn.|")).toContain("execute");
  });

  it("still offers every member when the type is unknown", () => {
    const list = at("java", "thing.|");
    expect(first("java", "thing.|")).toEqual([]);
    expect(labels(list)).toEqual(expect.arrayContaining(["split", "add", "start"]));
  });

  it("says which type a method belongs to and explains it", () => {
    const split = at("java", "String s; s.|").find((c) => c.label === "split");
    expect(split?.detail).toBe("String");
    expect(split?.info).toBeTypeOf("function");
    expect(at("cpp", "std::|").find((c) => c.label === "strlen")?.info).toBeTypeOf("function");
  });

  it("offers SQL inside a Python string, and Python outside it", () => {
    expect(labels(at("python", 'conn.execute("SEL|")'))).toEqual(expect.arrayContaining(["SELECT", "ORDER BY", "WHERE"]));
    expect(labels(at("python", "pri|"))).toContain("print");
    expect(labels(at("python", "pri|"))).not.toContain("SELECT");
  });

  it("offers each name once", () => {
    for (const [lang, code] of [["java", "x.|"], ["cpp", "x.|"], ["python", "x.|"], ["python", 'q = "S|"']] as const) {
      const all = labels(at(lang, code));
      expect(all.filter((label, i) => all.indexOf(label) !== i), `${lang} ${code}`).toEqual([]);
    }
  });
});
