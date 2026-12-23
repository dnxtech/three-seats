/** The part of README.md that `npm run deploy` rewrites. */
import { explorerContract, explorerTx, type Deployment } from "../src/core/config.ts";

const START = "<!-- deployment:start -->";
const END = "<!-- deployment:end -->";

export function deploymentBlock(deployment: Deployment): string {
  const tx = (hash: string) => `[\`${hash}\`](${explorerTx(hash)})`;
  const { contractId, proof } = deployment;
  const rows = [
    ["Booking contract", `[\`${contractId}\`](${explorerContract(contractId)})`],
    ["Contract creation", tx(deployment.createTx)],
    ["Passkey account code", `\`${deployment.passkeyWasmHash}\``],
    ["Lifetime extension", tx(deployment.extendTtlTx)],
    ...(proof
      ? [
          [`Board ${proof.board} opened`, tx(proof.openTx)],
          ["**Refused**: only two approvals", tx(proof.missingApprovalTx)],
          ["**Refused**: third approval names another slot", tx(proof.wrongSlotTx)],
          ["**Exchanged**: three approvals", tx(proof.swapTx)],
        ]
      : []),
  ];
  return [
    START,
    "",
    `Stellar Testnet, deployed ${deployment.deployedAt.slice(0, 10)}. Contract lifetime`,
    `is extended to ledger ${deployment.liveUntilLedger}.`,
    "",
    "| What | ID or transaction |",
    "| --- | --- |",
    ...rows.map(([label, value]) => `| ${label} | ${value} |`),
    "",
    END,
  ].join("\n");
}

export function replaceBlock(readme: string, block: string): string {
  const start = readme.indexOf(START);
  const end = readme.indexOf(END);
  if (start < 0 || end < 0) throw new Error("README.md has no deployment markers");
  return readme.slice(0, start) + block + readme.slice(end + END.length);
}
