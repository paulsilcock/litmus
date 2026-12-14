import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  TracerProvider,
  ConsoleSpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace";

/**
 * Vitest setup module that prints OTel spans to stdout when
 * `OTEL_TRACES_EXPORTER=console` is set in the environment. Otherwise
 * a no-op.
 *
 * Add to `vitest.config.ts`:
 * ```ts
 * import { defineConfig } from "vitest/config";
 *
 * export default defineConfig({
 *   test: { setupFiles: ["@litmus-ts/test/vitest-setup"] },
 * });
 * ```
 *
 * Then run with the env var to see traces:
 * ```sh
 * OTEL_TRACES_EXPORTER=console vitest
 * ```
 */
if (process.env.OTEL_TRACES_EXPORTER === "console") {
  trace.setGlobalTracerProvider(
    new TracerProvider({
      spanProcessors: [
        new SimpleSpanProcessor({ exporter: new ConsoleSpanExporter() }),
      ],
    }),
  );
  context.setGlobalContextManager(
    new AsyncLocalStorageContextManager().enable(),
  );
  propagation.setGlobalPropagator(new W3CTraceContextPropagator());
}
