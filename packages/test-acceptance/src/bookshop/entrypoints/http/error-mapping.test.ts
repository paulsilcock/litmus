import { hc } from "hono/client";
import {
  afterAll,
  beforeAll,
  describe,
  expect,
  expectTypeOf,
  it,
} from "vite-plus/test";

import { bootstrapBookshop, type RunningBookshop } from "#bookshop/bookshop.ts";
import type { BookshopApp } from "#bookshop/entrypoints/http/app.ts";

describe("bookshop HTTP error mapping", () => {
  let bookshop: RunningBookshop;

  beforeAll(async () => {
    bookshop = await bootstrapBookshop();
  });

  afterAll(async () => {
    await bookshop.stop();
  });

  it("returns 404 with CUSTOMER_NOT_FOUND when checking out an unknown customer", async () => {
    const client = hc<BookshopApp>(bookshop.baseUrl);

    const res = await client.checkout.$post({
      json: { customerEmail: "ghost@example.com" },
    });

    if (res.status !== 404) throw new Error(`expected 404, got ${res.status}`);
    const body = await res.json();
    expectTypeOf(body.code).toEqualTypeOf<
      "CUSTOMER_NOT_FOUND" | "BOOK_NOT_FOUND"
    >();
    expect(body).toEqual({
      code: "CUSTOMER_NOT_FOUND",
      message: "No customer found with email: ghost@example.com",
    });
  });
});
