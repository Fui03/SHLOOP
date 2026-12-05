# Merchant dashboard colours: research and choice

**Decision:** a neutral light base, a deep navy frame, one blue accent, and a small set of reserved status colours.
Charts use blue first and orange second. All the tokens are in `app/globals.css`.

## The palette

| Role | Token | Hex | Used for | Contrast |
|---|---|---|---|---|
| Page background | `--bg` | `#f5f6f8` | Behind cards | n/a |
| Card surface | `--panel` | `#ffffff` | Cards, tables, chart surface | n/a |
| Frame | `--nav-bg` | `#1e2a44` | Sidebar | nav text 9.3:1 |
| Text | `--text` | `#1b2333` | Body text, numbers | 15.7:1 on white |
| Secondary text | `--muted` | `#5b6474` | Labels, captions | 6.0:1 on white, 5.5:1 on `--bg` |
| Accent | `--accent` | `#2563eb` | Primary buttons, links, active nav, the main chart series | 5.2:1 (white on it, and it on white) |
| Chart series 2 | `--series-2` | `#e8710a` | The second series when two are compared (for example A/B arms) | 3.1:1 (passes the 3:1 rule for graphics) |
| Good | `--good` | `#15803d` | ▲ rising metric, "approved" | 5.0:1 |
| Warning | `--warn` | `#b45309` | "Needs your approval", "N asked" | 4.6:1 on its tint |
| Critical | `--bad` | `#b3261e` | ▼ falling metric, blocked suggestions, errors | 6.5:1 |

All text pairs pass WCAG AA (4.5:1) and all chart marks pass 3:1. The blue + orange chart pair passed a
colour-vision-deficiency check: the worst-case difference was ΔE 32 (protanopia), and 8 is the target.

## Why these colours

1. **A neutral base keeps the merchant's own content in front.** Merchant admins such as Shopify Polaris use colour
   for meaning, not decoration. The brand colour marks the main action, and warning and critical colours are kept for
   things the merchant has to act on. If every element is coloured, nothing stands out. This dashboard follows the same
   rule: grey and white surfaces, with colour only where it says something.
2. **Blue for the accent, because shoppers and merchants read it as trustworthy.** In a 2025 Adobe Express survey,
   54% of consumers named blue the most trusted brand colour (black was second at 44%). Banks and payment tools use
   blue for the same reason, and this page shows money. Treat this as a design convention, not a law: colour-psychology
   findings come mostly from surveys, not controlled A/B tests.
3. **A dark navy sidebar with a light content area.** This is the most common admin layout. The dark frame separates
   the navigation from the data without competing with it, and the navy is a darker shade of the accent hue, so the
   two colours read as one family. It also matches the navy header in the team's product table.
4. **Blue + orange for charts, never red + green.** Accessibility guides from the UK Government Analysis Function, the
   EU data-visualisation guide and Tableau all warn against red/green traffic-light encoding, because it is the pair
   colour-blind readers confuse most often. Tableau's blue/orange default is cited as the safest two-colour scheme.
   We keep to at most four series per chart.
5. **Status colours never appear on their own.** A rise is "▲ 12%" in green and a fall is "▼ 4%" in red, so the arrow
   and the number carry the meaning even in greyscale. Suggestion cards carry a text label ("Needs your approval") as
   well as their coloured edge. WCAG asks for exactly this: colour must never be the only signal.

## Rules for new pages

- Use the tokens; don't add raw hex values in route CSS.
- `--accent` is for the one main action or series on a screen. Don't use it for decoration.
- `--good`, `--warn` and `--bad` are status only. Never use them as chart series 3 or 4, and always pair them with
  an icon or a word.
- A third or fourth chart series needs a palette check first (`dataviz` skill validator), not a guessed hue.
- Not done yet: a dark theme. It needs its own steps validated against a dark surface, not an automatic inversion.

## Sources

- Shopify Polaris, colour roles and usage: https://polaris.shopify.com/design/colors/palettes-and-roles · https://polaris.shopify.com/design/colors/using-color
- AdminLTE, admin dashboard colour schemes: https://adminlte.io/blog/best-admin-dashboard-color-schemes/
- Adobe Express, colour combinations that build trust (2025 survey): https://www.adobe.com/express/learn/blog/best-color-combinations-that-build-trust
- Practical Ecommerce, colour psychology and ecommerce: https://www.practicalecommerce.com/color-psychology-and-ecommerce-2
- Shopify, colour psychology: https://www.shopify.com/blog/color-psychology
- UK Government Analysis Function, colours in charts: https://analysisfunction.civilservice.gov.uk/policy-store/data-visualisation-colours-in-charts
- EU data-visualisation guide, accessible colour palettes: https://data.europa.eu/apps/data-visualisation-guide/accessible-colour-palettes
- Built In / Tableau, colour accessibility for data viz: https://builtin.com/data-science/dataviz-color-tableau
- Smashing Magazine, accessibility standards and chart design: https://smashingmagazine.com/2024/02/accessibility-standards-empower-better-chart-visual-design
