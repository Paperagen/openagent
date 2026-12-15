import { createHash } from "node:crypto";
import { createReadStream, writeFileSync } from "node:fs";
import path from "node:path";

const files = process.argv.slice(2);

if (files.length === 0) {
  console.error("usage: node scripts/sha256.mjs <file...>");
  process.exit(1);
}

for (const file of files) {
  const hash = await new Promise((resolve, reject) => {
    const digest = createHash("sha256");
    createReadStream(file)
      .on("data", (chunk) => digest.update(chunk))
      .on("end", () => resolve(digest.digest("hex")))
      .on("error", reject);
  });
  const target = `${file}.sha256`;
  writeFileSync(target, `${hash}  ${path.basename(file)}\n`, "utf8");
  console.log(`${target}  ${hash}`);
}
