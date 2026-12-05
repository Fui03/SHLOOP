/**
 * Demo catalog for `npm run dev:web:fixtures`: the winter shop's 18 products from the team's database doc.
 * Ids, names, categories and prices follow that doc; W01's warmth grades follow the contracts fixture.
 * Not loaded from data/ (the web app never reads it).
 */
import type { OptionGroup, OptionValue, Product } from '@contracts/index.js';

const SIZES = ['XS', 'S', 'M', 'L', 'XL', 'XXL'];
const ids = (xs: string[]): OptionValue[] => xs.map((id) => ({ id }));

const size = (values = SIZES, label = 'Size'): OptionGroup =>
  ({ id: 'size', label, type: 'single', required: true, default: null, values: ids(values) });
const colour = (values: string[], dflt = values[0]): OptionGroup =>
  ({ id: 'colour', label: 'Colour', type: 'single', required: true, default: dflt, values: ids(values) });

function product(
  id: string, name: string, category: string, base_price: number, description: string,
  option_groups: OptionGroup[], extra: Partial<Product> = {},
): Product {
  return {
    id, name, category, base_price, slug: id.toLowerCase(), status: 'active', attributes: {},
    page: { title: name, description, option_groups, info_blocks: [], faq: [] },
    ...extra,
  };
}

const slot = (slot: string, product_id: string, colour?: string, grade?: string) => ({ slot, product_id, colour, grade });

export const DEMO_PRODUCTS: Product[] = [
  product('B01', 'Thermal Duo (2 Warm tops)', 'Bundles & Sets', 89,
    'Two Warm thermal crew tops in heather grey. One for wearing, one for washing.',
    [size(SIZES, 'Size (both tops)')],
    { components: { kind: 'slots', label: 'Tops', count: 2, slots: [slot('top_1', 'W01', 'grey', 'warm'), slot('top_2', 'W01', 'grey', 'warm')], item_total_if_bought_separately: 98 } }),
  product('B02', 'Legs Warm Set (leggings + 2 pairs socks)', 'Bundles & Sets', 69,
    'Fleece-lined leggings with two pairs of thermal crew socks.',
    [size(SIZES, 'Leggings size')],
    { components: { kind: 'slots', label: 'Items', count: 3, slots: [slot('leggings', 'W04', 'black'), slot('socks_1', 'W07', 'black'), slot('socks_2', 'W07', 'grey')], item_total_if_bought_separately: 83 } }),
  product('B03', 'Layer Duo (1 Warm + 1 Light top)', 'Bundles & Sets', 79,
    'One Warm and one Light thermal crew top, for days that swing between cold and mild.',
    [size(SIZES, 'Size (both tops)')],
    { components: { kind: 'slots', label: 'Tops', count: 2, slots: [slot('top_warm', 'W01', 'black', 'warm'), slot('top_light', 'W01', 'grey', 'light')], item_total_if_bought_separately: 88 } }),
  product('B04', 'Head-to-Toe Winter Set', 'Bundles & Sets', 199,
    'Everything for a first winter trip: top, leggings, socks, beanie, gloves and neck warmer.',
    [size(SIZES, 'Clothing size')],
    { components: { kind: 'slots', label: 'Items', count: 6, slots: [slot('top', 'W01', 'black', 'warm'), slot('leggings', 'W04', 'black'), slot('socks', 'W07', 'black'), slot('beanie', 'W09', 'black'), slot('gloves', 'W10', 'black'), slot('neck', 'W11', 'black')], item_total_if_bought_separately: 204 } }),
  product('W01', 'Thermal Crew Top', 'Thermal Tops', 39,
    'Everyday base layer. Soft, stretchy and snug so it traps warm air.',
    [
      { id: 'grade', label: 'Warmth', type: 'single', required: true, default: 'warm', values: [
        { id: 'light', label: 'Light (10 to 15°C)', price: 39 },
        { id: 'warm', label: 'Warm (0 to 10°C)', price: 49 },
        { id: 'extra', label: 'Extra Warm (-10 to 0°C)', price: 65 },
        { id: 'ultra', label: 'Ultra Warm (below -10°C)', price: 79 },
      ] },
      colour(['black', 'grey', 'beige', 'navy', 'white']),
      size(),
    ]),
  product('W02', 'Thermal Turtleneck', 'Thermal Tops', 55, 'High-neck thermal top for windy days.',
    [colour(['black', 'grey', 'navy']), size()]),
  product('W03', 'Long Thermal Top (hip-length, thumb holes)', 'More', 59, 'Hip-length thermal with thumb holes that keep sleeves in place.',
    [colour(['black', 'grey']), size()]),
  product('W04', 'Fleece-lined Leggings', 'Leggings & Bottoms', 49, 'Brushed fleece inside, snug fit.',
    [{ id: 'length', label: 'Length', type: 'single', required: true, default: 'full', values: [{ id: 'full', label: 'Full length' }, { id: 'ankle', label: 'Ankle length' }] },
      colour(['black', 'grey']), size()]),
  product('W05', "Men's Thermal Long Johns", 'Leggings & Bottoms', 49, 'Thermal bottoms to wear under jeans or ski pants.',
    [colour(['black', 'navy']), size(['S', 'M', 'L', 'XL', 'XXL'])]),
  product('W06', 'Thermal Ankle Socks (1 pair)', 'Socks & Accessories', 15, 'Low-cut thermal socks.',
    [colour(['black', 'grey', 'beige']), size(['S (35–38)', 'M (39–42)', 'L (43–46)'], 'Shoe size')]),
  product('W07', 'Thermal Crew Socks (1 pair)', 'Socks & Accessories', 17, 'Mid-calf thermal socks.',
    [colour(['black', 'grey', 'white']), size(['S (35–38)', 'M (39–42)', 'L (43–46)'], 'Shoe size')]),
  product('W08', 'Thermal Knee-High Socks (1 pair)', 'Socks & Accessories', 20, 'Knee-high thermal socks for boots.',
    [colour(['black', 'grey']), size(['S (35–38)', 'M (39–42)', 'L (43–46)'], 'Shoe size')]),
  product('W09', 'Knit Beanie', 'Socks & Accessories', 29, 'Double-layer knit beanie.',
    [colour(['black', 'grey', 'beige', 'navy'])]),
  product('W10', 'Touchscreen Gloves', 'Socks & Accessories', 35, 'Knit gloves with touchscreen fingertips.',
    [colour(['black', 'grey']), size(['S', 'M', 'L'])]),
  product('W11', 'Fleece Neck Warmer', 'Socks & Accessories', 25, 'Fleece tube that pulls up over the nose.',
    [colour(['black', 'grey'])]),
  product('W12', 'Hand Warmer Packs (10 pairs)', 'Socks & Accessories', 22, 'Single-use air-activated hand warmers.', []),
  product('W13', 'Fleece Jacket (mid layer)', 'Jackets', 129, 'Mid layer to wear between a thermal and a shell.',
    [colour(['black', 'navy', 'olive']), size()]),
  product('W14', 'Packable Down Jacket', 'Jackets', 289, 'Light down jacket that packs into its own pocket.',
    [{ id: 'version', label: 'Version', type: 'single', required: true, default: 'hooded', values: [{ id: 'hooded', label: 'Hooded' }, { id: 'collar', label: 'Stand collar' }] },
      colour(['black', 'navy']), size()]),
];
