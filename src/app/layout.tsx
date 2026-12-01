import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Test di onboarding",
  description: "Test di fine onboarding",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="it">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
