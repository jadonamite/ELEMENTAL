import { setDefaultResultOrder } from "node:dns";
setDefaultResultOrder("ipv4first");

import "@fhevm/hardhat-plugin";
import "@nomicfoundation/hardhat-chai-matchers";
import "@nomicfoundation/hardhat-ethers";
import type { HardhatUserConfig } from "hardhat/config";
import { vars } from "hardhat/config";

// `npx hardhat vars set MNEMONIC` for Sepolia; SEPOLIA_RPC_URL defaults to the local failover proxy.
const MNEMONIC: string = vars.get("MNEMONIC", "test test test test test test test test test test test junk");
const SEPOLIA_RPC_URL = process.env.SEPOLIA_RPC_URL ?? "http://127.0.0.1:8547";

const config: HardhatUserConfig = {
  defaultNetwork: "hardhat",
  mocha: { timeout: 600000 },
  paths: { sources: "./src", tests: "./test" },
  networks: {
    hardhat: { accounts: { mnemonic: MNEMONIC }, chainId: 31337 },
    sepolia: {
      // No accounts here: scripts send through scripts/lib/live.ts, which sets the fees.
      accounts: [],
      chainId: 11155111,
      url: SEPOLIA_RPC_URL,
      timeout: 120_000,
    },
  },
  solidity: {
    version: "0.8.27",
    settings: { metadata: { bytecodeHash: "none" }, optimizer: { enabled: true, runs: 800 }, evmVersion: "cancun" },
  },
};
export default config;
