/** Catalog display helpers shared by the product list and product pages. */
import type { OptionGroup, OptionValue, Product } from '@contracts/index.js';
import { rm } from './useApi';

/** Lowest price a buyer can pay: an option's own price can undercut or exceed the base price. */
export function fromPrice(product: Product): { price: number; varies: boolean } {
  const prices = product.page.option_groups.flatMap((g) => (g.values ?? []).map((v) => v.price)).filter((x): x is number => x !== undefined);
  if (!prices.length) return { price: product.base_price, varies: false };
  return { price: Math.min(...prices), varies: new Set(prices).size > 1 };
}

export const priceText = (x: Product) => {
  const f = fromPrice(x);
  return `${f.varies ? 'from ' : ''}${rm(f.price)}`;
};

export const isBundle = (x: Product) => Boolean(x.components);

export const optionValues = (g: OptionGroup): OptionValue[] => g.values ?? g.slots?.[0]?.values ?? [];

export function valueText(v: OptionValue) {
  const name = v.label ?? v.id;
  if (v.price !== undefined) return `${name} · ${rm(v.price)}`;
  if (v.surcharge) return `${name} · +${rm(v.surcharge)}`;
  return name;
}
