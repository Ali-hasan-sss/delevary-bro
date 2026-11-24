-- Track when the customer invoice was sent (e.g. via WhatsApp).
ALTER TABLE "orders"
  ADD COLUMN "invoice_sent_at" TIMESTAMPTZ(6);
