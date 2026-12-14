import katex from "katex";
import Link from "next/link";
import type { ReactNode } from "react";
import { Mixed } from "@/lib/bidi";

function mathHtml(tex: string, display: boolean) {
  return katex.renderToString(tex, {
    displayMode: display,
    throwOnError: false,
    output: "html",
  });
}

const assetBase = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

// Topic files live in study/content/topics. The real files live in study/web/public/figures.
// GitHub renders the relative path; the site rewrites it onto the Pages base path.
const FIGURE_ROOTS = ["../../web/public/figures/", "../assets/figures/"];

function hrefOf(url: string): string | null {
  if (url.startsWith("topic:")) return `/topics/${url.slice(6)}`;
  if (url === "study:glossary") return "/glossary";
  if (url === "study:index" || url === "study:drill") return "/";
  if (url.startsWith("repo:")) return null;
  for (const root of FIGURE_ROOTS) {
    if (url.startsWith(root)) return `${assetBase}/figures/${url.slice(root.length)}?v=greenhouse`;
  }
  return url;
}

const FIGURE = /^!\[([^\]]*)\]\(([^)]+)\)$/;

// A paragraph that is only a local SVG diagram. Blocks inlines these on the server through
// components/Figure, which reads files, so this module stays safe to import from client code.
export function localFigure(text: string): { src: string; alt: string } | null {
  const only = text.trim().match(FIGURE);
  if (!only) return null;
  for (const root of FIGURE_ROOTS) {
    if (only[2].startsWith(root) && only[2].endsWith(".svg")) {
      return { src: only[2].slice(root.length), alt: only[1] };
    }
  }
  return null;
}

export function Paragraph({ text }: { text: string }) {
  const only = text.trim().match(FIGURE);
  if (only) {
    const src = hrefOf(only[2]);
    if (src) {
      return (
        <figure className="figure">
          <div className="figure-panel">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} alt={only[1]} />
          </div>
          {only[1] ? <figcaption><Mixed text={only[1]} /></figcaption> : null}
        </figure>
      );
    }
  }
  return (
    <p>
      <Inline text={text} />
    </p>
  );
}

function richText(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Bold is handled in withBold so `**`code` text**` is not split by the code pass.
  const pattern = /!\[([^\]]*)\]\(([^)]+)\)|\[([^\]]+)\]\(([^)]+)\)|\*([^*\n]+)\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(<Mixed key={`${keyBase}-t${index}`} text={text.slice(last, match.index)} />);
    const key = `${keyBase}-${index++}`;
    if (match[1] != null) {
      const src = hrefOf(match[2]);
      if (src) {
        nodes.push(
          // eslint-disable-next-line @next/next/no-img-element
          <img key={key} src={src} alt={match[1]} />,
        );
      }
    } else if (match[3] != null) {
      const href = hrefOf(match[4]);
      if (href) nodes.push(<Link key={key} href={href}><Mixed text={match[3]} /></Link>);
      else nodes.push(<span key={key}><Mixed text={match[3]} /></span>);
    } else if (match[5] != null) {
      nodes.push(<em key={key}><Mixed text={match[5]} /></em>);
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(<Mixed key={`${keyBase}-t${index}`} text={text.slice(last)} />);
  return nodes;
}

function withCode(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`+)([^`]*)\1|\$\$([^$\n]+)\$\$|\$([^$\n]+)\$/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(...richText(text.slice(last, match.index), `${keyBase}-t${index}`));
    const key = `${keyBase}-k${index++}`;
    if (match[1]) {
      nodes.push(<code key={key}>{match[2]}</code>);
    } else if (match[3] != null) {
      nodes.push(
        <span key={key} className="math-display" dir="ltr" dangerouslySetInnerHTML={{ __html: mathHtml(match[3], true) }} />,
      );
    } else {
      nodes.push(
        <span key={key} className="math-inline" dir="ltr" dangerouslySetInnerHTML={{ __html: mathHtml(match[4] || "", false) }} />,
      );
    }
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(...richText(text.slice(last), `${keyBase}-t${index}`));
  return nodes;
}

function withBold(text: string, keyBase: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Allow inline code and italics inside bold: **`a` visibility**, **lock, *try* it**
  const pattern = /\*\*((?:`[^`]*`|\*[^*\n]+\*|[^*])+)\*\*/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) nodes.push(...withCode(text.slice(last, match.index), `${keyBase}-a${index}`));
    nodes.push(
      <strong key={`${keyBase}-s${index}`}>
        {withCode(match[1], `${keyBase}-si${index}`)}
      </strong>,
    );
    index += 1;
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(...withCode(text.slice(last), `${keyBase}-z`));
  return nodes;
}

export function Inline({ text }: { text: string }) {
  return <>{withBold(text, "i")}</>;
}

export function DisplayMath({ tex }: { tex: string }) {
  return (
    <div className="math-display" dir="ltr" dangerouslySetInnerHTML={{ __html: mathHtml(tex, true) }} />
  );
}
