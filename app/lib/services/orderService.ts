import { OrderRepository } from "../repositories/orderRepository";
import { getPurchasablePrices } from "../repositories/bookRepository";
import { sendPaymentConfirmationEmail } from "./orderEmailService";
import { GiftService } from "./giftService";
import {
  CreateOrderRequest,
  GiftOrderDetails,
  ORDER_STATUSES,
  PAYMENT_STATUSES,
} from "../types/order";

export const GIFT_MAX_QUANTITY = 100;

export class OrderService {
  static async createOrder(
    order: CreateOrderRequest,
    promoterId?: number | null,
    customerId?: number | null
  ) {
    if (order.items.length === 0) {
      throw new Error("Cart is empty");
    }

    if (!order.customer_name.trim()) {
      throw new Error("Customer name is required");
    }

    if (!order.email.trim()) {
      throw new Error("Email is required");
    }

    if (!order.mobile.trim()) {
      throw new Error("Mobile number is required");
    }

    // Price from the database, never from the request: the browser's
    // price/total/quantity are ignored, so an edited request can't buy
    // a book for less. Ebooks are one copy each, so duplicates collapse
    // to quantity 1 (a double-clicked "Buy" used to charge twice).
    const gift = order.gift ? OrderService.cleanGift(order.gift, order.items.length) : null;

    const bookIds = [
      ...new Set(order.items.map((i) => Number(i.book_id))),
    ];

    if (bookIds.some((id) => !Number.isInteger(id) || id <= 0)) {
      throw new Error("Invalid book in cart");
    }

    const books = await getPurchasablePrices(bookIds);

    if (books.length !== bookIds.length) {
      throw new Error(
        "One or more books in your cart are no longer available. Please remove them and try again."
      );
    }

    if (gift && books.some((b) => !(b.price > 0))) {
      throw new Error("This book can't be bought as a gift.");
    }

    // A gift can be bought for a book the buyer already owns.
    if (customerId && !gift) {
      for (const book of books) {
        if (
          await OrderRepository.hasCustomerPurchasedBook(
            customerId,
            book.id
          )
        ) {
          throw new Error(
            `You already own "${book.title}" — remove it from your cart. It's in your library.`
          );
        }
      }
    }

    const items = books.map((b) => ({
      book_id: b.id,
      quantity: gift ? gift.quantity : 1,
      price: b.price,
    }));

    const totalAmount = items.reduce((sum, i) => sum + i.price * i.quantity, 0);

    const created = await OrderRepository.createOrder(
      { ...order, items, total_amount: totalAmount, gift: gift ?? undefined },
      promoterId,
      customerId
    );

    return { ...created, totalAmount };
  }

  /** Validates the gift part of an order request (one book, 1–100 copies). */
  static cleanGift(gift: GiftOrderDetails, itemCount: number): GiftOrderDetails {
    if (itemCount !== 1) {
      throw new Error("A gift order is for one book at a time.");
    }
    const quantity = Number(gift.quantity);
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > GIFT_MAX_QUANTITY) {
      throw new Error(`Choose between 1 and ${GIFT_MAX_QUANTITY} gift copies.`);
    }
    const text = (v: unknown, max: number) => {
      const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, max) : "";
      return s || null;
    };
    return {
      quantity,
      occasion: text(gift.occasion, 40),
      from: text(gift.from, 80),
      message: text(gift.message, 300),
    };
  }

  static async getDashboardOrderCount() {
    return OrderRepository.getOrderCount();
}

static async getDashboardRevenue() {
    return OrderRepository.getTotalRevenue();
}

static async getDashboardRecentOrders() {
    return OrderRepository.getRecentOrders();
}

  static async getAllOrders(promoterCode?: string) {
    return OrderRepository.getAllOrders(promoterCode);
  }

  static async getOrderDetail(id: number) {
    const order = await OrderRepository.getOrderById(id);

    if (!order) {
      return null;
    }

    const items = await OrderRepository.getOrderItems(id);

    return {
      ...order,
      items,
    };
  }

  static async updateOrderStatus(
    id: number,
    updates: {
      order_status?: string;
      payment_status?: string;
    }
  ) {
    if (
      updates.order_status &&
      !ORDER_STATUSES.includes(updates.order_status as any)
    ) {
      throw new Error("Invalid order status");
    }

    if (
      updates.payment_status &&
      !PAYMENT_STATUSES.includes(updates.payment_status as any)
    ) {
      throw new Error("Invalid payment status");
    }

    if (!updates.order_status && !updates.payment_status) {
      throw new Error("Nothing to update");
    }

    const updated = await OrderRepository.updateOrderStatus(
      id,
      updates
    );

    if (!updated) {
      throw new Error("Order not found");
    }

    return updated;
  }

  static async setRazorpayOrderId(
    id: number,
    razorpayOrderId: string
  ) {
    return OrderRepository.setRazorpayOrderId(
      id,
      razorpayOrderId
    );
  }

  static async markPaidWithPaymentDetails(
    id: number,
    paymentDetails: {
      paymentId: string;
      paymentMethod: string;
    }
  ) {
    const updated =
      await OrderRepository.markPaidWithPaymentDetails(
        id,
        paymentDetails
      );

    if (!updated) {
      throw new Error("Order not found");
    }

    if (updated.newly_paid) {
      // Gift orders: make the codes now, before the email that lists them.
      try {
        await GiftService.ensureCodes(id);
      } catch (error) {
        console.error(`[order-paid] gift codes FAILED for order id ${id} (made later on view):`, error);
      }

      // Fire-and-forget: the payment is already recorded, and a mail
      // hiccup must never turn a successful payment into an error for
      // the customer (admin can resend from the order page).
      void OrderService.sendConfirmationEmail(id);
    }

    return updated;
  }

  private static async sendConfirmationEmail(id: number) {
    try {
      const order = await OrderService.getOrderDetail(id);

      if (!order?.email) {
        return;
      }

      await sendPaymentConfirmationEmail(order);

      console.log(
        `[order-paid] confirmation email sent to ${order.email} for order ${order.order_number}`
      );
    } catch (error) {
      console.error(
        `[order-paid] confirmation email FAILED for order id ${id}:`,
        error
      );
    }
  }

  static async getByRazorpayOrderId(
    razorpayOrderId: string
  ) {
    return OrderRepository.getByRazorpayOrderId(
      razorpayOrderId
    );
  }

  static async getCustomerOrderStatus(
    orderNumber: string,
    customerId: number
  ) {
    return OrderRepository.getCustomerOrderStatus(
      orderNumber,
      customerId
    );
  }

  static async getPurchasedBooksForCustomer(
    customerId: number
  ) {
    return OrderRepository.getPurchasedBooksForCustomer(
      customerId
    );
  }

}


