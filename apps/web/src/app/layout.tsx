import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Barlow, Barlow_Condensed } from "next/font/google";
import { colors } from "@vkm/tokens";
import { ServiceWorkerRegister } from "@/components/pwa/service-worker-register";
import "./globals.css";

const barlow = Barlow({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow",
  display: "swap",
});

const barlowCondensed = Barlow_Condensed({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-barlow-condensed",
  display: "swap",
});

export const metadata: Metadata = {
  title: "Vehicle KM Management",
  description: "Track vehicle usage, trips and mileage",
  appleWebApp: {
    capable: true,
    title: "VKM",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: colors.signboard,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Read request headers so Next.js renders dynamically and applies the per-request CSP nonce.
  await headers();
  return (
    <html lang="en" className={`${barlow.variable} ${barlowCondensed.variable}`}>
      <body className="min-h-screen bg-chalk text-ink font-sans antialiased tabular-nums">
        <ServiceWorkerRegister />
        {children}
      </body>
    </html>
  );
}
