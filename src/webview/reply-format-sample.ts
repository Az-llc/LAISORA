import { REPLY_SHAPE_WORDS, type ReplyShapeLocale } from "../reply-shape";
import { STATUS_MARKS } from "../reply-figure-syntax";

const { ok, wait } = STATUS_MARKS;

const SAMPLE_BODY: Record<ReplyShapeLocale, { conclusion: string; youDo: string; evidence: string; checked: [string, string]; unverified: string }> = {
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
    checked: ["確かめたこと", `- ${ok} 型検査：エラーなし\n- ${ok} 単体テスト：12 件すべて通った\n- ${wait} 実機での確認：あなたの確認待ち`],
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
    checked: ["What I checked", `- ${ok} Type check: no errors\n- ${ok} Unit tests: all 12 passed\n- ${wait} In the app: waiting for your check`],
    unverified: "- Not tried with thousands of conversations. It probably speeds up by the same ratio; measuring a large record would confirm it.",
  },
};

export function replyFormatSample(locale: ReplyShapeLocale): string {
  const words = REPLY_SHAPE_WORDS[locale];
  const body = SAMPLE_BODY[locale];
  return [
    `#### ${words.conclusion}`, body.conclusion,
    `#### ${words.youDo}`, body.youDo,
    `#### ${words.evidence}`, body.evidence,
    `#### ${body.checked[0]}`, body.checked[1],
    `#### ${words.unverified}`, body.unverified,
  ].join("\n\n");
}
