"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, BookOpenText, Images, LayoutDashboard, Search } from "lucide-react";

export type CommandItemType = "canvas" | "note" | "job";

export interface CommandItem {
  id: string;
  type: CommandItemType;
  title: string;
  subtitle?: string;
  href: string;
}

const TYPE_META: Record<CommandItemType, { label: string; icon: typeof LayoutDashboard }> = {
  canvas: { label: "画布", icon: LayoutDashboard },
  note: { label: "笔记", icon: BookOpenText },
  job: { label: "图作坊", icon: Images },
};

interface CommandPaletteProps {
  open: boolean;
  items: CommandItem[];
  onClose: () => void;
  onSelect: (item: CommandItem) => void;
}

export function CommandPalette({ open, items, onClose, onSelect }: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const results = useMemo(() => {
    const keyword = query.trim().toLowerCase();
    if (!keyword) return items;
    return items.filter((item) =>
      `${item.title} ${item.subtitle ?? ""} ${TYPE_META[item.type].label}`.toLowerCase().includes(keyword),
    );
  }, [items, query]);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setActiveIndex(0);
    const frame = requestAnimationFrame(() => inputRef.current?.focus());
    return () => cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const moveActive = (delta: number) => {
    if (!results.length) return;
    setActiveIndex((current) => (current + delta + results.length) % results.length);
  };

  const choose = (item: CommandItem | undefined) => {
    if (!item) return;
    onSelect(item);
    onClose();
  };

  return (
    <>
      <button
        type="button"
        aria-label="关闭搜索"
        className="fixed inset-0 z-50 cursor-default bg-black/40 backdrop-blur-[2px]"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="全局搜索"
        className="fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-2xl"
      >
        <div className="flex items-center gap-2.5 border-b border-border px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") onClose();
              if (event.key === "ArrowDown") {
                event.preventDefault();
                moveActive(1);
              }
              if (event.key === "ArrowUp") {
                event.preventDefault();
                moveActive(-1);
              }
              if (event.key === "Enter") {
                event.preventDefault();
                choose(results[activeIndex]);
              }
            }}
            placeholder="搜索画布、梦幻笔记、图作坊任务..."
            autoComplete="off"
            spellCheck={false}
            className="h-12 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
          />
          <kbd className="shrink-0 rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
            ESC
          </kbd>
        </div>

        <div className="max-h-[46vh] overflow-y-auto p-1.5">
          {results.length ? (
            results.map((item, index) => {
              const meta = TYPE_META[item.type];
              const Icon = meta.icon;
              const active = index === activeIndex;
              return (
                <button
                  key={`${item.type}-${item.id}`}
                  type="button"
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => choose(item)}
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors ${
                    active ? "bg-accent text-accent-foreground" : ""
                  }`}
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
                    <Icon className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">{item.title}</span>
                    {item.subtitle ? (
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{item.subtitle}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[10px] text-muted-foreground">
                    {meta.label}
                  </span>
                  {active ? <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" /> : null}
                </button>
              );
            })
          ) : (
            <div className="px-4 py-10 text-center">
              <p className="text-sm font-medium">没有匹配的结果</p>
              <p className="mt-1 text-xs text-muted-foreground">换个关键词试试，或直接在下方创建新内容。</p>
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-border px-4 py-2.5 text-[11px] text-muted-foreground">
          <span className="flex items-center gap-3">
            <span>↑↓ 选择</span>
            <span>↵ 打开</span>
          </span>
          <span>{results.length} 个结果</span>
        </div>
      </div>
    </>
  );
}
