# Kerb server

The Express and MongoDB API for [Kerb](https://github.com/dev-ahsan7/kerb-client), a smart waste collection and recycling platform.

**Live API:** https://kerb-server.vercel.app

**Live website:** https://kerb-phi.vercel.app

Built with Express, Mongoose, jose for the tokens, Stripe for payments and Google Gemini for the AI assistant.

## Run it locally

You need Node.js 20.19 or newer and a MongoDB database.

1. Run `npm install`.
2. Copy `.env.example` to `.env` and fill it in.
3. Run `npm run seed` to add the first waste categories, service areas and recycling centers.
4. Run `npm run create-admin` once to create the admin from your `.env`. Log in with it on the website, then remove the password from `.env`.
5. Run `npm run dev`.

The API runs at http://localhost:8110.

| Variable | What it is |
|---|---|
| `MONGODB_URI` | The same database as the website |
| `CLIENT_URL` | Address of the website. Only this website can call the API |
| `PORT` | 8110 if it is empty |
| `STRIPE_SECRET_KEY` | Stripe key, use a test key |
| `STRIPE_WEBHOOK_SECRET` | Checks that a webhook really comes from Stripe |
| `GEMINI_API_KEY` | For the AI assistant, from Google AI Studio |
| `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Only for `npm run create-admin` |

To get Stripe webhooks on your computer, run `stripe listen --forward-to localhost:8110/payments/webhook`. The live API has its own webhook in the Stripe dashboard, for `checkout.session.completed`, `checkout.session.expired` and `payment_intent.payment_failed`.

## Routes

Private routes need a token from the website: `Authorization: Bearer <token>`.

**Public**

| Method | Path | What it does |
|---|---|---|
| GET | `/categories` | All active waste categories |
| GET | `/areas` | All active service areas |
| POST | `/assistant` | Ask the AI assistant |
| POST | `/payments/webhook` | Stripe calls this when a payment changes |

**Every logged in user**

| Method | Path | What it does |
|---|---|---|
| GET | `/users/me` | The logged in user |
| GET | `/notifications` | My newest notifications |
| PATCH | `/notifications/read` | Mark all as read |
| PATCH | `/notifications/:id/read` | Mark one as read |

**Customer**

| Method | Path | What it does |
|---|---|---|
| POST | `/requests` | Send a pickup request |
| GET | `/requests` | My requests, with search, filter, sorting and pages |
| GET | `/requests/stats` | Numbers for my dashboard |
| GET | `/requests/:id` | Details of one request |
| PATCH | `/requests/:id/cancel` | Cancel before the collection |
| GET | `/payments` | My payments and what I still have to pay |
| POST | `/payments` | Open a Stripe page for a final fee |
| POST | `/payments/result` | Check with Stripe what happened to a payment |

**Operator**

| Method | Path | What it does |
|---|---|---|
| GET | `/operator/stats` | Numbers for my dashboard |
| GET | `/operator/requests` | Requests given to me, with search, filter, sorting and pages |
| GET | `/operator/recycling` | Requests that are paid or completed |
| GET | `/operator/recycling-centers` | Centers to choose from |
| GET | `/operator/requests/:id` | Details of one request |
| PATCH | `/operator/requests/:id/schedule` | Confirm the day and time |
| PATCH | `/operator/requests/:id/collect` | Save the real weights |
| PATCH | `/operator/requests/:id/confirm-fee` | Send the final fee to the customer |
| PATCH | `/operator/requests/:id/items/:itemId/recycling` | Save what was recycled |
| PATCH | `/operator/requests/:id/complete` | Finish the request |

**Admin**

| Method | Path | What it does |
|---|---|---|
| GET | `/admin/stats` | All numbers and charts |
| GET | `/admin/requests` | All requests, with search, filters, sorting and pages |
| GET | `/admin/requests/:id` | Details of one request |
| GET | `/admin/requests/:id/operators` | Operators to choose from |
| PATCH | `/admin/requests/:id/assign` | Approve and choose an operator |
| PATCH | `/admin/requests/:id/reject` | Reject with a reason |
| PATCH | `/admin/requests/:id/cancel` | Cancel before the collection |
| DELETE | `/admin/requests/:id` | Delete a rejected or cancelled request |

`/admin/categories`, `/admin/areas`, `/admin/recycling-centers` and `/admin/operators` all have the same five routes: list, add, details, edit and delete. `/admin/areas/cities` also gives the cities we already have.

## How it stays safe

- The role is read from the database on every request, never from the token or the browser. So a changed role or a deactivated account counts right away.
- Customers only reach their own requests and payments, operators only the requests given to them.
- The fee always comes from the real weight and the price saved in the request, never from a form.
- A payment counts only after Stripe confirms it and the amount is right. The database blocks a second successful payment for the same request.
- All statistics come from MongoDB aggregations over real records.
