import type { Metadata, Viewport } from "next";
import localFont from "next/font/local";
import { BoardSync } from "@/components/board/BoardSync";
import { JoinDialog } from "@/components/board/JoinDialog";
import { ChapterBloom } from "@/components/shell/ChapterBloom";
import { loadCourse } from "@/lib/course";
import { courseNav, stemParts } from "@/lib/nav";
import { boardSeedScript } from "@/lib/player";
import "katex/dist/katex.min.css";
import "./globals.css";

// The font files live in the repo (SIL Open Font License, from Google Fonts), so a build never has to download them.
// Each file holds every weight of its family.
const mono = localFont({
  src: [
    { path: "./fonts/jetbrains-mono.woff2", weight: "400" },
    { path: "./fonts/jetbrains-mono.woff2", weight: "500" },
  ],
  variable: "--font-jetbrains",
  display: "swap",
});
const gabarito = localFont({
  src: [
    { path: "./fonts/gabarito.woff2", weight: "500" },
    { path: "./fonts/gabarito.woff2", weight: "800" },
  ],
  variable: "--font-gabarito",
  display: "swap",
});
const figtree = localFont({
  src: [
    { path: "./fonts/figtree.woff2", weight: "400" },
    { path: "./fonts/figtree.woff2", weight: "500" },
    { path: "./fonts/figtree.woff2", weight: "600" },
  ],
  variable: "--font-figtree",
  display: "swap",
});
// Accented Latin letters and a few symbols, loaded only by a page that has one.
const figtreeExt = localFont({
  src: [
    { path: "./fonts/figtree-ext.woff2", weight: "400" },
    { path: "./fonts/figtree-ext.woff2", weight: "500" },
    { path: "./fonts/figtree-ext.woff2", weight: "600" },
  ],
  variable: "--font-figtree-ext",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
  declarations: [{ prop: "unicode-range", value: "U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+0304, U+0308, U+0329, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF" }],
});
const heebo = localFont({
  src: [
    { path: "./fonts/heebo-hebrew.woff2", weight: "400" },
    { path: "./fonts/heebo-hebrew.woff2", weight: "600" },
  ],
  variable: "--font-heebo",
  display: "swap",
});

// Runs before the first paint, so a chosen theme never flashes the other one, and the plant grows only once a session.
const THEME_SCRIPT = `try{var t=localStorage.getItem("study:theme");if(t==="dark"||t==="light")document.documentElement.dataset.theme=t;if(sessionStorage.getItem("study:grown"))document.documentElement.dataset.grown="1"}catch(e){}`;

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export async function generateMetadata(): Promise<Metadata> {
  const course = loadCourse();
  return { title: course.title, description: course.summary };
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const course = loadCourse();
  const nav = courseNav(course);
  return (
    <html lang={course.lang} dir={course.dir} className={`${mono.variable} ${gabarito.variable} ${figtree.variable} ${figtreeExt.variable} ${heebo.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT + boardSeedScript(course.id) }} />
      </head>
      <body>
        <a className="skip" href="#content">Skip to content</a>
        <main id="content">{children}</main>
        <ChapterBloom courseId={course.id} chapters={nav.chapters} partStarts={stemParts(nav)} />
        <JoinDialog courseId={course.id} />
        <BoardSync courseId={course.id} chapters={nav.chapters} />
      </body>
    </html>
  );
}
