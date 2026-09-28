import { useState } from "react";

import {
  createFeedbackLink,
  formatFeedbackInformation,
  type FeedbackKind,
  type FeedbackViewMode,
} from "./feedback.js";

interface FeedbackControlsProps {
  readonly appVersion: string;
  readonly viewMode: FeedbackViewMode;
  readonly openExternalUrl?: (url: string) => Promise<void>;
  readonly onNotice: (message: string) => void;
}

export function FeedbackControls({
  appVersion,
  viewMode,
  openExternalUrl,
  onNotice,
}: FeedbackControlsProps) {
  const [failedLink, setFailedLink] = useState<string | null>(null);
  const [informationOpen, setInformationOpen] = useState(false);
  const environment = {
    appVersion,
    viewMode,
    userAgent: navigator.userAgent,
    platform: navigator.platform,
    language: navigator.language,
  };
  const information = formatFeedbackInformation(environment);

  async function openFeedback(kind: FeedbackKind) {
    const link = createFeedbackLink(kind, environment);
    setFailedLink(null);
    try {
      if (openExternalUrl) {
        await openExternalUrl(link.url);
      } else {
        // Open synchronously within the click gesture. Clear the opener before
        // navigating rather than treating noopener's null return as a failure.
        const browser = window.open("about:blank", "_blank");
        if (browser === null) throw new Error("Browser popup blocked");
        browser.opener = null;
        browser.location.replace(link.url);
      }
      onNotice(
        `${kind === "issues" ? "已在浏览器打开已知问题页面。" : "已在浏览器打开反馈页面。"}${link.environmentOmitted ? "环境信息过长，请按需复制版本信息到表单。" : ""}`,
      );
    } catch {
      setFailedLink(link.url);
      onNotice("无法打开反馈页面，请复制链接后在浏览器中打开。");
    }
  }

  async function copyInformation() {
    try {
      await navigator.clipboard.writeText(information);
      onNotice("版本与环境信息已复制。");
    } catch {
      setInformationOpen(true);
      onNotice("无法自动复制，请在版本与环境信息中选中文本手动复制。");
    }
  }

  async function copyFeedbackLink() {
    if (failedLink === null) return;
    try {
      await navigator.clipboard.writeText(failedLink);
      onNotice("反馈链接已复制，请在浏览器中打开。");
    } catch {
      onNotice("无法自动复制，请选中反馈链接手动复制。");
    }
  }

  return (
    <>
      <p>遇到问题或有改进建议？欢迎反馈。</p>
      <div className="feedback-actions">
        <button type="button" onClick={() => void openFeedback("bug")}>
          报告问题
        </button>
        <button type="button" onClick={() => void openFeedback("feature")}>
          提出建议
        </button>
        <button type="button" onClick={() => void openFeedback("issues")}>
          查看已知问题
        </button>
      </div>
      <p>
        反馈将在浏览器中打开
        GitHub，提交需要登录。请勿提交含私人内容的文档或截图。
      </p>
      {failedLink !== null ? (
        <div className="feedback-link-fallback">
          <label>
            反馈链接
            <textarea readOnly rows={3} value={failedLink} />
          </label>
          <button type="button" onClick={() => void copyFeedbackLink()}>
            复制反馈链接
          </button>
        </div>
      ) : null}
      <button type="button" onClick={() => void copyInformation()}>
        复制版本信息
      </button>
      <details
        className="feedback-information"
        open={informationOpen}
        onToggle={(event) => setInformationOpen(event.currentTarget.open)}
      >
        <summary>版本与环境信息</summary>
        <textarea
          aria-label="版本与环境信息"
          readOnly
          rows={6}
          value={information}
        />
      </details>
    </>
  );
}
