import { useState } from "react";
import { MAX_CUSTOM_WORDS } from "@mdeditor/editor-core";
import { isImeComposing } from "./keyboard-composition.js";

export function PersonalDictionary({
  words,
  language,
  onAdd,
  onRemove,
}: {
  readonly words: readonly string[];
  readonly language: string;
  readonly onAdd: (word: string) => boolean;
  readonly onRemove: (word: string) => void;
}) {
  const [draft, setDraft] = useState("");
  return (
    <details className="personal-dictionary">
      <summary>
        个人词典（{language}，{words.length}/{MAX_CUSTOM_WORDS}）
      </summary>
      <label>
        <span>添加英文词语</span>
        <input
          aria-label="个人词典词语"
          value={draft}
          maxLength={64}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (isImeComposing(event.nativeEvent)) return;
            if (event.key === "Enter") {
              event.preventDefault();
              if (onAdd(draft)) setDraft("");
            }
          }}
        />
      </label>
      <button
        type="button"
        onClick={() => {
          if (onAdd(draft)) setDraft("");
        }}
      >
        添加词语
      </button>
      <small className="settings-hint">
        仅保存在本机；美式和英式英语分别管理。也可在拼写提示中加入词语。
      </small>
      {words.length === 0 ? (
        <p>尚未添加词语</p>
      ) : (
        <ul className="personal-word-list">
          {words.map((word) => (
            <li key={word}>
              <span>{word}</span>
              <button
                type="button"
                aria-label={`移除词语 ${word}`}
                onClick={() => onRemove(word)}
              >
                移除
              </button>
            </li>
          ))}
        </ul>
      )}
    </details>
  );
}
