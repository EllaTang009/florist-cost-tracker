import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Florist Cost Tracker",
  description:
    "Track flower and supply purchases for a flower shop, with unit conversion and monthly cost reports.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col font-sans">{children}</body>
    </html>
  );
}
