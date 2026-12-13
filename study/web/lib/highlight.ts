import { codeToHtml, codeToTokens, createCssVariablesTheme } from "shiki";
import type { CodeToken } from "@/lib/types";

// Syntax colors come from the --code-* tokens in globals.css.
const stock = createCssVariablesTheme({
  name: "study",
  variablePrefix: "--code-",
  variableDefaults: {},
  fontStyle: true,
});

// The stock theme colors whole call scopes, so arguments like `taskHello` in `new Thread(taskHello)` took the function color.
const CALL_SCOPES = new Set(["meta.function-call", "meta.instance.constructor"]);
const theme = {
  ...stock,
  tokenColors: stock.tokenColors?.map((rule) =>
    Array.isArray(rule.scope) ? { ...rule, scope: rule.scope.filter((scope) => !CALL_SCOPES.has(scope)) } : rule,
  ),
};

const SUPPORTED = new Set(["cpp", "c", "java", "sql", "python", "bash", "text"]);

export function grammarOf(lang: string) {
  return SUPPORTED.has(lang) ? lang : "text";
}

export async function highlightTokens(code: string, lang: string): Promise<CodeToken[][]> {
  const { tokens } = await codeToTokens(code, { lang: grammarOf(lang) as "text", theme });
  return tokens.map((line) => line.map((token) => ({ content: token.content, color: token.color })));
}

export function highlight(code: string, lang: string, markedLine?: number) {
  const source = code.split("\n");
  return codeToHtml(code, {
    lang,
    theme,
    transformers: [
      {
        line(node, line) {
          if (line === markedLine) this.addClassToHast(node, "is-marked");
          // A wrapped line hangs under its own indent; reader.css reads --hang.
          const lead = /^[ \t]*/.exec(source[line - 1] ?? "")![0].replace(/\t/g, "    ").length;
          if (lead > 0) node.properties.style = `--hang:${lead}ch`;
        },
      },
    ],
  });
}
