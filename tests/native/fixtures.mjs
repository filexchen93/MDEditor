import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

export const nativeFileSource =
  "# 原生文件\n\n中文与 emoji 🙂。\n\n- [ ] 保存校验\n";

export function nativeFixturePath(runDirectory) {
  return path.join(runDirectory, "files", "中文 路径", "字节保真.md");
}

export function nativeGb18030Path(runDirectory) {
  return path.join(runDirectory, "files", "中文 路径", "遗留编码.md");
}

export function nativeUtf16LePath(runDirectory) {
  return path.join(runDirectory, "files", "中文 路径", "UTF16原文.md");
}

export const nativeGb18030Source = "# 中文\n你好\n";
// "# 中文\r\n你好\r\n" encoded in GB18030: 中=D6 D0, 文=CE C4, 你=C4 E3, 好=BA C3.
export const nativeGb18030Bytes = Buffer.from([
  0x23, 0x20, 0xd6, 0xd0, 0xce, 0xc4, 0x0d, 0x0a, 0xc4, 0xe3, 0xba, 0xc3, 0x0d,
  0x0a,
]);

export const nativeUtf16LeSource = "# 标题\nUTF-16 原文\n";

export function encodeUtf16LeFixture(source) {
  return Buffer.concat([
    Buffer.from([0xff, 0xfe]),
    Buffer.from(source.replaceAll("\n", "\r\n"), "utf16le"),
  ]);
}

export function nativeImagePath(runDirectory) {
  return path.join(runDirectory, "files", "中文 路径", "选择图.png");
}

export function nativeWorkspaceRoot(runDirectory) {
  return path.join(runDirectory, "workspace");
}

export const nativeWorkspaceGuideSource =
  "# 项目指南\n\n请看[下一步](下一步.md)。\n\n![流程图](../assets/%E6%B5%81%E7%A8%8B%20%E5%9B%BE.png)\n";

export const nativeWorkspaceNextSource =
  "# 下一步\n\n唯一路标：数据库迁移方案。\n";

export function nativeWorkspaceNextPath(runDirectory) {
  return path.join(nativeWorkspaceRoot(runDirectory), "中文 指南", "下一步.md");
}

export function encodeNativeFixture(source) {
  return Buffer.from(`\uFEFF${source.replaceAll("\n", "\r\n")}`, "utf8");
}

export function seedNativeFiles(runDirectory) {
  const file = nativeFixturePath(runDirectory);
  const gb18030File = nativeGb18030Path(runDirectory);
  const utf16LeFile = nativeUtf16LePath(runDirectory);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, encodeNativeFixture(nativeFileSource));
  writeFileSync(gb18030File, nativeGb18030Bytes);
  writeFileSync(utf16LeFile, encodeUtf16LeFixture(nativeUtf16LeSource));
  writeFileSync(
    nativeImagePath(runDirectory),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlwsAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const workspace = nativeWorkspaceRoot(runDirectory);
  mkdirSync(workspace, { recursive: true });
  writeFileSync(
    path.join(workspace, "可访问性.md"),
    "# 工作区验收\n\n可通过全局搜索找到的内容。\n",
  );
  const guideDirectory = path.join(workspace, "中文 指南");
  mkdirSync(guideDirectory, { recursive: true });
  writeFileSync(
    path.join(guideDirectory, "开始.md"),
    nativeWorkspaceGuideSource,
  );
  writeFileSync(
    nativeWorkspaceNextPath(runDirectory),
    nativeWorkspaceNextSource,
  );
  const assetsDirectory = path.join(workspace, "assets");
  mkdirSync(assetsDirectory, { recursive: true });
  writeFileSync(
    path.join(assetsDirectory, "流程 图.png"),
    Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9ZlwsAAAAASUVORK5CYII=",
      "base64",
    ),
  );
  const stateDirectory = path.join(runDirectory, "app-data", "state");
  mkdirSync(stateDirectory, { recursive: true });
  writeFileSync(
    path.join(stateDirectory, "recent.json"),
    JSON.stringify([file, gb18030File, utf16LeFile]),
  );
}
