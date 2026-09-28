export type FeedbackKind = "bug" | "feature" | "issues";
export type FeedbackViewMode = "source" | "hybrid" | "split";

export interface FeedbackEnvironment {
  readonly appVersion: string;
  readonly userAgent: string;
  readonly platform: string;
  readonly language: string;
  readonly viewMode: FeedbackViewMode;
}

export interface FeedbackLink {
  readonly url: string;
  readonly environmentOmitted: boolean;
}

const repositoryUrl = "https://github.com/filexchen93/MDEditor";
const maximumUrlLength = 2_000;
const viewNames: Readonly<Record<FeedbackViewMode, string>> = {
  source: "源码",
  hybrid: "混合",
  split: "双栏",
};

function shortValue(value: string): string {
  return (
    value
      .replace(/[\r\n\t]/gu, " ")
      .trim()
      .slice(0, 80) || "未检测到"
  );
}

export function formatFeedbackInformation(
  environment: FeedbackEnvironment,
): string {
  const system = environment.userAgent.match(
    /Windows NT [\d.]+|Android [\d.]+|(?:CPU (?:iPhone )?OS|Mac OS X) [\d_]+|Linux/iu,
  )?.[0];
  const chromium = environment.userAgent.match(
    /(?:Chrome|Chromium)\/([\d.]+)/u,
  )?.[1];
  const webkit = environment.userAgent.match(/AppleWebKit\/([\d.]+)/u)?.[1];
  const engine = chromium
    ? `Chromium ${chromium}`
    : webkit
      ? `WebKit ${webkit}`
      : "未检测到";

  return [
    `MDEditor：${shortValue(environment.appVersion)}`,
    `系统标识：${shortValue(system ?? environment.platform)}（非精确系统版本）`,
    `浏览器内核标识：${engine}（User-Agent）`,
    `语言：${shortValue(environment.language)}`,
    `视图：${viewNames[environment.viewMode]}`,
  ].join("\n");
}

export function createFeedbackLink(
  kind: FeedbackKind,
  environment: FeedbackEnvironment,
): FeedbackLink {
  if (kind === "issues") {
    const url = new URL(`${repositoryUrl}/issues`);
    url.searchParams.set("q", "is:issue is:open label:bug");
    return { url: url.href, environmentOmitted: false };
  }

  const url = new URL(`${repositoryUrl}/issues/new`);
  url.searchParams.set(
    "template",
    kind === "bug" ? "bug_report.yml" : "feature_request.yml",
  );
  if (kind === "feature") {
    return { url: url.href, environmentOmitted: false };
  }

  url.searchParams.set("version", shortValue(environment.appVersion));
  url.searchParams.set("environment", formatFeedbackInformation(environment));
  if (url.href.length > maximumUrlLength) {
    url.searchParams.delete("environment");
    return { url: url.href, environmentOmitted: true };
  }
  return { url: url.href, environmentOmitted: false };
}
