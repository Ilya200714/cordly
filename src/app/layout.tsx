import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Cordly — Чат и голосовые каналы",
  description: "Multi-user Discord clone powered by Supabase & WebRTC",
  manifest: "/manifest.json",
  icons: {
    icon: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },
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
