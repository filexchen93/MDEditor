import { getSearchQuery, setSearchQuery } from "@codemirror/search";
import type { Text } from "@codemirror/state";
import { ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import type {
  DocumentSearchMatches,
  DocumentSearchRequest,
} from "./document-search-worker.js";
import {
  documentSearchScope,
  type DocumentSearchScope,
} from "./document-search-scope.js";

export type DocumentSearchStatus =
  | { readonly kind: "empty" | "invalid" | "pending" | "unavailable" }
  | {
      readonly kind: "matches";
      readonly total: number;
      readonly active: number | null;
      readonly truncated: boolean;
    };

export type SearchStatusListener = (
  status: DocumentSearchStatus,
  scoped: boolean,
) => void;

function matchIndex(
  ranges: Uint32Array,
  from: number,
  to: number,
): number | null {
  let low = 0;
  let high = ranges.length / 2;
  while (low < high) {
    const mid = Math.floor((low + high) / 2);
    if (ranges[mid * 2]! < from) low = mid + 1;
    else high = mid;
  }
  return ranges[low * 2] === from && ranges[low * 2 + 1] === to
    ? low + 1
    : null;
}

class DocumentSearchTracker {
  private listener: SearchStatusListener | null = null;
  private document: Text | null = null;
  private signature = "";
  private reported = "";
  private timer: number | undefined;
  private worker: Worker | undefined;
  private matches: DocumentSearchMatches | undefined;

  constructor(private readonly view: EditorView) {}

  setListener(listener: SearchStatusListener | null) {
    this.destroy();
    this.listener = listener;
    if (listener) this.refresh();
  }

  update(update: ViewUpdate) {
    if (
      this.listener &&
      (update.docChanged ||
        update.selectionSet ||
        update.startState.field(documentSearchScope) !==
          update.state.field(documentSearchScope) ||
        update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(setSearchQuery)),
        ))
    )
      this.refresh();
  }

  destroy() {
    this.stopCounting();
    this.document = null;
    this.matches = undefined;
    this.listener = null;
    this.reported = "";
  }

  private stopCounting() {
    window.clearTimeout(this.timer);
    this.timer = undefined;
    this.worker?.terminate();
    this.worker = undefined;
  }

  private publish(status: DocumentSearchStatus) {
    const scoped = this.view.state.field(documentSearchScope) !== null;
    const key = JSON.stringify([status, scoped]);
    if (key === this.reported) return;
    this.reported = key;
    this.listener?.(status, scoped);
  }

  private publishMatches(matches: DocumentSearchMatches) {
    const { from, to } = this.view.state.selection.main;
    this.publish({
      kind: "matches",
      total: matches.ranges.length / 2,
      active: matchIndex(matches.ranges, from, to),
      truncated: matches.truncated,
    });
  }

  private refresh() {
    const state = this.view.state;
    const query = getSearchQuery(state);
    const scope = state.field(documentSearchScope);
    const wordChars = query.wholeWord
      ? (state.languageDataAt<string>(
          "wordChars",
          state.selection.main.head,
        )[0] ?? "")
      : "";
    const config: DocumentSearchRequest["query"] = {
      search: query.search,
      caseSensitive: query.caseSensitive,
      wholeWord: query.wholeWord,
      regexp: query.regexp,
      literal: query.literal,
    };
    const signature = JSON.stringify([config, wordChars, scope]);
    if (this.document === state.doc && this.signature === signature) {
      if (this.matches) this.publishMatches(this.matches);
      return;
    }
    this.stopCounting();
    this.document = state.doc;
    this.signature = signature;
    this.matches = undefined;
    if (!query.valid) {
      this.publish({ kind: query.search ? "invalid" : "empty" });
      return;
    }
    if (scope === "invalid" || (scope && scope.from === scope.to)) {
      this.matches = { ranges: new Uint32Array(), truncated: false };
      this.publishMatches(this.matches);
      return;
    }
    this.publish({ kind: "pending" });
    this.timer = window.setTimeout(
      () => this.count(state.doc, config, wordChars, scope),
      150,
    );
  }

  private count(
    doc: Text,
    query: DocumentSearchRequest["query"],
    wordChars: string,
    scope: DocumentSearchScope,
  ) {
    try {
      const worker = new Worker(
        new URL("./document-search-worker.js", import.meta.url),
        { type: "module" },
      );
      this.worker = worker;
      const unavailable = () => {
        if (this.worker !== worker) return;
        this.stopCounting();
        this.publish({ kind: "unavailable" });
      };
      worker.onmessage = ({ data }: MessageEvent<DocumentSearchMatches>) => {
        if (this.worker !== worker) return;
        this.stopCounting();
        this.matches = data;
        this.publishMatches(data);
      };
      worker.onerror = unavailable;
      this.timer = window.setTimeout(unavailable, 3_000);
      worker.postMessage({
        source: doc.toString(),
        query,
        wordChars,
        scope,
      } satisfies DocumentSearchRequest);
    } catch {
      this.stopCounting();
      this.publish({ kind: "unavailable" });
    }
  }
}

export const documentSearchTracker = ViewPlugin.fromClass(
  DocumentSearchTracker,
);
