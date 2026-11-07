import { connectDB } from "@/lib/db";
import Category from "@/models/Category";
import Brand from "@/models/Brand";
import Product from "@/models/Product";
import { newArrivalSince } from "@/lib/newArrival";
import type { ProductListItem, CategoryItem, BrandItem } from "@/types";

export interface ShopSearchParams {
  category?: string;
  brand?: string;
  sort?: string;
  newArrival?: string;
  featured?: string;
  isPreorder?: string;
  page?: string;
}

// Shared by /shop (unfiltered + legacy ?category=<id> query) and
// /shop/[categorySlug] (the clean, crawlable per-category URL) so both
// routes build their first-paint product grid the same way. `categoryId`
// is the resolved category _id to filter by — the slug route passes its
// already-resolved category in directly rather than relying on
// `sp.category`, which that route doesn't use at all.
export async function getShopData(sp: ShopSearchParams, categoryId?: string) {
  await connectDB();

  const filter: Record<string, unknown> = { status: "published" };
  const effectiveCategory = categoryId || sp.category;
  if (effectiveCategory) filter.category = effectiveCategory;
  if (sp.brand) filter.brand = sp.brand;
  if (sp.featured === "true") filter.featured = true;
  if (sp.isPreorder === "true") filter.isPreorder = true;
  if (sp.newArrival === "true") {
    filter.$or = [{ newArrival: true }, { createdAt: { $gte: newArrivalSince() } }];
  }

  const sortParam = sp.sort || "newest";
  const sort: Record<string, 1 | -1> =
    sortParam === "price_asc"
      ? { price: 1 }
      : sortParam === "price_desc"
      ? { price: -1 }
      : sortParam === "name_asc"
      ? { name: 1 }
      : { createdAt: -1 };

  const page = Math.max(1, Number(sp.page || 1));
  const limit = 16;

  const [products, total, categories, brands] = await Promise.all([
    Product.find(filter)
      .populate("brand", "name slug")
      .populate("category", "name slug")
      .sort(sort)
      .skip((page - 1) * limit)
      .limit(limit)
      .lean({ virtuals: true }),
    Product.countDocuments(filter),
    Category.find({ isActive: true }).sort({ sortOrder: 1, name: 1 }).lean(),
    Brand.find({ isActive: true }).sort({ name: 1 }).lean(),
  ]);

  return {
    products: JSON.parse(JSON.stringify(products)) as ProductListItem[],
    categories: JSON.parse(JSON.stringify(categories)) as CategoryItem[],
    brands: JSON.parse(JSON.stringify(brands)) as BrandItem[],
    pagination: { page, pages: Math.max(1, Math.ceil(total / limit)), total },
  };
}
