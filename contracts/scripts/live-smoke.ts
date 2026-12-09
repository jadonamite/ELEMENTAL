// Live Sepolia smoke through the @elemental/holdings package: the treasury pays a fresh player, then
// the player pays someone, lets the counting house move coin and banks, every action signed by the
// player, checked and sent by the relayer, and read back by user decryption.
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { readFileSync } from "node:fs";
import { createPublicClient, http, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { checkRelayRequest, createHoldings, parseDeployment, type RelayRequest } from "../holdings/dist/index.js";
import { keySigner, mnemonicSigner, paidGwei } from "./lib/live";

async function main() {
  await fhevm.initializeCLIApi();
  const deployment = parseDeployment(JSON.parse(readFileSync("../deployments/sepolia.json", "utf8")));
  const treasury = mnemonicSigner(0);
  const keyFile = process.env.RELAYER_KEY_FILE;
  if (!keyFile) throw new Error("set RELAYER_KEY_FILE to a file holding a funded relayer private key");
  const relayer = keySigner(readFileSync(keyFile, "utf8"));
  const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
  const other = ethers.Wallet.createRandom();
  const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL) });

  const relay = async (request: RelayRequest): Promise<Hex> => {
    const t = Date.now();
    const call = await checkRelayRequest(deployment, JSON.parse(JSON.stringify(request)));
    const r = (await (await relayer.sendTransaction(call)).wait())!;
    console.log(`relayed ${request.action}: status ${r.status} gas ${r.gasUsed} at ${paidGwei(r)} gwei ${Date.now() - t} ms ${r.hash}`);
    return r.hash as Hex;
  };
  const player = createHoldings({
    deployment, client, relay,
    player: privateKeyToAccount(wallet.privateKey as Hex),
    relayer: relayer.address as Hex,
    fhe: {
      async encrypt64(value, contract, user) {
        const e = await fhevm.encryptUint(FhevmType.euint64, value, contract, user);
        return { handle: ethers.hexlify(e.externalEuint) as Hex, inputProof: ethers.hexlify(e.inputProof) as Hex };
      },
      decrypt64: (handle, contract) => fhevm.userDecryptEuint(FhevmType.euint64, handle, contract, wallet as any),
    },
  });
  console.log(`player ${player.address}`);

  const chroma = await ethers.getContractAt("Chroma", deployment.chroma, treasury);
  const e = await fhevm.encryptUint(FhevmType.euint64, 1000n, deployment.chroma, treasury.address);
  const r = (await (await chroma["confidentialTransfer(address,bytes32,bytes)"](player.address, e.externalEuint, e.inputProof)).wait())!;
  console.log(`treasury pays 1000: status ${r.status} gas ${r.gasUsed} at ${paidGwei(r)} gwei ${r.hash}`);

  const paid = await player.pay(other.address as Hex, 250n);
  await player.allowOperator("chroma", deployment.notes, 2n ** 47n);
  const banked = await player.bank(400n);
  const [purse, bank] = [await player.purse(), await player.banked()];
  console.log(`moved: pay ${paid.moved} (expect 250), bank ${banked.moved} (expect 400); purse ${purse} (expect 350), banked ${bank} (expect 400)`);
  if (paid.moved !== 250n || banked.moved !== 400n || purse !== 350n || bank !== 400n) throw new Error("live smoke mismatch");
  console.log("LIVE SMOKE PASS");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
