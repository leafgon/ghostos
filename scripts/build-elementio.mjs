import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { transformAsync } from "@babel/core";

const SOURCE_PATH = "src/elementio/index.js";
const TYPES_SOURCE_PATH = "packages/elementio/index.d.ts";

const BUILD_TARGETS = [
  {
    esm: "lib/elementio/index.js",
    cjs: "lib/elementio/index.cjs",
  },
  {
    esm: "packages/elementio/index.js",
    cjs: null,
  },
];

const TYPE_TARGETS = ["lib/elementio/index.d.ts"];

const source = await readFile(SOURCE_PATH, "utf8");
const typesSource = await readFile(TYPES_SOURCE_PATH, "utf8");

const transformed = await transformAsync(source, {
  presets: ["@babel/preset-env"],
  sourceType: "module",
});

if (!transformed?.code) {
  throw new Error(`Failed to transpile ${SOURCE_PATH} to CommonJS.`);
}

for (const target of BUILD_TARGETS) {
  await mkdir(dirname(target.esm), { recursive: true });
  await writeFile(target.esm, source, "utf8");
  if (target.cjs) {
    await writeFile(target.cjs, `${transformed.code}\n`, "utf8");
  }
}

for (const target of TYPE_TARGETS) {
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, typesSource, "utf8");
}

console.log(
  `Built elementio bridge artifacts: ${BUILD_TARGETS.map((target) => (target.cjs ? `${target.esm}, ${target.cjs}` : target.esm)).join("; ")}`,
);

