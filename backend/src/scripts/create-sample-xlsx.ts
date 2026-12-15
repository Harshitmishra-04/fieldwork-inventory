import path from "node:path";
import * as XLSX from "xlsx";

const rows = [
  { sku: "WOOL-RUNNER-8", product_handle: "wool-runner", size: "8", color: "Natural White", price: 98, stock: 24, reorder_level: 10 },
  { sku: "TREE-RUNNER-9", product_handle: "tree-runner", size: "9", color: "Blizzard", price: 98, stock: 4, reorder_level: 10 },
];
const workbook = XLSX.utils.book_new();
XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), "Inventory");
XLSX.writeFile(workbook, path.resolve(process.cwd(), "..", "sample-data", "inventory_sample.xlsx"));
console.log("Wrote sample-data/inventory_sample.xlsx");
