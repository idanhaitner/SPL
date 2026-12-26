import { CPP_REFERENCE } from "./cpp-reference";
import { JAVA_REFERENCE } from "./java-reference";
import { PYTHON_REFERENCE } from "./python-reference";
import type { ExerciseLang } from "./types";

// A pocket reference for the coding steps: functions found by what they do, in plain words.
// It runs in the page with no server, so it only knows the entries in the three reference files.

export type LibraryFunction = {
  name: string;
  // Where it comes from: a C++ header in angle brackets, a whole import line, "SQL", or "built in".
  header: string;
  signature: string;
  does: string;
  example: string;
  // Words a student might use for this job, beyond the ones in `does`.
  words: string[];
};

export const REFERENCES: Record<ExerciseLang, { label: string; covers: string; placeholder: string; entries: LibraryFunction[]; suggestions: string[] }> = {
  cpp: {
    label: "C++",
    covers: "C++17",
    placeholder: "copy a string, length of an array…",
    entries: CPP_REFERENCE,
    suggestions: ["copy a string", "length of a string", "compare two strings", "allocate an array", "swap two values", "print a number"],
  },
  java: {
    label: "Java",
    covers: "Java 21",
    placeholder: "split a string, wait for a thread…",
    entries: JAVA_REFERENCE,
    suggestions: ["split a string", "convert text to a number", "copy an array", "start a thread", "wait for a thread", "string to bytes"],
  },
  python: {
    label: "Python",
    covers: "Python 3 and SQL",
    placeholder: "run a query, join two tables…",
    entries: PYTHON_REFERENCE,
    suggestions: ["run a query", "read one row", "join two tables", "count rows per group", "sort the result", "loop over a list"],
  },
};

// Words that say nothing about the job.
const FILLER = new Set(["a", "an", "the", "of", "to", "in", "on", "for", "and", "or", "i", "how", "do", "can", "my", "is", "it", "with", "from", "into", "want", "need", "what", "c", "c++", "cpp", "java", "python", "function", "use", "get", "make", "two", "one"]);

// Plain words people use, folded onto the ones the entries are tagged with.
const SAME: Record<string, string> = {
  len: "length", long: "length", chars: "characters", char: "characters", letters: "characters",
  strings: "string", str: "string", text: "string", word: "string",
  duplicate: "copy", clone: "copy", copies: "copy", copying: "copy",
  concat: "concatenate", join: "concatenate", combine: "concatenate",
  equals: "equal", equality: "equal", same: "equal",
  free: "release", dealloc: "release", deallocate: "release",
  malloc: "allocate", alloc: "allocate", allocating: "allocate",
  list: "vector", lists: "vector", arrays: "array",
  sum: "total", biggest: "maximum", largest: "maximum", max: "maximum", smallest: "minimum", min: "minimum",
  search: "find", locate: "find", contains: "find",
  printing: "print", display: "print",
};

const normalize = (word: string) => SAME[word] ?? word;

// What a value is, rather than what to do with it: these alone should not pull up every string or vector entry.
const SUBJECTS = new Set(["string", "vector", "array", "characters"]);

function wordsOf(text: string) {
  return text.toLowerCase().split(/[^a-z0-9+*_:]+/).filter((word) => word && !FILLER.has(word)).map(normalize);
}

// Ranks entries by how many of the query's words they cover, weighting the name and tagged words over the description.
export function findFunctions(query: string, lang: ExerciseLang, limit = 6): LibraryFunction[] {
  const wanted = wordsOf(query);
  // A name typed as it is, such as get or List.get, wins outright, even when it is also a filler word.
  const typed = query.trim().toLowerCase().replace(/\(.*$/, "");
  const isNamed = (name: string) => name.toLowerCase().split(" / ").some((one) => one === typed || one.split(/\W+/).includes(typed));
  const scored = REFERENCES[lang].entries.map((entry, order) => {
    const name = entry.name.toLowerCase();
    const tags = entry.words.flatMap((tag) => wordsOf(tag));
    const said = wordsOf(entry.does);
    let score = typed && isNamed(entry.name) ? 10 : 0;
    let covered = 0;
    for (const word of wanted) {
      const tagged = tags.some((tag) => tag === word) ? 3 : tags.some((tag) => tag.length > 3 && word.length > 3 && (tag.startsWith(word) || word.startsWith(tag))) ? 1.5 : 0;
      // The name and the tags often say the same word, so the stronger of the two counts, not both.
      const strength = Math.max(name.includes(word) ? 4 : 0, tagged) + (said.includes(word) ? 1 : 0);
      const hit = SUBJECTS.has(word) ? Math.min(strength, 1.5) : strength;
      if (hit > 0) covered += 1;
      score += hit;
    }
    // An entry that covers every word beats one that matches a single word strongly.
    return { entry, score: score + covered * 2 + (covered > 0 && covered === wanted.length ? 3 : 0), order };
  });
  return scored.filter((item) => item.score > 2).sort((a, b) => b.score - a.score || a.order - b.order).slice(0, limit).map((item) => item.entry);
}
