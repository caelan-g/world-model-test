import { writeFileSync, mkdirSync } from "fs";
import { collectRaw } from "@/lib/env";

mkdirSync("data", { recursive: true });
const ds = collectRaw(2000, 50);
writeFileSync("data/transitions.json", JSON.stringify(ds));
console.log(`saved ${ds.moves.length} transitions`);
