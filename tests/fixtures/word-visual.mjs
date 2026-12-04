import { diagramTemplates } from "../../packages/editor-core/dist/diagram-insertion.js";
import { createPrintStressMarkdown } from "./print-layout.mjs";

// 180 × 70 PNG: green, orange and blue bars on a pale blue background.
const image =
  "iVBORw0KGgoAAAANSUhEUgAAALQAAABGCAYAAABll74gAAAAAXNSR0IArs4c6QAAAARnQU1BAACxjwv8YQUAAAAJcEhZcwAADsMAAA7DAcdvqGQAAAIWSURBVHhe7dKhVSUAFMTQXxE9UAU1UMvSJA5JAZwDPhKT4W3ENaNG5PHx+fWdXPHgkPxlBZ1TCjqnFHROKeicUtA5paBzSkHnlILOKQWdUwo6pxR0TinonFLQo55f36fw36qCHsWgbPy3qqBHMSgb/60q6FEMysZ/qwp6FIOy8d+qgh7FoGz8t6qgRzEoG/+tKuhRDMrGf6sKehSDsvHfqv8m6O+3xxT+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/VQUt4T9iUDb+W1XQEv4jBmXjv1UFLeE/YlA2/ltV0BL+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/VQUt4T9iUDb+W1XQEv4jBmXjv1W/Dvrp38sU/iMGZeM/YlA2/ltV0BL+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/VQUt4T9iUDb+W1XQEv4jBmXjv1UFLeE/YlA2/ltV0BL+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/VQUt4T9iUDb+W1XQEv4jBmXjv1UFLeE/YlA2/ltV0BL+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/VQUt4T9iUDb+W1XQEv4jBmXjv1UFLeE/YlA2/ltV0BL+IwZl479VBS3hP2JQNv5bVdAS/iMGZeO/Vb8OOllU0DmloHNKQeeUgs4pBZ1TCjqnFHROKeicUtA5paBzSkHnlILOKQWdU34A2Q4+xJaPCE0AAAAASUVORK5CYII=";

export const wordVisualDiagramLabels = diagramTemplates.map((template) => ({
  id: template.id,
  title: template.label,
  text: template.edit,
}));

export const wordVisualColorChart =
  '%%{init: {"themeVariables":{"pie1":"hsl(300, 100%, 50%)","pie2":"hsla(120, 50%, 50%, 0.4)","pie3":"hsl(210, 60%, 40%)"}}}%%\npie title 配色和透明度\n  "紫色" : 50\n  "透明绿色" : 30\n  "蓝色" : 20';

export function createWordVisualMarkdown() {
  return [
    "# Word 视觉验收",
    "",
    "中文正文与原生公式 $E=mc^2$。首次注释[^图像]，共享注释[^图像]。",
    "",
    `![可见彩色图像](data:image/png;base64,${image})`,
    "",
    ...diagramTemplates.flatMap((template) => [
      `## ${template.label}`,
      "",
      `CHART_${template.id.toUpperCase()} ${template.edit}`,
      "",
      `\`\`\`mermaid\n${template.source}\n\`\`\``,
      "",
    ]),
    "## 配色和透明度",
    "",
    "CHART_COLORS 自定义配色和透明度",
    "",
    `\`\`\`mermaid\n${wordVisualColorChart}\n\`\`\``,
    "",
    createPrintStressMarkdown(),
    "",
    "[^图像]: **中文图像注释**与公式 $y^2$。",
    "",
    `    ![注释内可见图像](data:image/png;base64,${image})`,
    "",
  ].join("\n");
}
