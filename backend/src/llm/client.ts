import { z } from "zod";

const Action = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("list_products") }), z.object({ kind: z.literal("low_stock") }),
  z.object({ kind: z.literal("update_stock"), sku: z.string().min(1), stock: z.number().int().min(0) }),
  z.object({ kind: z.literal("create_product"), product: z.object({ title: z.string().min(1), handle: z.string().min(1), price: z.number().nonnegative(), brand: z.string().default("Allbirds") }) }),
  z.object({ kind: z.literal("update_product"), search: z.string().min(1), updates: z.object({ title: z.string().min(1).optional(), price: z.number().nonnegative().optional() }).refine((value) => Object.keys(value).length > 0) }),
  z.object({ kind: z.literal("dashboard"), title: z.string().min(1) }), z.object({ kind: z.literal("export_inventory") }), z.object({ kind: z.literal("help") }),
]);
export type PromptAction = z.infer<typeof Action>;
const actionJsonSchema = {
  type: "object", additionalProperties: false,
  properties: {
    kind: { type: "string", enum: ["list_products", "low_stock", "update_stock", "create_product", "update_product", "dashboard", "export_inventory", "help"] },
    sku: { type: "string" }, stock: { type: "integer", minimum: 0 },
    product: { type: "object", additionalProperties: false, properties: { title: { type: "string" }, handle: { type: "string" }, price: { type: "number", minimum: 0 }, brand: { type: "string" } }, required: ["title", "handle", "price", "brand"] },
    search: { type: "string" }, updates: { type: "object", properties: { title: { type: "string" }, price: { type: "number", minimum: 0 } }, minProperties: 1 },
    title: { type: "string" },
  }, required: ["kind"],
};

function deterministic(prompt: string): PromptAction {
  const text = prompt.trim();
  const stock = text.match(/(?:set|update)\s+(?:sku\s+)?([A-Za-z0-9_-]+)\s+(?:stock\s+)?(?:to|=)\s*(\d+)/i);
  if (stock) return Action.parse({ kind: "update_stock", sku: stock[1], stock: Number(stock[2]) });
  const priceUpdate = text.match(/update product\s+(.+?)\s+price\s+(?:to|=)\s*(\d+(?:\.\d{1,2})?)/i);
  if (priceUpdate) return Action.parse({ kind: "update_product", search: priceUpdate[1].trim(), updates: { price: Number(priceUpdate[2]) } });
  const rename = text.match(/rename product\s+(.+?)\s+to\s+(.+)/i);
  if (rename) return Action.parse({ kind: "update_product", search: rename[1].trim(), updates: { title: rename[2].trim() } });
  if (/low\s*stock|reorder/i.test(text)) return { kind: "low_stock" };
  if (/list|show|catalog|products/i.test(text)) return { kind: "list_products" };
  if (/export|download/i.test(text) && /inventory|stock/i.test(text)) return { kind: "export_inventory" };
  if (/dashboard|chart|report/i.test(text)) return Action.parse({ kind: "dashboard", title: text.slice(0, 120) });
  const create = text.match(/create product\s+(.+?)\s+handle\s+([a-z0-9-]+)\s+price\s+(\d+(?:\.\d{1,2})?)/i);
  if (create) return Action.parse({ kind: "create_product", product: { title: create[1], handle: create[2], price: Number(create[3]), brand: "Allbirds" } });
  return { kind: "help" };
}

// API keys are optional. The deterministic parser remains functional in local/mock mode.
export async function runPrompt(prompt: string): Promise<PromptAction> {
  const mock = deterministic(prompt);
  if (!process.env.LLM_API_KEY || mock.kind !== "help") return mock;
  const provider = process.env.LLM_PROVIDER ?? "openai";
  const model = process.env.LLM_MODEL ?? (provider === "gemini" ? "gemini-2.0-flash" : "gpt-4o-mini");
  try {
    if (provider === "gemini") {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${process.env.LLM_API_KEY}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: `Choose an inventory action for this request. Use help when ambiguous. Request: ${prompt}` }] }], tools: [{ functionDeclarations: [{ name: "inventory_action", description: "Return a validated catalog or inventory action.", parameters: { type: "OBJECT", properties: { kind: { type: "STRING", enum: ["list_products", "low_stock", "update_stock", "create_product", "update_product", "dashboard", "export_inventory", "help"] }, sku: { type: "STRING" }, stock: { type: "INTEGER" }, title: { type: "STRING" }, search: { type: "STRING" }, updates: { type: "OBJECT", properties: { title: { type: "STRING" }, price: { type: "NUMBER" } } }, product: { type: "OBJECT", properties: { title: { type: "STRING" }, handle: { type: "STRING" }, price: { type: "NUMBER" }, brand: { type: "STRING" } }, required: ["title", "handle", "price", "brand"] } }, required: ["kind"] } }] }], toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["inventory_action"] } } }), signal: AbortSignal.timeout(15_000) });
      const body = await response.json() as { candidates?: Array<{ content?: { parts?: Array<{ functionCall?: { args?: unknown } }> } }> };
      const args = body.candidates?.[0]?.content?.parts?.find((part) => part.functionCall)?.functionCall?.args;
      return Action.parse(args ?? {});
    }
    const response = await fetch("https://api.openai.com/v1/chat/completions", { method: "POST", headers: { authorization: `Bearer ${process.env.LLM_API_KEY}`, "content-type": "application/json" }, body: JSON.stringify({ model, tools: [{ type: "function", function: { name: "inventory_action", description: "Return one validated catalog or inventory action. Use help if ambiguous.", parameters: actionJsonSchema } }], tool_choice: { type: "function", function: { name: "inventory_action" } }, messages: [{ role: "system", content: "Select an action from the function schema. Do not make assumptions about permissions." }, { role: "user", content: prompt }] }), signal: AbortSignal.timeout(15_000) });
    const body = await response.json() as { choices?: Array<{ message?: { tool_calls?: Array<{ function?: { arguments?: string } }> } }> };
    const args = body.choices?.[0]?.message?.tool_calls?.[0]?.function?.arguments;
    return Action.parse(args ? JSON.parse(args) : {});
  } catch { return mock; }
}
