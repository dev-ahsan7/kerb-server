# Kerb server

The Express and MongoDB API for [Kerb](https://github.com/dev-ahsan7/kerb-client), a smart waste collection and recycling platform.

## Run it locally

1. Run `npm install`.
2. Copy `.env.example` to `.env` and add your own values.
3. Run `npm run seed` to add the first waste categories, service areas and recycling centers.
4. Run `npm run dev`.
5. Run `npm run create-admin` once to create the admin from your `.env`. Log in with it on the website, then remove the password from `.env`.

The API runs at http://localhost:8110.

## Routes

| Method | Path | What it does |
|---|---|---|
| GET | `/categories` | All active waste categories |
| GET | `/areas` | All active service areas |
| GET | `/users/me` | The logged in user |
| POST | `/requests` | Send a pickup request as a customer |
| GET | `/requests` | My requests, with `search`, `status`, `sort` and `page` |
| GET | `/requests/stats` | Totals, upcoming pickups and recent requests of the logged in customer |
| GET | `/requests/:id` | Details of one of my requests |
| PATCH | `/requests/:id/cancel` | Cancel my request before the collection |
| GET | `/payments` | My payments and the requests that wait for a payment |
| POST | `/payments` | Open a Stripe page for a final fee |
| POST | `/payments/result` | Check with Stripe what happened to a payment |
| POST | `/payments/webhook` | Stripe calls this when a payment changes |

Private routes need a token from the website: `Authorization: Bearer <token>`.
