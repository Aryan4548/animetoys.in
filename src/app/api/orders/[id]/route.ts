import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import Order, { type IOrderItem } from "@/models/Order";
import Product from "@/models/Product";
import { orderStatusUpdateSchema } from "@/lib/validators";
import { handleApiError, isResponse, jsonError, requireAdmin, requireUser } from "@/lib/apiHelpers";
import { adjustStock, restoreStockForOrder } from "@/lib/inventory";

const TERMINAL_STATUSES = ["CANCELLED", "REFUNDED", "RETURNED"];

interface Params {
  params: Promise<{ id: string }>;
}

export async function GET(_req: NextRequest, { params }: Params) {
  try {
    const session = await requireUser();
    if (isResponse(session)) return session;

    await connectDB();
    const { id } = await params;
    const order = await Order.findById(id).populate("user", "name email").lean();
    if (!order) return jsonError("Order not found.", 404);

    if (session.role !== "admin" && String((order as any).user?._id || (order as any).user) !== session.sub) {
      return jsonError("You do not have access to this order.", 403);
    }

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, { params }: Params) {
  try {
    const session = await requireAdmin();
    if (isResponse(session)) return session;

    await connectDB();
    const { id } = await params;
    const body = await req.json();
    const data = orderStatusUpdateSchema.parse(body);

    const order = await Order.findById(id);
    if (!order) return jsonError("Order not found.", 404);

    const restockStatuses = ["CANCELLED", "RETURNED"];

    if (data.status && data.status !== order.status) {
      if (TERMINAL_STATUSES.includes(order.status)) {
        return jsonError(`This order is already ${order.status.toLowerCase()} and cannot be changed further.`, 409);
      }

      if (restockStatuses.includes(data.status) && !order.stockRestored) {
        await restoreStockForOrder(
          order.items.map((i: IOrderItem) => ({ productId: i.product, quantity: i.quantity, isPreorder: i.isPreorder })),
          order._id,
          data.status === "RETURNED" ? "RETURN" : "CANCELLATION"
        );
        order.stockRestored = true;
        if (data.status === "CANCELLED") order.cancelledAt = new Date();
      }

      order.status = data.status;
      order.statusHistory.push({ status: data.status, note: data.note, changedAt: new Date() });

      if (data.status === "DELIVERED") order.paymentStatus = order.paymentStatus === "PENDING" && order.paymentMethod === "COD" ? "PAID" : order.paymentStatus;
      if (data.status === "REFUNDED") order.paymentStatus = "REFUNDED";
    }

    if (data.trackingNumber !== undefined) order.trackingNumber = data.trackingNumber;
    if (data.courier !== undefined) order.courier = data.courier;

    // Tracks whether `data.note` has already been attached somewhere (to the
    // status-change history entry, or to the items-edit audit note below) so
    // it's never written twice.
    let noteConsumed = Boolean(data.status);

    if (data.items) {
      if (TERMINAL_STATUSES.includes(order.status)) {
        return jsonError(`This order is already ${order.status.toLowerCase()} and its items can no longer be changed.`, 409);
      }

      const requestedIds = data.items.map((i) => i.product);
      if (new Set(requestedIds).size !== requestedIds.length) {
        return jsonError("The same product was added more than once — adjust its quantity instead of adding it twice.", 422);
      }

      const oldByProduct = new Map<string, IOrderItem>(order.items.map((i: IOrderItem) => [String(i.product), i]));
      const touchedIds = Array.from(new Set([...requestedIds, ...oldByProduct.keys()]));
      const products = await Product.find({ _id: { $in: touchedIds } }).lean();
      const productById = new Map<string, any>(products.map((p: any) => [String(p._id), p]));

      const newItems: IOrderItem[] = [];
      for (const reqItem of data.items) {
        const p = productById.get(reqItem.product);
        if (!p) return jsonError("One of the selected products could not be found — it may have been deleted.", 422);
        const old = oldByProduct.get(reqItem.product);
        newItems.push({
          product: p._id,
          name: p.name,
          sku: p.sku,
          image: p.images?.[0],
          price: reqItem.price,
          priceType: old?.priceType || "retail",
          quantity: reqItem.quantity,
          isPreorder: p.isPreorder,
        } as IOrderItem);
      }

      // Reconcile live stock against the quantity change for every product
      // touched by this edit (added, removed, or just re-quantified) — the
      // same `adjustStock` primitive that order creation/cancellation use,
      // so it's still a single atomic, oversell-safe update per product and
      // still leaves an InventoryTransaction audit trail.
      const applied: Array<{ productId: string; quantityChange: number }> = [];
      try {
        for (const pid of touchedIds) {
          const isPreorder = productById.get(pid)?.isPreorder ?? oldByProduct.get(pid)?.isPreorder;
          if (isPreorder) continue; // preorder stock isn't tracked against live inventory

          const oldQty = oldByProduct.get(pid)?.quantity || 0;
          const newQty = newItems.find((i) => String(i.product) === pid)?.quantity || 0;
          const delta = newQty - oldQty; // >0 means this edit needs to reserve more stock
          if (delta === 0) continue;

          await adjustStock({
            productId: pid,
            type: delta > 0 ? "ORDER" : "CANCELLATION",
            quantityChange: -delta,
            orderId: order._id,
            note: "Order items edited by admin",
          });
          applied.push({ productId: pid, quantityChange: -delta });
        }
      } catch (stockErr) {
        for (const a of applied) {
          await adjustStock({
            productId: a.productId,
            type: "CANCELLATION",
            quantityChange: -a.quantityChange,
            orderId: order._id,
            note: "Rollback: item edit could not be completed",
          });
        }
        return jsonError((stockErr as Error).message || "Insufficient stock for one or more items.", 409);
      }

      order.items = newItems;
      order.subtotal = newItems.reduce((sum, i) => sum + i.price * i.quantity, 0);
      order.total = order.subtotal + order.shippingFee - order.discount;
      order.notes.push(`Items updated by admin.${data.note ? ` ${data.note}` : ""}`);
      noteConsumed = true;
    }

    if (data.note && !noteConsumed) order.notes.push(data.note);

    await order.save();

    return NextResponse.json({ order });
  } catch (err) {
    return handleApiError(err);
  }
}
