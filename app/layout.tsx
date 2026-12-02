import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Shortule — Scan. Connect. Send.",
  description: "Send a PDF from your Android phone to your Windows computer. No account. No cloud drive.",
  applicationName: "Shortule",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg", shortcut: "/icon.svg" },
  appleWebApp: { capable: true, statusBarStyle: "black-translucent", title: "Shortule" }
};

export const viewport: Viewport = {
  themeColor: "#080b16",
  width: "device-width",
  initialScale: 1,
  maximumScale: 1
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}