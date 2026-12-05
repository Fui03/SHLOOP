# Validator and storefront fixtures

These are test fixtures, NOT agent input. Each file in `patches/` holds a candidate set of patches and the verdict the validator should return under `packs/<pack>/rules.json`:

- `expected.verdict` is one of pass, fail or needs_approval;
- `expected.violations` lists the rules that should fire.

Use them as unit tests for `validate()` and as inputs for `applyPatches()` while building the storefront.

They contain the scenario fixes, so keep them away from the Propose prompt and from the persona writer.
