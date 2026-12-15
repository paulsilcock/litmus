import { domainErrorHandler, type DomainErrorResponses } from "@litmus-ts/http";
import { Hono } from "hono";
import type { ApplyGlobalResponse } from "hono/client";

import { BookNotFound } from "#bookshop/domain/book.ts";
import { EmptyCartCheckout, NoOpenCart } from "#bookshop/domain/cart.ts";
import { CustomerNotFound } from "#bookshop/domain/customer.ts";

import { booksRoutes } from "./routes/books.ts";
import { cartRoutes } from "./routes/cart.ts";
import { checkoutRoutes } from "./routes/checkout.ts";
import { customersRoutes } from "./routes/customers.ts";

const errors = [
  [CustomerNotFound, 404],
  [BookNotFound, 404],
  [NoOpenCart, 400],
  [EmptyCartCheckout, 400],
] as const;

export function createBookshopApp() {
  return new Hono()
    .route("/books", booksRoutes)
    .route("/customers", customersRoutes)
    .route("/cart", cartRoutes)
    .route("/checkout", checkoutRoutes)
    .onError(domainErrorHandler(errors));
}

export type BookshopApp = ApplyGlobalResponse<
  ReturnType<typeof createBookshopApp>,
  DomainErrorResponses<typeof errors>
>;
