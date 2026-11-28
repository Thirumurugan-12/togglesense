import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { CartProvider } from "@/components/Cart";
import { ExperimentRoot } from "@/components/Experiment";
import { SiteFooter, SiteHeader } from "@/components/SiteChrome";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: { default: "Lumora Audio · Quiet, comfortable audio", template: "%s · Lumora Audio" },
  description: "Headphones, earbuds and speakers from Lumora Audio. (Fictional demo store for Flagsmith A/B tests.)",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#ffffff" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body
        className={`${geistSans.variable} ${geistMono.variable} antialiased`}
      >
        <CartProvider>
          <ExperimentRoot>
            <div className="flex min-h-screen flex-col bg-white text-zinc-900">
              <SiteHeader />
              <div className="flex-1">{children}</div>
              <SiteFooter />
            </div>
          </ExperimentRoot>
        </CartProvider>
      </body>
    </html>
  );
}
