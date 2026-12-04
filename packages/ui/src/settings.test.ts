import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_SETTINGS,
  formatShortcut,
  hasShortcutConflict,
  loadAppSettings,
  matchShortcut,
  parseAppSettings,
  preferredCodeLanguage,
  normalizeExportPresetName,
} from "./settings.js";

describe("application settings", () => {
  it("wraps preview code only when enabled in the saved profile", () => {
    expect(parseAppSettings("{}").wrapPreviewCode).toBe(false);
    expect(parseAppSettings('{"wrapPreviewCode":"true"}').wrapPreviewCode).toBe(
      false,
    );
    expect(parseAppSettings('{"wrapPreviewCode":true}').wrapPreviewCode).toBe(
      true,
    );
  });

  it("restores explicit code indentation widths and defaults older profiles", () => {
    for (const codeIndentWidth of [2, 4, 8])
      expect(
        parseAppSettings(JSON.stringify({ codeIndentWidth })).codeIndentWidth,
      ).toBe(codeIndentWidth);
    for (const saved of [
      null,
      "{}",
      '{"codeIndentWidth":"2"}',
      '{"codeIndentWidth":3}',
    ])
      expect(parseAppSettings(saved).codeIndentWidth).toBeNull();
  });

  it("loads fixed or recent code languages and preserves opt-in for handwritten fences", () => {
    const legacy = parseAppSettings("{}");
    expect(preferredCodeLanguage(legacy)).toBe("");
    expect(legacy.applyCodeLanguageToTypedFences).toBe(false);
    const configured = parseAppSettings(
      '{"defaultCodeLanguage":"python","applyCodeLanguageToTypedFences":true}',
    );
    expect(preferredCodeLanguage(configured)).toBe("python");
    expect(configured.applyCodeLanguageToTypedFences).toBe(true);
    expect(
      preferredCodeLanguage(
        parseAppSettings(
          '{"defaultCodeLanguage":"last-used","lastCodeLanguage":"SQL title=case"}',
        ),
      ),
    ).toBe("sql");
    expect(
      preferredCodeLanguage(
        parseAppSettings(
          '{"defaultCodeLanguage":"last-used","lastCodeLanguage":"mermaid"}',
        ),
      ),
    ).toBe("");
    expect(
      preferredCodeLanguage(parseAppSettings('{"defaultCodeLanguage":"bad`"}')),
    ).toBe("");
  });
  it("keeps code block numbers opt-in for existing profiles", () => {
    expect(parseAppSettings(null).codeLineNumbers).toBe(false);
    expect(parseAppSettings("{}").codeLineNumbers).toBe(false);
    expect(parseAppSettings('{"codeLineNumbers":"true"}').codeLineNumbers).toBe(
      false,
    );
    expect(parseAppSettings('{"codeLineNumbers":true}').codeLineNumbers).toBe(
      true,
    );
  });
  it("keeps the toolbar at the top unless a profile selects the bottom", () => {
    expect(parseAppSettings(null).toolbarPosition).toBe("top");
    expect(parseAppSettings("{}").toolbarPosition).toBe("top");
    expect(
      parseAppSettings('{"toolbarPosition":"bottom"}').toolbarPosition,
    ).toBe("bottom");
    expect(
      parseAppSettings('{"toolbarPosition":"floating"}').toolbarPosition,
    ).toBe("top");
  });
  it("enables visible whitespace only for an explicit saved boolean", () => {
    expect(parseAppSettings(null).showWhitespace).toBe(false);
    expect(parseAppSettings('{"showWhitespace":"true"}').showWhitespace).toBe(
      false,
    );
    expect(parseAppSettings('{"showWhitespace":true}').showWhitespace).toBe(
      true,
    );
  });
  it("restores supported writing widths and keeps 820 px for older profiles", () => {
    expect(parseAppSettings(null).writingWidth).toBe("standard");
    for (const writingWidth of ["narrow", "standard", "wide", "fill"])
      expect(
        parseAppSettings(JSON.stringify({ writingWidth })).writingWidth,
      ).toBe(writingWidth);
    for (const writingWidth of [null, {}, 1120, "edge-to-edge"])
      expect(
        parseAppSettings(JSON.stringify({ writingWidth })).writingWidth,
      ).toBe("standard");
  });
  it("defaults to emoji suggestions and preserves an explicit opt-out", () => {
    expect(parseAppSettings("{}").emojiSuggestions).toBe(true);
    expect(
      parseAppSettings('{"emojiSuggestions":false}').emojiSuggestions,
    ).toBe(false);
    expect(
      parseAppSettings('{"emojiSuggestions":"false"}').emojiSuggestions,
    ).toBe(true);
  });
  it("preserves a flat outline and defaults older or invalid profiles to a tree", () => {
    expect(parseAppSettings("{}").outlineDisplay).toBe("tree");
    expect(parseAppSettings('{"outlineDisplay":"flat"}').outlineDisplay).toBe(
      "flat",
    );
    expect(
      parseAppSettings('{"outlineDisplay":"compact"}').outlineDisplay,
    ).toBe("tree");
  });
  it("retains the existing toolbar order for legacy or unusable toolbar settings", () => {
    expect(parseAppSettings("{}").toolbarCommands).toEqual(
      DEFAULT_SETTINGS.toolbarCommands,
    );
    for (const toolbarCommands of [
      null,
      "bold",
      {},
      ["missing", "heading1", 3],
    ])
      expect(
        parseAppSettings(JSON.stringify({ toolbarCommands })).toolbarCommands,
      ).toEqual(DEFAULT_SETTINGS.toolbarCommands);
  });

  it("preserves explicit toolbar order and emptiness while dropping duplicates and unsupported controls", () => {
    expect(parseAppSettings('{"toolbarCommands":[]}').toolbarCommands).toEqual(
      [],
    );
    expect(
      parseAppSettings(
        '{"toolbarCommands":["copyLink","mathBlock","bold","mathBlock","heading1","footnoteNavigate","openLink","copyLink"]}',
      ).toolbarCommands,
    ).toEqual([
      "copyLink",
      "mathBlock",
      "bold",
      "footnoteNavigate",
      "openLink",
    ]);
  });

  it("migrates flowchart continuation strictly and keeps legacy presets unchanged", () => {
    expect(parseAppSettings("{}").paginateFlowcharts).toBe(false);
    expect(
      parseAppSettings('{"paginateFlowcharts":true}').paginateFlowcharts,
    ).toBe(true);
    for (const value of ["true", 1, null, [], {}])
      expect(
        parseAppSettings(JSON.stringify({ paginateFlowcharts: value }))
          .paginateFlowcharts,
      ).toBe(false);
    const preset = {
      name: "清晰流程",
      printLayout: DEFAULT_SETTINGS.printLayout,
      imageExportScale: 2,
      paginateFlowcharts: true,
    };
    expect(
      parseAppSettings(JSON.stringify({ exportPresets: [preset] }))
        .exportPresets[0],
    ).toEqual(preset);
    const legacy = {
      name: "旧预设",
      printLayout: DEFAULT_SETTINGS.printLayout,
      imageExportScale: 2,
    };
    expect(
      parseAppSettings(JSON.stringify({ exportPresets: [legacy] }))
        .exportPresets[0],
    ).toEqual(legacy);
  });
  it("migrates consecutive spaces strictly with an independent opt-in default", () => {
    expect(parseAppSettings("{}").preserveConsecutiveSpaces).toBe(false);
    for (const value of [true, false]) {
      const settings = parseAppSettings(
        JSON.stringify({ preserveConsecutiveSpaces: value }),
      );
      expect(settings.preserveConsecutiveSpaces).toBe(value);
      expect(settings.preserveSoftLineBreaks).toBe(false);
    }
    for (const value of ["true", 1, null, [], {}])
      expect(
        parseAppSettings(JSON.stringify({ preserveConsecutiveSpaces: value }))
          .preserveConsecutiveSpaces,
      ).toBe(false);
  });
  it("migrates soft line breaks strictly while preserving the existing rendering default", () => {
    expect(parseAppSettings("{}").preserveSoftLineBreaks).toBe(false);
    for (const value of [true, false])
      expect(
        parseAppSettings(JSON.stringify({ preserveSoftLineBreaks: value }))
          .preserveSoftLineBreaks,
      ).toBe(value);
    for (const value of ["true", 1, null, [], {}])
      expect(
        parseAppSettings(JSON.stringify({ preserveSoftLineBreaks: value }))
          .preserveSoftLineBreaks,
      ).toBe(false);
  });
  it("migrates ordinary-copy behavior without changing the previous default", () => {
    expect(parseAppSettings("{}").copyMarkdownAsPlainText).toBe(false);
    expect(
      parseAppSettings('{"copyMarkdownAsPlainText":true}')
        .copyMarkdownAsPlainText,
    ).toBe(true);
    expect(
      parseAppSettings('{"copyMarkdownAsPlainText":false}')
        .copyMarkdownAsPlainText,
    ).toBe(false);
    for (const value of ["true", 1, null, [], {}])
      expect(
        parseAppSettings(JSON.stringify({ copyMarkdownAsPlainText: value }))
          .copyMarkdownAsPlainText,
      ).toBe(false);
  });
  it("bounds and sanitizes personal export configurations during restoration", () => {
    expect(parseAppSettings("{}").exportPresets).toEqual([]);
    const settings = parseAppSettings(
      JSON.stringify({
        exportPresets: [
          {
            name: "  每周报告  ",
            printLayout: {
              pageSize: "Letter",
              orientation: "landscape",
              margin: "wide",
              footerTemplate: "${pageNo}",
            },
            imageExportScale: 1,
          },
          { name: "每周报告", imageExportScale: 2 },
          { name: "", printLayout: {} },
          { name: "错误\n名称" },
          { name: "x".repeat(33) },
          ...Array.from({ length: 20 }, (_, index) => ({
            name: `预设${index}`,
            printLayout: { pageSize: "evil", headerTemplate: "bad\nheader" },
            imageExportScale: 99,
          })),
        ],
      }),
    );
    expect(settings.exportPresets).toHaveLength(12);
    expect(settings.exportPresets[0]).toMatchObject({
      name: "每周报告",
      printLayout: {
        pageSize: "Letter",
        orientation: "landscape",
        margin: "wide",
        footerTemplate: "${pageNo}",
      },
      imageExportScale: 1,
    });
    expect(settings.exportPresets[1]).toMatchObject({
      printLayout: DEFAULT_SETTINGS.printLayout,
      imageExportScale: 2,
    });
    expect(normalizeExportPresetName(" 中文🙂 ")).toBe("中文🙂");
    expect(normalizeExportPresetName("\u0000名称")).toBeNull();
  });
  it("migrates image directories and accepts only supported presets", () => {
    expect(parseAppSettings("{}").imageAssetDirectory).toBe("workspace-assets");
    for (const preset of [
      "workspace-assets",
      "document-assets",
      "document-stem",
    ]) {
      expect(
        parseAppSettings(JSON.stringify({ imageAssetDirectory: preset }))
          .imageAssetDirectory,
      ).toBe(preset);
    }
    expect(
      parseAppSettings('{"imageAssetDirectory":"../../outside"}')
        .imageAssetDirectory,
    ).toBe("workspace-assets");
  });
  it("restores sessions by default and respects an explicit opt out", () => {
    expect(parseAppSettings("{}").restoreSessionEnabled).toBe(true);
    expect(
      parseAppSettings('{"restoreSessionEnabled":false}').restoreSessionEnabled,
    ).toBe(false);
    expect(
      parseAppSettings('{"restoreSessionEnabled":"false"}')
        .restoreSessionEnabled,
    ).toBe(true);
  });
  it("enables wrapping when upgrading an existing settings profile", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        key === "mdeditor.settings.v1"
          ? JSON.stringify({ theme: "dark", lineWrapping: false })
          : null,
    });
    try {
      expect(loadAppSettings()).toMatchObject({
        theme: "dark",
        lineWrapping: true,
      });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("loads supported settings", () => {
    expect(
      parseAppSettings(
        JSON.stringify({
          fontSize: 20,
          lineWrapping: true,
          focusMode: true,
          typewriterMode: true,
          markdownAutoPair: false,
          spellcheckEnabled: true,
          spellcheckLanguage: "en-GB",
          autoSaveEnabled: true,
          autoSaveDelaySeconds: 10,
          printLayout: {
            pageSize: "Letter",
            orientation: "landscape",
            margin: "wide",
            pageBreakBetweenTopLevelHeadings: true,
            headerTemplate: "${title}",
            footerTemplate: "第 ${pageNo} / ${pageCount} 页",
          },
          imageExportScale: 1,
          documentThemeId: "theme-12abcdef",
          trustedDocumentCssEnabled: true,
        }),
      ),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      fontSize: 20,
      lineWrapping: true,
      focusMode: true,
      typewriterMode: true,
      markdownAutoPair: false,
      spellcheckEnabled: true,
      spellcheckLanguage: "en-GB",
      autoSaveEnabled: true,
      autoSaveDelaySeconds: 10,
      printLayout: {
        pageSize: "Letter",
        orientation: "landscape",
        margin: "wide",
        pageBreakBetweenTopLevelHeadings: true,
        headerTemplate: "${title}",
        footerTemplate: "第 ${pageNo} / ${pageCount} 页",
      },
      imageExportScale: 1,
      documentThemeId: "theme-12abcdef",
      trustedDocumentCssEnabled: true,
    });
  });

  it("falls back per field for corrupt or out-of-range values", () => {
    expect(parseAppSettings("not json")).toEqual(DEFAULT_SETTINGS);
    expect(
      parseAppSettings(
        JSON.stringify({
          fontSize: 99,
          lineWrapping: true,
          spellcheckEnabled: "yes",
          spellcheckLanguage: "fr-FR",
          autoSaveDelaySeconds: 3,
          printLayout: {
            pageSize: "Tabloid",
            orientation: "square",
            margin: "bleed",
            pageBreakBetweenTopLevelHeadings: "always",
            headerTemplate: "bad\nheader",
            footerTemplate: "x".repeat(201),
          },
          imageExportScale: 3,
          documentThemeId: "../../escape",
          trustedDocumentCssEnabled: "yes",
        }),
      ),
    ).toEqual({ ...DEFAULT_SETTINGS, lineWrapping: true });
  });

  it("loads valid themes and non-conflicting shortcut overrides", () => {
    const settings = parseAppSettings(
      JSON.stringify({
        theme: "dark",
        shortcuts: {
          toggleMode: "Mod-Alt-m",
          toggleOutline: "Mod-Alt-o",
        },
      }),
    );

    expect(settings.theme).toBe("dark");
    expect(settings.shortcuts.toggleMode).toBe("Mod-Alt-m");
    expect(settings.shortcuts.toggleOutline).toBe("Mod-Alt-o");
  });

  it("rejects persisted conflicts and matches platform Mod shortcuts", () => {
    const settings = parseAppSettings(
      JSON.stringify({ shortcuts: { newDocument: "Mod-s" } }),
    );
    expect(settings.shortcuts.newDocument).toBe("Mod-n");
    expect(
      hasShortcutConflict(settings.shortcuts, "newDocument", "Mod-s"),
    ).toBe(true);
    expect(
      matchShortcut(
        {
          key: "S",
          altKey: false,
          ctrlKey: true,
          metaKey: false,
          shiftKey: true,
        },
        settings.shortcuts,
      ),
    ).toBe("saveDocumentAs");
    expect(formatShortcut("Mod-Shift-s")).toBe("CTRL/⌘+SHIFT+S");
  });
  it("migrates existing settings with a rebindable non-conflicting Markdown copy shortcut", () => {
    const old = parseAppSettings(
      JSON.stringify({ shortcuts: { toggleMode: "Mod-Alt-m" } }),
    );
    expect(old.shortcuts.copyMarkdown).toBe("Mod-Shift-c");
    const rebound = parseAppSettings(
      JSON.stringify({ shortcuts: { copyMarkdown: "Mod-Alt-c" } }),
    );
    expect(rebound.shortcuts.copyMarkdown).toBe("Mod-Alt-c");
    expect(
      hasShortcutConflict(rebound.shortcuts, "newDocument", "Mod-Alt-c"),
    ).toBe(true);
    expect(
      matchShortcut(
        {
          key: "c",
          ctrlKey: true,
          metaKey: false,
          altKey: true,
          shiftKey: false,
        },
        rebound.shortcuts,
      ),
    ).toBe("copyMarkdown");
  });
});
