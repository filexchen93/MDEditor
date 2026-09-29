const markdownExtensions = /\.(?:md|markdown|mdown|mkd)$/iu;

export function renamedDocumentName(
  currentName: string,
  input: string,
): string {
  const controlCharacter = [...input].some((character) => {
    const code = character.codePointAt(0)!;
    return code <= 0x1f || (code >= 0x7f && code <= 0x9f);
  });
  if (
    input === "" ||
    input !== input.trim() ||
    controlCharacter ||
    /[<>:"/\\|?*]/u.test(input) ||
    /[. ]$/u.test(input)
  )
    throw new Error(
      "请输入有效的文件名，不能包含路径、特殊字符或末尾的点和空格。",
    );
  const stem = input.split(".")[0]!.trimEnd();
  if (/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])$/iu.test(stem))
    throw new Error("该名称是系统保留名称，请使用其他文件名。");
  const extension = markdownExtensions.exec(currentName)?.[0] ?? ".md";
  const name = input.includes(".") ? input : `${input}${extension}`;
  if (!markdownExtensions.test(name))
    throw new Error(
      "请保留 Markdown 扩展名（.md、.markdown、.mdown 或 .mkd）。",
    );
  return name;
}
