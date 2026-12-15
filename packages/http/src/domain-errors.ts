import { DomainError } from "@litmus-ts/core";
import type { Context } from "hono";
import type { ClientErrorStatusCode } from "hono/utils/http-status";

type DomainErrorClass = abstract new (...args: any[]) => DomainError;

/** `[DomainErrorClass, status]`: a domain error class and the 4xx status it gives. */
export type DomainErrorMapping = readonly [
  DomainErrorClass,
  ClientErrorStatusCode,
];

type CodeOf<TErrorClass> = TErrorClass extends abstract new (
  ...args: any[]
) => { code: infer TCode }
  ? TCode
  : never;

type CodesForStatus<
  TMappings extends readonly DomainErrorMapping[],
  TStatus,
> = CodeOf<Extract<TMappings[number], readonly [any, TStatus]>[0]>;

/**
 * The error responses that {@link domainErrorHandler} sends for a set of
 * mappings, in the shape Hono's `ApplyGlobalResponse` takes. A domain
 * error that is not mapped falls back to 400, so 400 can carry any code.
 */
export type DomainErrorResponses<
  TMappings extends readonly DomainErrorMapping[],
> = {
  [TStatus in TMappings[number][1] | 400]: {
    json: {
      code: TStatus extends 400 ? string : CodesForStatus<TMappings, TStatus>;
      message: string;
    };
  };
};

/**
 * Hono `onError` handler that maps domain errors to HTTP statuses for a
 * whole app. A `DomainError` becomes `{ code, message }` with the status
 * of the first mapping whose class it is an instance of, else 400. Any
 * other error becomes 500 with no body.
 *
 * The Hono client does not see types from `onError`. Add them with
 * Hono's `ApplyGlobalResponse` and {@link DomainErrorResponses}, from the
 * same mappings. Give a `DomainError` subclass its code as a type argument
 * (`extends DomainError<"ORDER_SHIPPED">`) for the client to know it.
 *
 * @example
 * ```typescript
 * import { domainErrorHandler, type DomainErrorResponses } from "@litmus-ts/http";
 * import type { ApplyGlobalResponse } from "hono/client";
 *
 * const errors = [
 *   [OrderNotFound, 404],
 *   [OrderShipped, 409],
 * ] as const;
 *
 * export function createApp() {
 *   return new Hono()
 *     .route("/orders", orders)
 *     .onError(domainErrorHandler(errors));
 * }
 *
 * export type AppType = ApplyGlobalResponse<
 *   ReturnType<typeof createApp>,
 *   DomainErrorResponses<typeof errors>
 * >;
 *
 * // In the client (hc<AppType>):
 * if (res.status === 409) {
 *   const { code } = await res.json(); // "ORDER_SHIPPED"
 * }
 * ```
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
