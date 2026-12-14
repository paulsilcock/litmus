import { serve as honoServe } from "@hono/node-server";
import { httpInstrumentationMiddleware } from "@hono/otel";
import { context, propagation, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { W3CTraceContextPropagator } from "@opentelemetry/core";
import {
  TracerProvider,
  ConsoleSpanExporter,
  SimpleSpanProcessor,
} from "@opentelemetry/sdk-trace";
import { type Context, Hono } from "hono";
import { routePath } from "hono/route";
import type { ContentfulStatusCode } from "hono/utils/http-status";

import { domainErrorHandler } from "#litmus-http/error-handler.ts";

propagation.setGlobalPropagator(new W3CTraceContextPropagator());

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
}

interface TracingOptions {
  spanName?: (c: Context) => string;
  captureRequestHeaders?: string[];
  captureResponseHeaders?: string[];
}

interface ServeOptions {
  port?: number;
  errors?: Record<string, ContentfulStatusCode>;
  onBeforeStart?: () => Promise<void> | void;
  onBeforeStop?: () => Promise<void> | void;
  tracing?: TracingOptions;
}

export interface LitmusServer {
  port: number;
  stop(): Promise<void>;
}

export async function serve(
  app: Hono,
  options: ServeOptions = {},
): Promise<LitmusServer> {
  const tracedApp = new Hono()
    .use(
      httpInstrumentationMiddleware({
        // The middleware reads the route after the request is handled. From
        // hono 5, routePath(c) there gives this middleware's path ("/*"), so
        // ask for the last matched route.
        getRoute: (c) => routePath(c, -1),
        spanNameFactory:
          options.tracing?.spanName ??
          ((c) => `${c.req.method} ${routePath(c, -1)}`),
        captureRequestHeaders: options.tracing?.captureRequestHeaders,
        captureResponseHeaders: options.tracing?.captureResponseHeaders,
      }),
    )
    .route("/", app);
  tracedApp.onError(domainErrorHandler(options.errors ?? {}));
  tracedApp.notFound((c) =>
    c.json({ code: "ROUTE_NOT_FOUND", message: "Route not found" }, 404),
  );

  if (options.onBeforeStart) {
    await options.onBeforeStart();
  }
  const httpServer = honoServe({ fetch: tracedApp.fetch, port: options.port });

  const address = httpServer.address();
  const port =
    typeof address === "object" && address ? address.port : (options.port ?? 0);

  const server: LitmusServer = {
    port,
    async stop() {
      if (options.onBeforeStop) {
        await options.onBeforeStop();
      }
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    },
  };

  const shutdown = async () => {
    try {
      await server.stop();
      process.exit(0);
    } catch {
      process.exit(1);
    }
  };
  const onSignal = () => void shutdown();
  process.on("SIGINT", onSignal);
  process.on("SIGTERM", onSignal);

  return server;
}
