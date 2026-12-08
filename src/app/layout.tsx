import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import ButtonSounds from "@/components/ButtonSounds";
import SiteNav from "@/components/SiteNav";
import { THEME_SCRIPT } from "@/lib/theme";
import "./globals.css";

// shadcn's globals.css reads the font from --font-sans.
const geistSans = Geist({
  variable: "--font-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "World Model Demonstration",
  description: "Train an agent inside a learned world model of a maze.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the head script adds `.dark` to <html> before
    // React hydrates, so that one attribute legitimately differs from the server.
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        {/* Sets light/dark before first paint: no flash of the wrong theme. */}
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="flex min-h-full flex-col">
        <ButtonSounds />
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
