export const invoiceRates=[4,5,10,22];

export function invoiceTotals(items) {
  const taxableByRate=new Map();
  for(const {quantity,unitCents,rate} of items) {
    taxableByRate.set(rate,(taxableByRate.get(rate)||0)+quantity*unitCents);
  }
  let net=0, tax=0;
  for(const [rate,taxable] of taxableByRate) {
    net+=taxable;
    tax+=Math.floor((taxable*rate+50)/100);
  }
  return {net,tax,gross:net+tax};
}
