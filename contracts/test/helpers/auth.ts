import { ethers } from "hardhat";

export const AUTH_TYPES = {
  Action: [
    { name: "player", type: "address" },
    { name: "action", type: "bytes32" },
    { name: "args", type: "bytes32" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint64" },
  ],
};

let nextNonce = 1n;

/** Signs a relayed action the way the client will: args = keccak256(abi.encode(...)). */
export async function authFor(
  contract: any,
  domainName: string,
  signer: any,
  player: string,
  action: string,
  argTypes: string[],
  argValues: unknown[],
  opts: { nonce?: bigint; deadline?: bigint } = {},
) {
  const nonce = opts.nonce ?? nextNonce++;
  const latest = await ethers.provider.getBlock("latest");
  const deadline = opts.deadline ?? BigInt(latest!.timestamp + 3600);
  const args = ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(argTypes, argValues));
  const { chainId } = await ethers.provider.getNetwork();
  const domain = { name: domainName, version: "1", chainId, verifyingContract: await contract.getAddress() };
  const signature = await signer.signTypedData(domain, AUTH_TYPES, {
    player,
    action: await contract[action](),
    args,
    nonce,
    deadline,
  });
  return { nonce, deadline, signature };
}
