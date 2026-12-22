import type { Metadata } from "next";
import Image from "next/image";
import { Suspense } from "react";
import { notFound } from "next/navigation";

import {
  getBookBySlug,
  getRelatedBooks,
} from "@/app/lib/services/book-service";

import { fileUrl } from "@/app/lib/upload/fileUrl";
import ShareBook from "@/app/components/details/ShareBook";
import WishlistButton from "@/app/components/wishlist/WishlistButton";
import { getCustomerSession } from "@/app/lib/auth/getCustomerSession";
import { AccessService } from "@/app/lib/services/accessService";
import { OrderRepository } from "@/app/lib/repositories/orderRepository";
import { SubscriptionRepository } from "@/app/lib/repositories/subscriptionRepository";
import { getLanguagePreference } from "@/app/lib/language";
import { getT } from "@/app/lib/i18n/server";
import Link from "next/link";

import Breadcrumb from "@/app/components/details/Breadcrumb";
import BookInfo from "@/app/components/details/BookInfo";
import BookActions from "@/app/components/details/BookActions";
import RelatedBooks from "@/app/components/details/RelatedBooks";
import RecentlyViewed from "@/app/components/details/RecentlyViewed";
import { BookSkeleton } from "@/app/components/ui/Skeletons";
import JsonLd from "@/app/lib/seo/JsonLd";
import { absoluteUrl } from "@/app/lib/seo/siteUrl";
import { COVER_QUALITY } from "@/app/lib/upload/coverQuality";

// Reads live data from the DB — see the same note in app/admin/layout.tsx.
export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{
    slug: string;
  }>;
};

export async function generateMetadata(
  { params }: Props
): Promise<Metadata> {
  const { slug } = await params;
  const book = await getBookBySlug(slug);

  if (!book) {
    return { title: "Book not found | Bhakthi Bookshelf" };
  }

  const title = `${book.title} | Bhakthi Bookshelf`;
  const description = (
    book.subtitle ||
    book.description ||
    `${book.title} — read on Bhakthi Bookshelf.`
  )
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);

  return {
    title,
    description,
    alternates: { canonical: `/books/${book.slug}` },
    // an unpublished book is still reachable by slug — keep it out of search
    ...(book.published === false ? { robots: { index: false } } : {}),
    openGraph: {
      title,
      description,
      url: `/books/${book.slug}`,
      type: "article",
      // image: ./opengraph-image.tsx (1200x630 preview card)
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
    },
  };
}

export default async function BookDetailsPage({
  params,
}: Props) {
  const { slug } = await params;

  // Look the book up BEFORE anything streams, so an unknown/deleted slug
  // gets a real HTTP 404. (A loading.tsx here — or in app/books — would
  // start streaming first, lock the status at 200, and Google reports the
  // page as a "Soft 404".) The rest streams inside <Suspense> below.
  const book = await getBookBySlug(slug);

  if (!book) {
    notFound();
  }

  return (
    <Suspense fallback={<BookSkeleton />}>
      <BookDetails book={book} />
    </Suspense>
  );
}

type Book = NonNullable<Awaited<ReturnType<typeof getBookBySlug>>>;

async function BookDetails({ book }: { book: Book }) {
  const language = await getLanguagePreference();

  const session = await getCustomerSession();

  const hasAccess = session
    ? await AccessService.customerHasAccessToBook(
        session.customerId,
        book.id
      )
    : false;

  // Don't suggest books the customer already bought (a subscriber owns
  // everything, so for them the suggestions stay as they are).
  const ownedIds = new Set<number>();
  if (session && !(await SubscriptionRepository.getActiveForCustomer(session.customerId))) {
    for (const owned of await OrderRepository.getPurchasedBooksForCustomer(session.customerId)) {
      ownedIds.add(Number(owned.id));
    }
  }

  const relatedBooks =
    await getRelatedBooks(book, 4, language, ownedIds);

  const cover = fileUrl(book.cover_image);
  const price = Number(book.discount_price ?? book.price);
  const bookJsonLd = {
    "@context": "https://schema.org",
    "@type": "Book",
    name: book.title,
    url: absoluteUrl(`/books/${book.slug}`),
    ...(book.author ? { author: { "@type": "Person", name: book.author } } : {}),
    ...(book.publisher ? { publisher: { "@type": "Organization", name: book.publisher } } : {}),
    ...(book.description ? { description: String(book.description).replace(/\s+/g, " ").trim().slice(0, 500) } : {}),
    ...(cover ? { image: absoluteUrl(cover) } : {}),
    ...(book.pages ? { numberOfPages: book.pages } : {}),
    ...(/^(kn|kan|kannada)$/i.test(String(book.language ?? "").trim())
      ? { inLanguage: "kn" }
      : /^(en|eng|english)$/i.test(String(book.language ?? "").trim())
        ? { inLanguage: "en" }
        : {}),
    bookFormat: "https://schema.org/EBook",
    ...(Number.isFinite(price)
      ? {
          offers: {
            "@type": "Offer",
            price: price.toFixed(2),
            priceCurrency: "INR",
            availability: "https://schema.org/InStock",
            url: absoluteUrl(`/books/${book.slug}`),
          },
        }
      : {}),
  };

  return (
    <main className="book-details-page">

      <JsonLd data={bookJsonLd} />

      <Breadcrumb
        title={book.title}
      />

      <div className="book-layout">

        <div className="book-cover">

          <Image
            src={
              fileUrl(book.cover_image) ||
              "/images/books/default-book.jpg"
            }
            alt={book.title}
            width={360}
            height={520}
            priority
            quality={COVER_QUALITY}
            sizes="300px"
          />

        </div>

        <div className="book-right">

          <BookInfo book={book} />

          <BookActions
            book={book}
            hasAccess={hasAccess}
            signedIn={Boolean(session)}
          />

          {!hasAccess && <WishlistButton slug={book.slug} variant="full" />}

          {Number(book.discount_price ?? book.price) > 0 && (
            // website only, never inside an app (not even the APK with buying on)
            <Link href={`/gift?book=${encodeURIComponent(book.slug)}`} className="gift-book-link" data-no-native>
              🎁 {(await getT())("gift.button")}
            </Link>
          )}

          <ShareBook title={book.title} slug={book.slug} />

        </div>

      </div>

      <RelatedBooks
        books={relatedBooks}
      />

      <RecentlyViewed current={{ slug: book.slug }} />

    </main>
  );
}
