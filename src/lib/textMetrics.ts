import type { AppLanguage } from "../types";

export interface TextMetrics {
  count: number;
  minutes: number;
}

const CJK_PATTERN = /[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]/g;
const LATIN_WORD_PATTERN = /[A-Za-z0-9]+(?:['’-][A-Za-z0-9]+)*/g;

export function measureReadingText(text: string): TextMetrics {
  const clean = text.trim();
  if (!clean) return { count: 0, minutes: 0 };
  const cjkMatches = clean.match(CJK_PATTERN);
  const cjkCount = cjkMatches ? cjkMatches.length : 0;
  const nonCjk = clean.replace(CJK_PATTERN, " ");
  const wordMatches = nonCjk.match(LATIN_WORD_PATTERN);
  const wordCount = wordMatches ? wordMatches.length : 0;
  const count = cjkCount + wordCount;
  if (count === 0) return { count: 0, minutes: 0 };
  // ~350 CJK chars/min or ~220 Latin words/min blended
  const minutes = Math.max(1, Math.round(cjkCount / 350 + wordCount / 220));
  return { count, minutes };
}

export function formatTextMetrics(text: string, language: AppLanguage): string {
  const { count, minutes } = measureReadingText(text);
  if (count === 0) return "";
  switch (language) {
    case "zh-TW":
      return `${count.toLocaleString("zh-TW")} 字 · 約 ${minutes} 分鐘`;
    case "zh-CN":
      return `${count.toLocaleString("zh-CN")} 字 · 约 ${minutes} 分钟`;
    case "ja":
      return `${count.toLocaleString("ja-JP")} 文字 · 約 ${minutes} 分`;
    case "ko":
      return `${count.toLocaleString("ko-KR")}자 · 약 ${minutes}분`;
    default:
      return `${count.toLocaleString("en-US")} ${count === 1 ? "word" : "words"} · ${minutes} min`;
  }
}
