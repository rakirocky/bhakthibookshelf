import type { Metadata, Viewport } from "next";
import Analytics from "./components/analytics/Analytics";
import { Marcellus, Noto_Sans, Noto_Sans_Kannada, Noto_Serif_Kannada } from "next/font/google";
import "./styles/globals.css";

import Providers from "./providers";
import Navbar from "./components/layout/Navbar";
import BottomNav from "./components/layout/BottomNav";
import AnnouncementBar from "./components/layout/AnnouncementBar";
import ServiceWorkerRegister from "./components/layout/ServiceWorkerRegister";
import ReconcileOnResume from "./components/offline/ReconcileOnResume";
import AppModeGuard from "./components/native/AppModeGuard";
import PlayPurchaseSync from "./components/store/PlayPurchaseSync";
import { cookies, headers } from "next/headers";
import SiteTour from "./components/tour/SiteTour";
import PlayAppBanner from "./components/layout/PlayAppBanner";
import { PLAY_BANNER_COOKIE } from "./lib/appLinks";
import TempleFrame from "./components/layout/TempleFrame";
import { AnnouncementService } from "./lib/services/announcementService";
import { SettingsService } from "./lib/services/settingsService";
import { getUiLang } from "./lib/i18n/server";
import { I18nProvider } from "./lib/i18n/I18nProvider";

// Update NEXT_PUBLIC_SITE_URL in your .env once the real domain is live —
// everything below (canonical URL, OG image URL) resolves against this.
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3010";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  // same reason as translate="no" on <html>: we translate ourselves
  other: { google: "notranslate" },
  title: "Bhakthi Bookshelf | A Home for Devotional Reading",
  description:
    "Discover timeless wisdom through sacred scriptures, devotional books and spiritual literature.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/icons/icon-192.png?v=4", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png?v=4", sizes: "512x512", type: "image/png" },
    ],
    apple: [
      { url: "/icons/icon-180.png?v=4", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    title: "Bhakthi Bookshelf | A Home for Devotional Reading",
    description:
      "Discover timeless wisdom through sacred scriptures, devotional books and spiritual literature.",
    url: siteUrl,
    siteName: "Bhakthi Bookshelf",
    images: [
      {
        url: "/images/logo-v4.png",
        width: 900,
        height: 900,
        alt: "Bhakthi Bookshelf",
      },
    ],
    locale: "en_IN",
    type: "website",
  },
  twitter: {
    card: "summary",
    title: "Bhakthi Bookshelf | A Home for Devotional Reading",
    description:
      "Discover timeless wisdom through sacred scriptures, devotional books and spiritual literature.",
    images: ["/images/logo-v4.png"],
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Lets content extend into the notch/status-bar and home-indicator
  // area rather than leaving a hard white bar there once this is
  // wrapped in a native app shell — paired with the safe-area CSS in
  // layout.css, which pads content back away from those exact zones.
  viewportFit: "cover",
  themeColor: "#0b1b3b",
};

// Announcements are live data read on every request — without this, a
// production build would freeze whatever was active at build time (see
// the same issue fixed earlier on /admin, /books, and the homepage).
export const dynamic = "force-dynamic";

// Inside the Play Store app the site is read-only: Google Play requires
// Play Billing for in-app digital purchases and forbids steering users to
// buy on the web, so the app never shows prices, cart, buy or subscribe.
// Capacitor injects its bridge ahead of page scripts, so this inline
// script can flag <html data-app> before first paint and CSS
// ([data-web-only], see layout.css) hides commerce UI with no flash.
// The admin can switch in-app buying on (Settings → Android app): the
// server then marks <html data-app-commerce>, the script skips data-app,
// and client code (isReadOnlyApp) behaves like the website.
// Also always marks <html data-native> inside the app (buying on or off),
// e.g. for the lighter temple frame on small app screens.
// iOS: marks <html data-ios> and is ALWAYS read-only — the admin's
// "allow buying" switch is Android-only; Apple requires In-App Purchase
// for digital books. Neither app links out to the website: Apple (3.1.1 /
// 3.1.3) and Google Play (Payments policy) both count that as steering
// buyers past their in-app billing.
// Play Billing builds (APK 1.9+, PlayBilling plugin): <html data-store>
// as well as data-app — the website's cart/Razorpay stay hidden, but
// prices ([data-store-show]) and a Google Play "Buy" button appear. The
// admin's "allow buying" switch is ignored there: a Play build must
// never offer Razorpay.
const APP_MODE_SCRIPT = `try{var c=window.Capacitor;if(c&&c.isNativePlatform&&c.isNativePlatform()){var d=document.documentElement;d.setAttribute("data-native","");var ios=c.getPlatform&&c.getPlatform()==="ios";if(ios)d.setAttribute("data-ios","");var st=!ios&&c.isPluginAvailable&&c.isPluginAvailable("PlayBilling");if(st)d.setAttribute("data-store","");if(st||ios||!d.hasAttribute("data-app-commerce"))d.setAttribute("data-app","")}}catch(e){}`;

// Site typography (self-hosted by next/font): Marcellus headings, Noto
// Sans body; the Kannada Noto faces are listed after them in each stack
// so Kannada text falls back to a matching, properly shaped font.
const headingFont = Marcellus({ subsets: ["latin"], weight: "400", variable: "--font-heading" });
const bodyFont = Noto_Sans({ subsets: ["latin"], variable: "--font-body" });
const bodyFontKn = Noto_Sans_Kannada({ subsets: ["kannada"], variable: "--font-body-kn" });
const headingFontKn = Noto_Serif_Kannada({ subsets: ["kannada"], weight: ["600"], variable: "--font-heading-kn" });
const fontVariables = [headingFont, bodyFont, bodyFontKn, headingFontKn]
  .map((f) => f.variable)
  .join(" ");

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const announcements =
    await AnnouncementService.getActive();

  const appCommerce = await SettingsService.isAppCommerceEnabled();
  const uiLang = await getUiLang();

  // "Get the app" bar: Android phone browsers only, until dismissed.
  const userAgent = (await headers()).get("user-agent") ?? "";
  const showPlayBanner =
    /Android/i.test(userAgent) &&
    (await cookies()).get(PLAY_BANNER_COOKIE)?.value !== "hide";

  return (
    // suppressHydrationWarning: APP_MODE_SCRIPT sets data-app on <html>
    // before React hydrates, which React would otherwise flag.
    // translate="no": the site has its own English/ಕನ್ನಡ switch — stop
    // Chrome/Google Translate machine-translating the Kannada interface
    // (it turned the ಜ್ಞಾನ ಸುಧೆಯ ಭಂಡಾರ motto into "A repository of
    // knowledge…" and kept that when the visitor switched back to EN).
    <html
      lang={uiLang}
      translate="no"
      className={fontVariables}
      suppressHydrationWarning
      data-app-commerce={appCommerce ? "" : undefined}
    >
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: APP_MODE_SCRIPT }}
        />
      </head>
      <body>
        <I18nProvider lang={uiLang}>
        <Providers>
          <PlayAppBanner show={showPlayBanner} />
          <AnnouncementBar announcements={announcements} />
          <Navbar />
          <TempleFrame>{children}</TempleFrame>
          <BottomNav />
          <SiteTour />
          <ServiceWorkerRegister />
          <ReconcileOnResume />
          <AppModeGuard />
          <PlayPurchaseSync />
          {process.env.GA_MEASUREMENT_ID && (
            <Analytics gaId={process.env.GA_MEASUREMENT_ID} />
          )}
        </Providers>
        </I18nProvider>
      </body>
    </html>
  );
}
