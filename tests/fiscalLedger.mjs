import assert from "node:assert/strict";
import { deserializeWorld, serializeWorld } from "../src/core/serialize.js";
import { createPopulatedFixture } from "./populatedFixture.mjs";
import { setTaxPolicy, stepWorld, takeCityLoan } from "../src/sim/systems.js";

const world = createPopulatedFixture();
setTaxPolicy(world, 14, 3);
assert.equal(world.city.propertyTaxMillage, 14);
assert.equal(world.city.salesTaxRate, 3);
assert.equal(world.city.taxRate, .014);
assert.equal(world.city.commerceTaxRate, .03);

stepWorld(world, 30);
assert.ok(world.city.lastMonthPropertyTax > 0, "Occupied taxable property did not produce property-tax receipts");
assert.ok(world.city.lastMonthSalesTax > 0, "Commercial taxable sales did not produce local sales-tax receipts");
assert.ok(Object.values(world.buildings).some((building) => building.assessedValue > 0 && building.propertyTaxBill > 0), "Completed properties were not assessed");

const loan = takeCityLoan(world, "civic-starter");
assert.equal(loan.changed, true);
const activeLoan = world.city.loans.at(-1);
assert.ok(activeLoan.financingType && activeLoan.securityPledge && activeLoan.useOfProceeds);
assert.ok(activeLoan.defaultRate > activeLoan.annualRate);

const loaded = deserializeWorld(serializeWorld(world));
assert.equal(loaded.city.propertyTaxMillage, 14);
assert.equal(loaded.city.salesTaxRate, 3);
assert.equal(loaded.city.loans.at(-1).securityPledge, activeLoan.securityPledge);
console.log(JSON.stringify({ propertyTax: world.city.lastMonthPropertyTax, salesTax: world.city.lastMonthSalesTax, loan: activeLoan.financingType }));
