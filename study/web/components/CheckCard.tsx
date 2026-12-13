"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/home/Icon";
import { LANGUAGE } from "@/lib/code-language";
import { Inline } from "@/lib/inline";
import { readCheck, writeCheck } from "@/lib/session-store";
import type { Block, CodeToken } from "@/lib/types";

type Choice = { correct: boolean; text: React.ReactNode };
type Blank = { correct: string; options: string[] };

const BLANK = /\{\{=([^{}]+)\}\}/g;

function hash(text: string) {
  let value = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index);
    value = Math.imul(value, 16777619);
  }
  return value >>> 0;
}

function shuffle<T>(items: T[], seed: number) {
  const copy = [...items];
  let state = seed || 1;
  for (let index = copy.length - 1; index > 0; index -= 1) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const swap = state % (index + 1);
    const held = copy[index];
    copy[index] = copy[swap];
    copy[swap] = held;
  }
  return copy;
}

export function reportCheck(id: string, correct: boolean) {
  window.dispatchEvent(new CustomEvent("study-check", { detail: { id, correct } }));
}

function blanksIn(blocks: Block[]): Blank[] {
  const found: Blank[] = [];
  const take = (text: string) => {
    for (const match of text.matchAll(BLANK)) {
      const options = match[1].split("|").map((option) => option.trim()).filter(Boolean);
      if (options.length >= 2) found.push({ correct: options[0], options });
    }
  };
  const walk = (items: Block[]) => {
    for (const block of items) {
      if (block.type === "paragraph" || block.type === "quote" || block.type === "code" || block.type === "heading" || block.type === "math") {
        take(block.text);
      } else if (block.type === "list") {
        for (const item of block.items) {
          take(item.text);
          walk(item.children);
        }
      } else if (block.type === "directive") {
        walk(block.children);
      }
    }
  };
  walk(blocks);
  return found;
}

function BlankSelect({
  index,
  options,
  value,
  onChange,
}: {
  index: number;
  options: string[];
  value: string;
  onChange: (index: number, value: string) => void;
}) {
  return (
    <select
      className="blank-select"
      aria-label={`Blank ${index + 1}`}
      value={value}
      onChange={(event) => onChange(index, event.target.value)}
    >
      <option value="">Choose</option>
      {options.map((option, optionIndex) => (
        <option key={`${optionIndex}-${option}`} value={option}>
          {option}
        </option>
      ))}
    </select>
  );
}

function fill(
  text: string,
  start: number,
  prose: boolean,
  menus: string[][],
  values: string[],
  onChange: (index: number, value: string) => void,
) {
  const nodes: React.ReactNode[] = [];
  const pattern = /\{\{=([^{}]+)\}\}/g;
  let last = 0;
  let cursor = start;
  let part = 0;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    if (match.index > last) {
      const slice = text.slice(last, match.index);
      nodes.push(prose ? <Inline key={`t-${start}-${part}`} text={slice} /> : <span key={`t-${start}-${part}`}>{slice}</span>);
      part += 1;
    }
    nodes.push(
      <BlankSelect
        key={`b-${cursor}`}
        index={cursor}
        options={menus[cursor] ?? []}
        value={values[cursor] ?? ""}
        onChange={onChange}
      />,
    );
    cursor += 1;
    last = match.index + match[0].length;
    part += 1;
  }
  if (last < text.length) {
    const slice = text.slice(last);
    nodes.push(prose ? <Inline key={`t-${start}-end`} text={slice} /> : <span key={`t-${start}-end`}>{slice}</span>);
  }
  return { nodes, next: cursor };
}

function fillTokens(
  lines: CodeToken[][],
  start: number,
  menus: string[][],
  values: string[],
  onChange: (index: number, value: string) => void,
) {
  const nodes: React.ReactNode[] = [];
  let cursor = start;
  lines.forEach((line, row) => {
    line.forEach((token, column) => {
      token.content.split(/(BLANKSLOT\d+X)/).forEach((piece, part) => {
        if (!piece) return;
        if (/^BLANKSLOT\d+X$/.test(piece)) {
          nodes.push(
            <BlankSelect
              key={`b-${cursor}`}
              index={cursor}
              options={menus[cursor] ?? []}
              value={values[cursor] ?? ""}
              onChange={onChange}
            />,
          );
          cursor += 1;
        } else {
          nodes.push(<span key={`t-${row}-${column}-${part}`} style={{ color: token.color }}>{piece}</span>);
        }
      });
    });
    if (row < lines.length - 1) nodes.push("\n");
  });
  return { nodes, next: cursor };
}

function PromptBlocks({
  blocks,
  menus,
  values,
  onChange,
}: {
  blocks: Block[];
  menus: string[][];
  values: string[];
  onChange: (index: number, value: string) => void;
}) {
  const cursor = { n: 0 };
  return <>{renderPrompt(blocks, cursor, menus, values, onChange)}</>;
}

function renderPrompt(
  blocks: Block[],
  cursor: { n: number },
  menus: string[][],
  values: string[],
  onChange: (index: number, value: string) => void,
): React.ReactNode[] {
  return blocks.map((block, index) => {
    const key = `${block.type}-${index}`;
    if (block.type === "paragraph" || block.type === "quote" || block.type === "heading" || block.type === "math") {
      const text = block.type === "math" ? `$${block.text}$` : block.text;
      const filled = fill(text, cursor.n, true, menus, values, onChange);
      cursor.n = filled.next;
      if (block.type === "quote") return <blockquote key={key}>{filled.nodes}</blockquote>;
      if (block.type === "heading") return <p key={key}><strong>{filled.nodes}</strong></p>;
      return <p key={key}>{filled.nodes}</p>;
    }
    if (block.type === "code") {
      const filled = block.tokens
        ? fillTokens(block.tokens, cursor.n, menus, values, onChange)
        : fill(block.text, cursor.n, false, menus, values, onChange);
      cursor.n = filled.next;
      return (
        <div className="code-panel" data-lang={block.lang || "text"} key={key}>
          <div className="code-bar">
            <span className="lang">{LANGUAGE[block.lang] ?? (block.lang || "text")}</span>
          </div>
          <div className="code-scroll">
            <pre className="blank-pre">
              <code>{filled.nodes}</code>
            </pre>
          </div>
        </div>
      );
    }
    if (block.type === "list") {
      const Tag = block.ordered ? "ol" : "ul";
      return (
        <Tag key={key}>
          {block.items.map((item, itemIndex) => {
            const filled = fill(item.text, cursor.n, true, menus, values, onChange);
            cursor.n = filled.next;
            return (
              <li key={itemIndex}>
                {filled.nodes}
                {item.children.length > 0 && renderPrompt(item.children, cursor, menus, values, onChange)}
              </li>
            );
          })}
        </Tag>
      );
    }
    return null;
  });
}

export function CheckCard({
  id,
  courseId,
  question,
  choices,
  why,
  prompt,
}: {
  id: string;
  courseId: string;
  question: React.ReactNode;
  choices: Choice[];
  why: React.ReactNode;
  prompt?: Block[];
}) {
  const blanks = prompt ? blanksIn(prompt) : [];
  const blankMode = blanks.length > 0;
  const multi = !blankMode && choices.filter((choice) => choice.correct).length > 1;
  const [picked, setPicked] = useState<number | null>(null);
  const [pickedMany, setPickedMany] = useState<number[]>([]);
  const [values, setValues] = useState<string[]>([]);
  const [menus] = useState(() =>
    blanks.map((blank, index) => shuffle(blank.options, hash(`${id}:${index}:${blank.correct}`))),
  );
  const [graded, setGraded] = useState(false);
  // False until the saved answer has been read, so the empty first render is not saved over it.
  const [restored, setRestored] = useState(false);

  useEffect(() => {
    const saved = readCheck(courseId, id);
    if (saved) {
      setPicked(saved.picked);
      setPickedMany(saved.pickedMany);
      setValues(saved.values);
      setGraded(saved.graded);
    }
    setRestored(true);
  }, [courseId, id]);

  useEffect(() => {
    if (restored) writeCheck(courseId, id, { picked, pickedMany, values, graded });
  }, [restored, courseId, id, picked, pickedMany, values, graded]);

  const manyCorrect =
    multi &&
    choices.length > 0 &&
    choices.every((choice, index) => choice.correct === pickedMany.includes(index));
  const oneCorrect = !multi && !blankMode && picked != null && Boolean(choices[picked]?.correct);
  const blanksReady = blankMode && values.length === blanks.length && values.every((value) => value !== "");
  const blanksCorrect = blanksReady && blanks.every((blank, index) => values[index] === blank.correct);
  const hasAnswer = blankMode ? blanksReady : multi ? pickedMany.length > 0 : picked != null;
  const correct = blankMode ? blanksCorrect : multi ? manyCorrect : oneCorrect;

  useEffect(() => {
    if (!graded) return;
    reportCheck(id, hasAnswer && correct);
  }, [graded, hasAnswer, correct, id]);

  function changeBlank(index: number, value: string) {
    setValues((current) => {
      const next = blanks.map((_, blankIndex) => current[blankIndex] ?? "");
      next[index] = value;
      return next;
    });
    setGraded(false);
    reportCheck(id, false);
  }

  return (
    <form
      className="card check"
      id={id}
      onSubmit={(event) => {
        event.preventDefault();
        setGraded(true);
      }}
    >
      <div className="statement">
        {blankMode && prompt ? (
          <PromptBlocks blocks={prompt} menus={menus} values={values} onChange={changeBlank} />
        ) : (
          question
        )}
      </div>
      {multi && <p className="check-note">Select every answer that applies.</p>}
      {!blankMode && (
        <div className="choices">
          {choices.map((choice, index) => {
            const on = multi ? pickedMany.includes(index) : picked === index;
            return (
              <label key={index} className={`${on ? "is-picked" : ""}${graded && on ? (choice.correct ? " is-right" : " is-wrong") : ""}`}>
                <input
                  type={multi ? "checkbox" : "radio"}
                  name={id}
                  checked={on}
                  onChange={() => {
                    if (multi) {
                      setPickedMany((current) =>
                        current.includes(index) ? current.filter((item) => item !== index) : [...current, index],
                      );
                    } else {
                      setPicked(index);
                    }
                    setGraded(false);
                    reportCheck(id, false);
                  }}
                />
                <span className="choice-mark" aria-hidden="true">{graded && on && <Icon name={choice.correct ? "check" : "x"} />}</span>
                <span>{choice.text}</span>
              </label>
            );
          })}
        </div>
      )}
      <div className="actions">
        <button type="submit" className="gh-pill">Check</button>
      </div>
      {graded && !hasAnswer && <p className="check-result">Choose an answer first.</p>}
      {graded && hasAnswer && correct && <p className="check-result is-yes"><Icon name="check" />Right.</p>}
      {graded && hasAnswer && !correct && <p className="check-result is-no"><Icon name="x" />Not quite. Here&rsquo;s why, and you can try again.</p>}
      {graded && hasAnswer && <div className="check-why">{why}</div>}
    </form>
  );
}
