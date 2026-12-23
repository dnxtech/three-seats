/** The IDs in README.md are the ones in deployment.json. */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { deploymentBlock, replaceBlock } from "../scripts/readme-block.ts";
import { deployment } from "../src/core/deployment.ts";

test("README.md matches deployment.json", () => {
  const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");
  assert.equal(replaceBlock(readme, deploymentBlock(deployment)), readme);
});
