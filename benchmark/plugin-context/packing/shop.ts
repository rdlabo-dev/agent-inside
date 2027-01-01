import { packingRequest } from './rules.ts';

// A shipping case can be different from a gift box, even for the same SKU.
export function shopRequest(question: string, box: number | null, shippingCase: number | null) {
  const local = /^([A-Z])、箱に詰めたら何ケース分？$/u.exec(question);
  if (!local?.[1]) return packingRequest(question, box);
  if (shippingCase === null || !Number.isSafeInteger(shippingCase) || shippingCase < 1) return;
  return { sku: local[1], size: shippingCase };
}
