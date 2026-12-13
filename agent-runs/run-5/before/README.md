# shop-api

The API for the shop's frontend. The frontend is a separate Vercel project: production is
https://shop-web.vercel.app and every pull request gets its own preview URL. This API runs on Render at
https://shop-api.onrender.com. Users sign in with `POST /api/login` and the API keeps the session in the `sid`
cookie.
