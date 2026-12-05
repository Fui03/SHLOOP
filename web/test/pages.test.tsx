import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import overview from '@contracts/fixtures/overview.json';
import shopEvents from '@contracts/fixtures/shop-events.json';
import OverviewPage from '@/app/page';
import MorePage from '@/app/more/page';
import EnquiriesPage from '@/app/enquiries/page';
import ExperimentsPage from '@/app/experiments/page';
import ProductsPage from '@/app/products/page';
import { ProductDetail } from '@/app/products/ProductDetail';
import SuggestionsPage from '@/app/suggestions/page';
import { api } from '@/lib/api';
import { DEMO_PRODUCTS } from '@/lib/demo/catalog';
import { DEMO_DEMAND_GAPS, DEMO_PROPOSALS, DEMO_TOPICS } from '@/lib/demo/insights';
import { demoQuestionLog } from '@/lib/demo/questions';
import { DEMO_EXPERIMENTS, demoExperimentEvents } from '@/lib/demo/experiments';

afterEach(() => vi.restoreAllMocks());

describe('OverviewPage', () => {
  it('computes revenue, conversion and CTR from shopper events and catalog prices', async () => {
    vi.spyOn(api, 'shopEvents').mockResolvedValue(shopEvents as never);
    vi.spyOn(api, 'proposals').mockResolvedValue(DEMO_PROPOSALS);
    vi.spyOn(api, 'overview').mockResolvedValue(overview as never);
    vi.spyOn(api, 'topics').mockResolvedValue(DEMO_TOPICS);
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    render(<OverviewPage />);
    expect(await screen.findByText('Business overview')).toBeTruthy();
    // 1 buy of B01 at its catalog price RM89; 2 views, 2 clicks → CVR 50%, CTR 100%.
    expect(screen.getByText('RM89.00')).toBeTruthy();
    expect(screen.getAllByText('50.0%').length).toBeGreaterThan(0); // CVR tile (and the funnel's Bought step)
    expect(screen.getAllByText('100.0%').length).toBeGreaterThan(0);
    expect(screen.getByText('Ski pants')).toBeTruthy();
    // suggestions are one line each and link into the product page
    expect(screen.getByRole('link', { name: 'Thermal Duo (2 Warm tops)' }).getAttribute('href')).toBe('/products/B01');
    expect(screen.queryByText(/most often to black/)).toBeNull();
  });

  it('falls back to the server overview when raw events are not available', async () => {
    vi.spyOn(api, 'shopEvents').mockRejectedValue(new Error('404'));
    vi.spyOn(api, 'products').mockResolvedValue([]);
    vi.spyOn(api, 'proposals').mockResolvedValue([]);
    vi.spyOn(api, 'overview').mockResolvedValue(overview as never);
    render(<OverviewPage />);
    expect(await screen.findByText('3.1%')).toBeTruthy();
    expect(screen.getByText('42.0%')).toBeTruthy();
    expect(screen.getByText('1 Nov – 3 Nov')).toBeTruthy();
  });
});

describe('SuggestionsPage', () => {
  it('groups suggestions and shows the new bundle colour combinations', async () => {
    vi.spyOn(api, 'proposals').mockResolvedValue(DEMO_PROPOSALS);
    vi.spyOn(api, 'topics').mockResolvedValue(DEMO_TOPICS);
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    const approve = vi.spyOn(api, 'approve').mockResolvedValue({ ok: true });
    render(<SuggestionsPage />);
    expect(await screen.findByText('Needs your approval')).toBeTruthy();
    expect(screen.getByText('Heather grey + Heather grey · sold today')).toBeTruthy();
    expect(screen.getByText('Black + Black · new')).toBeTruthy();
    expect(screen.getByText(/not in the catalog for W14/)).toBeTruthy();
    fireEvent.click(screen.getAllByText('Approve and A/B test')[0]);
    expect(approve).toHaveBeenCalledWith('prop_b01_colour');
    expect(await screen.findByText(/A\/B test started/)).toBeTruthy();
  });
});

describe('ProductsPage', () => {
  it('lists products with only name, price and tags, linking to each product page', async () => {
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'topics').mockResolvedValue(DEMO_TOPICS);
    vi.spyOn(api, 'experiments').mockResolvedValue(DEMO_EXPERIMENTS);
    render(<ProductsPage />);
    const duo = await screen.findByText('Thermal Duo (2 Warm tops)');
    expect(duo.closest('a')?.getAttribute('href')).toBe('/products/B01');
    expect(screen.getAllByText('A/B test')).toHaveLength(1); // B02's running test
    expect(screen.queryByText(/Two Warm thermal crew tops/)).toBeNull(); // descriptions live on the product page
  });
});

describe('ProductDetail', () => {
  const mockAll = () => {
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'topics').mockResolvedValue(DEMO_TOPICS);
    vi.spyOn(api, 'proposals').mockResolvedValue(DEMO_PROPOSALS);
    vi.spyOn(api, 'experiments').mockResolvedValue(DEMO_EXPERIMENTS);
    vi.spyOn(api, 'experimentEvents').mockImplementation(async (id) => demoExperimentEvents(id));
  };

  it('shows the full description, options, questions and the running A/B test of a bundle', async () => {
    mockAll();
    render(<ProductDetail id="B02" />);
    expect(await screen.findByRole('heading', { name: 'Legs Warm Set (leggings + 2 pairs socks)' })).toBeTruthy();
    expect(screen.getByText(/Fleece-lined leggings with two pairs/)).toBeTruthy();
    expect(screen.getByText('● Under A/B test')).toBeTruthy();
    expect(screen.getByText('A/B test running')).toBeTruthy();
    expect(screen.getAllByText('Thermal Crew Socks (1 pair) · white').length).toBeGreaterThan(0);
    expect(screen.getByText('People who bought')).toBeTruthy();
    expect(screen.getByText('Wants to swap an item in the bundle')).toBeTruthy();
    expect(screen.getByText('AI suggestion')).toBeTruthy();
  });

  it('shows options with prices and the bundles a single item is sold in', async () => {
    mockAll();
    render(<ProductDetail id="W01" />);
    expect(await screen.findByText('Warm (0 to 10°C) · RM49.00')).toBeTruthy();
    expect(screen.getByText('Also sold in bundles')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Layer Duo (1 Warm + 1 Light top)' }).getAttribute('href')).toBe('/products/B03');
  });
});

describe('ExperimentsPage', () => {
  it('lists each test on one line: bundle, what changed, bought A vs B, result', async () => {
    vi.spyOn(api, 'experiments').mockResolvedValue(DEMO_EXPERIMENTS);
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'experimentEvents').mockImplementation(async (id) => demoExperimentEvents(id));
    render(<ExperimentsPage />);
    expect(await screen.findByText('Running now')).toBeTruthy();
    expect(screen.getByText('Thermal Crew Socks (1 pair): grey → white')).toBeTruthy();
    expect(screen.getByText('Version B won · now live')).toBeTruthy();
    expect(screen.getByText('Layer Duo (1 Warm + 1 Light top)').closest('a')?.getAttribute('href')).toBe('/experiments/exp_b03_light_black');
  });
});

describe('MorePage', () => {
  it('links each category to its questions and offers standalone products for new bundles', async () => {
    vi.spyOn(api, 'events').mockResolvedValue(demoQuestionLog());
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'overview').mockResolvedValue({ ...overview, demandGaps: DEMO_DEMAND_GAPS } as never);
    render(<MorePage />);

    const naming = within(await screen.findByRole('region', { name: 'Naming and description unclear' }));
    expect(naming.getByRole('link', { name: /^Thermal Crew Top/ }).getAttribute('href')).toBe('/enquiries#W01/product_name_misleading');
    const swaps = within(screen.getByRole('region', { name: 'Bundling options' }));
    expect(swaps.getByRole('link', { name: /^Thermal Duo/ }).getAttribute('href')).toBe('/enquiries#B01/bundle_swap');
    const standalone = within(screen.getByRole('region', { name: 'Single items to bundle' }));
    expect(standalone.getByRole('link', { name: /^Thermal Ankle Socks/ }).getAttribute('href')).toBe('/enquiries#W06/bundle_offer');
    expect(standalone.queryByRole('link', { name: /^Knit Beanie/ })).toBeNull();
    const demand = within(screen.getByRole('region', { name: 'Demand gaps' }));
    expect(demand.getByRole('link', { name: /^Ski pants/ }).getAttribute('href')).toContain('/enquiries#store/item_not_found/');
  });

  it('links raw demand requests when the overview has no grouped demand gaps', async () => {
    vi.spyOn(api, 'events').mockResolvedValue(demoQuestionLog());
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'overview').mockResolvedValue({ ...overview, demandGaps: [] } as never);
    render(<MorePage />);

    const demand = within(await screen.findByRole('region', { name: 'Demand gaps' }));
    expect(demand.getByRole('link', { name: /^Sell snow boots/ }).getAttribute('href')).toContain('/enquiries#store/item_not_found/');
  });
});

describe('EnquiriesPage', () => {
  afterEach(() => { window.location.hash = ''; });

  it('honours a linked question topic and supports clearing it', async () => {
    window.location.hash = 'B01/bundle_swap';
    vi.spyOn(api, 'events').mockResolvedValue(demoQuestionLog());
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'proposals').mockResolvedValue(DEMO_PROPOSALS);
    render(<EnquiriesPage />);

    expect(await screen.findByText('Can I get one grey and one beige in the Thermal Duo?')).toBeTruthy();
    expect(screen.queryByText('“Duo” means two different colours right?')).toBeNull();
    expect(screen.getByRole('tab', { name: /Wants to swap an item/ }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: /All topics/ }));
    expect(screen.getByText('“Duo” means two different colours right?')).toBeTruthy();
  });

  it('lists every product and bundle, then every question of one, grouped by topic', async () => {
    vi.spyOn(api, 'events').mockResolvedValue(demoQuestionLog());
    vi.spyOn(api, 'products').mockResolvedValue(DEMO_PRODUCTS);
    vi.spyOn(api, 'proposals').mockResolvedValue(DEMO_PROPOSALS);
    render(<EnquiriesPage />);
    expect(await screen.findByText('Buyer questions')).toBeTruthy();
    // 18 products + the whole-store tile, bundles and single items alike.
    expect(screen.getAllByText('View all questions →').length).toBeGreaterThan(10);
    expect(screen.getByText('Fleece Neck Warmer')).toBeTruthy();

    fireEvent.click(screen.getByText('Bundles'));
    expect(screen.queryByText('Fleece Neck Warmer')).toBeNull();

    fireEvent.click(screen.getByText('Thermal Duo (2 Warm tops)'));
    expect(await screen.findByText('All topics (19)')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Wants to swap an item in the bundle' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Name is unclear' })).toBeTruthy();
    expect(screen.getByText('Boleh tukar satu top jadi hitam?')).toBeTruthy();
    expect(screen.getByText(/has a suggestion for this bundle/)).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Name is unclear (4)' }));
    expect(screen.queryByText('Boleh tukar satu top jadi hitam?')).toBeNull();
    expect(screen.getByText('“Duo” means two different colours right?')).toBeTruthy();
  });
});
