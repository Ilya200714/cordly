import type { Metadata } from "next";
import "./globals.css";
import "@livekit/components-styles";

export const metadata: Metadata = {
  title: "Cordly — Чат и голосовые каналы",
  description: "Multi-user Discord clone powered by Supabase & LiveKit Cloud",
  manifest: "/manifest.json",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="ru">
      <body className="antialiased bg-[#313338] text-[#f2f3f5]">{children}</body>
    </html>
  );
}
