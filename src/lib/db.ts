import mongoose from "mongoose";

// Next.js builds each API route handler into its own standalone bundle in
// production. Mongoose's model registry (`mongoose.model("X", schema)`) is
// only populated by modules that actually get *imported for their runtime
// side effects* somewhere in that bundle's dependency graph — a type-only
// import (`import type { ... } from "@/models/User"`) is erased at compile
// time and registers nothing. So a route that imports, say, only the Order
// model but calls `.populate("user", ...)` works fine in dev (where every
// route shares one long-lived module cache and something else has already
// registered "User") but throws `MissingSchemaError: Schema hasn't been
// registered for model "User"` in production, the moment it's the first
// request to ever touch that specific route's bundle.
//
// Importing every model here — for side effects, not types — fixes this
// for good: every route already calls `connectDB()` before touching the
// database, so by the time any `.populate(...)` runs, the whole registry
// is guaranteed to be populated, regardless of which models that specific
// route happens to import directly.
import "@/models/Banner";
import "@/models/BlockedIp";
import "@/models/BlogPost";
import "@/models/Brand";
import "@/models/Cart";
import "@/models/Category";
import "@/models/ContactMessage";
import "@/models/Coupon";
import "@/models/HomepageSection";
import "@/models/InventoryTransaction";
import "@/models/NewsletterSubscriber";
import "@/models/Order";
import "@/models/Preorder";
import "@/models/Product";
import "@/models/Review";
import "@/models/User";
import "@/models/VisitorSession";
import "@/models/WholesaleApplication";
import "@/models/WholesalePrice";
import "@/models/Wishlist";

// Read lazily (inside connectDB, not at module scope) so that simply
// *importing* this file — which happens for every API route during
// `next build`'s page-data-collection step — never fails just because
// `.env` hasn't been created yet. The error only fires when a request
// actually tries to talk to the database.
function getMongoUri(): string {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    throw new Error(
      "MONGODB_URI is not set. Copy .env.example to .env and set MONGODB_URI to your local MongoDB connection string."
    );
  }
  return uri;
}

type MongooseCache = {
  conn: typeof mongoose | null;
  promise: Promise<typeof mongoose> | null;
};

// Reuse the connection across hot reloads in dev and across serverless-style
// invocations. Stored on globalThis so it survives module re-evaluation.
declare global {
  // eslint-disable-next-line no-var
  var _mongooseCache: MongooseCache | undefined;
}

const cache: MongooseCache = global._mongooseCache ?? { conn: null, promise: null };
global._mongooseCache = cache;

export async function connectDB(): Promise<typeof mongoose> {
  if (cache.conn) return cache.conn;

  if (!cache.promise) {
    mongoose.set("strictQuery", true);
    cache.promise = mongoose
      .connect(getMongoUri(), {
        maxPoolSize: 10,
        serverSelectionTimeoutMS: 8000,
      })
      .then((m) => m);
  }

  try {
    cache.conn = await cache.promise;
  } catch (err) {
    cache.promise = null;
    throw err;
  }

  return cache.conn;
}

export default connectDB;
