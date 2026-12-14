import type { Metadata, Viewport } from "next";
import { Suspense } from "react";
import { Geist, Geist_Mono, Fraunces } from "next/font/google";
import Script from "next/script";
import "./globals.css";
import { ServiceWorkerRegister } from "./service-worker-register";
import { NavBar } from "@/components/NavBar";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

// Editorial display serif for page/section headings - see the `font-serif`
// usage note in globals.css. Loaded with its "soft" optical variant so it
// reads warm rather than severe at display sizes.
const fraunces = Fraunces({
  variable: "--font-fraunces",
  subsets: ["latin"],
  axes: ["opsz", "SOFT"],
});

// No custom domain is configured for this app yet - derive from the
// Vercel-provided deployment URL when running there, falling back to
// localhost for dev, rather than hardcoding a domain that isn't real.
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL
  ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : "http://localhost:3000");

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "Inventory+ — Smart Pantry & Grocery Tracker",
    template: "%s · Inventory+",
  },
  description:
    "Smart kitchen inventory, weekly meal planning, recipe parsing, and aisle-sorted shopping trips - all in one calm, well-organized place.",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    title: "Inventory+",
    statusBarStyle: "default",
  },
  icons: {
    icon: "/icon.svg",
    apple: "/icon-192.png",
  },
  openGraph: {
    type: "website",
    title: "Inventory+ — Smart Pantry & Grocery Tracker",
    description:
      "Smart kitchen inventory, weekly meal planning, recipe parsing, and aisle-sorted shopping trips.",
    images: [{ url: "/og-image.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Inventory+ — Smart Pantry & Grocery Tracker",
    description:
      "Smart kitchen inventory, weekly meal planning, recipe parsing, and aisle-sorted shopping trips.",
    images: ["/og-image.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf6ef" },
    { media: "(prefers-color-scheme: dark)", color: "#19140f" },
  ],
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${fraunces.variable} h-full antialiased`}
    >
      <head>
        {/* Inline code goes in as children: this Next version's ScriptProps
            type doesn't declare dangerouslySetInnerHTML. */}
        <Script id="theme-initializer" strategy="beforeInteractive">
          {`
              try {
                const stored = localStorage.getItem('theme');
                if (stored === 'dark' || (!stored && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
                  document.documentElement.classList.add('dark');
                  document.documentElement.classList.remove('light');
                } else {
                  document.documentElement.classList.add('light');
                  document.documentElement.classList.remove('dark');
                }
              } catch (_) {}
          `}
        </Script>
      </head>
      <body className="min-h-full flex flex-col">
        <ServiceWorkerRegister />
        <Suspense fallback={<div className="h-[53px] border-b border-border bg-card/85" />}>
          <NavBar />
        </Suspense>
        {children}
      </body>
    </html>
  );
}
