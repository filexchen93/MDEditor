import { useRef, useState } from "react";
import type {
  PandocStatus,
  DocxReferenceTemplate,
} from "@mdeditor/document-session";
import {
  DEFAULT_SETTINGS,
  MAXIMUM_PRINT_TEMPLATE_CHARACTERS,
  MAXIMUM_EXPORT_PRESETS,
  MAXIMUM_EXPORT_PRESET_NAME_CHARACTERS,
  normalizeExportPresetName,
  type AppSettings,
  type ExportPreset,
} from "./settings.js";

const builtInPresets: readonly ExportPreset[] = [
  {
    name: "标准文档",
    printLayout: DEFAULT_SETTINGS.printLayout,
    imageExportScale: 2,
  },
  {
    name: "报告（标题与页码）",
    printLayout: {
      ...DEFAULT_SETTINGS.printLayout,
      headerTemplate: "${title}",
      footerTemplate: "第 ${pageNo} / ${pageCount} 页",
    },
    imageExportScale: 2,
  },
  {
    name: "宽表格（横向）",
    printLayout: {
      ...DEFAULT_SETTINGS.printLayout,
      orientation: "landscape",
      margin: "narrow",
      headerTemplate: "${title}",
      footerTemplate: "${pageNo}",
    },
    imageExportScale: 2,
  },
  {
    name: "分章长文",
    printLayout: {
      ...DEFAULT_SETTINGS.printLayout,
      pageBreakBetweenTopLevelHeadings: true,
      headerTemplate: "${title}",
      footerTemplate: "第 ${pageNo} 页",
    },
    imageExportScale: 2,
  },
];

function matchesConfiguration(
  preset: ExportPreset,
  settings: AppSettings,
): boolean {
  return (
    Boolean(preset.paginateFlowcharts) === settings.paginateFlowcharts &&
    preset.imageExportScale === settings.imageExportScale &&
    (
      [
        "pageSize",
        "orientation",
        "margin",
        "pageBreakBetweenTopLevelHeadings",
        "headerTemplate",
        "footerTemplate",
      ] as const
    ).every((key) => preset.printLayout[key] === settings.printLayout[key])
  );
}

export function ExportControls({
  settings,
  disabled,
  nativeAvailable,
  pdfAvailable,
  pandocStatus,
  docxReference,
  docxReferenceLoading,
  docxReferenceError,
  onDocxReferenceImport,
  onDocxReferenceClear,
  onSettings,
  onImage,
  onHtml,
  onDocx,
  onPdf,
  onPrint,
  onPandocInstall,
}: {
  readonly settings: AppSettings;
  readonly disabled: boolean;
  readonly nativeAvailable: boolean;
  readonly pdfAvailable: boolean;
  readonly pandocStatus: PandocStatus | null;
  readonly docxReference: DocxReferenceTemplate | null;
  readonly docxReferenceLoading: boolean;
  readonly docxReferenceError: string | null;
  readonly onDocxReferenceImport: (file: File) => void;
  readonly onDocxReferenceClear: () => void;
  readonly onSettings: (settings: AppSettings) => void;
  readonly onImage: () => void;
  readonly onHtml: (style: "styled" | "unstyled") => void;
  readonly onDocx: () => void;
  readonly onPdf: () => void;
  readonly onPrint: () => void;
  readonly onPandocInstall: () => void;
}) {
  const referenceInput = useRef<HTMLInputElement>(null);
  const [selectedPreset, setSelectedPreset] = useState("");
  const [presetName, setPresetName] = useState("");
  const [feedback, setFeedback] = useState("");
  const choices = [
    ...builtInPresets.map((preset, index) => ({
      preset,
      id: `builtin-${index}`,
      personal: false,
    })),
    ...settings.exportPresets.map((preset, index) => ({
      preset,
      id: `personal-${index}`,
      personal: true,
    })),
  ];
  const active =
    choices.find(
      (choice) =>
        choice.id === selectedPreset &&
        matchesConfiguration(choice.preset, settings),
    ) ??
    choices.find((choice) => matchesConfiguration(choice.preset, settings));
  const normalizedName = normalizeExportPresetName(presetName);
  const existing =
    normalizedName === null
      ? -1
      : settings.exportPresets.findIndex(
          (preset) =>
            preset.name.toLocaleLowerCase() ===
            normalizedName.toLocaleLowerCase(),
        );
  const full =
    settings.exportPresets.length >= MAXIMUM_EXPORT_PRESETS && existing === -1;

  function savePreset() {
    if (normalizedName === null || full || disabled) return;
    const preset: ExportPreset = {
      name: normalizedName,
      printLayout: { ...settings.printLayout },
      imageExportScale: settings.imageExportScale,
      ...(settings.paginateFlowcharts ? { paginateFlowcharts: true } : {}),
    };
    const presets = [...settings.exportPresets];
    if (existing === -1) presets.push(preset);
    else presets[existing] = preset;
    onSettings({ ...settings, exportPresets: presets });
    setSelectedPreset(
      `personal-${existing === -1 ? presets.length - 1 : existing}`,
    );
    setFeedback(
      `已${existing === -1 ? "保存" : "更新"}预设：${normalizedName}`,
    );
  }

  return (
    <div className="export-panel">
      <button
        type="button"
        disabled={disabled || !pdfAvailable}
        onClick={onPdf}
      >
        导出 PDF
      </button>
      <small>
        {pdfAvailable
          ? "保留标题书签与链接。下方可调整纸张、分页和页眉页脚。"
          : "直接导出 PDF 需要桌面环境；也可使用打印 / PDF 另存为 PDF。"}
      </small>
      <label>
        导出预设
        <select
          aria-label="导出预设"
          value={active?.id ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const choice = choices.find(
              ({ id }) => id === event.currentTarget.value,
            );
            if (!choice) return;
            onSettings({
              ...settings,
              printLayout: { ...choice.preset.printLayout },
              imageExportScale: choice.preset.imageExportScale,
              paginateFlowcharts: Boolean(choice.preset.paginateFlowcharts),
            });
            setSelectedPreset(choice.id);
            setPresetName(choice.personal ? choice.preset.name : "");
            setFeedback("");
          }}
        >
          <option value="" disabled>
            自定义设置
          </option>
          <optgroup label="内置预设">
            {choices
              .filter((choice) => !choice.personal)
              .map(({ id, preset }) => (
                <option key={id} value={id}>
                  {preset.name}
                </option>
              ))}
          </optgroup>
          {settings.exportPresets.length > 0 ? (
            <optgroup label="个人预设">
              {choices
                .filter((choice) => choice.personal)
                .map(({ id, preset }) => (
                  <option key={id} value={id}>
                    {preset.name}
                  </option>
                ))}
            </optgroup>
          ) : null}
        </select>
      </label>
      <label>
        预设名称
        <input
          aria-label="导出预设名称"
          type="text"
          maxLength={MAXIMUM_EXPORT_PRESET_NAME_CHARACTERS}
          value={presetName}
          placeholder="如：每周报告"
          disabled={disabled}
          onChange={(event) => {
            setPresetName(event.currentTarget.value);
            setFeedback("");
          }}
        />
      </label>
      <button
        type="button"
        disabled={disabled || normalizedName === null || full}
        onClick={savePreset}
      >
        {existing === -1 ? "保存当前导出预设" : "更新同名导出预设"}
      </button>
      {active?.personal ? (
        <button
          type="button"
          disabled={disabled}
          onClick={() => {
            onSettings({
              ...settings,
              exportPresets: settings.exportPresets.filter(
                (preset) => preset.name !== active.preset.name,
              ),
            });
            setSelectedPreset("");
            setFeedback(`已删除预设：${active.preset.name}`);
          }}
        >
          删除当前导出预设
        </button>
      ) : null}
      <small aria-live="polite">
        {feedback ||
          (full
            ? `最多保存 ${MAXIMUM_EXPORT_PRESETS} 个个人预设，可更新同名预设或删除旧预设。`
            : "预设保存在本机，包含纸张、方向、边距、分页、页眉页脚与图片清晰度。")}
      </small>
      <label>
        纸张
        <select
          aria-label="打印纸张"
          value={settings.printLayout.pageSize}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                pageSize: event.currentTarget.value as "A4" | "Letter",
              },
            })
          }
        >
          <option value="A4">A4</option>
          <option value="Letter">Letter</option>
        </select>
      </label>
      <label>
        方向
        <select
          aria-label="打印方向"
          value={settings.printLayout.orientation}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                orientation: event.currentTarget.value as
                  "portrait" | "landscape",
              },
            })
          }
        >
          <option value="portrait">纵向</option>
          <option value="landscape">横向</option>
        </select>
      </label>
      <label>
        边距
        <select
          aria-label="打印边距"
          value={settings.printLayout.margin}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                margin: event.currentTarget.value as
                  "normal" | "narrow" | "wide",
              },
            })
          }
        >
          <option value="normal">标准（20 mm）</option>
          <option value="narrow">窄（10 mm）</option>
          <option value="wide">宽（30 mm）</option>
        </select>
      </label>
      <label>
        一级标题间分页
        <input
          aria-label="一级标题间分页"
          type="checkbox"
          checked={settings.printLayout.pageBreakBetweenTopLevelHeadings}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                pageBreakBetweenTopLevelHeadings: event.currentTarget.checked,
              },
            })
          }
        />
      </label>
      <small>
        超出页面的图片与图表会等比缩小，保持完整；长流程建议使用纵向纸张。
      </small>
      <label>
        长流程清晰分页
        <input
          aria-label="长流程清晰分页"
          type="checkbox"
          checked={settings.paginateFlowcharts}
          onChange={(event) =>
            onSettings({
              ...settings,
              paginateFlowcharts: event.currentTarget.checked,
            })
          }
        />
      </label>
      <small>
        在节点间分段续接，保留流程图原字号。用于 PDF / 打印和 DOCX；Word
        页面仍按模板。复杂图表保持整图缩放。
      </small>
      <label>
        PDF 页眉
        <input
          aria-label="PDF 页眉模板"
          type="text"
          maxLength={MAXIMUM_PRINT_TEMPLATE_CHARACTERS}
          placeholder="${title}"
          value={settings.printLayout.headerTemplate}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                headerTemplate: event.currentTarget.value,
              },
            })
          }
        />
      </label>
      <label>
        PDF 页脚
        <input
          aria-label="PDF 页脚模板"
          type="text"
          maxLength={MAXIMUM_PRINT_TEMPLATE_CHARACTERS}
          placeholder="第 ${pageNo} / ${pageCount} 页"
          value={settings.printLayout.footerTemplate}
          onChange={(event) =>
            onSettings({
              ...settings,
              printLayout: {
                ...settings.printLayout,
                footerTemplate: event.currentTarget.value,
              },
            })
          }
        />
      </label>
      <small>
        {
          "页眉页脚支持 ${title}、${author}、${date}、${pageNo}、${pageCount}；留空关闭。"
        }
      </small>
      <label>
        图片清晰度
        <select
          aria-label="图片导出清晰度"
          value={settings.imageExportScale}
          onChange={(event) =>
            onSettings({
              ...settings,
              imageExportScale: Number(event.currentTarget.value) as 1 | 2,
            })
          }
        >
          <option value="1">1×</option>
          <option value="2">2×</option>
        </select>
      </label>
      <button type="button" disabled={disabled} onClick={() => void onImage()}>
        导出 PNG 图片
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void onHtml("styled")}
      >
        导出带样式 HTML
      </button>
      <button
        type="button"
        disabled={disabled}
        onClick={() => void onHtml("unstyled")}
      >
        导出无样式 HTML
      </button>
      <small aria-live="polite">
        {docxReferenceLoading
          ? "正在读取 DOCX 模板…"
          : docxReferenceError
            ? `DOCX 模板不可用：${docxReferenceError}`
            : `DOCX 模板：${docxReference?.name ?? "默认样式"}`}
      </small>
      <input
        ref={referenceInput}
        type="file"
        accept=".docx"
        aria-label="选择 DOCX 模板文件"
        hidden
        onChange={(event) => {
          const file = event.currentTarget.files?.[0];
          event.currentTarget.value = "";
          if (file) onDocxReferenceImport(file);
        }}
      />
      <button
        type="button"
        disabled={disabled || !nativeAvailable || docxReferenceLoading}
        onClick={() => referenceInput.current?.click()}
      >
        选择 DOCX 模板
      </button>
      {docxReference || docxReferenceError ? (
        <button
          type="button"
          disabled={disabled || !nativeAvailable || docxReferenceLoading}
          onClick={onDocxReferenceClear}
        >
          使用默认 DOCX 样式
        </button>
      ) : null}
      <small>
        模板保存在本机，使用其字体、页面和页眉页脚；模板正文不会并入导出文档。DOCX
        不使用上方的打印预设，超出模板页面的正文图片与图表会等比缩小。
      </small>
      <button
        type="button"
        disabled={
          disabled ||
          !nativeAvailable ||
          docxReferenceLoading ||
          docxReferenceError !== null
        }
        onClick={() => void onDocx()}
      >
        导出 DOCX（Pandoc）
      </button>
      {pandocStatus !== null && !pandocStatus.available ? (
        <button
          type="button"
          disabled={!nativeAvailable || disabled}
          onClick={() => void onPandocInstall()}
        >
          查看 Pandoc 安装说明
        </button>
      ) : null}
      <button type="button" disabled={disabled} onClick={() => void onPrint()}>
        打印 / PDF
      </button>
      <small>
        {pandocStatus?.available === true
          ? `DOCX：${pandocStatus.version ?? "Pandoc 可用"}。`
          : "DOCX 需要桌面环境中的可选 Pandoc。"}
        {!pdfAvailable
          ? "直接导出 PDF 需要桌面环境；也可使用系统打印另存为 PDF。"
          : "打印 / PDF 打开系统打印对话框。"}
      </small>
    </div>
  );
}
