import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Agent Collaboration Canvas",
  description:
    "Visual context + specialized agents + traceable outputs. A workspace where you organize materials, annotate, and dispatch to specialized agents.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="zh-CN" suppressHydrationWarning>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
