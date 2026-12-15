/**
 * Base class for errors that represent expected failure modes in the
 * domain — things the application is designed to handle, not bugs.
 *
 * Each subclass carries a stable, machine-readable `code` that
 * downstream layers (HTTP, CLI, message handlers) can use to map
 * the failure to the appropriate response. The human-readable
 * `message` is for developers and logs; the `code` is the contract.
 *
 * Give the code as the type argument too (`DomainError<"ORDER_NOT_FOUND">`),
 * so typed clients know the exact code. `@litmus-ts/http`'s
 * `domainErrorHandler()` maps error classes to HTTP statuses and responds
 * with `{ code, message }`.
 *
 * @example
 * ```typescript
 * import { DomainError } from "@litmus-ts/core";
 *
 * class InsufficientFunds extends DomainError<"INSUFFICIENT_FUNDS"> {
 *   constructor(accountId: string, requested: number, available: number) {
 *     super(
 *       "INSUFFICIENT_FUNDS",
 *       `Account ${accountId} cannot withdraw ${requested}, only ${available} available`,
 *     );
 *   }
 * }
 *
 * class OrderNotFound extends DomainError<"ORDER_NOT_FOUND"> {
 *   constructor(orderId: string) {
 *     super("ORDER_NOT_FOUND", `Order ${orderId} not found`);
 *   }
 * }
 * ```
 */
export abstract class DomainError<Code extends string = string> extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}
