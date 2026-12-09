// The deployment record (../deployments/<network>.json) and the two ways a deploy script changes the
// chain: deploy a contract into the record, or send one step, each logged with gas and fee paid.
import { ethers, network } from "hardhat";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { paidGwei } from "./live";

export const DEPLOYMENTS = "../deployments";

export function openRecord() {
  const file = `${DEPLOYMENTS}/${network.name}.json`;
  if (!existsSync(DEPLOYMENTS)) mkdirSync(DEPLOYMENTS);
  const record = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : { network: network.name, chainId: Number(network.config.chainId), contracts: {} };
  return { record, save: () => writeFileSync(file, JSON.stringify(record, null, 2) + "\n") };
}

export async function deployInto(record: any, name: string, args: unknown[], signer: any) {
  const c = await (await ethers.getContractFactory(name, signer)).deploy(...args);
  const r = await c.deploymentTransaction()!.wait();
  const address = await c.getAddress();
  record.contracts[name] = { address, tx: r!.hash, block: r!.blockNumber, deployedAt: new Date().toISOString() };
  console.log(`${name} ${address} gas ${r!.gasUsed} at ${paidGwei(r!)} gwei`);
  return c;
}

export async function step(label: string, tx: Promise<any>) {
  const r = await (await tx).wait();
  console.log(`${label} gas ${r.gasUsed} at ${paidGwei(r)} gwei`);
}

/** Waits until the node answering us has the contract's code: nodes behind one RPC address can lag. */
export async function waitForCode(address: string, tries = 30) {
  for (let i = 0; i < tries; i++) {
    if ((await ethers.provider.getCode(address)) !== "0x") return;
    await new Promise((r) => setTimeout(r, 2000));
  }
  throw new Error(`no code at ${address} after ${tries} tries`);
}
