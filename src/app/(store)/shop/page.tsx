import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import ShopBrowser from "./ShopBrowser";
import { getShopData, type ShopSearchParams } from "./shopData";
import { connectDB } from "@/lib/db";
import Category from "@/models/Category";

interface Props {
  searchParams: Promise<ShopSearchParams>;
}

// The old query-string category filter (/shop?category=<id>) is kept
// working as a permanent redirect to the clean /shop/<slug> URL — for any
// bookmark, external link, or stray crawl of the old pattern — rather than
// serving the same listing at two different URLs (duplicate content).
// Resolves the id inside its own try/catch and returns a plain value;
// permanentRedirect() itself must be called OUTSIDE any try/catch here,
// since it works by throwing a special Next.js redirect error that a
// catch-all `catch` block would otherwise swallow.
async function resolveLegacyCategorySlug(category: string): Promise<string | null> {
  try {
    await connectDB();
    const cat = await Category.findById(category).select("slug").lean();
    return cat?.slug || null;
  } catch {
    return null;
  }
}

export async function generateMetadata({ searchParams }: Props): Promise<Metadata> {
  const { category } = await searchParams;
  // Doesn't attempt the redirect here — redirect() isn't reliably safe to
  // call from generateMetadata, and it doesn't need to be: the page
  // component below always issues the actual 301 before a response body
  // is sent, which is what both browsers and crawlers act on. This
  // metadata is simply moot for a legacy ?category= request either way.
  if (category) {
    return { title: "Shop All Products" };
  }
  return {
    title: "Shop All Products",
    description:
      "Browse anime figures, Nendoroids, scale figures, statues, model kits, plushies, trading cards and anime stationery. 100% original merchandise, retail and wholesale.",
    alternates: { canonical: "/shop" },
  };
}

export default async function ShopPage({ searchParams }: Props) {
  const sp = await searchParams;
  if (sp.category) {
    const slug = await resolveLegacyCategorySlug(sp.category);
    if (slug) {
      // Carries forward any other filters that were on the legacy URL
      // (?category=<id>&brand=<x>&sort=...) instead of dropping them —
      // only `category` itself moves from query string to route segment.
      const rest = new URLSearchParams();
      for (const [key, value] of Object.entries(sp)) {
        if (key !== "category" && value) rest.set(key, value);
      }
      const qs = rest.toString();
      permanentRedirect(qs ? `/shop/${slug}?${qs}` : `/shop/${slug}`);
    }
  }

  const { products, categories, brands, pagination } = await getShopData(sp);

  return (
    <ShopBrowser
      initialProducts={products}
      initialCategories={categories}
      initialBrands={brands}
      initialPagination={pagination}
    />
  );
}
