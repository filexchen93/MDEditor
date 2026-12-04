import { EditorSelection, EditorState, Text } from "@codemirror/state";
import { describe, expect, it, vi } from "vitest";

import { createSourceEditorState } from "./source-editor.js";
import {
  calculateEditorStatistics,
  calculateTextStatistics,
} from "./statistics.js";

describe("document statistics", () => {
  it("counts Chinese characters, Latin words, Unicode code points and lines", () => {
    expect(calculateTextStatistics("中文 hello world 🙂\n第二行")).toEqual({
      words: 7,
      characters: 19,
      nonWhitespaceCharacters: 16,
      lines: 2,
      readingTimeMinutes: 1,
    });
    expect(calculateTextStatistics("")).toEqual({
      words: 0,
      characters: 0,
      nonWhitespaceCharacters: 0,
      lines: 1,
      readingTimeMinutes: 0,
    });
  });

  it("derives merged multi-selection statistics without changing state", async () => {
    const text = "中文 alpha\nsecond line\n尾部";
    const initial = createSourceEditorState({ text });
    const state = initial.update({
      selection: EditorSelection.create([
        EditorSelection.range(0, 2),
        EditorSelection.range(text.indexOf("second"), text.indexOf("line") + 4),
      ]),
    }).state;
    const statistics = await calculateEditorStatistics(state);

    expect(statistics?.document).toMatchObject({ words: 7, lines: 3 });
    expect(statistics?.selection).toEqual({
      words: 4,
      characters: 13,
      nonWhitespaceCharacters: 12,
      lines: 2,
      readingTimeMinutes: 1,
    });
    expect(state.sliceDoc()).toBe(text);
  });

  it("cancels stale work without publishing partial results", async () => {
    const state = createSourceEditorState({
      text: Array.from({ length: 2_000 }, () => "一行文字").join("\n"),
    });
    let current = true;
    const calculation = calculateEditorStatistics(state, () => current);
    current = false;
    expect(await calculation).toBeNull();
  });

  it.each(["\n", "\r\n"] as const)(
    "keeps normalized Unicode, blank lines and the final empty line with %j",
    async (lineSeparator) => {
      const state = createSourceEditorState({
        text: ["e\u0301 中文🙂", "", "alpha\t尾", ""].join(lineSeparator),
        lineSeparator,
      });
      expect((await calculateEditorStatistics(state))?.document).toEqual({
        words: 5,
        characters: 12,
        nonWhitespaceCharacters: 10,
        lines: 4,
        readingTimeMinutes: 1,
      });
    },
  );

  it.each([
    { from: 0, to: 2, words: 1, characters: 1, lines: 1 },
    { from: 0, to: 3, words: 1, characters: 1, lines: 2 },
    { from: 1, to: 3, words: 0, characters: 0, lines: 2 },
    { from: 2, to: 3, words: 0, characters: 0, lines: 1 },
    { from: 3, to: 6, words: 1, characters: 2, lines: 1 },
    { from: 4, to: 6, words: 0, characters: 1, lines: 1 },
    { from: 6, to: 7, words: 0, characters: 0, lines: 1 },
    { from: 0, to: 7, words: 2, characters: 3, lines: 3 },
  ])("clips selection $from..$to at empty and astral lines", async (sample) => {
    const initial = createSourceEditorState({ text: "a\n\n中🙂\n" });
    const state = initial.update({
      selection: EditorSelection.range(sample.from, sample.to),
    }).state;
    expect((await calculateEditorStatistics(state))?.selection).toEqual({
      words: sample.words,
      characters: sample.characters,
      nonWhitespaceCharacters: sample.characters,
      lines: sample.lines,
      readingTimeMinutes: sample.words === 0 ? 0 : 1,
    });
  });

  it("keeps completed totals private and invalidates them for an edited document", async () => {
    const initial = createSourceEditorState({ text: "中 é🙂" });
    const first = await calculateEditorStatistics(initial);
    (first!.document as { words: number }).words = 999;
    const selected = initial.update({
      selection: EditorSelection.range(2, 3),
    }).state;
    const second = await calculateEditorStatistics(selected);
    expect(second?.document).toMatchObject({ words: 2, characters: 4 });
    expect(second?.selection).toMatchObject({ words: 1, characters: 1 });
    const edited = selected.update({
      changes: { from: 0, to: 1, insert: "中文" },
    }).state;
    expect((await calculateEditorStatistics(edited))?.document).toMatchObject({
      words: 3,
      characters: 5,
    });
    expect(initial.sliceDoc()).toBe("中 é🙂");
  });

  it("honors cancellation even when document totals were previously completed", async () => {
    const state = createSourceEditorState({ text: "缓存 中文🙂" });
    await calculateEditorStatistics(state);
    expect(await calculateEditorStatistics(state, () => false)).toBeNull();
    expect((await calculateEditorStatistics(state))?.document).toEqual(
      calculateTextStatistics(state.sliceDoc()),
    );
  });

  it.each(["start", "middle", "end"] as const)(
    "recounts a bounded part of a warmed document after editing its %s",
    async (position) => {
      const initial = EditorState.create({
        doc: Array.from(
          { length: 8192 },
          (_, index) => `段落 ${index} e\u0301 🙂 alpha`,
        ).join("\n"),
      });
      await calculateEditorStatistics(initial);
      const from =
        position === "start"
          ? 0
          : position === "end"
            ? initial.doc.length
            : initial.doc.line(4096).from;
      const edited = initial.update({
        changes: { from, insert: "新增" },
      }).state;
      const spy = vi.spyOn(Text.prototype, "iterLines");
      try {
        expect((await calculateEditorStatistics(edited))?.document).toEqual(
          calculateTextStatistics(edited.doc.toString()),
        );
        const scannedLines = spy.mock.contexts.reduce<number>(
          (total, text) => total + (text as Text).lines,
          0,
        );
        expect(scannedLines).toBeLessThan(256);
      } finally {
        spy.mockRestore();
      }
      expect(initial.doc.line(1).text).toBe("段落 0 e\u0301 🙂 alpha");
    },
  );

  it.each(["\n", "\r\n"] as const)(
    "keeps exact totals across subtree boundaries, joins and replacements with %j",
    async (lineSeparator) => {
      const lines = Array.from({ length: 1025 }, (_, index) =>
        index % 4 === 0 ? "" : `第${index}行 e\u0301 \u1100\u1161 🙂 alpha`,
      );
      let state = EditorState.create({
        doc: lines.join(lineSeparator),
        extensions: EditorState.lineSeparator.of(lineSeparator),
      });
      await calculateEditorStatistics(state);
      const changes = [
        {
          from: state.doc.line(33).from - 1,
          to: state.doc.line(33).from,
          insert: "",
        },
        { from: 0, insert: `组合\u0301${lineSeparator}新段` },
        { from: 7, to: 19, insert: `🙂${lineSeparator}${lineSeparator}尾` },
      ];
      for (const change of changes) {
        state = state.update({ changes: change }).state;
        expect((await calculateEditorStatistics(state))?.document).toEqual(
          calculateTextStatistics(state.doc.toString()),
        );
      }
      const selected = state.update({
        selection: EditorSelection.range(
          state.doc.line(31).from,
          state.doc.line(36).to,
        ),
      }).state;
      expect((await calculateEditorStatistics(selected))?.selection).toEqual(
        calculateTextStatistics(
          selected.doc.sliceString(
            selected.selection.main.from,
            selected.selection.main.to,
          ),
        ),
      );
      state = state.update({
        changes: {
          from: 0,
          to: state.doc.length,
          insert: `替换全文${lineSeparator}`,
        },
      }).state;
      expect((await calculateEditorStatistics(state))?.document).toEqual(
        calculateTextStatistics(state.doc.toString()),
      );
    },
  );

  it("discards cancelled partial totals before counting an edited document", async () => {
    const initial = EditorState.create({
      doc: "中 e\u0301 🙂 alpha\n".repeat(4096),
    });
    let checks = 0;
    const clock = vi
      .spyOn(performance, "now")
      .mockImplementation(() => ++checks * 9);
    try {
      expect(
        await calculateEditorStatistics(initial, () => checks < 40),
      ).toBeNull();
    } finally {
      clock.mockRestore();
    }
    const edited = initial.update({ changes: { from: 0, insert: "新" } }).state;
    expect((await calculateEditorStatistics(edited))?.document).toEqual(
      calculateTextStatistics(edited.doc.toString()),
    );
  });

  const longFragments = [
    { name: "Han", text: "中文".repeat(20_000) },
    { name: "one Latin word", text: "abc".repeat(15_000) },
    {
      name: "ordered mixed-script words",
      text: "abc中⺀〇/\u00a0".repeat(6000),
    },
    {
      name: "combining boundary",
      text: "a".repeat(16_383) + "e\u0301".repeat(12_000) + "尾",
    },
    { name: "Hangul composition", text: "\u1100\u1161\u11a8".repeat(12_000) },
    { name: "astral and joined emoji", text: "🙂👨‍👩‍👧‍👦".repeat(3000) },
    {
      name: "reordered leading marks",
      text: "\u0315\u0300".repeat(9000) + "A",
    },
    { name: "unpaired surrogates", text: "a\ud800中\udc00 ".repeat(5000) },
  ];

  for (const sample of longFragments)
    for (const selected of [false, true])
      it(`keeps whole-fragment Unicode counts for ${sample.name}, selected=${selected}`, async () => {
        const text = selected ? `前 ${sample.text} 后` : sample.text;
        let state = EditorState.create({ doc: text });
        if (selected)
          state = state.update({
            selection: EditorSelection.range(2, 2 + sample.text.length),
          }).state;
        const result = await calculateEditorStatistics(state);
        expect(result?.document).toEqual(calculateTextStatistics(text));
        expect(result?.selection).toEqual(
          selected ? calculateTextStatistics(sample.text) : null,
        );
        expect(state.doc.toString()).toBe(text);
      });

  it.each([false, true])(
    "cancels a large fragment before expensive normalization, selected=%s",
    async (selected) => {
      let state = EditorState.create({ doc: "中文".repeat(20_000) });
      if (selected) {
        await calculateEditorStatistics(state);
        state = state.update({
          selection: EditorSelection.range(0, state.doc.length),
        }).state;
      }
      let current = true;
      const normalization = vi.spyOn(String.prototype, "normalize");
      try {
        const calculation = calculateEditorStatistics(state, () => current);
        current = false;
        expect(await calculation).toBeNull();
        expect(
          normalization.mock.contexts.filter(
            (text) => String(text).length > 16_384,
          ),
        ).toHaveLength(0);
      } finally {
        normalization.mockRestore();
      }
    },
  );

  it("matches the Unicode reference throughout every optimized character block", async () => {
    const latin = Array.from({ length: 256 }, (_, code) =>
      code === 10 || code === 13 ? " " : String.fromCharCode(code),
    )
      .join("")
      .repeat(128);
    const han = Array.from({ length: 0x9fff - 0x4e00 + 1 }, (_, offset) =>
      String.fromCharCode(0x4e00 + offset),
    ).join("");
    const hangul = Array.from({ length: 0xd7a3 - 0xac00 + 1 }, (_, offset) =>
      String.fromCharCode(0xac00 + offset),
    )
      .join("")
      .repeat(2);
    for (const text of [latin, han, hangul]) {
      const state = EditorState.create({ doc: text });
      expect((await calculateEditorStatistics(state))?.document).toEqual(
        calculateTextStatistics(text),
      );
      expect(state.doc.toString()).toBe(text);
    }
  });
});
