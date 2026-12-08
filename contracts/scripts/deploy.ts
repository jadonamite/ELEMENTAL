// Deploys Chroma, Items and Notes and records them in ../deployments/sepolia.json under their own keys.
import { ethers, network } from "hardhat";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const GENESIS_SUPPLY = BigInt(process.env.GENESIS_SUPPLY ?? "100000000");

async function main() {
  const [deployer] = await ethers.getSigners();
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
    console.log(`${name} ${address} gas ${r!.gasUsed}`);
    return c;
  }

  const chroma = await deploy("Chroma", [deployer.address, treasury, GENESIS_SUPPLY]);
  await deploy("Items", [deployer.address]);
  await deploy("Notes", [deployer.address, await chroma.getAddress()]);
  record.treasury = treasury;
  record.genesisSupply = GENESIS_SUPPLY.toString();
  writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
}
main().catch((e) => { console.error(e); process.exit(1); });
