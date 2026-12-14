import {
  type Tool as SystemTool,
  type ToolboxEntry,
  ToolSelection,
} from "@litmus-ts/core/ai";
import { tool, type Tool } from "ai";

/**
 * Converts system tools — a {@link ToolSelection} from
 * {@link Toolbox.pick}, or a plain record of tools — to Vercel AI SDK
 * compatible tools, suitable for passing to `generateText` or
 * `streamText`.
 *
 * When picked tools declare trusted params, pass their values as the
 * second argument — one object for the run. The types require it. The
 * LLM never sees these fields; each tool merges its own trusted values
 * into the use case input, after the LLM's, so the LLM cannot override
 * them.
 *
 * @example
 * ```typescript
 * import { toVercelTools } from "@litmus-ts/ai/vercel";
 * import { generateText } from "ai";
 *
 * const { text } = await generateText({
 *   model: anthropic("claude-sonnet-4-5-20250929"),
 *   tools: toVercelTools(systemTools.pick("getTransactions", "cancelOrder"), {
 *     userId: session.userId,
 *   }),
 *   prompt: "...",
 * });
 * ```
 */
export function toVercelTools<
  TNames extends string,
  TTrusted extends Record<string, Record<string, unknown>>,
>(
  systemTools: ToolSelection<TNames, TTrusted>,
  ...trustedValues: [keyof TTrusted] extends [never]
    ? []
    : [TrustedValues<TTrusted>]
): { [K in TNames]: Tool };
export function toVercelTools(
  systemTools: Record<string, SystemTool<any>>,
): Record<string, Tool>;
export function toVercelTools(
  systemTools: ToolSelection | Record<string, SystemTool<any>>,
  trustedValues: Record<string, unknown> = {},
): Record<string, Tool> {
  // Only a Toolbox can declare trusted params; plain tool records never
  // carry them.
  const entries: Iterable<[string, ToolboxEntry]> =
    systemTools instanceof ToolSelection
      ? systemTools.entries()
      : Object.entries(systemTools).map(
          ([name, { description, schema, handler }]) => [
            name,
            { description, schema, handler },
          ],
        );

  const tools: Record<string, Tool> = {};
  for (const [name, entry] of entries) {
    const trusted = pick(trustedValues, entry.trustedParams ?? []);
    tools[name] = tool<unknown, unknown, Record<string, unknown>>({
      description: entry.description,
      inputSchema: entry.schema,
      // Trusted values come last, so the LLM can never override them.
      execute: async (input) =>
        entry.handler.handle(Object.assign({}, input, trusted)),
    });
  }
  return tools;
}

/**
 * The trusted values for a run: every picked tool's trusted fields,
 * combined into one object.
 */
type TrustedValues<TTrusted extends Record<string, Record<string, unknown>>> =
  UnionToIntersection<TTrusted[keyof TTrusted]>;

type UnionToIntersection<U> = (
  U extends unknown ? (value: U) => void : never
) extends (value: infer I) => void
  ? I
  : never;

function pick(
  values: Record<string, unknown>,
  keys: readonly string[],
): Record<string, unknown> {
  const picked: Record<string, unknown> = {};
  for (const key of keys) picked[key] = values[key];
  return picked;
}
