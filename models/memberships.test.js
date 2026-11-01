const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MEMBERSHIP_TIERS,
  getUserSubscriptionStatus,
  calculateMembershipDiscount,
  calculateOrderBreakdown,
  calculateGamerPoints,
} = require('../models/economy');

test('GP ratio: 10 GP per 4 Bs spent', () => {
  assert.equal(calculateGamerPoints(4), 10);
  assert.equal(calculateGamerPoints(8), 20);
  assert.equal(calculateGamerPoints(20), 50);
  assert.equal(calculateGamerPoints(40), 100);
});

test('getUserSubscriptionStatus correctly calculates active and daysLeft', () => {
  const inactiveUser = { nick: 'player1' };
  const status1 = getUserSubscriptionStatus(inactiveUser);
  assert.equal(status1.active, false);
  assert.equal(status1.isExpiringSoon, false);

  const future10Days = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString();
  const goldUser = {
    nick: 'goldPlayer',
    subscription: { tier: 'gold', active: true, expiresAt: future10Days },
  };
  const status2 = getUserSubscriptionStatus(goldUser);
  assert.equal(status2.active, true);
  assert.equal(status2.tier, 'gold');
  assert.equal(status2.daysLeft, 10);
  assert.equal(status2.isExpiringSoon, false);

  const future3Days = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000).toISOString();
  const expiringUser = {
    nick: 'expiringPlayer',
    subscription: { tier: 'diamond', active: true, expiresAt: future3Days },
  };
  const status3 = getUserSubscriptionStatus(expiringUser);
  assert.equal(status3.active, true);
  assert.equal(status3.tier, 'diamond');
  assert.equal(status3.daysLeft, 3);
  assert.equal(status3.isExpiringSoon, true); // Automatic notification 5 days before
});

test('calculateMembershipDiscount respects Free Fire pass rules and regular games', () => {
  const future = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
  const goldUser = { subscription: { tier: 'gold', active: true, expiresAt: future } };
  const diamondUser = { subscription: { tier: 'diamond', active: true, expiresAt: future } };

  // Regular products (Crunchyroll, Minecraft, Roblox, etc.)
  assert.equal(calculateMembershipDiscount(goldUser, 'crunchyroll', 'streaming'), 5.0);
  assert.equal(calculateMembershipDiscount(diamondUser, 'crunchyroll', 'streaming'), 8.0);
  assert.equal(calculateMembershipDiscount(goldUser, 'minecraft', 'currency'), 5.0);
  assert.equal(calculateMembershipDiscount(diamondUser, 'minecraft', 'currency'), 8.0);

  // Free Fire diamonds (currency): 1 Bs for Gold, 2 Bs for Diamond
  assert.equal(calculateMembershipDiscount(goldUser, 'free-fire', 'currency'), 1.0);
  assert.equal(calculateMembershipDiscount(diamondUser, 'free-fire', 'currency'), 2.0);

  // Free Fire pass: 0 Bs discount (el descuento en Free Fire es solo para diamantes)
  assert.equal(calculateMembershipDiscount(goldUser, 'free-fire', 'pass'), 0);
  assert.equal(calculateMembershipDiscount(diamondUser, 'free-fire', 'pass'), 0);
});

test('calculateOrderBreakdown applies membership discounts and GP multipliers', () => {
  const future = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
  const goldUser = { gamerPoints: 0, subscription: { tier: 'gold', active: true, expiresAt: future } };
  const diamondUser = { gamerPoints: 0, subscription: { tier: 'diamond', active: true, expiresAt: future } };

  // Netflix 45 Bs with Gold: 45 - 5 = 40 Bs. GP: 40/4 * 10 * 1.5 = 100 * 1.5 = 150 GP
  const breakdownGold = calculateOrderBreakdown({
    priceBs: 45,
    user: goldUser,
    productSlug: 'netflix',
    packageType: 'streaming',
  });
  assert.equal(breakdownGold.finalPriceBs, 40);
  assert.equal(breakdownGold.membershipDiscountBs, 5);
  assert.equal(breakdownGold.gpEarnedBase, 150);

  // Netflix 45 Bs with Diamond: 45 - 8 = 37 Bs. GP: floor((37/4)*10)*2.0 = floor(92.5)*2 = 92 * 2 = 184 GP
  const breakdownDiamond = calculateOrderBreakdown({
    priceBs: 45,
    user: diamondUser,
    productSlug: 'netflix',
    packageType: 'streaming',
  });
  assert.equal(breakdownDiamond.finalPriceBs, 37);
  assert.equal(breakdownDiamond.membershipDiscountBs, 8);
  assert.equal(breakdownDiamond.gpEarnedBase, 184);
});
