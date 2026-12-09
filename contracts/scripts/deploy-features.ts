// Deploys each feature contract the record does not have yet, wires it to the core contracts, and lets
// the game server's relayer pool act as the game on it. Re-running deploys nothing new and only fills
// in what is missing or different.
import { readFileSync } from "node:fs";
import { ethers } from "hardhat";
import { mnemonicSigner, serverRelayerAddresses } from "./lib/live";
import { DEPLOYMENTS, deployInto, openRecord, step, waitForCode } from "./lib/record";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
const FOREVER = 2n ** 47n;

type Feature = {
  name: string;
  args: (record: any, admin: string) => unknown[];
  wire?: (contract: any, record: any, admin: any) => Promise<void>;
};

const at = (record: any, name: string) => record.contracts[name].address as string;

const FEATURES: Feature[] = [
  { name: "Drawing", args: (_r, admin) => [admin] },
  {
    name: "Loot",
    args: (r, admin) => [admin, at(r, "Chroma"), at(r, "Items"), r.treasury ?? admin],
    async wire(loot, record, admin) {
      const L = await loot.getAddress();
      const chroma = await ethers.getContractAt("Chroma", at(record, "Chroma"), admin);
      const items = await ethers.getContractAt("Items", at(record, "Items"), admin);
      const carried = await ethers.getContractAt("Carried", at(record, "Carried"), admin);
      for (const [label, c] of [["Chroma", chroma], ["Items", items]] as const) {
        if (!(await c.hasRole(GAME, L))) await step(`${label} game role to Loot`, c.grantRole(GAME, L));
      }
      if (!(await carried.untracked(L))) await step("Loot untracked", carried.setUntracked(L, true));
      // Coin a rolled chest pays comes from the treasury, as off-chain loot does.
      if ((record.treasury ?? admin.address).toLowerCase() !== admin.address.toLowerCase()) throw new Error("the treasury key must set Loot as its operator");
      if (!(await chroma.isOperator(admin.address, L))) await step("treasury lets Loot pay", chroma.setOperator(L, FOREVER));
      const file = JSON.parse(readFileSync(`${DEPLOYMENTS}/loot-tables.json`, "utf8"));
      for (const t of file.tables) {
        const id = ethers.keccak256(ethers.toUtf8Bytes(t.key));
        const groups = t.groups.map((g: any[]) => g.map((o) => ({ itemId: BigInt(o.id), from: o.from, to: o.to, count: BigInt(o.count) })));
        const [defined, coin, onChain] = await loot.tableOf(id);
        const same = defined && coin === BigInt(t.coin) && JSON.stringify(onChain.map((g: any[]) => g.map((o) => [o.itemId.toString(), Number(o.from), Number(o.to), o.count.toString()])))
          === JSON.stringify(groups.map((g: any[]) => g.map((o: any) => [o.itemId.toString(), o.from, o.to, o.count.toString()])));
        if (!same) await step(`table ${t.key}`, loot.defineTable(id, t.coin, groups));
      }
    },
  },
];

async function main() {
  const admin = mnemonicSigner(0);
  const { record, save } = openRecord();
  for (const f of FEATURES) {
    if (!record.contracts[f.name]) {
      await deployInto(record, f.name, f.args(record, admin.address), admin);
      save();
    }
    await waitForCode(record.contracts[f.name].address);
    const c = await ethers.getContractAt(f.name, record.contracts[f.name].address, admin);
    for (const r of serverRelayerAddresses()) {
      if (!(await c.hasRole(GAME, r))) await step(`${f.name} game role ${r}`, c.grantRole(GAME, r));
    }
    await f.wire?.(c, record, admin);
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
