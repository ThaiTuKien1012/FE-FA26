# F11 API integration tracker

Overview V2 uses the contracts documented on BE dev at `5a3151d`. Analytics endpoint paths below are proposals for discussion. The Frontend currently sends no requests to them. Update this tracker in each F11 phase and confirm the deployed Backend revision before live acceptance testing.

## Existing API integrations

| Component | Purpose and fields | API | Status | Remaining verification |
| --- | --- | --- | --- | --- |
| `OverviewKpi` and `InventoryPriorities` | Current count of priority batches and preview with product ID, Push Day, optional expiry and remaining quantity | `GET /api/utility/expiry-push-batches` | REAL_API_CONNECTED | Confirm backend total with multiple pages, store-local Push Day boundary, no results, and both roles. |
| `InventoryPriorities` | Resolve each preview product ID to its display name | `GET /api/products/{id}` | REAL_API_CONNECTED | Verify up to five unique reads, Store isolation, missing product and partial failure without changing batch count. |
| `CurrentCampaign` | Active campaign ID, name, status, activation timestamp and applied layout role | `GET /api/storefront/active-layout` | REAL_API_CONNECTED | Verify active, ended, default, rollback and correct campaign preselection. |
| `SnapshotPanel` · Utility summary and Snapshot history | Read-only F03 READY snapshots using `snapshotId`, `rangeStart`, `rangeEnd`, `analysisDate`, `createdAt`, and `totalWeightedUtility`. Completed is inferred from READY. | `GET /api/dashboard/snapshot-utilities` | REAL_API_CONNECTED | Confirm global latest ordering, Store-local creation time, six decimals and true zero, server-side paging, selection retained on refresh, and 404 recovery for both Store roles. |
| `AdditionsPanel` and `BundleActivity` | Successful `BUNDLE_ADDED` events via `totalAddActions`, `totalAddedProductUnits`, `addActionsByOrigin.MINED/MANUAL` and `days[].date/addActionsByOrigin/addedProductUnits`, scoped by `from/to/timeZone/campaignId` | `GET /api/dashboard/bundle-additions` | REAL_API_CONNECTED | Verify both roles, 1/90-day inclusive windows, zero days, ended and missing campaigns, retry and refresh, plus actual recorded quantities after successful and partially fulfilled bundle adds. |
| `ReportsPanel`, `ReportSelection` and `ReportDetail` | Campaign selection and saved layout simulation with evaluated revisions, counts and rates | `GET /api/campaigns`, `GET /api/campaigns/{id}/reports`, `GET /api/campaign-reports/{id}` | REAL_API_CONNECTED | Verify refresh, missing campaign/report, zero vs null and read permissions. |

## Pending analytics

| Component or planned display | Purpose and fields needed | Proposed endpoint | Status | Work and tests at handoff |
| --- | --- | --- | --- | --- |
| `SalesKpis` · Total Revenue | Whole VND revenue for the inclusive date window, pending Backend confirmation of the source, payment recognition and refunds | PROPOSED `GET /api/dashboard/sales-analytics` | PENDING_BE_API | Confirm revenue/refund rules, precision, timezone and true zero vs unavailable. |
| `SalesKpis` · Paid Orders | Paid order count for the same inclusive dates | PROPOSED `GET /api/dashboard/sales-analytics` | PENDING_BE_API | Confirm paid status semantics and test cancelled orders, multiple items per order and Store isolation. |
| `SalesKpis` · Product Clicks | Product click count, date window and aggregation rules | PROPOSED `GET /api/dashboard/product-click-analytics` | PENDING_BE_API | Confirm event definition, duplicate handling and exclusion of impressions. |
| `RevenueOverview` · Daily Revenue | Store-local date and revenue in VND per day | PROPOSED `GET /api/dashboard/sales-analytics` | PENDING_BE_API | Confirm whether missing days mean zero and test out-of-order dates, negative adjustments, 90 days and tooltip display. |
| `TopSellingProducts` | Product ID, display name and units sold | PROPOSED `GET /api/dashboard/sales-analytics` | PENDING_BE_API | Confirm net/gross units, tie ordering and ranking based on paid orders. Test capped top five and empty periods. |
| `CurrentCampaign` · Revenue During Campaign | Campaign ID, deployment window and paid revenue in VND | PROPOSED `GET /api/dashboard/campaign-analytics` | PENDING_BE_API | Confirm attribution and campaign time boundaries. Test selection changes, active and ended campaigns and missing data. |
| `CurrentCampaign` · Paid Orders During Campaign | Campaign ID, deployment window and count of paid orders | PROPOSED `GET /api/dashboard/campaign-analytics` | PENDING_BE_API | Confirm attribution and exclusion of unpaid orders. Test zero vs unavailable. |
| Bundle revenue · deferred | Attributable revenue from completed purchases | No confirmed endpoint or attribution data | PENDING_BE_API | DEFERRED. No Backend change requested in this phase. Confirm attribution, payments and refunds before any future integration. |
| Product Performance · planned | Product ID, name, units sold, paid revenue and clicks, with the applicable scope | PROPOSED `GET /api/dashboard/product-performance` | PENDING_BE_API | Agree fields, filter dimensions, pagination and sorting. Test products with sales but no clicks, and missing names. |
| Revenue Comparison · planned | Actual paid revenue and explicit comparison windows, including any layout attribution | PROPOSED `GET /api/dashboard/campaign-analytics` | PENDING_BE_API | Agree eligible windows, attribution, denominators and treatment of incomplete windows. Test equal, zero and missing baselines without substituting simulation results. |
| `OverviewAnalytics` preview | Daily revenue, ranking, orders and clicks for screenshot and rendering tests | No endpoint | FIXTURE_TEST_ONLY | Keep fixtures under `tests/f11`; verify no fixture imports or fallback in the app. |

At integration, map versioned Backend responses into the UI model and attach requests to the dashboard refresh lifecycle. Test presets and custom ranges from 1 through 90 days in Asia/Ho_Chi_Minh, abort and stale-response protection, Store/role changes, errors and recovery, and verify that analytics date filters leave Current Campaign and Inventory Priorities untouched.
