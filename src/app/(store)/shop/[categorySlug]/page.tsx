import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ShopBrowser from "../ShopBrowser";
import { getShopData, type ShopSearchParams } from "../shopData";
import { connectDB } from "@/lib/db";
import Category from "@/models/Category";
import { safeJsonLd } from "@/lib/jsonLd";

interface Props {
  params: Promise<{ categorySlug: string }>;
  searchParams: Promise<ShopSearchParams>;
}

async function getCategory(slug: string) {
  await connectDB();
  return Category.findOne({ slug, isActive: true }).select("_id name slug description").lean();
}

// Gives each category its own crawlable, keyword-specific URL
// (/shop/<slug> instead of /shop?category=<id>) with a matching
// <title>/<meta description> — a plain id in a query string carries no
// keyword signal and previously meant every category shared one generic
// "Shop All Products" page title.
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { categorySlug } = await params;
  const category = await getCategory(categorySlug);
  if (!category) return { title: "Category not found" };
  return {
    title: `${category.name} — Shop Anime Toys`,
    description:
      category.description ||
      `Shop ${category.name} at Anime & Toy Universe — 100% original anime merchandise, available at retail and wholesale pricing for resellers.`,
    alternates: { canonical: `/shop/${category.slug}` },
  };
}

export default async function ShopCategoryPage({ params, searchParams }: Props) {
  const { categorySlug } = await params;
  const category = await getCategory(categorySlug);
  if (!category) notFound();

  const sp = await searchParams;
  const { products, categories, brands, pagination } = await getShopData(sp, String(category._id));

  const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "http://localhost:3000";
  const breadcrumbSchema = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: siteUrl },
      { "@type": "ListItem", position: 2, name: "Shop", item: `${siteUrl}/shop` },
      { "@type": "ListItem", position: 3, name: category.name, item: `${siteUrl}/shop/${category.slug}` },
    ],
  };

  return (
    <>
      {/* eslint-disable-next-line react/no-danger */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: safeJsonLd(breadcrumbSchema) }} />
      <ShopBrowser
        initialProducts={products}
        initialCategories={categories}
        initialBrands={brands}
        initialPagination={pagination}
        lockedCategory={{ id: String(category._id), slug: category.slug }}
      />
    </>
  );
}
