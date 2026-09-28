import { describe, expect, it } from "vitest";

import {
  createFeedbackLink,
  formatFeedbackInformation,
  type FeedbackEnvironment,
} from "./feedback.js";

const environment: FeedbackEnvironment = {
  appVersion: "0.1.1",
  userAgent:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/153.0.0.0 Edg/153.0.0.0",
  platform: "Win32",
  language: "zh-CN",
  viewMode: "hybrid",
};

describe("user feedback", () => {
  it("prefills the issue form with readable version and environment text", () => {
    const input = { ...environment, appVersion: "0.1.1 中文版 & 预览" };
    const link = createFeedbackLink("bug", input);
    const url = new URL(link.url);
    expect(url.origin).toBe("https://github.com");
    expect(url.pathname).toBe("/filexchen93/MDEditor/issues/new");
    expect(url.searchParams.get("template")).toBe("bug_report.yml");
    expect(url.searchParams.get("version")).toBe(input.appVersion);
    expect(url.searchParams.get("environment")).toBe(
      formatFeedbackInformation(input),
    );
    expect(url.searchParams.get("environment")).toContain("\n视图：混合");
    expect(url.searchParams.has("body")).toBe(false);
    expect(link.environmentOmitted).toBe(false);
  });

  it("keeps suggestions separate and filters existing open bugs", () => {
    const suggestion = new URL(createFeedbackLink("feature", environment).url);
    expect([...suggestion.searchParams]).toEqual([
      ["template", "feature_request.yml"],
    ]);
    const issues = new URL(createFeedbackLink("issues", environment).url);
    expect(issues.pathname).toBe("/filexchen93/MDEditor/issues");
    expect(issues.searchParams.get("q")).toBe("is:issue is:open label:bug");
  });

  it("omits long environment text while retaining the form and version", () => {
    const input = {
      ...environment,
      userAgent: "unknown",
      appVersion: "版".repeat(80),
      platform: "系".repeat(80),
      language: "语".repeat(80),
    };
    const link = createFeedbackLink("bug", input);
    const url = new URL(link.url);
    expect(link.environmentOmitted).toBe(true);
    expect(link.url.length).toBeLessThanOrEqual(2_000);
    expect(url.searchParams.get("template")).toBe("bug_report.yml");
    expect(url.searchParams.get("version")).toBe(input.appVersion);
    expect(url.searchParams.has("environment")).toBe(false);
  });

  it("does not serialize document fields or the raw user agent", () => {
    const input = {
      ...environment,
      userAgent: `${environment.userAgent} private-agent-token`,
      documentPath: "C:\\私人目录\\日记.md",
      documentText: "private-document-token",
      recovery: "private-recovery-token",
    };
    const text = formatFeedbackInformation(input);
    const decodedLink = decodeURIComponent(
      createFeedbackLink("bug", input).url,
    );
    for (const value of [
      "private-agent-token",
      input.documentPath,
      input.documentText,
      input.recovery,
    ]) {
      expect(text).not.toContain(value);
      expect(decodedLink).not.toContain(value);
    }
    expect(text).toContain("非精确系统版本");
    expect(text).toContain("Chromium 153.0.0.0（User-Agent）");
  });

  it("labels missing metadata and reflects the current view", () => {
    const text = formatFeedbackInformation({
      appVersion: "",
      platform: "",
      userAgent: "unrecognized",
      language: "",
      viewMode: "split",
    });
    expect(text).toContain("MDEditor：未检测到");
    expect(text).toContain("浏览器内核标识：未检测到");
    expect(text).toContain("视图：双栏");
    expect(text).not.toContain("请手填");
  });
});
