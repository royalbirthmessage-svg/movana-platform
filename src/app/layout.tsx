import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "MOVANA — Make every move matter",
    template: "%s | MOVANA",
  },
  description:
    "Thoughtful rides, delivery and local food — made for Lagos, Nigeria.",
  applicationName: "MOVANA",
  appleWebApp: { capable: true, statusBarStyle: "default", title: "MOVANA" },
};

export const viewport: Viewport = {
  themeColor: "#102b3f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en-NG">
      <body>{children}</body>
    </html>
  );
}
