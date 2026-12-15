import { DomainError } from "@litmus-ts/core";
import type { Context, Hono } from "hono";
import type { ApplyGlobalResponse } from "hono/client";
import type { ClientErrorStatusCode } from "hono/utils/http-status";

type DomainErrorClass = abstract new (...args: any[]) => DomainError;

type DomainErrorMapping = readonly [DomainErrorClass, ClientErrorStatusCode];

type CodeOf<TErrorClass> = TErrorClass extends abstract new (
  ...args: any[]
) => { code: infer TCode }
  ? TCode
  : never;

type CodesForStatus<
  TMappings extends readonly DomainErrorMapping[],
  TStatus,
> = CodeOf<Extract<TMappings[number], readonly [any, TStatus]>[0]>;

// A domain error that is not mapped falls back to 400, so 400 can carry any code.
type DomainErrorResponses<TMappings extends readonly DomainErrorMapping[]> = {
  [TStatus in TMappings[number][1] | 400]: {
    json: {
      code: TStatus extends 400 ? string : CodesForStatus<TMappings, TStatus>;
      message: string;
    };
  };
};

/**
 * Hono error handler: a `DomainError` becomes `{ code, message }` with the
 * status of the first mapping whose class it is an instance of, else 400.
 * Any other error becomes 500 with no body.
 */
export function domainErrorHandler(errors: readonly DomainErrorMapping[]) {
  return (err: Error, c: Context) => {
    if (err instanceof DomainError) {
      const status =
        errors.find(([ErrorClass]) => err instanceof ErrorClass)?.[1] ?? 400;
      // Clear so @hono/otel doesn't mark the span as ERROR — a mapped
      // domain failure is a handled 4xx, not a server error.
      c.error = undefined;
      return c.json({ code: err.code, message: err.message }, status);
    }
    return c.body(null, 500);
  };
}

/**
 * Maps domain errors to HTTP statuses for a whole app, and adds the error
 * responses to the app's type, so a Hono client (`hc<typeof app>`) knows
 * them on every route.
 *
 * Each mapping is `[DomainErrorClass, status]`, with a 4xx status. A
 * domain error that is not mapped gives 400; any other error gives 500
 * with no body. Give a `DomainError` subclass its code as a type
 * argument (`extends DomainError<"ORDER_SHIPPED">`) for the client to
 * know the exact code.
 *
 * @example
 * ```typescript
 * export function createApp() {
 *   return withDomainErrors(
 *     new Hono().route("/orders", orders),
 *     [
 *       [OrderNotFound, 404],
 *       [OrderShipped, 409],
 *     ],
 *   );
 * }
 * export type AppType = ReturnType<typeof createApp>;
 *
 * // In the client:
 * const res = await client.orders[":id"].$get({ param: { id } });
 * if (res.status === 409) {
 *   const { code } = await res.json(); // "ORDER_SHIPPED"
 * }
 * ```
 */
export function withDomainErrors<
  App extends Hono<any, any, any>,
  const TMappings extends readonly DomainErrorMapping[],
>(
  app: App,
  errors: TMappings,
): ApplyGlobalResponse<App, DomainErrorResponses<TMappings>> {
  app.onError(domainErrorHandler(errors));
  // oxlint-disable-next-line no-unsafe-type-assertion -- the same app, typed with the responses its error handler now sends
  return app as unknown as ApplyGlobalResponse<
    App,
    DomainErrorResponses<TMappings>
  >;
}
