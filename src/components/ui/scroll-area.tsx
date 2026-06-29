"use client";

import * as React from "react";
import { cn } from "@/lib/utils/cn";

interface ScrollAreaProps extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: "vertical" | "horizontal" | "both";
}

export function ScrollArea({ className, children, orientation = "vertical", ...props }: ScrollAreaProps) {
  return (
    <div
      className={cn(
        "overflow-auto",
        orientation === "vertical" && "overflow-x-hidden",
        orientation === "horizontal" && "overflow-y-hidden",
        className,
      )}
      {...props}
    >
      {children}
    </div>
  );
}
