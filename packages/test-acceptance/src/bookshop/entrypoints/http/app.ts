import { withDomainErrors } from "@litmus-ts/http";
import { Hono } from "hono";

import { BookNotFound } from "#bookshop/domain/book.ts";
import { EmptyCartCheckout, NoOpenCart } from "#bookshop/domain/cart.ts";
import { CustomerNotFound } from "#bookshop/domain/customer.ts";

import { booksRoutes } from "./routes/books.ts";
import { cartRoutes } from "./routes/cart.ts";
import { checkoutRoutes } from "./routes/checkout.ts";
import { customersRoutes } from "./routes/customers.ts";

export function createBookshopApp() {
  return withDomainErrors(
    new Hono()
      .route("/books", booksRoutes)
      .route("/customers", customersRoutes)
      .route("/cart", cartRoutes)
      .route("/checkout", checkoutRoutes),
    [
      [CustomerNotFound, 404],
      [BookNotFound, 404],
      [NoOpenCart, 400],
      [EmptyCartCheckout, 400],
    ],
  );
}

export type BookshopApp = ReturnType<typeof createBookshopApp>;
