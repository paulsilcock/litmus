import type { GenerationFunction, Message } from "@litmus-ts/core/ai";
import {
  generateText,
  type LanguageModel,
  type ModelMessage,
  Output,
  stepCountIs,
  type SystemModelMessage,
} from "ai";
import type { ZodType } from "zod";

import { toVercelTools } from "#litmus-ai/vercel/to-vercel-tools.ts";

/**
 * Builds a {@link GenerationFunction} backed by the Vercel AI SDK.
 * Output is constrained to the given schema; tools handed to the
 * returned function are offered to the model on that call.
 *
 * @example
 * ```typescript
 * import { vercelGenerator } from "@litmus-ts/ai/vercel";
 *
 * const generate = vercelGenerator({
 *   model: anthropic("claude-sonnet-4-5-20250929"),
 *   schema: z.object({ intent: z.enum(["refund", "complaint"]) }),
 * });
 *
 * const { intent } = await generate("Classify: 'my book arrived damaged'");
 * ```
 */
export function vercelGenerator<TOutput>(opts: {
  model: LanguageModel;
  schema: ZodType<TOutput>;
  /**
   * Cap on the number of generation steps (tool calls + reasoning) per
   * invocation. Bounds what would otherwise be an unbounded
   * tool-calling loop. Defaults to 5.
   */
  maxSteps?: number;
}): GenerationFunction<TOutput> {
  return async (prompt, tools) => {
    const result = await generateText({
      model: opts.model,
      ...(typeof prompt === "string"
        ? { prompt }
        : toInstructionsAndMessages(prompt)),
      output: Output.object({ schema: opts.schema }),
      tools: tools ? toVercelTools(tools) : undefined,
      stopWhen: tools ? stepCountIs(opts.maxSteps ?? 5) : undefined,
    });

    return result.output;
  };
}

function toInstructionsAndMessages(messages: readonly Message[]): {
  instructions: SystemModelMessage[];
  messages: ModelMessage[];
} {
  const instructions: SystemModelMessage[] = [];
  const conversation: ModelMessage[] = [];
  for (const message of messages) {
    // ModelMessage is a discriminated union, so each role needs its own arm.
    switch (message.role) {
      case "system":
        if (conversation.length > 0) {
          throw new Error(
            "System messages must come before the conversation: the AI SDK takes them as instructions, not as turns.",
          );
        }
        instructions.push({ role: "system", content: message.content });
        break;
      case "user":
        conversation.push({ role: "user", content: message.content });
        break;
      case "assistant":
        conversation.push({ role: "assistant", content: message.content });
        break;
    }
  }
  return { instructions, messages: conversation };
}
