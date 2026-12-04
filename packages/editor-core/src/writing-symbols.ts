export interface WritingSymbol {
  readonly text: string;
  readonly name: string;
  readonly alias: string;
  readonly keywords: string;
  readonly emoji: boolean;
}

const emoji = (
  [
    ["😄", "笑脸", "smile", "微笑 开心 happy grin"],
    ["😂", "笑哭", "joy", "笑到流泪 laugh tears"],
    ["😉", "眨眼", "wink", "表情"],
    ["👍", "点赞", "thumbsup", "赞 同意 thumbs_up +1"],
    ["🙏", "感谢", "pray", "谢谢 拜托 thanks folded_hands"],
    ["👏", "鼓掌", "clap", "拍手 applause"],
    ["🎉", "庆祝", "tada", "祝贺 彩带 party congratulations"],
    ["❤️", "红心", "heart", "爱 爱心 love red_heart"],
    ["🔥", "火焰", "fire", "热门 火 hot"],
    ["✨", "闪光", "sparkles", "星光 亮点 sparkle"],
    ["🚀", "火箭", "rocket", "发布 启动 launch"],
    ["💡", "灯泡", "bulb", "灵感 提示 idea light_bulb"],
    ["✅", "完成", "white_check_mark", "勾选 对钩 已完成 check done"],
    ["❌", "叉号", "x", "错误 取消 cross mark"],
    ["⚠️", "警告", "warning", "注意 风险 caution"],
    ["📌", "图钉", "pushpin", "置顶 标记 pin"],
    ["📝", "备忘", "memo", "笔记 文档 note"],
    ["📅", "日历", "calendar", "日期 日程 date"],
    ["🔍", "放大镜", "mag", "搜索 查找 search magnifier"],
    ["🐛", "虫子", "bug", "缺陷 调试 insect"],
    ["👩‍💻", "女程序员", "woman_technologist", "编程 电脑 developer coder"],
  ] as const
).map(([text, name, alias, keywords]) => ({
  text,
  name,
  alias,
  keywords,
  emoji: true,
}));

const symbols = (
  [
    ["→", "右箭头", "right_arrow", "向右 arrow"],
    ["←", "左箭头", "left_arrow", "向左 arrow"],
    ["↑", "上箭头", "up_arrow", "向上 arrow"],
    ["↓", "下箭头", "down_arrow", "向下 arrow"],
    ["✓", "对勾", "check", "勾选 对钩 正确 tick"],
    ["×", "乘号", "times", "乘法 multiply"],
    ["±", "正负号", "plus_minus", "加减 数学"],
    ["°", "度数", "degree", "温度 角度"],
    ["∞", "无穷", "infinity", "无限 数学"],
    ["…", "省略号", "ellipsis", "标点"],
    ["—", "长破折号", "em_dash", "标点"],
    ["©", "版权", "copyright", "著作权"],
  ] as const
).map(([text, name, alias, keywords]) => ({
  text,
  name,
  alias,
  keywords,
  emoji: false,
}));

export function findWritingSymbols(query: string): readonly WritingSymbol[] {
  const terms = query
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .map((term) => term.replace(/^:|:$/gu, ""))
    .filter(Boolean);
  return [...emoji, ...symbols].filter((symbol) => {
    const value = `${symbol.text} ${symbol.name} ${symbol.alias} ${symbol.keywords}`;
    return terms.every((term) => value.includes(term));
  });
}

export function emojiAliasMatches(query: string): readonly WritingSymbol[] {
  return emoji.filter(
    ({ alias, keywords }) =>
      alias === query ||
      (query.length > 1 &&
        (alias.startsWith(query) ||
          keywords.split(" ").some((word) => word.startsWith(query)))),
  );
}
