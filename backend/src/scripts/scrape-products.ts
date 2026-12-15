import "dotenv/config";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { parse } from "csv-parse/sync";

const root = path.resolve(process.cwd(), "..");
const brandUrl = z.string().url().parse(process.env.SHOPIFY_BRAND_URL ?? "https://www.allbirds.com").replace(/\/$/, "");
const Price = z.string().regex(/^\d+(\.\d{1,2})?$/);
const CsvProduct = z.object({ id: z.string().min(1), title: z.string().min(1), handle: z.string().min(1), product_type: z.string(), body_html: z.string(), tags: z.string(), price: Price });
const ShopifyResponse = z.object({ products: z.array(z.object({
  id: z.union([z.string(), z.number()]), title: z.string(), handle: z.string(), body_html: z.string().nullable().optional(),
  product_type: z.string().optional(), tags: z.union([z.array(z.string()), z.string()]).optional(),
  images: z.array(z.object({ src: z.string().url().optional() }).passthrough()).optional(),
  variants: z.array(z.object({ price: Price.optional() }).passthrough()).optional(),
}).passthrough()) });

async function main() {
  const url = new URL("/products.json", brandUrl);
  url.searchParams.set("limit", "250");
  let products: unknown;
  let source: string;
  try {
    const response = await fetch(url, { headers: { "user-agent": "AgenticCommerceInventory/1.0" }, signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`Shopify returned HTTP ${response.status}`);
    const data = ShopifyResponse.parse(await response.json());
    products = data.products;
    source = url.toString();
  } catch (error) {
    const fallback = path.join(root, "sample-data", "products_fallback.csv");
    try {
      const rows = z.array(CsvProduct).parse(parse(await readFile(fallback, "utf8"), { columns: true, skip_empty_lines: true, trim: true }));
      products = rows.map((row) => ({
        id: row.id, title: row.title, handle: row.handle, product_type: row.product_type, body_html: row.body_html,
        tags: row.tags.split("|").filter(Boolean), images: [], variants: [{ price: row.price }],
      }));
    } catch (fallbackError) {
      throw new Error(`Scrape failed (${String(error)}) and CSV fallback failed (${String(fallbackError)})`);
    }
    source = `CSV fallback at sample-data/products_fallback.csv; live source unavailable: ${String(error)}`;
    console.info(`Live scrape unavailable; using existing snapshot. ${String(error)}`);
  }
  const output = path.join(root, "sample-data", "products.json");
  await mkdir(path.dirname(output), { recursive: true });
  await writeFile(output, `${JSON.stringify({ source, fetchedAt: new Date().toISOString(), products }, null, 2)}\n`);
  console.log(`Wrote ${(products as unknown[]).length} product records to ${output} (source: ${source})`);
}
main().catch((error: unknown) => { console.error(error); process.exitCode = 1; });
