"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";

import CartBadge from "../cart/CartBadge";
import WishlistBadge from "../wishlist/WishlistBadge";
import LanguageSwitcher from "./LanguageSwitcher";
import SearchOverlay from "./SearchOverlay";
import { useT } from "@/app/lib/i18n/I18nProvider";

export default function Navbar() {
  const pathname = usePathname();
  const { t, lang } = useT();

  const [menuOpen, setMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);

  const searchButton = (extraClass: string) => (
    <button
      type="button"
      className={`nav-search ${extraClass}`}
      data-tour="search"
      aria-label={t("search.open")}
      onClick={() => {
        setMenuOpen(false);
        setSearchOpen(true);
      }}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true">
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
    </button>
  );

  // The admin section has its own header/sidebar — showing the storefront
  // navbar on top of it just wastes space and duplicates branding.
  if (pathname?.startsWith("/admin")) {
    return null;
  }

  return (
    <header className="navbar">

      <div className="container">

        <Link
          href="/"
          className="brand"
          onClick={() => setMenuOpen(false)}
        >
          <Image
            src="/images/logo-v4.png"
            alt="Bhakthi Bookshelf"
            width={60}
            height={60}
            priority
          />

          <div>

            <h2>
              {t("brand.name")}
            </h2>

            {/* Kannada motto (client request 2026-09-27) on two short
                lines so the brand stays narrow enough for a one-row header */}
            {lang === "kn" ? (
              <span className="brand-motto" lang="kn">
                <span>
                  ಜ್ಞಾನ ಸುಧೆಯ ಭಂಡಾರ{" "}
                  <span className="brand-motto__dot" aria-hidden="true">✦</span>
                </span>
                <span>ಭಕ್ತಿ ಭಾವ ಸೂಸುವ ಮಂದಿರ</span>
              </span>
            ) : (
              <span>
                {t("brand.tagline")}
              </span>
            )}

          </div>

        </Link>

        {searchButton("nav-search--mobile")}

        <button
          type="button"
          className="nav-toggle"
          aria-label="Toggle menu"
          aria-expanded={menuOpen}
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <span />
          <span />
          <span />
        </button>

        <nav
          className={
            menuOpen ? "nav-links open" : "nav-links"
          }
        >
          <Link href="/" onClick={() => setMenuOpen(false)}>
            {t("nav.home")}
          </Link>

          <Link
            href="/books"
            data-tour="library"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.library")}
          </Link>

          <Link
            href="/about"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.about")}
          </Link>

          <Link
            href="/about-us"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.aboutUs")}
          </Link>

          <Link
            href="/contact"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.contact")}
          </Link>

          <Link
            href="/subscribe"
            onClick={() => setMenuOpen(false)}
            data-web-only
            data-store-show
          >
            {t("nav.subscribe")}
          </Link>

          <Link
            href="/downloads"
            data-tour="downloads"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.downloads")}
          </Link>

          <Link
            href="/account"
            data-tour="account"
            onClick={() => setMenuOpen(false)}
          >
            {t("nav.myAccount")}
          </Link>

          {searchButton("nav-search--desktop")}

          <div data-tour="language">
            <LanguageSwitcher />
          </div>

          <span data-web-only className="nav-badges">
            <WishlistBadge />
            <span data-tour="cart">
              <CartBadge />
            </span>
          </span>

        </nav>

      </div>

      {searchOpen && <SearchOverlay onClose={() => setSearchOpen(false)} />}
    </header>
  );
}
