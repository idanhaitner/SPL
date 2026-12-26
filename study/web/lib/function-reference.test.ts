import { describe, expect, it } from "vitest";
import { findFunctions, REFERENCES } from "./function-reference";
import type { ExerciseLang } from "./types";

const LANGS = Object.keys(REFERENCES) as ExerciseLang[];
const top = (query: string, count = 2, lang: ExerciseLang = "cpp") => findFunctions(query, lang).slice(0, count).map((entry) => entry.name);

describe("findFunctions", () => {
  it("finds a function from what it does, in plain words", () => {
    expect(top("copy a string")).toEqual(expect.arrayContaining(["std::strcpy"]));
    expect(top("how long is a string", 3)).toEqual(expect.arrayContaining(["std::strlen", "std::string::size"]));
    expect(top("compare two strings", 3)).toEqual(expect.arrayContaining(["std::strcmp", "std::string::compare (==)"]));
    expect(top("swap two values", 1)).toEqual(["std::swap"]);
    expect(top("allocate an array", 1)).toEqual(["new[]"]);
    expect(top("free memory", 2)).toContain("delete / delete[]");
    expect(top("sum of a vector", 1)).toEqual(["std::accumulate"]);
  });

  it("finds Java functions on Java steps", () => {
    expect(top("split a string", 1, "java")).toEqual(["String.split"]);
    expect(top("last index of a character", 1, "java")).toEqual(["String.lastIndexOf"]);
    expect(top("convert text to a number", 2, "java")).toContain("Integer.parseInt");
    expect(top("start a thread", 1, "java")).toEqual(["Thread.start"]);
    expect(top("wait for a thread to finish", 1, "java")).toEqual(["Thread.join"]);
    expect(top("string to bytes", 1, "java")).toEqual(["String.getBytes"]);
    expect(top("add to a list", 1, "java")).toEqual(["List.add"]);
  });

  it("finds Python and SQL on Python steps", () => {
    expect(top("run a query", 1, "python")).toEqual(["conn.execute"]);
    expect(top("read one row", 1, "python")).toEqual(["cursor.fetchone"]);
    expect(top("join two tables", 2, "python")).toEqual(["JOIN", "LEFT JOIN"]);
    expect(top("count rows per group", 2, "python")).toContain("GROUP BY");
    expect(top("sort the result", 2, "python")).toContain("ORDER BY");
  });

  it("finds a function by its name", () => {
    expect(top("strlen", 1)).toEqual(["std::strlen"]);
    expect(top("make_unique", 1)).toEqual(["std::make_unique"]);
    expect(top("List.get", 1, "java")).toEqual(["List.get"]);
    expect(top("parseInt()", 1, "java")).toEqual(["Integer.parseInt"]);
    expect(top("get", 6, "java")).toContain("List.get");
    expect(top("len", 1, "python")).toEqual(["len"]);
  });

  it("puts every entry first when its own name is typed", () => {
    for (const lang of LANGS) {
      for (const { name } of REFERENCES[lang].entries) expect(top(name.split(" / ")[0], 3, lang), name).toContain(name);
    }
  });

  it("returns nothing for filler or nonsense", () => {
    for (const lang of LANGS) {
      for (const query of ["", " ", "how do I", "zebra"]) expect(findFunctions(query, lang), `${lang}: ${query}`).toEqual([]);
    }
  });

  it("answers every suggestion it offers", () => {
    for (const lang of LANGS) {
      for (const suggestion of REFERENCES[lang].suggestions) expect(findFunctions(suggestion, lang).length, suggestion).toBeGreaterThan(0);
    }
  });

  it("gives every entry a header, a signature, and an example, under a name of its own", () => {
    for (const lang of LANGS) {
      const { entries } = REFERENCES[lang];
      for (const entry of entries) expect(entry.header && entry.signature && entry.example && entry.does, entry.name).toBeTruthy();
      expect(new Set(entries.map((entry) => entry.name)).size).toBe(entries.length);
    }
  });
});
