export type RecognizedNoteKind =
  | "text"
  | "image_description"
  | "recognizable_doodle"
  | "random_doodle"
  | "mixed_visual"
  | "mixed_text"
  | "mixed"
  | "unknown";

export function decideDreamIntent(input: {
  transcription: string;
  drawPrompt: string | null | undefined;
  modelIntent: "text" | "draw";
  noteKind: RecognizedNoteKind;
  visualSubject: string | null | undefined;
}): "text" | "draw" {
  const text = input.transcription.trim();
  const prompt = input.drawPrompt?.trim() ?? "";
  const subject = input.visualSubject?.trim() ?? "";
  const source = `${text}\n${prompt}`;

  if (hasExplicitDrawRequest(source)) return "draw";

  if (
    (input.noteKind === "recognizable_doodle" || input.noteKind === "mixed_visual") &&
    hasDrawableSubject(subject)
  ) {
    return "draw";
  }

  // Meaningful writing remains conversational even when the page also has
  // decorative marks or a small recognizable doodle.
  if (input.noteKind === "mixed_text") return "text";

  // Compatibility fallback for models still returning the older `mixed`
  // label. A visually detailed scene is enough to draw even when a short
  // label caused the model's coarse intent to be conservative.
  if (
    input.noteKind === "mixed" &&
    hasDrawableSubject(subject) &&
    (input.modelIntent === "draw" || looksLikeImageDescription(text))
  ) {
    return "draw";
  }

  if (input.noteKind === "image_description" && looksLikeImageDescription(text)) {
    return "draw";
  }

  if (input.noteKind === "random_doodle" || input.noteKind === "unknown") {
    return "text";
  }

  if (input.modelIntent === "draw" && looksLikeImageDescription(text)) {
    return "draw";
  }

  return "text";
}

export function hasExplicitDrawRequest(text: string): boolean {
  return (
    /(?:^|[\s，。！？、])(?:请|帮我|给我|想要|我要|我想)?(?:画|绘制)(?!了)[^，。！？\n]{1,60}/.test(text) ||
    /(?:生成|生图|出图|做成|变成|变为|转成|改成|设计)(?:[\s\S]{0,60})(?:图|图片|图像|画|画面|插画|海报|头像|壁纸|简笔画|涂鸦|logo)/i.test(text) ||
    /(?:^|\s)(?:please\s+)?(?:draw|sketch|illustrate)\s+(?!the\s+word\b).{2,80}/i.test(text) ||
    /(?:generate|create|make|turn|convert|design)(?:[\s\S]{0,60})(?:image|picture|illustration|poster|avatar|wallpaper|sketch|doodle|drawing|logo)/i.test(text)
  );
}

export function looksLikeImageDescription(text: string): boolean {
  if (text.length < 8) return false;
  if (/[?？]$/.test(text)) return false;

  const visualCuePatterns = [
    /(?:一只|一个|一位|一座|一片|一幅|一张|a |an |the )/i,
    /(?:猫|狗|鸟|龙|人|女孩|男孩|机器人|城堡|森林|海|天空|月亮|星空|城市|房子|花|山|船|风景|场景|character|cat|dog|castle|forest|ocean|sky|moon|city|house|flower|mountain|scene)/i,
    /(?:红|蓝|绿|金|黑|白|紫|彩色|发光|透明|柔和|明亮|昏暗|red|blue|green|gold|black|white|colorful|glowing|soft|bright|dark)/i,
    /(?:在.+里|站在|坐在|飞在|漂浮|穿着|拿着|旁边|背景|at |in |on |under |beside |wearing|holding|floating|flying|background)/i,
    /(?:水彩|油画|像素|赛博|奇幻|梦幻|电影感|构图|光线|色彩|风格|watercolor|oil painting|pixel|cyberpunk|fantasy|dreamy|cinematic|composition|lighting|style)/i,
  ];

  const cueCount = visualCuePatterns.reduce((count, pattern) => count + (pattern.test(text) ? 1 : 0), 0);
  return cueCount >= 3;
}

function hasDrawableSubject(subject: string): boolean {
  if (subject.length < 1) return false;
  return !/(?:无|没有|不清楚|看不清|未知|unknown|none|random|scribble|line|lines|shape|symbol|abstract|circle|square|triangle|乱|线条|抽象|符号|圆|方形|三角形|几何)/i.test(subject);
}
