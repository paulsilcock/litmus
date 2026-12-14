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
 * A tool's trusted params become its Vercel `contextSchema`: the LLM
 * never sees them, the application supplies them through
 * `toolsContext`, and they are merged into the handler input. For a
 * {@link ToolSelection}, the types require `toolsContext` for every
 * picked tool that has trusted params.
 *
 * @example
 * ```typescript
 * import { toVercelTools } from "@litmus-ts/ai/vercel";
 * import { generateText } from "ai";
 *
 * const tools = toVercelTools(systemTools.pick("getTransactions"));
 *
 * const { text } = await generateText({
 *   model: anthropic("claude-sonnet-4-5-20250929"),
 *   tools,
 *   prompt: "...",
 * });
 * ```
 */
export function toVercelTools<
  TNames extends string,
  TTrusted extends Record<string, Record<string, unknown>>,
>(
  systemTools: ToolSelection<TNames, TTrusted>,
): {
  [K in TNames]: Tool<any, any, K extends keyof TTrusted ? TTrusted[K] : any>;
};
export function toVercelTools(
  systemTools: Record<string, SystemTool<any>>,
): Record<string, Tool>;
export function toVercelTools(
  systemTools: ToolSelection | Record<string, SystemTool<any>>,
): Record<string, Tool> {
  // Only a Toolbox can declare trusted params; plain tool records never
  // carry a trusted schema.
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
    tools[name] = tool<unknown, unknown, Record<string, unknown>>({
      description: entry.description,
      inputSchema: entry.schema,
      contextSchema: entry.trustedSchema,
      // Trusted values come last, so the LLM can never override them.
      execute: async (input, { context }) =>
        entry.handler.handle(Object.assign({}, input, context)),
    });
  }
  return tools;
}
