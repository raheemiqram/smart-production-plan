import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "./globals.css";
import { Providers } from "./providers";

export const metadata: Metadata = {
  title: { default: "DevPlanner", template: "%s · DevPlanner" },
  description: "Smart production planning and schedule optimisation",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#08051f" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body><Providers>{children}</Providers></body>
    </html>
  );
}
