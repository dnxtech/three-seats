/** What deployment.json records. Written by `npm run deploy`. */

export interface Network {
  networkPassphrase: string;
  rpcUrl: string;
  horizonUrl: string;
}

export interface Deployment extends Network {
  network: "testnet";
  deployedAt: string;
  /** The booking contract. */
  contractId: string;
  contractWasmHash: string;
  /** Code every passkey account is created from. */
  passkeyWasmHash: string;
  uploadTx: string;
  createTx: string;
  passkeyUploadTx: string;
  extendTtlTx: string;
  liveUntilLedger: number;
  /** A complete exchange run at deployment, with the two refusals before it. */
  proof?: Proof;
}

export interface Proof {
  board: number;
  openTx: string;
  missingApprovalTx: string;
  wrongSlotTx: string;
  swapTx: string;
}

export const TESTNET: Network = {
  networkPassphrase: "Test SDF Network ; September 2015",
  rpcUrl: "https://soroban-testnet.stellar.org",
  horizonUrl: "https://horizon-testnet.stellar.org",
};

export const FRIENDBOT_URL = "https://friendbot.stellar.org";

export const explorerTx = (hash: string) =>
  `https://stellar.expert/explorer/testnet/tx/${hash}`;

export const explorerContract = (id: string) =>
  `https://stellar.expert/explorer/testnet/contract/${id}`;
