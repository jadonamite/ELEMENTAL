// Deploys Carried, Chroma, Items and Notes, wires them together, mints the genesis supply to the treasury,
// defines the item kinds in ../deployments/items.json, and records everything in ../deployments/<network>.json.
import { ethers, network } from "hardhat";
import { mnemonicSigner, paidGwei } from "./lib/live";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const GENESIS_SUPPLY = BigInt(process.env.GENESIS_SUPPLY ?? "100000000");

async function main() {
  const deployer = mnemonicSigner(0);
  const treasury = process.env.TREASURY ?? deployer.address;
  const dir = "../deployments";
  const file = `${dir}/${network.name}.json`;
  if (!existsSync(dir)) mkdirSync(dir);
  const record = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { network: network.name, chainId: Number(network.config.chainId), contracts: {} };

  async function deploy(name: string, args: unknown[]) {
    const c = await (await ethers.getContractFactory(name, deployer)).deploy(...args);
    const r = await c.deploymentTransaction()!.wait();
    const address = await c.getAddress();
    record.contracts[name] = { address, tx: r!.hash, block: r!.blockNumber, deployedAt: new Date().toISOString() };
    console.log(`${name} ${address} gas ${r!.gasUsed} at ${paidGwei(r!)} gwei`);
    return c;
  }

  const step = async (label: string, tx: Promise<any>) => { const r = await (await tx).wait(); console.log(`${label} gas ${r.gasUsed} at ${paidGwei(r)} gwei`); };

  const carried = await deploy("Carried", [deployer.address]);
  const K = await carried.getAddress();
  const chroma = await deploy("Chroma", [deployer.address, K]);
  const items = await deploy("Items", [deployer.address, K]);
  const notes = await deploy("Notes", [deployer.address, await chroma.getAddress(), K]);
  const SOURCE = await carried.SOURCE();
  for (const c of [chroma, items, notes]) await step(`carried source ${await c.getAddress()}`, carried.grantRole(SOURCE, await c.getAddress()));
  for (const u of [await notes.getAddress(), treasury]) await step(`untracked ${u}`, carried.setUntracked(u, true));
  await step("genesis", chroma.mintGenesis(treasury, GENESIS_SUPPLY));
  const kinds: { id: number; name: string; basePrice: number; taxable: boolean }[] = existsSync(`${dir}/items.json`) ? JSON.parse(readFileSync(`${dir}/items.json`, "utf8")).items : [];
  for (const k of kinds) await step(`item ${k.id} ${k.name}`, items.defineItem(k.id, k.basePrice, k.taxable));
  record.treasury = treasury;
  record.genesisSupply = GENESIS_SUPPLY.toString();
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
}
main().catch((e) => { console.error(e); process.exit(1); });
