"use client";

import { useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Placeholder from "@tiptap/extension-placeholder";
import { Bold, Heading2, Italic, List, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useCanvasStore } from "@/stores/canvasStore";
import type { CanvasObject } from "@/lib/dsl/types";
import type { GenerateMode } from "@/lib/agents/runner";
import { cn } from "@/lib/utils/cn";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function markdownToHtml(markdown: string): string {
  const lines = markdown.split(/\r?\n/);
  const html: string[] = [];
  let inList = false;
  const closeList = () => {
    if (inList) {
      html.push("</ul>");
      inList = false;
    }
  };

  for (const raw of lines) {
    const line = raw.trimEnd();
    if (!line.trim()) {
      closeList();
      continue;
    }
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      closeList();
      const level = heading[1].length;
      html.push(`<h${level}>${escapeHtml(heading[2])}</h${level}>`);
      continue;
    }
    const bullet = /^[-*]\s+(.+)$/.exec(line);
    if (bullet) {
      if (!inList) {
        html.push("<ul>");
        inList = true;
      }
      html.push(`<li>${escapeHtml(bullet[1])}</li>`);
      continue;
    }
    closeList();
    html.push(`<p>${escapeHtml(line)}</p>`);
  }
  closeList();
  return html.join("");
}

function titleFromText(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.replace(/^#+\s*/, "").trim())
    .find(Boolean)
    ?.slice(0, 40) || "富文本";
}

export function RichTextObjectEditor({
  object,
  onAskAi,
}: {
  object: CanvasObject;
  onAskAi?: (mode: GenerateMode, prompt: string) => void;
}) {
  const updateObject = useCanvasStore((s) => s.updateObject);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string>("");
  const [selectedText, setSelectedText] = useState("");
  const content = object.content.kind === "rich_text" ? object.content : null;
  const initialHtml = useMemo(() => {
    if (!content) return "";
    return content.html || markdownToHtml(content.markdown);
  }, [content]);

  const editor = useEditor({
    extensions: [
      StarterKit,
      Placeholder.configure({
        placeholder: "写点什么，或者让 AI 继续补全...",
      }),
    ],
    content: initialHtml,
    editorProps: {
      attributes: {
        class: "rich-text-editor-content",
      },
    },
    onSelectionUpdate({ editor: currentEditor }) {
      const { from, to } = currentEditor.state.selection;
      const text = from === to ? "" : currentEditor.state.doc.textBetween(from, to, "\n").trim();
      setSelectedText(text.slice(0, 1200));
    },
    immediatelyRender: false,
  });

  useEffect(() => {
    if (!editor || !content) return;
    const nextHtml = content.html || markdownToHtml(content.markdown);
    if (editor.getHTML() !== nextHtml) {
      editor.commands.setContent(nextHtml, { emitUpdate: false });
    }
  }, [content, editor]);

  const save = async () => {
    if (!editor || !content) return;
    setSaving(true);
    try {
      const html = editor.getHTML();
      const plainText = editor.getText({ blockSeparator: "\n" }).trim();
      await updateObject(object.id, {
        title: titleFromText(plainText),
        content: {
          kind: "rich_text",
          markdown: plainText,
          html,
          json: editor.getJSON() as Record<string, unknown>,
          plain_text: plainText,
        },
      });
      setSavedAt(new Date().toLocaleTimeString("zh-CN", { hour12: false }));
    } finally {
      setSaving(false);
    }
  };

  if (!content || !editor) return null;

  const currentText = () => editor.getText({ blockSeparator: "\n" }).trim();
  const articleIllustrationPrompt = () => {
    const source = selectedText || currentText();
    return [
      selectedText ? "为这段文章内容生成一张配图。" : "为这篇文章生成一张插图。",
      "请先提炼文章的核心意象、情绪和场景，再生成适合作为文章配图的横版图片。",
      "要求：画面有明确主体和空间层次；风格干净、有叙事感；不要出现正文段落；除非非常必要，不要在图片里放文字。",
      "",
      `文章内容：\n${source.slice(0, 2400)}`,
    ].join("\n");
  };

  const toolbarButton = (label: string, active: boolean, onClick: () => void, icon: ReactNode) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "inline-flex h-7 w-7 items-center justify-center rounded border text-slate-600 transition-colors hover:bg-slate-100",
        active && "border-slate-900 bg-slate-900 text-slate-50 hover:bg-slate-800",
      )}
    >
      {icon}
    </button>
  );

  return (
    <section className="space-y-2 rounded-lg border bg-slate-50/60 p-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="text-xs font-semibold text-slate-700">文档编辑</div>
          <div className="text-[10px] text-muted-foreground">选中文档块后在这里编辑正文</div>
        </div>
        <Button size="sm" className="h-7 gap-1 text-xs" onClick={save} disabled={saving}>
          <Save className="h-3.5 w-3.5" />
          {saving ? "保存中" : "保存"}
        </Button>
      </div>

      <div className="flex flex-wrap gap-1">
        {toolbarButton("标题", editor.isActive("heading", { level: 2 }), () => editor.chain().focus().toggleHeading({ level: 2 }).run(), <Heading2 className="h-3.5 w-3.5" />)}
        {toolbarButton("加粗", editor.isActive("bold"), () => editor.chain().focus().toggleBold().run(), <Bold className="h-3.5 w-3.5" />)}
        {toolbarButton("斜体", editor.isActive("italic"), () => editor.chain().focus().toggleItalic().run(), <Italic className="h-3.5 w-3.5" />)}
        {toolbarButton("列表", editor.isActive("bulletList"), () => editor.chain().focus().toggleBulletList().run(), <List className="h-3.5 w-3.5" />)}
      </div>

      <div className="grid grid-cols-2 gap-1">
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={!selectedText || !onAskAi}
          onClick={() => onAskAi?.("text", `总结这段文字，保留关键结论：\n\n${selectedText}`)}
        >
          总结选中
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={!selectedText || !onAskAi}
          onClick={() => onAskAi?.("text", `改写这段文字，让表达更清晰、更自然：\n\n${selectedText}`)}
        >
          改写选中
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={!selectedText || !onAskAi}
          onClick={() => onAskAi?.("diagram", `把这段文字转成流程图：\n\n${selectedText}`)}
        >
          转流程图
        </Button>
        <Button
          size="sm"
          variant="outline"
          className="h-7 text-xs"
          disabled={!currentText() || !onAskAi}
          onClick={() => onAskAi?.("image", articleIllustrationPrompt())}
        >
          生成插图
        </Button>
      </div>

      <div className="min-h-72 rounded-md border bg-white">
        <EditorContent editor={editor} />
      </div>
      <div className="flex items-center justify-between text-[10px] text-muted-foreground">
        <span>双击画布对象仍可移动，正文请在这里编辑。</span>
        {savedAt && <span>已保存 {savedAt}</span>}
      </div>
    </section>
  );
}
