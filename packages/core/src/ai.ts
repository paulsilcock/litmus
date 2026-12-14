import { container } from "tsyringe";
import { z, type ZodType } from "zod";

import { Traceable } from "#litmus/tracing.ts";
import type { HandlerClass } from "#litmus/use-case/handlers.ts";

/**
 * A bounded unit of AI reasoning with a typed input and output.
 *
 * AI tasks wrap any non-deterministic AI operation — text
 * generation, embeddings, reranking, classification, extraction.
 * This keeps non-deterministic behaviour isolated and provides a
 * clean test seam — mock the task in consumer tests, use a fake
 * model (e.g. Vercel's `MockLanguageModelV1`) in task-level tests.
 *
 * @example
 * ```typescript
 * import type { AiTask } from "@litmus-ts/core/ai";
 * import { generateText, embed } from "ai";
 *
 * // Text generation
 * class TriageRequest extends AiTask<string, TriageResult> {
 *   async run(message: string): Promise<TriageResult> {
 *     const { output } = await generateText({ ... });
 *     return output;
 *   }
 * }
 *
 * // Embeddings
 * class EmbedDocument extends AiTask<string, number[]> {
 *   async run(text: string): Promise<number[]> {
 *     const { embedding } = await embed({ ... });
 *     return embedding;
 *   }
 * }
 * ```
 */
export abstract class AiTask<TInput, TOutput = void> extends Traceable {
  constructor() {
    super("run");
  }

  abstract run(input: TInput): Promise<TOutput> | AsyncIterable<TOutput>;
}

/**
 * An autonomous actor with a goal that interacts with the system
 * through use cases — the same way a user would via HTTP or CLI.
 *
 * Agents orchestrate AI tasks (for reasoning) and system tools
 * (for use case access). The agent decides what to do, in what
 * order, and when it's done.
 *
 * @example
 * ```typescript
 * import type { Agent } from "@litmus-ts/core/ai";
 *
 * class DisputeAgent extends Agent<{ customerId: string }, string> {
 *   constructor(
 *     private triage: TriageRequest,       // AiTask
 *     private analyse: AnalyseDispute,     // AiTask
 *     private summarise: SummariseResult,  // AiTask
 *   ) { super(); }
 *
 *   async run(input: { customerId: string }): Promise<string> {
 *     const intent = await this.triage.run(input.message);
 *     const analysis = await this.analyse.run({ intent, ...data });
 *     return this.summarise.run({ analysis });
 *   }
 * }
 * ```
 */
export abstract class Agent<TInput, TOutput = void> extends Traceable {
  constructor() {
    super("run");
  }

  abstract run(input: TInput): Promise<TOutput> | AsyncIterable<TOutput>;
}

/**
 * A use case exposed as a tool that agents can invoke.
 * Registered via {@link Toolbox.tool} and converted to a
 * vendor-specific format (e.g. Vercel AI SDK) before being
 * passed to an LLM.
 */
export interface Tool<TInput = unknown> {
  description: string;
  schema: ZodType<TInput>;
  handler: {
    handle(input: TInput): Promise<unknown> | AsyncIterable<unknown>;
  };
}

/**
 * A tool as a {@link Toolbox} holds it, for SDK adapters. `schema` is
 * what the LLM supplies. `trustedSchema` is what the application
 * supplies — the tool's trusted params, never shown to the LLM — and
 * is present only when the tool declares them.
 */
export interface ToolboxEntry extends Tool {
  trustedSchema?: ZodType<Record<string, unknown>>;
}

/**
 * A single message in a prompt: role plus text. The common
 * denominator across AI frameworks, so contracts built on it don't
 * inherit any one framework's richer message type.
 */
export interface Message {
  role: "user" | "assistant";
  content: string;
}

/** Audio as raw samples at a given rate. */
export interface Audio {
  samples: number[];
  sampleRate: number;
}

/**
 * A fully-resolved prompt: either flat text, or a conversation of
 * role-tagged messages with optional instructions that steer the model.
 */
export type Prompt =
  | string
  | { instructions?: string; messages: readonly Message[] };

/**
 * Generates a typed output from a fully-resolved prompt, optionally
 * offering tools the model may invoke along the way. The caller owns
 * prompt assembly and decides which tools are available per call; a
 * `GenerationFunction` owns only how the output is produced — which
 * model, which framework, or none at all in tests.
 */
export type GenerationFunction<TOutput> = (
  prompt: Prompt,
  tools?: Record<string, Tool<any>>,
) => Promise<TOutput>;

/**
 * Something the simulated user does: speaks, hears, or finishes its turn —
 * saying whether that turn met its goal.
 */
export type SimulatedUserAction =
  | { type: "speak"; audio: Audio }
  | { type: "said"; text: string }
  | { type: "hearing" }
  | { type: "heard"; text: string }
  | { type: "unclear"; reason: string }
  | { type: "finishedTurn"; goalMet: boolean };

/** A voice model that can play a simulated user in a spoken conversation. */
export interface VoiceModel {
  /** The sample rate, in Hz, of the audio the model can listen to. */
  readonly inputSampleRate: number;
  /** Opens a conversation, with the model playing `persona`. */
  connect(who: { persona: string }): Promise<VoiceSession>;
}

/** An open conversation with the model, lasting until it's disposed. */
export interface VoiceSession extends AsyncDisposable {
  /**
   * What the simulated user does, for as long as the session is open.
   * Throws if the conversation fails.
   */
  actions(): AsyncIterable<SimulatedUserAction>;
  /** Passes on a chunk of what the system under test says. */
  listenTo(audio: Audio): void;
  /** Gives the simulated user a goal, and has it start working towards it. */
  pursue(goal: string): void;
}

/**
 * A scoped subset of tools picked from a {@link Toolbox}.
 *
 * Created by {@link Toolbox.pick} to explicitly scope which tools
 * an agent has access to. Pass to an SDK adapter (e.g.
 * `toVercelTools`) to convert to the vendor-specific format.
 */
export class ToolSelection<
  TNames extends string = string,
  TTrusted extends Record<string, Record<string, unknown>> = Record<
    never,
    never
  >,
> {
  readonly #entries: Map<string, ToolboxEntry>;

  /**
   * Type-level only — never exists at runtime. Carries the picked tool
   * names and the trusted values each one needs, so adapters can type
   * what the application must supply.
   */
  declare readonly types?: { names: TNames; trusted: TTrusted };

  constructor(entries: Map<string, ToolboxEntry>) {
    this.#entries = entries;
  }

  entries(): ReadonlyMap<string, ToolboxEntry> {
    return this.#entries;
  }
}

/**
 * A typed registry of system tools that wrap use cases, making
 * them accessible to agents. Follows the same declarative pattern
 * as HTTP routes and CLI commands.
 *
 * Tools must be explicitly {@link pick | picked} before they can
 * be passed to an agent — this prevents accidentally exposing
 * every tool to every LLM call.
 *
 * @example
 * ```typescript
 * import { Toolbox } from "@litmus-ts/core/ai";
 *
 * const systemTools = new Toolbox()
 *   .tool("getTransactions", GetRecentTransactions, GetTransactionsSchema, {
 *     description: "Look up a customer's recent transactions",
 *   })
 *   .tool("initiateRefund", InitiateRefund, z.object({
 *     transaction_id: z.string().describe("The ID of the transaction to refund"),
 *   }).transform(({ transaction_id }) => ({ transactionId: transaction_id })), {
 *     description: "Initiate a refund for a transaction",
 *   })
 *   .tool("cancelOrder", CancelOrder, z.object({
 *     orderId: z.string(),
 *     userId: z.string(),
 *   }), {
 *     description: "Cancel an order",
 *     // Never shown to the LLM; the application supplies it per call.
 *     trustedParams: ["userId"],
 *   });
 *
 * // Scope tools per agent
 * const disputeTools = systemTools.pick("getTransactions", "cancelOrder");
 * const { text } = await generateText({
 *   model,
 *   tools: toVercelTools(disputeTools),
 *   toolsContext: { cancelOrder: { userId: session.userId } },
 *   prompt,
 * });
 * ```
 */
export class Toolbox<
  TNames extends string = never,
  TTrusted extends Record<string, Record<string, unknown>> = Record<
    never,
    never
  >,
> {
  readonly #entries: Map<string, ToolboxEntry>;

  constructor(entries?: Map<string, ToolboxEntry>) {
    this.#entries = entries ?? new Map();
  }

  /**
   * Register a use case as a system tool.
   *
   * @param name - Tool name visible to the LLM.
   * @param Handler - Use case class (CommandHandler or QueryHandler). Resolved via tsyringe.
   * @param schema - Zod schema describing the tool's input. Field descriptions
   *   help the LLM generate correct arguments. Use `.transform()` to map
   *   LLM-friendly field names to the handler's expected input shape.
   * @param options.description - Tool description used by the LLM for tool selection.
   * @param options.trustedParams - Schema fields the LLM must never see
   *   or supply — e.g. the authenticated user id. The application
   *   supplies their values per call (with the Vercel adapter, through
   *   `toolsContext`). Requires a plain object schema.
   */
  tool<
    TName extends string,
    TInput extends Record<string, unknown>,
    TOutput,
    TKeys extends keyof TInput & string = never,
  >(
    name: TName,
    Handler: HandlerClass<TInput, TOutput>,
    schema: ZodType<TInput>,
    options: { description: string; trustedParams?: readonly TKeys[] },
  ): Toolbox<
    TNames | TName,
    [TKeys] extends [never]
      ? TTrusted
      : TTrusted & { [K in TName]: Pick<TInput, TKeys> }
  > {
    const newEntries = new Map(this.#entries);
    newEntries.set(name, {
      description: options.description,
      ...splitTrustedParams(name, schema, options.trustedParams ?? []),
      handler: container.resolve(Handler) as Tool["handler"],
    });
    return new Toolbox(newEntries);
  }

  /**
   * Select a subset of tools by name. Returns a {@link ToolSelection}
   * that can be converted to a vendor-specific format.
   *
   * Only accepts names that have been registered via {@link tool}.
   */
  pick<TPicked extends TNames>(
    ...names: TPicked[]
  ): ToolSelection<TPicked, Pick<TTrusted, Extract<keyof TTrusted, TPicked>>> {
    const newEntries = new Map<string, ToolboxEntry>();
    for (const name of names) {
      const entry = this.#entries.get(name);
      if (entry) newEntries.set(name, entry);
    }
    return new ToolSelection(newEntries);
  }
}

function splitTrustedParams(
  name: string,
  schema: ZodType,
  trustedParams: readonly string[],
): { schema: ZodType; trustedSchema?: ZodType<Record<string, unknown>> } {
  if (trustedParams.length === 0) return { schema };
  if (!(schema instanceof z.ZodObject)) {
    throw new Error(
      `tool "${name}": trusted params need a plain object schema, or they cannot be hidden from the LLM`,
    );
  }
  const mask: Record<string, true> = {};
  for (const key of trustedParams) mask[key] = true;
  return { schema: schema.omit(mask), trustedSchema: schema.pick(mask) };
}
