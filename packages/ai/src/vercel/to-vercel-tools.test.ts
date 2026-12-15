import { Toolbox } from "@litmus-ts/core/ai";
import { generateText, type LanguageModel } from "ai";
import { describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { toVercelTools } from "#litmus-ai/vercel/to-vercel-tools.ts";

const schema = z.object({ id: z.string() });

class GetBalance {
  async handle(_input: { id: string }) {
    return { balance: 100 };
  }
}

class CancelOrder {
  async handle(_input: { orderId: string; userId: string }) {
    return { cancelled: true };
  }
}

// Type-level regression: the application supplies every trusted param
// through toVercelTools, and only there. If the types stop enforcing it,
// the expected errors below disappear and the type check fails. Never
// called — it exists only to be type-checked.
async function trustedValuesHaveOneEntryPoint(model: LanguageModel) {
  const selection = new Toolbox()
    .tool(
      "cancelOrder",
      CancelOrder,
      z.object({ orderId: z.string(), userId: z.string() }),
      { description: "Cancel an order", trustedParams: ["userId"] },
    )
    .pick("cancelOrder");

  // @ts-expect-error — the trusted values are missing
  toVercelTools(selection);

  // @ts-expect-error — accountId is not the trusted param
  toVercelTools(selection, { accountId: "user_123" });

  await generateText({
    model,
    tools: toVercelTools(selection, { userId: "user_123" }),
    // @ts-expect-error — Vercel's toolsContext is not an entry point
    toolsContext: { cancelOrder: { userId: "user_123" } },
    prompt: "Cancel order 456",
  });
}
void trustedValuesHaveOneEntryPoint;

describe("toVercelTools", () => {
  it("converts a tool selection to vercel-compatible tools", () => {
    const selection = new Toolbox()
      .tool("getBalance", GetBalance, schema, {
        description: "Get account balance",
      })
      .pick("getBalance");

    const tools = toVercelTools(selection);

    expect(tools).toHaveProperty("getBalance");
    expect(tools.getBalance).toHaveProperty("inputSchema");
    expect(tools.getBalance).toHaveProperty("execute");
  });

  it("tools supplied as a plain record convert the same as a selection", async () => {
    const tools = toVercelTools({
      getBalance: {
        description: "Get account balance",
        schema,
        handler: new GetBalance(),
      },
    });

    expect(tools).toHaveProperty("getBalance");
    const execute = tools.getBalance!.execute;
    expect(execute).toBeDefined();

    if (execute) {
      const result = await execute(
        { id: "acc_123" },
        { toolCallId: "call_1", messages: [], context: {} },
      );
      expect(result).toEqual({ balance: 100 });
    }
  });

  it("tool execute delegates to the handler", async () => {
    const selection = new Toolbox()
      .tool("getBalance", GetBalance, schema, {
        description: "Get account balance",
      })
      .pick("getBalance");

    const tools = toVercelTools(selection);
    const execute = tools.getBalance.execute;
    expect(execute).toBeDefined();

    if (execute) {
      const result = await execute(
        { id: "acc_123" },
        { toolCallId: "call_1", messages: [], context: {} },
      );
      expect(result).toEqual({ balance: 100 });
    }
  });
});
