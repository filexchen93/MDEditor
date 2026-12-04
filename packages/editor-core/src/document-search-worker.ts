/// <reference lib="webworker" />

import { SearchQuery } from "@codemirror/search";
import { EditorState, Text } from "@codemirror/state";
import {
  searchScopeContains,
  type DocumentSearchScope,
} from "./document-search-scope.js";

export interface DocumentSearchRequest {
  readonly source: string;
  readonly wordChars: string;
  readonly scope: DocumentSearchScope;
  readonly query: ConstructorParameters<typeof SearchQuery>[0];
}

export interface DocumentSearchMatches {
  readonly ranges: Uint32Array;
  readonly truncated: boolean;
}

const maximumMatches = 10_000;
const worker = self as unknown as DedicatedWorkerGlobalScope;

worker.onmessage = ({ data }: MessageEvent<DocumentSearchRequest>) => {
  const state = EditorState.create({
    doc: Text.of(data.source.split("\n")),
    extensions: EditorState.languageData.of(() => [
      { wordChars: data.wordChars },
    ]),
  });
  const cursor = new SearchQuery({
    ...data.query,
    test:
      data.scope === null
        ? undefined
        : (_match, _state, from, to) =>
            searchScopeContains(data.scope, from, to),
  }).getCursor(state);
  const positions: number[] = [];
  let match = cursor.next();
  while (!match.done && positions.length < maximumMatches * 2) {
    positions.push(match.value.from, match.value.to);
    match = cursor.next();
  }
  const ranges = Uint32Array.from(positions);
  const result: DocumentSearchMatches = { ranges, truncated: !match.done };
  worker.postMessage(result, [ranges.buffer]);
};
