export default {
  name: 'Update the cart total',
  broken: '$24.00',
  expected: '$48.00',
  async run(page) {
    await page.getByRole('button', { name: 'Increase quantity' }).click();
    const quantity = await page.getByLabel('Quantity', { exact: true }).innerText();
    if (quantity !== '2') throw new Error(`Expected 2 bags, got ${quantity}`);
    return page.getByLabel('Total', { exact: true }).innerText();
  },
};
