import {
  readDocumentInformation,
  type DocumentInformation,
} from "./document-information.js";
import { defaultMarkdownProfile, type MarkdownProfile } from "./profile.js";

function text(value: string) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}
export function hasDocumentInformationCover(
  information: DocumentInformation,
): boolean {
  return (
    information.cover &&
    [
      information.title,
      information.subtitle,
      information.date,
      ...information.authors,
    ].some((value) => value.trim())
  );
}
export function renderDocumentInformationCover(
  information: DocumentInformation,
): string {
  if (!hasDocumentInformationCover(information)) return "";
  return `<section class="md-document-cover" aria-label="文档封面">${[
    information.title.trim()
      ? `<h1 class="md-document-cover-title">${text(information.title)}</h1>`
      : "",
    information.subtitle.trim()
      ? `<p class="md-document-cover-subtitle">${text(information.subtitle)}</p>`
      : "",
    information.authors.some((author) => author.trim())
      ? `<p class="md-document-cover-authors">${text(information.authors.filter((author) => author.trim()).join("、"))}</p>`
      : "",
    information.date.trim()
      ? `<p class="md-document-cover-date">${text(information.date)}</p>`
      : "",
  ].join("")}</section>`;
}
/** Disposable editing card; activating it still reveals the exact YAML source. */
export function renderDocumentInformationSummary(
  source: string,
  profile: MarkdownProfile = defaultMarkdownProfile,
): string | null {
  const result = readDocumentInformation(source, profile);
  if (result.status !== "ready") return null;
  const information = result.information;
  const byline = [information.authors.join("、"), information.date]
    .filter(Boolean)
    .join(" · ");
  return `<div class="md-document-information"><p class="md-document-information-label">文档信息</p><p class="md-document-information-title"><strong>${text(information.title || "未填写标题")}</strong></p>${information.subtitle ? `<p>${text(information.subtitle)}</p>` : ""}${byline ? `<p>${text(byline)}</p>` : ""}<p class="md-document-information-help">${hasDocumentInformationCover(information) ? "导出时显示封面" : "仅作为文档信息"} · 双击或 Enter 编辑源码</p></div>`;
}
export function renderDocumentInformationMeta(
  information: DocumentInformation,
): string {
  const fields: readonly (readonly [string, string])[] = [
    ...information.authors.map((author) => ["author", author] as const),
    ["date", information.date],
    ["subject", information.subject],
    ["description", information.description],
    [
      "keywords",
      information.keywords.filter((value) => value.trim()).join(", "),
    ],
  ];
  return fields
    .filter(([, value]) => value.trim())
    .map(
      ([name, value]) => `\n  <meta name="${name}" content="${text(value)}">`,
    )
    .join("");
}
