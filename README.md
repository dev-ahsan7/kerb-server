# Kerb server

The Express and MongoDB API for [Kerb](https://github.com/dev-ahsan7/kerb-client), a smart waste collection and recycling platform.

## Run it locally

1. Run `npm install`.
2. Copy `.env.example` to `.env` and add your own values.
3. Run `npm run seed` to add the first waste categories and service areas.
4. Run `npm run dev`.

The API runs at http://localhost:8110.

## Routes

| Method | Path | What it does |
|---|---|---|
| GET | `/categories` | All active waste categories |
| GET | `/areas` | All active service areas |
