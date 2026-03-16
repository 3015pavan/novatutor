import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "NovaTutor",
  description: "An AI-powered learning-content pipeline that transforms a simple PDF into an interactive lesson experience.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">{children}</body>
    </html>
  );
}
