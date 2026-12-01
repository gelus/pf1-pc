import { expect, test } from '@playwright/test';

const item = (id: string, name: string, weight: number, extra: any = {}) => ({
  id, name, type: 'other', weight, quantity: 1, equipped: false, carried: true, slot: 'slotless',
  cost: {pp: 0, gp: 0, sp: 0, cp: 0}, description: '', features: [], ...extra,
});

const character = {
  id: 'item-picker-e2e',
  name: 'Shopping Sally',
  classLevels: [],
  race: {
    name: 'Human', subtype: 'Humanoid (human)',
    features: [{id: 'racial-stats', name: 'racial-stats', adjustments: {size: {value: 4, mode: 'set'}, 'speed.land': {value: 30, mode: 'set'}, languages: 'Common'}}],
  },
  abilityScores: {str: 14, dex: 12, con: 10, int: 10, wis: 10, cha: 10},
  feats: [], conditions: [],
  wealth: {pp: 0, gp: 10000, sp: 0, cp: 0},
  inventory: [item('pack', 'Backpack', 2, {container: {}})],
  places: [],
};

// the inventory's From the library: a longsword put together as +1 flaming, its price told before it is taken, taken into
// the backpack, then paid for by the player's Pay (taking it never pays)
test('takes a magic weapon from the library into a container, and pays for it only when asked', async ({ page }) => {
  await page.setViewportSize({width: 1400, height: 1400});
  await page.goto('/');
  await page.evaluate(char => {
    localStorage.setItem('characters', JSON.stringify([char.id]));
    localStorage.setItem('character-' + char.id, JSON.stringify(char));
  }, character);
  await page.goto('/item-picker-e2e');
  await page.locator('.sheet-tabs .tab-equipment').click();
  await page.locator('.from-library').click();
  await page.getByRole('button', {name: 'Weapons', exact: true}).click();
  await page.locator('.picker__search').fill('longsword');
  await page.locator('.picker__row', {hasText: /^\s*Longsword/}).first().click();
  await page.locator('.build-enhancement').selectOption({label: '+1'});
  await page.locator('.build-ability').selectOption({label: 'Flaming'});
  await expect(page.locator('.item-preview')).toContainText('+1 flaming longsword');
  await expect(page.locator('.item-price')).toHaveText('8315 gp');
  await page.locator('.panel__detail .item-where').selectOption({label: 'Backpack'});
  await page.locator('.take-item').click();
  await expect(page.locator('.item-result')).toContainText('to Backpack');
  await page.screenshot({path: process.env['SHOT'] || 'test-results/item-picker.png'});
  // nothing paid until Pay
  let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('character-item-picker-e2e')!));
  expect(saved.wealth.gp).toBe(10000);
  expect(saved.inventory.find((i: any) => i.name === '+1 flaming longsword').in).toBe('pack');
  await page.locator('.pay-item').click();
  await expect(page.locator('.panel__actions')).toContainText('paid');
  saved = await page.evaluate(() => JSON.parse(localStorage.getItem('character-item-picker-e2e')!));
  expect(saved.wealth.gp).toBe(10000 - 8315);
});

// a wand of a spell of the library, priced by the Core Rulebook's tables, taken to a place the character keeps things
test('takes a wand of a spell to a place', async ({ page }) => {
  await page.setViewportSize({width: 1400, height: 1400});
  await page.goto('/');
  await page.evaluate(char => {
    localStorage.setItem('characters', JSON.stringify([char.id]));
    localStorage.setItem('character-' + char.id, JSON.stringify({...char, places: [{id: 'inn', name: 'The Inn'}]}));
  }, character);
  await page.goto('/item-picker-e2e');
  await page.locator('.sheet-tabs .tab-equipment').click();
  await page.locator('.from-library').click();
  await page.locator('.mode-spell').click();
  await page.locator('.spell-search').fill('cure light wounds');
  await page.locator('.spell-rows a', {hasText: /^Cure Light Wounds$/}).click();
  await page.locator('.spell-kind').selectOption('wand');
  await expect(page.locator('.item-price')).toHaveText('750 gp');
  await page.locator('.spell-item select').last().selectOption({label: 'The Inn'});
  await page.locator('.take-spell-item').click();
  await expect(page.locator('.item-result')).toContainText('to The Inn');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('character-item-picker-e2e')!));
  const wand = saved.inventory.find((i: any) => /wand of cure light wounds/i.test(i.name));
  expect(wand.in).toBe('inn');
  expect(wand.casts.charges.total).toBe(50);
  expect(saved.wealth.gp).toBe(10000);
});

// armor with an add-on enchanted as a weapon of its own: a chain shirt's +1 armor spikes
test('puts +1 spikes on a chain shirt, priced as a weapon apart from the armor', async ({ page }) => {
  await page.setViewportSize({width: 1400, height: 1400});
  await page.goto('/');
  await page.evaluate(char => {
    localStorage.setItem('characters', JSON.stringify([char.id]));
    localStorage.setItem('character-' + char.id, JSON.stringify(char));
  }, character);
  await page.goto('/item-picker-e2e');
  await page.locator('.sheet-tabs .tab-equipment').click();
  await page.locator('.from-library').click();
  await page.getByRole('button', {name: 'Armor', exact: true}).click();
  await page.locator('.picker__search').fill('chain shirt');
  await page.locator('.picker__row', {hasText: /^\s*Chain shirt/}).first().click();
  // 100 gp, the spikes 50
  await page.locator('.build-add-on').selectOption({label: 'Spiked armor'});
  await expect(page.locator('.item-price')).toHaveText('150 gp');
  // +1 spikes: masterwork 300 and 2,000
  await page.locator('.add-on-enhancement').selectOption({label: '+1'});
  await expect(page.locator('.item-price')).toHaveText('2450 gp');
  await page.locator('.take-item').click();
  await expect(page.locator('.item-result')).toContainText('added');
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('character-item-picker-e2e')!));
  const shirt = saved.inventory.find((i: any) => /chain shirt/i.test(i.name));
  expect(shirt.parts.extras).toEqual([{id: 'item/weapon/spiked-armor', enhancement: 1}]);
});
