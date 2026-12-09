import { expect } from "chai";
import { ethers } from "hardhat";
import { defineCatalogue, itemId, loadCatalogue } from "../scripts/lib/items";

describe("item catalogue", function () {
  it("defines every item once, at its price and flag, and refuses a mismatch", async function () {
    const [admin] = await ethers.getSigners();
    const carried = await (await ethers.getContractFactory("Carried")).deploy(admin.address);
    const items = await (await ethers.getContractFactory("Items")).deploy(admin.address, await carried.getAddress());
    const address = await items.getAddress();
    const catalogue = loadCatalogue();

    await defineCatalogue(address, admin, catalogue);
    for (const it of catalogue) {
      const info = await items.itemInfo(it.id);
      expect([info.defined, info.basePrice, info.taxable]).to.deep.equal([true, it.basePrice, it.taxable]);
    }
    const shard = await items.itemInfo(itemId("shard_ignis"));
    expect([shard.basePrice, shard.taxable]).to.deep.equal([10n, true]);

    await defineCatalogue(address, admin, catalogue); // rerun changes nothing
    const changed = catalogue.map((it) => (it.key === "potion" ? { ...it, basePrice: 21n } : it));
    let error = "";
    try { await defineCatalogue(address, admin, changed); } catch (e: any) { error = e.message; }
    expect(error).to.match(/potion is on chain at 20/);
  });
});
