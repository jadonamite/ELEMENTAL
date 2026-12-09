# @elemental/holdings

The typed client for ELEMENTAL's coin (Chroma), items (Items) and the counting house (Notes). The browser uses it to make signed, relayed player actions, and the server uses it to check and send them.

## How a player action travels

1. The browser encrypts the amount bound to the player's relayer address and the target contract.
2. The player's wallet signs an EIP-712 `Action`. The signature covers the exact arguments, including the encrypted handle, plus a random nonce and a deadline.
3. The browser sends the result to the server as a `RelayRequest`, plain JSON with numbers as decimal strings.
4. On the server, `checkRelayRequest` refuses unknown actions, malformed arguments, expired or far-off deadlines and wrong signatures, then returns `{ to, data }` for the relayer to send.
5. The browser waits for the receipt and decrypts the amount that actually moved from the receipt's event.

A move larger than the balance moves 0 and does not revert, so `moved` is the only reliable answer to whether an action worked.

## Browser

```ts
import { createHoldings, parseDeployment, walletSigner, zamaFhe } from "@elemental/holdings";
import sepolia from "<repo>/deployments/sepolia.json";

const holdings = createHoldings({
  deployment: parseDeployment(sepolia),
  player: walletSigner(walletClient, playerAddress), // Privy embedded wallet
  relayer: assignedRelayerAddress,
  fhe: zamaFhe(sdk), // a ZamaSDK from @zama-fhe/sdk 3.9.x
  client: publicClient, // viem PublicClient
  relay: (request) => postToServer(request), // resolves with the tx hash
});

await holdings.grantPermit(); // one signature covering all three contracts
await holdings.allowOperator("chroma", deployment.notes, until); // once, at sign-in
const { moved } = await holdings.pay(to, 250n);
await holdings.bank(400n);
await holdings.giveItem(to, "shard_ignis", 3n);
const { noteId } = await holdings.issueNote(200n);
await holdings.purse(); await holdings.banked(); await holdings.itemCount("shard_ignis");
```

## Server

```ts
import { checkRelayRequest, parseDeployment, RelayRejected } from "@elemental/holdings";

const call = await checkRelayRequest(deployment, request, { client: publicClient });
// send `call` from the player's relayer key, with fees set explicitly, then return the hash
```

Pass `client` to accept smart-account (ERC-1271) signatures. Without it, only plain-key signatures pass.

## Items

An item's on-chain id is `uint256(keccak256(key))`, where `key` is the game's item id string (`itemId("shard_ignis")`). `parseCatalogue` reads `deployments/items.json`, which holds each item's base price and taxable flag.

## Build and test

```sh
npm install --legacy-peer-deps
npm run build # emits dist/
cd .. && npm test # builds this package, then runs the Hardhat suite, including test/holdings.ts
```
