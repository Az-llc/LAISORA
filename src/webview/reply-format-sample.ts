import { REPLY_SHAPE_WORDS, replyShapeWords, type ReplyShapeLocale, type ReplyShapePart } from "../reply-shape";
import { STATUS_MARKS } from "../reply-figure-syntax";
import type { ReplyShapeVariant } from "../reply-format-settings";

const { ok, wait } = STATUS_MARKS;

const CHECKED_LINES: Record<ReplyShapeLocale, string> = {
  ja: `- ${ok} 型検査：エラーなし\n- ${ok} 単体テスト：12 件すべて通った\n- ${wait} 実機での確認：あなたの確認待ち`,
  en: `- ${ok} Type check: no errors\n- ${ok} Unit tests: all 12 passed\n- ${wait} In the app: waiting for your check`,
};

const SAMPLE_BODY: Record<ReplyShapeLocale, { conclusion: string; youDo: string; evidence: string; checked: string; unverified: string }> = {
  ja: {
    conclusion: "会話の一覧の読み込みを速くしました。一覧を開くたびにすべての記録を読み直していたのをやめ、変わった会話だけを読むようにしたのが効いています。**開くまでの時間は 2.4 秒から 0.8 秒になりました。**",
    youDo: "- 実機で一覧を開き、並び順と件数が前と同じか確かめてください。",
    evidence: [
      "- 遅かった理由は 2 つありました。",
      "  - 読み直し: 一覧を開くたびに、すべての会話の記録を最初から読んでいた。",
      "  - 並べ替え: すべて読み終えるまで、並べ替えを始められなかった。",
      "- 手元の 500 件の会話で測った数字は次のとおりです。",
      "  - 開くまでの時間: 0.8 秒。直す前は 2.4 秒。",
      "  - 読み直した記録: 約 12 件。変わった会話の分だけ。",
      "  - 変えたコード: 86 行",
      "- 記録の形は変えていないので、前の版で書いた記録もそのまま読めます。",
    ].join("\n"),
    checked: "確かめたこと",
    unverified: "- 会話が数千件ある環境では試していません。たぶん同じ割合で速くなりますが、確かめるには大きな記録で測る必要があります。",
  },
  en: {
    conclusion: "The conversation list now loads faster. It stopped rereading every record each time the list opens and reads only the conversations that changed. **The list now opens in 0.8 s instead of 2.4 s.**",
    youDo: "- Open the list in the app and check that the order and the count are the same as before.",
    evidence: [
      "- There were two causes.",
      "  - Rereading: every time the list opened, every conversation record was read from the start.",
      "  - Sorting: sorting could not start until everything was read.",
      "- Measured on 500 local conversations:",
      "  - Time to open: 67 % shorter than before.",
      "  - Memory used: 18 MB, about the same as before.",
      "  - Records reread: only the conversations that changed.",
      "- The record format is unchanged, so records written by the previous version still load.",
    ].join("\n"),
    checked: "What I checked",
    unverified: "- Not tried with thousands of conversations. It probably speeds up by the same ratio; measuring a large record would confirm it.",
  },
};

const SUMMARY_SAMPLE: Record<ReplyShapeLocale, ReadonlyArray<readonly [ReplyShapePart, string, string]>> = {
  ja: [
    ["conclusion", "一覧が 2.4 秒 → 0.8 秒で開くようになった", "変わった会話だけを読むようにしたのが効いています。一覧を開くたびにすべての記録を読み直すのをやめました。"],
    ["youDo", "実機で一覧の並び順と件数が前と同じか見る", "- 違っていたら、その画面を貼ってください。"],
    ["evidence", "遅かったのは、開くたびに全件を読み直していたから", SAMPLE_BODY.ja.evidence],
    ["evidence", "型検査と単体テスト 12 件は通過、実機はまだ", CHECKED_LINES.ja],
    ["unverified", "数千件の会話では測っていない", "- たぶん同じ割合で速くなる。確かめるには大きな記録で測る。"],
  ],
  en: [
    ["conclusion", "The list now opens in 0.8 s instead of 2.4 s", "Reading only the conversations that changed did it. The list no longer rereads every record each time it opens."],
    ["youDo", "Check in the app that the list order and count are as before", "- If they differ, paste that screen."],
    ["evidence", "It was slow because every open reread every record", SAMPLE_BODY.en.evidence],
    ["evidence", "Type check and 12 unit tests pass; the app check is still open", CHECKED_LINES.en],
    ["unverified", "Not measured with thousands of conversations", "- Probably faster by the same ratio. Measuring a large record would confirm it."],
  ],
};

export function replyFormatSample(locale: ReplyShapeLocale, variant: ReplyShapeVariant): string {
  if (variant === "summary") {
    const tags = replyShapeWords(locale, variant);
    return SUMMARY_SAMPLE[locale].flatMap(([part, summary, body]) => [`#### ${tags[part]}${tags.sep}${summary}`, body]).join("\n\n");
  }
  const words = REPLY_SHAPE_WORDS[locale];
  const body = SAMPLE_BODY[locale];
  return [
    `#### ${words.conclusion}`, body.conclusion,
    `#### ${words.youDo}`, body.youDo,
    `#### ${words.evidence}`, body.evidence,
    `#### ${body.checked}`, CHECKED_LINES[locale],
    `#### ${words.unverified}`, body.unverified,
  ].join("\n\n");
}
