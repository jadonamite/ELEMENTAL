// Deploys each feature contract the record does not have yet, and lets the game server's relayer pool
// act as the game on it. Re-running deploys nothing new and only fills in missing roles.
import { mnemonicSigner, serverRelayerAddresses } from "./lib/live";
import { deployInto, openRecord, step, waitForCode } from "./lib/record";
import { ethers } from "hardhat";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
const FEATURES: Array<{ name: string; args: (record: any, admin: string) => unknown[] }> = [
  { name: "Drawing", args: (_r, admin) => [admin] },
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
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
