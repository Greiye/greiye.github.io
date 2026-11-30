# Wishlist

Static, responsive wishlist app (`/wishlist/`). No build step. Data lives in the browser by default and can be pointed at a finances-app backend in **Settings → Storage**.

## Features

- Paste item names (single line, list, or markdown table) into the add box or the **Paste** dialog.
- **Scan online** (toolbar = all wanted items, ↻ on a row = one item) replaces name, image, retail price and product link with current online data.
- **Press and hold** the purchased checkbox for 0.5 s to record a purchase (timestamped; price paid defaults to retail and gets focus for editing). Hold again to unmark (with undo).
- Totals: *Total wishlist cost* (sum of retail prices) | *Total paid* (sum paid on purchased items).
- Purchased table with retail / paid / saved per item and totals.
- *Wants patterns*: spend by month, weekday, time of day, wish→purchase delay, price range, discount rate, impulse buys, stale wishes.
- Export JSON / CSV / Markdown, import JSON, copy as markdown table.

## Data schema (`WishItem`)

| field | type | notes |
|---|---|---|
| `id` | string (UUID) | client-generated, stable |
| `name` | string | |
| `image` | string (URL) | `""` if none |
| `retailPrice` | number \| null | in the configured currency |
| `pricePaid` | number \| null | set when purchased |
| `addedAt` | ISO-8601 string | |
| `purchased` | boolean | |
| `purchasedAt` | ISO-8601 string \| null | |
| `url` | string | product page from scan / paste |
| `scannedAt` | ISO-8601 string \| null | last successful online scan |
| `updatedAt` | ISO-8601 string | last local edit — use for conflict resolution |

## REST contract (Storage → Finances app backend)

Base URL is configurable, e.g. `https://finances.example.com/api/wishlist`. Optional `Authorization: Bearer <token>`. The backend must send CORS headers for `https://greiye.github.io`.

| method | path | body | response |
|---|---|---|---|
| `GET` | `/items` | — | `WishItem[]` or `{ "items": WishItem[] }` |
| `PUT` | `/items/{id}` | `WishItem` | any 2xx (upsert) |
| `DELETE` | `/items/{id}` | — | any 2xx |
| `PUT` | `/items` | `WishItem[]` | any 2xx (bulk replace; used on import and first upload) |
| `POST` | `/lookup` | `{ name, retailPrice, imageUrl, productUrl, region, currency }` | `{ name, retailPrice, productUrl, imageUrl }` — only when **Scan online → Backend** is chosen |

Every write also goes to a local cache, so the app keeps working if the backend is down (status line turns red).

Suggested SQL table:

```sql
create table wishlist_items (
  id            uuid primary key,
  name          text not null,
  image         text not null default '',
  retail_price  numeric(12,2),
  price_paid    numeric(12,2),
  added_at      timestamptz not null,
  purchased     boolean not null default false,
  purchased_at  timestamptz,
  url           text not null default '',
  scanned_at    timestamptz,
  updated_at    timestamptz not null
);
```

## Scan online

- **Claude web search** – calls the Anthropic Messages API directly from the browser with the `web_search` server tool. The API key is kept in this browser's `localStorage` only. Fine for a personal device; for anything shared, use the backend option.
- **Backend `/lookup`** – your server does the lookup (keeps keys server-side).

## Embedding in the finances app

`window.Wishlist` exposes `items` (copy), `totals()` → `{ wishlistTotal, paid, saved, count, purchased }`, and `reload()`.
