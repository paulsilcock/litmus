import { CommandHandler, DomainError, QueryHandler } from "@litmus-ts/core";
import { Hono } from "hono";
import { type ApplyGlobalResponse, hc } from "hono/client";
import { describe, expect, expectTypeOf, it } from "vite-plus/test";
import { z } from "zod";

import {
  domainErrorHandler,
  type DomainErrorResponses,
} from "#litmus-http/domain-errors.ts";
import { routeHandler } from "#litmus-http/route-handler.ts";

class OrderShipped extends DomainError<"ORDER_SHIPPED"> {
  constructor(id: string) {
    super("ORDER_SHIPPED", `Order ${id} has shipped`);
  }
}

const GetOrderSchema = z.object({ id: z.string() });
type GetOrderQuery = z.infer<typeof GetOrderSchema>;

class GetOrder extends QueryHandler<
  GetOrderQuery,
  { id: string; total: number }
> {
  async handle({ id }: GetOrderQuery) {
    if (id === "shipped") throw new OrderShipped(id);
    return { id, total: 3 };
  }
}

const errors = [[OrderShipped, 409]] as const;

function createApp() {
  return new Hono()
    .get(
      "/orders/:id",
      ...routeHandler.json(GetOrder, GetOrderSchema, { target: "param" }),
    )
    .onError(domainErrorHandler(errors));
}

type WithErrors<App> = ApplyGlobalResponse<
  App,
  DomainErrorResponses<typeof errors>
>;

function clientFor<App extends Hono<any, any, any>>(app: App) {
  return hc<WithErrors<App>>("http://localhost", {
    fetch: (input: string | URL | Request, init?: RequestInit) =>
      app.request(input, init),
  });
}

describe("domain errors in the Hono client", () => {
  it("a client gets a mapped domain error with its status, code and message", async () => {
    const client = clientFor(createApp());

    const found = await client.orders[":id"].$get({ param: { id: "o1" } });
    if (!found.ok) throw new Error(`expected success, got ${found.status}`);
    const order = await found.json();
    expectTypeOf(order).toEqualTypeOf<{ id: string; total: number }>();
    expect(order).toEqual({ id: "o1", total: 3 });

    const shipped = await client.orders[":id"].$get({
      param: { id: "shipped" },
    });
    if (shipped.status !== 409) {
      throw new Error(`expected 409, got ${shipped.status}`);
    }
    const error = await shipped.json();
    expectTypeOf(error).toEqualTypeOf<{
      code: "ORDER_SHIPPED";
      message: string;
    }>();
    expect(error).toEqual({
      code: "ORDER_SHIPPED",
      message: "Order shipped has shipped",
    });
  });

  it("a domain error that is not mapped gives 400 with its code and message", async () => {
    class SomethingWentWrong extends DomainError {
      constructor() {
        super("SOMETHING_WENT_WRONG", "Generic failure");
      }
    }
    class Failing extends CommandHandler<Record<string, never>, void> {
      async handle() {
        throw new SomethingWentWrong();
      }
    }
    const app = new Hono()
      .post("/x", ...routeHandler.noContent(Failing, z.object({})))
      .onError(domainErrorHandler(errors));

    const res = await clientFor(app).x.$post({ json: {} });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      code: "SOMETHING_WENT_WRONG",
      message: "Generic failure",
    });
  });

  it("an error that is not a domain error gives 500 with no body", async () => {
    class Crashing extends CommandHandler<Record<string, never>, void> {
      async handle() {
        throw new Error("kaboom");
      }
    }
    const app = new Hono()
      .post("/x", ...routeHandler.noContent(Crashing, z.object({})))
      .onError(domainErrorHandler(errors));

    const res = await app.request("/x", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    expect(res.status).toBe(500);
    expect(await res.text()).toBe("");
  });

  it("only domain errors can be mapped, and only to 4xx statuses", () => {
    // @ts-expect-error a success status cannot be mapped
    void (() => domainErrorHandler([[OrderShipped, 200]]));
    // @ts-expect-error a plain Error is not a domain error
    void (() => domainErrorHandler([[Error, 400]]));
  });
});
