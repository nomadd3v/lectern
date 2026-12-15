// Root layout: fonts, metadata and global providers.
import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import { Analytics } from "@/components/analytics";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

/** Browser-chrome colour: brand purple in light, the dark glass background in dark. */
export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#5b12f5" },
    { media: "(prefers-color-scheme: dark)", color: "#0a0813" },
  ],
};

export const metadata: Metadata = {
  title: {
    default: "Example Seminary",
    template: "%s · Example Seminary",
  },
  description:
    "Online learning platform for Example Seminary — courses, assignments, quizzes, and discussions.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${inter.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col">
        {children}
        <Analytics />
      </body>
    </html>
  );
}
