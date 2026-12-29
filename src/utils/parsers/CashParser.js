import { ilsToUsd } from '../exchangeRates.js';

/**
 * Turns the hand-typed cash entries (written by electron/cash.js) into the
 * app's transaction shape: positive = given, negative = received.
 */
export class CashParser {
  async parse(content, source) {
    const { transactions } = JSON.parse(content);
    return transactions.map((e) => {
      const [y, m, d] = e.date.split('-');
      const date   = `${m}/${d}/${y}`;
      const amount = e.kind === 'income' ? -e.amount : e.amount;
      const isIls  = e.currency === 'ILS';
      return {
        id:             `cash-${e.id}`,
        cashId:         e.id,
        date,
        vendor:         e.name,
        originalVendor: e.name,
        amount:         isIls ? ilsToUsd(amount, date) : amount,
        ...(isIls ? { amountLocal: amount, localCurrency: 'ILS' } : {}),
        category:       e.kind === 'income' ? 'Income' : 'Donations',
        source,
        currency:       'USD',
      };
    });
  }
}
