export const coreDialect = {
  base: "commonmark",
  extensions: [
    "gfm-autolink",
    "gfm-strikethrough",
    "gfm-table",
    "gfm-task-list",
  ],
} as const;

export {
  parseHtmlImage,
  serializeHtmlImage,
  validImageWidth,
  decodeImageAttribute,
} from "./image-presentation.js";
export type {
  HtmlImage,
  ImagePresentation,
  ImageAlignment,
} from "./image-presentation.js";

export { compileDocumentCss } from "./document-css.js";
export type { DocumentCssKind, DocumentCssSurface } from "./document-css.js";

export type MarkdownDialect = typeof coreDialect;
export { renderDocumentInformationSummary } from "./document-information-view.js";

export {
  readDocumentInformation,
  findDocumentInformationHeader,
  createDocumentInformationEdits,
} from "./document-information.js";
export type {
  DocumentInformation,
  DocumentInformationField,
  DocumentInformationPatch,
  DocumentInformationEdit,
  DocumentInformationHeader,
  DocumentInformationSource,
} from "./document-information.js";

export function isCoreExtension(extension: string): boolean {
  return coreDialect.extensions.some((candidate) => candidate === extension);
}

export {
  createDocxExportName,
  createHtmlExportName,
  createImageExportName,
  createSafeHtmlDocument,
  createStandaloneHtml,
  renderMarkdownToSafeHtml,
  renderedMarkdownToPlainText,
  resolveSafeHtmlImageSources,
  resolveSafeHtmlMathExpressions,
  serializeSafeMathMl,
  resolveSafeHtmlMermaidDiagrams,
  resolveSafeHtmlResources,
  sanitizeRenderedMarkdown,
} from "./export.js";
export type {
  ExportTheme,
  HtmlExportStyle,
  MarkdownRenderOptions,
  PrintLayoutOptions,
  PrintMargin,
  PrintOrientation,
  PrintPageSize,
  SafeHtmlDocumentOptions,
  SafeHtmlImageResolver,
  SafeHtmlMathResolver,
  SafeHtmlMermaidResolver,
  SafeHtmlResourceResolvers,
  StandaloneHtmlOptions,
} from "./export.js";
export {
  allocateMarkdownHeadingName,
  collectMarkdownExtensionRanges,
  createMarkdownHeadingSlug,
  markdownHeadingLabel,
  normalizeMarkdownHeadingBreaks,
  createMarkdownMarkedExtension,
} from "./extensions.js";
export type {
  MarkdownAlertKind,
  MarkdownExtensionKind,
  MarkdownExtensionRange,
} from "./extensions.js";
export {
  createMarkdownProfile,
  defaultMarkdownProfile,
  markdownFeatureNames,
  supportsMarkdownFeature,
} from "./profile.js";
export type {
  MarkdownFeature,
  MarkdownFeatureOverrides,
  MarkdownProfile,
} from "./profile.js";
export { highlightEnd } from "./highlight.js";
export { readDelimitedScript } from "./script-delimiters.js";
