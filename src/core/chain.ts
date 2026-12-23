/** Reading from and writing to Testnet through Stellar RPC. */
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  nativeToScVal,
  Operation,
  rpc,
  scValToNative,
  StrKey,
  TransactionBuilder,
  xdr,
  type Transaction,
} from "@stellar/stellar-sdk";
import { parseBoard, type Board } from "./board.ts";
import { FRIENDBOT_URL, type Network } from "./config.ts";

/** A transaction that reached a ledger and was rejected there. */
export class RejectedError extends Error {
  constructor(readonly hash: string) {
    super(`The network rejected transaction ${hash}`);
  }
}

export interface Sent {
  hash: string;
  returnValue: xdr.ScVal | undefined;
}

export class Chain {
  readonly server: rpc.Server;

  constructor(readonly network: Network) {
    this.server = new rpc.Server(network.rpcUrl);
  }

  /** Makes sure the account exists, asking Friendbot for test XLM if not. */
  async ensureFunded(publicKey: string): Promise<void> {
    try {
      await this.server.getAccount(publicKey);
    } catch {
      const response = await fetch(`${FRIENDBOT_URL}?addr=${publicKey}`);
      if (!response.ok) throw new Error(`Friendbot refused (${response.status})`);
    }
  }

  async latestLedger(): Promise<number> {
    return (await this.server.getLatestLedger()).sequence;
  }

  /** Calls a read-only method by simulating it. Nothing is signed or sent. */
  async read(
    contractId: string,
    method: string,
    args: xdr.ScVal[] = [],
  ): Promise<xdr.ScVal> {
    const source = new Account(Keypair.random().publicKey(), "0");
    const transaction = new TransactionBuilder(source, this.options())
      .addOperation(new Contract(contractId).call(method, ...args))
      .setTimeout(30)
      .build();
    const simulation = await this.server.simulateTransaction(transaction);
    if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) {
      const reason = "error" in simulation ? simulation.error : "no result";
      throw new Error(`Could not read ${method}: ${reason.split("\n")[0]}`);
    }
    return simulation.result.retval;
  }

  /** The current board, or the bookings as they were at `round`. */
  async board(contractId: string, board: number, round?: number): Promise<Board> {
    const u32 = (value: number) => nativeToScVal(value, { type: "u32" });
    const value =
      round === undefined
        ? await this.read(contractId, "board", [u32(board)])
        : await this.read(contractId, "board_at", [u32(board), u32(round)]);
    return parseBoard(scValToNative(value));
  }

  private options() {
    return { fee: BASE_FEE, networkPassphrase: this.network.networkPassphrase };
  }

  /**
   * Simulates one operation and returns it ready to sign. Authorizations
   * attached to the operation are enforced, never assumed, when `authMode` is
   * "enforce"; simulation then refuses exactly what the ledger would.
   */
  async prepare(
    source: string,
    operation: xdr.Operation,
    sorobanData?: xdr.SorobanTransactionData,
    authMode?: rpc.Api.SimulationAuthMode,
  ): Promise<Transaction> {
    const account = await this.server.getAccount(source);
    const builder = new TransactionBuilder(account, this.options())
      .addOperation(operation)
      .setTimeout(180);
    if (sorobanData) builder.setSorobanData(sorobanData);
    const transaction = builder.build();
    const simulation = await this.server.simulateTransaction(
      transaction,
      undefined,
      authMode,
    );
    if (rpc.Api.isSimulationError(simulation)) throw new Error(simulation.error);
    return rpc.assembleTransaction(transaction, simulation).build();
  }

  /** Signs, sends and waits. Throws RejectedError if the ledger refuses it. */
  async submit(
    transaction: Transaction,
    signer: Keypair,
    onSent?: (hash: string) => void,
  ): Promise<Sent> {
    transaction.sign(signer);
    const sent = await this.server.sendTransaction(transaction);
    if (sent.status === "ERROR" || sent.status === "TRY_AGAIN_LATER") {
      throw new Error(
        `The network did not accept the transaction (${sent.errorResult?.toXdr("base64") ?? sent.status})`,
      );
    }
    onSent?.(sent.hash);
    const result = await this.server.pollTransaction(sent.hash, { attempts: 40 });
    if (result.status === "FAILED") throw new RejectedError(sent.hash);
    if (result.status !== "SUCCESS") {
      throw new Error(`Transaction ${sent.hash} is still pending; check it later`);
    }
    return { hash: sent.hash, returnValue: result.returnValue };
  }

  async send(
    signer: Keypair,
    operation: xdr.Operation,
    sorobanData?: xdr.SorobanTransactionData,
  ): Promise<Sent> {
    const prepared = await this.prepare(signer.publicKey(), operation, sorobanData);
    return this.submit(prepared, signer);
  }

  /** Creates a contract from uploaded code and returns its address. */
  async create(
    signer: Keypair,
    wasmHash: string,
    constructorArgs: xdr.ScVal[] = [],
  ): Promise<Sent & { contractId: string }> {
    const bytes = Uint8Array.from(wasmHash.match(/../g)!, (b) => parseInt(b, 16));
    const sent = await this.send(
      signer,
      Operation.createCustomContract({
        address: Address.fromString(signer.publicKey()),
        wasmHash: bytes as never,
        constructorArgs,
      }),
    );
    const contractId = Address.fromScVal(sent.returnValue!).toString();
    if (!StrKey.isValidContract(contractId)) throw new Error("No contract created");
    return { ...sent, contractId };
  }
}
