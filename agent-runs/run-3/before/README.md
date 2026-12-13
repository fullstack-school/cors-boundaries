# shop-api

The API for the shop's frontend. The frontend is a Vite app in another repo, served on http://localhost:5173 in
development; this API runs on http://localhost:3000. Users sign in with `POST /api/login` and the API keeps the
session in the `sid` cookie.
