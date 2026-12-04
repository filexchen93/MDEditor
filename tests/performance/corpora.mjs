const textEncoder = new TextEncoder();

export function createMarkdown(size) {
  const block = [
    "## 性能基线标题\n",
    "包含 **强调**、[链接](https://example.com) 与 `code` 的中英文段落。🙂\n",
    "> 渐进渲染只派生视图，不修改源码。\n",
    "- [ ] task\n- nested item\n\n",
  ].join("");
  const blockBytes = textEncoder.encode(block).byteLength;
  const completeBlocks = Math.floor(size / blockBytes);
  const remainingBytes = size - completeBlocks * blockBytes;
  return block.repeat(completeBlocks) + "x".repeat(remainingBytes);
}

export function createMixedMarkdown(size) {
  const header =
    '[cover]: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII= "共享图片"\n\n';
  const block = [
    "## 项目复盘：中文、emoji🙂与技术文档\n\n",
    "包含 **粗体与 *嵌套斜体***、[官方资料](https://example.com) 和 `const value = 1`。\n\n",
    "| 名称 | 数量 | 说明 |\n| :--- | ---: | --- |\n| 中文资料 | 12 | **重点** |\n| 任务🙂 | 2 | 第一行<br>第二行 |\n\n",
    "> [!NOTE]\n> 提示块保留链接和格式。\n\n",
    "```typescript\nconst value: string = '中文';\n\nconsole.log(value);\n```\n\n",
    "- [ ] 核对结果\n  - 嵌套任务\n\n",
    "$$\n\\frac{x^2}{2} + y\n$$\n\n",
    "```mermaid\ngraph LR\nA[收集] --> B[审核]\n```\n\n",
    "![共享图片][cover]\n\n",
    "<div>安全 HTML 与 <b>强调</b>。</div>\n\n",
  ].join("");
  const headerBytes = textEncoder.encode(header).byteLength;
  const blockBytes = textEncoder.encode(block).byteLength;
  const count = Math.floor((size - headerBytes) / blockBytes);
  return (
    header +
    block.repeat(count) +
    "x".repeat(size - headerBytes - count * blockBytes)
  );
}
