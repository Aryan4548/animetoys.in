"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { formatDate, formatINR } from "@/lib/format";

const STATUSES = [
  "PENDING",
  "CONFIRMED",
  "PROCESSING",
  "PACKED",
  "SHIPPED",
  "OUT_FOR_DELIVERY",
  "DELIVERED",
  "CANCELLED",
  "RETURN_REQUESTED",
  "RETURNED",
  "REFUNDED",
];

interface OrderDetail {
  _id: string;
  orderNumber: string;
  status: string;
  paymentMethod: string;
  paymentStatus: string;
  subtotal: number;
  shippingFee: number;
  total: number;
  trackingNumber?: string;
  courier?: string;
  notes: string[];
  createdAt: string;
  user?: { name: string; email: string };
  shippingAddress: {
    fullName: string;
    phone: string;
    line1: string;
    line2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
  };
  items: Array<{ product: string; name: string; sku: string; image?: string; price: number; priceType?: "retail" | "wholesale"; quantity: number; isPreorder: boolean }>;
  statusHistory: Array<{ status: string; note?: string; changedAt: string }>;
}

const ITEMS_LOCKED_STATUSES = ["CANCELLED", "RETURNED", "REFUNDED"];

interface DraftItem {
  product: string;
  name: string;
  sku: string;
  image?: string;
  price: number;
  quantity: number;
}

interface ProductSearchResult {
  _id: string;
  name: string;
  sku: string;
  images: string[];
  price: number;
}

export default function AdminOrderDetailPage({ params }: { params: { id: string } }) {
  // Next.js 14.2.x passes a Client Component page's `params` as a plain
  // object, not a Promise — unlike Server Components and Route Handlers,
  // where `await params` happens to work either way because `await` on a
  // non-Promise value just resolves to that same value. React's `use()`
  // hook has no such tolerance: passed a plain object it isn't a thenable
  // or a Context, so it throws, and that throw was this page's crash.
  const { id } = params;
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [status, setStatus] = useState("");
  const [tracking, setTracking] = useState("");
  const [courier, setCourier] = useState("");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  // "Edit Items" — lets the admin add/remove products on the order and
  // override quantities/line prices. Kept separate from the Manage Order
  // form above so a plain status change never accidentally resubmits items.
  const [editingItems, setEditingItems] = useState(false);
  const [draftItems, setDraftItems] = useState<DraftItem[]>([]);
  const [productQuery, setProductQuery] = useState("");
  const [productResults, setProductResults] = useState<ProductSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [itemsSaving, setItemsSaving] = useState(false);
  const [itemsError, setItemsError] = useState("");

  async function load() {
    const res = await fetch(`/api/orders/${id}?admin=true`);
    const data = await res.json();
    setOrder(data.order);
    if (data.order) {
      setStatus(data.order.status);
      setTracking(data.order.trackingNumber || "");
      setCourier(data.order.courier || "");
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  async function saveChanges() {
    setSaving(true);
    setError("");
    const res = await fetch(`/api/orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status, trackingNumber: tracking, courier, note: note || undefined }),
    });
    const data = await res.json();
    setSaving(false);
    if (!res.ok) {
      setError(data.error);
      return;
    }
    setNote("");
    load();
  }

  useEffect(() => {
    if (!editingItems || !productQuery.trim()) {
      setProductResults([]);
      return;
    }
    setSearching(true);
    const t = setTimeout(() => {
      fetch(`/api/products?admin=true&status=published&limit=8&q=${encodeURIComponent(productQuery)}`)
        .then((r) => r.json())
        .then((data) => setProductResults(data.products || []))
        .finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(t);
  }, [productQuery, editingItems]);

  function startEditingItems() {
    if (!order) return;
    setDraftItems(
      order.items.map((i) => ({ product: i.product, name: i.name, sku: i.sku, image: i.image, price: i.price, quantity: i.quantity }))
    );
    setItemsError("");
    setEditingItems(true);
  }

  function addProductToDraft(p: ProductSearchResult) {
    setDraftItems((prev) => {
      const existing = prev.find((i) => i.product === p._id);
      if (existing) {
        return prev.map((i) => (i.product === p._id ? { ...i, quantity: i.quantity + 1 } : i));
      }
      return [...prev, { product: p._id, name: p.name, sku: p.sku, image: p.images?.[0], price: p.price, quantity: 1 }];
    });
    setProductQuery("");
    setProductResults([]);
  }

  function updateDraftItem(idx: number, patch: Partial<Pick<DraftItem, "quantity" | "price">>) {
    setDraftItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function removeDraftItem(idx: number) {
    setDraftItems((prev) => prev.filter((_, i) => i !== idx));
  }

  async function saveItems() {
    if (draftItems.length === 0) {
      setItemsError("An order must have at least one item — remove the whole order instead of emptying it.");
      return;
    }
    setItemsError("");
    setItemsSaving(true);
    const res = await fetch(`/api/orders/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        items: draftItems.map((i) => ({ product: i.product, quantity: i.quantity, price: i.price })),
      }),
    });
    const data = await res.json();
    setItemsSaving(false);
    if (!res.ok) {
      setItemsError(data.error);
      return;
    }
    setEditingItems(false);
    load();
  }

  if (!order) return <p>Loading...</p>;

  const draftSubtotal = draftItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
  const itemsLocked = ITEMS_LOCKED_STATUSES.includes(order.status);

  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 12, marginBottom: 20 }}>
        <h1 style={{ fontSize: 22 }}>{order.orderNumber}</h1>
        <span className="badge badge-instock">{order.status}</span>
      </div>

      <div className="grid-2to1">
        <div>
          <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
              <h2 style={{ fontSize: 14 }}>Items</h2>
              {!editingItems && !itemsLocked && (
                <button className="btn btn-outline btn-sm" onClick={startEditingItems}>
                  Edit Items
                </button>
              )}
            </div>

            {itemsLocked && !editingItems && (
              <p style={{ fontSize: 12, color: "var(--color-ink-soft)", marginBottom: 10 }}>
                This order is {order.status.toLowerCase()} — items can no longer be changed.
              </p>
            )}

            {!editingItems ? (
              <>
                {order.items.map((item, i) => (
                  <div key={i} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--color-border)", fontSize: 13 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 6, overflow: "hidden", background: "#f1f0ec", position: "relative", flexShrink: 0 }}>
                        <Image src={item.image || "/placeholder-product.svg"} alt="" fill style={{ objectFit: "cover" }} unoptimized />
                      </div>
                      <span>
                        {item.name} ({item.sku}) × {item.quantity} {item.isPreorder && <span className="badge badge-preorder">Preorder</span>}{" "}
                        {item.priceType === "wholesale" && <span className="badge badge-instock">Wholesale</span>}
                      </span>
                    </span>
                    <span>{formatINR(item.price * item.quantity)}</span>
                  </div>
                ))}
                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, paddingTop: 12 }}>
                  <span>Total</span>
                  <span>{formatINR(order.total)}</span>
                </div>
              </>
            ) : (
              <>
                {["PACKED", "SHIPPED", "OUT_FOR_DELIVERY", "DELIVERED"].includes(order.status) && (
                  <p style={{ fontSize: 12, color: "var(--color-danger)", marginBottom: 10 }}>
                    Heads up — this order is already {order.status.toLowerCase()}. Changing items here won&apos;t notify the courier.
                  </p>
                )}

                {draftItems.map((item, i) => (
                  <div key={item.product} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--color-border)", fontSize: 13 }}>
                    <span style={{ display: "flex", alignItems: "center", gap: 10, flex: 1, minWidth: 180 }}>
                      <div style={{ width: 40, height: 40, borderRadius: 6, overflow: "hidden", background: "#f1f0ec", position: "relative", flexShrink: 0 }}>
                        <Image src={item.image || "/placeholder-product.svg"} alt="" fill style={{ objectFit: "cover" }} unoptimized />
                      </div>
                      <span>
                        {item.name} <span style={{ color: "var(--color-ink-soft)" }}>({item.sku})</span>
                      </span>
                    </span>
                    <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <input
                        type="number"
                        min={1}
                        max={999}
                        value={item.quantity}
                        onChange={(e) => updateDraftItem(i, { quantity: Math.max(1, Number(e.target.value) || 1) })}
                        style={{ width: 56, padding: "6px 8px", borderRadius: 6, border: "1.5px solid var(--color-border)" }}
                      />
                      <span style={{ color: "var(--color-ink-soft)" }}>×</span>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={item.price}
                        onChange={(e) => updateDraftItem(i, { price: Math.max(0, Number(e.target.value) || 0) })}
                        style={{ width: 90, padding: "6px 8px", borderRadius: 6, border: "1.5px solid var(--color-border)" }}
                      />
                      <button
                        className="btn btn-outline btn-sm"
                        onClick={() => removeDraftItem(i)}
                        style={{ color: "var(--color-danger)", borderColor: "var(--color-danger)" }}
                        title="Remove item"
                      >
                        ✕
                      </button>
                    </span>
                  </div>
                ))}

                <div style={{ position: "relative", marginTop: 14 }}>
                  <input
                    placeholder="Search products to add..."
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    style={{ width: "100%", padding: "9px 12px", borderRadius: 8, border: "1.5px solid var(--color-border)" }}
                  />
                  {productQuery.trim() !== "" && (
                    <div
                      className="card"
                      style={{ position: "absolute", top: "calc(100% + 4px)", left: 0, right: 0, zIndex: 10, padding: 4, maxHeight: 260, overflowY: "auto" }}
                    >
                      {searching && <p style={{ padding: 10, fontSize: 12, color: "var(--color-ink-soft)" }}>Searching...</p>}
                      {!searching && productResults.length === 0 && (
                        <p style={{ padding: 10, fontSize: 12, color: "var(--color-ink-soft)" }}>No published products match.</p>
                      )}
                      {!searching &&
                        productResults.map((p) => (
                          <div
                            key={p._id}
                            onClick={() => addProductToDraft(p)}
                            style={{ display: "flex", alignItems: "center", gap: 10, padding: 8, cursor: "pointer", borderRadius: 6 }}
                            onMouseEnter={(e) => (e.currentTarget.style.background = "var(--color-bg-soft, #f5f4f0)")}
                            onMouseLeave={(e) => (e.currentTarget.style.background = "transparent")}
                          >
                            <div style={{ width: 32, height: 32, borderRadius: 6, overflow: "hidden", background: "#f1f0ec", position: "relative", flexShrink: 0 }}>
                              <Image src={p.images?.[0] || "/placeholder-product.svg"} alt="" fill style={{ objectFit: "cover" }} unoptimized />
                            </div>
                            <span style={{ fontSize: 13, flex: 1 }}>
                              {p.name} <span style={{ color: "var(--color-ink-soft)" }}>({p.sku})</span>
                            </span>
                            <span style={{ fontSize: 13 }}>{formatINR(p.price)}</span>
                          </div>
                        ))}
                    </div>
                  )}
                </div>

                <div style={{ display: "flex", justifyContent: "space-between", fontWeight: 800, paddingTop: 16 }}>
                  <span>Subtotal</span>
                  <span>{formatINR(draftSubtotal)}</span>
                </div>

                {itemsError && (
                  <p className="form-error" style={{ marginTop: 10 }}>
                    {itemsError}
                  </p>
                )}

                <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
                  <button className="btn btn-primary btn-sm" onClick={saveItems} disabled={itemsSaving}>
                    {itemsSaving ? "Saving..." : "Save Items"}
                  </button>
                  <button
                    className="btn btn-outline btn-sm"
                    onClick={() => {
                      setEditingItems(false);
                      setItemsError("");
                      setProductQuery("");
                    }}
                    disabled={itemsSaving}
                  >
                    Cancel
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="card" style={{ padding: 20, marginBottom: 16 }}>
            <h2 style={{ fontSize: 14, marginBottom: 8 }}>Customer &amp; Shipping</h2>
            <p style={{ fontSize: 13 }}>{order.user ? `${order.user.name} (${order.user.email})` : "Guest"}</p>
            <p style={{ fontSize: 13, lineHeight: 1.7, marginTop: 8 }}>
              {order.shippingAddress.fullName}
              <br />
              {order.shippingAddress.line1}
              {order.shippingAddress.line2 ? `, ${order.shippingAddress.line2}` : ""}
              <br />
              {order.shippingAddress.city}, {order.shippingAddress.state} {order.shippingAddress.postalCode}
              <br />
              {order.shippingAddress.country} · {order.shippingAddress.phone}
            </p>
          </div>

          <div className="card" style={{ padding: 20 }}>
            <h2 style={{ fontSize: 14, marginBottom: 8 }}>Status History</h2>
            {order.statusHistory.map((h, i) => (
              <div key={i} style={{ fontSize: 13, padding: "4px 0", color: "var(--color-ink-soft)" }}>
                {formatDate(h.changedAt)} — {h.status} {h.note ? `(${h.note})` : ""}
              </div>
            ))}
          </div>
        </div>

        <div className="card" style={{ padding: 20 }}>
          <h2 style={{ fontSize: 14, marginBottom: 14 }}>Manage Order</h2>
          <div className="form-field">
            <label>Status</label>
            <select value={status} onChange={(e) => setStatus(e.target.value)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
          </div>
          <div className="form-field">
            <label>Courier</label>
            <input value={courier} onChange={(e) => setCourier(e.target.value)} placeholder="e.g. Delhivery, BlueDart" />
          </div>
          <div className="form-field">
            <label>Tracking Number</label>
            <input value={tracking} onChange={(e) => setTracking(e.target.value)} />
          </div>
          <div className="form-field">
            <label>Add Note (optional)</label>
            <input value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          {error && <p className="form-error" style={{ marginBottom: 10 }}>{error}</p>}
          <button className="btn btn-primary btn-block" onClick={saveChanges} disabled={saving}>
            {saving ? "Saving..." : "Save Changes"}
          </button>
          <p style={{ fontSize: 11, color: "var(--color-ink-soft)", marginTop: 10 }}>
            Payment: {order.paymentMethod} · {order.paymentStatus}
          </p>
        </div>
      </div>
    </div>
  );
}
