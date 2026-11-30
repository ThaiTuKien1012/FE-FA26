# Cold-start storefront sections and "no transaction data" guidance

## Storefront (F09, backend PR #59)
`GET /api/storefront/{slug}/home` returns `highlights: [{ key: PUSH_PRIORITY | SEASONAL | NEW_ARRIVALS, products }]` only with `fallbackType = DEFAULT_CATALOG`. A missing field is `[]`.

- **Where:** the Store page (`#shop-highlights`) and the customer home (`#fm-highlights`), above the catalogue. Source: [`customerHighlights.ts`](../src/features/customer/customerHighlights.ts), [`CustomerHighlights.tsx`](../src/features/customer/components/CustomerHighlights.tsx).
- **Titles and order (fixed, the response order is ignored):** "Ưu tiên bán hôm nay", "Theo mùa", "Sản phẩm mới". Empty sections are omitted.
- **Deduplication:** a product is shown only in the first section it belongs to (in that order); at most 8 per section. On the home the Stores' sections are merged per key (interleaved by Store, at most 8); the same product ID in two Stores stays, because the key is Store + product.
- **Cards:** the existing product card and cart flow (versioned `If-Match` cart on the Store page; the home opens the product in its Store). No discount or price-cut label.
- **An active campaign shows no highlights** (the backend sends `[]`; the page also ignores the field when `fallbackType` is not `DEFAULT_CATALOG`).

## Merchandising guidance (English)
One mapping in [`src/features/guidance/`](../src/features/guidance): the text "This store has no transaction data yet. Import sales transactions to start." and, for a Store Admin, an "Import transactions" button to the F04 import (`/store/transactions/import`). A Merchandiser sees the text and "A Store Admin can import the transactions." (only a Store Admin can import).

It replaces these messages:

| Screen | Message replaced | Trigger |
|---|---|---|
| F03 Preview / Snapshots | backend 400 "No eligible transaction items in the selected range"; the empty matrix message of the Preview | the 400 text, or an empty matrix plus an empty F04 transaction list |
| F05 | "No READY snapshots found" (Merchandiser), "No analyses have been recorded for this store yet." (Store Admin) | empty list plus an empty F04 transaction list |
| F06 | "No saved analyses are available for your Store." | same |
| F07/F08 | create-campaign 400 "A campaign requires a nonempty READY utility snapshot"; "No ready snapshot is available…" | the 400 text, or no snapshot plus an empty F04 transaction list |
| F11 | "No READY snapshots on this page." (first page, no snapshot filter) | empty list plus an empty F04 transaction list |

The F04 check (`GET /api/transactions?pageSize=1`) runs only when one of those empty states is shown, and claims nothing when it fails or while it loads. Real backend note: for a Store without transactions `POST /api/utility/preview` answers 200 with an empty matrix; the 400 above comes from snapshot/campaign creation.

## Tests
Vitest: `tests/vitest/customer-highlights.test.ts`, `tests/vitest/no-transaction-data.test.ts`. Browser (fixtures): `customer-home` (home and Store sections, dedupe, order, no discount labels, missing field), `customer-resume` (add from a highlight card, stale-version conflict then success), `f03`, `f05`, `f06`, `f07`, `f11` (each guidance state, with and without transactions).
