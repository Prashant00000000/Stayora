# Stayora

A full-stack stay-booking web app. Guests search for a place, book it and pay. Hosts list and manage their properties. Admins run approvals, refunds and support.

**[Open the live site](https://stayora-two.vercel.app)** · [![CI](https://github.com/Prashant00000000/Stayora/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Prashant00000000/Stayora/actions/workflows/ci.yml)

![Stayora home page](docs/images/home.jpg)

> The stays on the live site are samples. You can book them from start to finish: they use a test checkout that never takes real money.

## What it does

**Guests**
- Search by dates and see only the stays that are free, with the full price of the trip
- Suggestions, filters for price, guests and amenities, ten stay types
- A map with live day and night, the usual weather of every month, a budget slider, a hand-drawn area, distance from home and trips of several stays
- See the full price before paying: weekend rates, weekly discount, coupon, service fee and GST
- Pay by Razorpay or the test checkout, then get a PDF e-ticket with a QR code and a tax invoice
- See the exact address after booking, and the door code, WiFi and way in two days before check-in
- Move a booking to other free dates and pay the difference or get it back
- Cancel with the refund amount shown first, and follow the refund
- Ask the host before booking, message them after it, review a stay with your own photos, keep a wishlist or plan one with friends, save searches and get price alerts
- Get notifications on the phone or computer, also when the site is closed

**Hosts**
- List a property with a photo gallery, amenities, house rules and pricing options
- Write the address, door code and WiFi once, and only guests with a booking see them
- See all bookings in one calendar, block dates and check guests in
- Sync the calendar with Airbnb, Booking.com and others through iCal links, in both directions
- Follow earnings by month, add bank details and track payouts, and download bookings and earnings as CSV

**Admins**
- Record payouts to hosts
- Approve listings, handle reports, coupons, announcements and refunds
- A support desk with messages and call-back requests
- An operations page (payment checks, scheduled jobs, errors) and a security log

The site has light and dark mode, works on phones, can be installed as an app, and has its main pages in English and Hindi. Help, legal and admin pages are in English.

| Search | Listing |
|---|---|
| ![Search page with filters](docs/images/stays.jpg) | ![Listing page](docs/images/listing.jpg) |
| **Booking and e-ticket** | **Admin, dark mode** |
| ![Booking page with QR code](docs/images/booking.jpg) | ![Admin dashboard](docs/images/admin.jpg) |

![Three phone screens](docs/images/phone.jpg)

## Problems worth a look

| Problem | How it is solved | Code |
|---|---|---|
| Two people book the same night at the same moment | One document per night with a unique index on listing + night, so the database lets only one booking win | [bookingService.js](services/bookingService.js), [booking-race.test.js](tests/booking-race.test.js) |
| Dates blocked by people who never pay | Dates are held for 15 minutes, then released | [bookingService.js](services/bookingService.js) |
| A guest moves a booking while someone else books those nights | The new nights are locked first, then the booking moves, then the old nights open. If the server stops half-way, no night is sold twice | [dateChange.js](services/dateChange.js) |
| A host pastes a calendar link that points into our own network | HTTPS only, and the IP address is checked while connecting, on every redirect, with limits on size and time | [safeFetch.js](utils/safeFetch.js), [calendar.test.js](tests/calendar.test.js) |
| Someone books, reads the door code and cancels for free | The address shows once the booking is paid, the door code only when cancelling is no longer refunded. Both are encrypted and kept apart from the listing, so no listing page can show them | [stayGuide.js](services/stayGuide.js), [arrival.test.js](tests/arrival.test.js) |
| A host is paid twice for one stay | A unique index lets a stay be in only one payout, and test money and real money never mix | [payouts.js](services/payouts.js), [payouts.test.js](tests/payouts.test.js) |
| The browser closes after paying, or a webhook gets lost | The browser and the webhook share one settlement path that confirms only once. A scheduled job compares open payments with Razorpay | [settlement.js](services/settlement.js), [reconcile.js](services/reconcile.js) |
| A refund is sent twice after a timeout | A retry first asks Razorpay whether the refund already exists | [refunds.js](services/refunds.js) |
| One stolen admin login sends large refunds | Big refunds need a second admin, and money actions need a recent login | [refundGuard.js](services/refundGuard.js) |
| Stolen or guessed passwords | Argon2id, passkeys, 2-step codes, growing waits after wrong passwords, and a list of active logins | [SECURITY.md](SECURITY.md) |

## Built with

- **Server:** Node.js 24, Express 5, Passport, Joi
- **Database:** MongoDB with Mongoose
- **Pages:** EJS, Bootstrap 5, custom CSS, plain JavaScript
- **Services:** Razorpay (payments), Cloudinary (photos), SMTP (email), Google and GitHub login
- **Hosting:** Vercel and MongoDB Atlas, with GitHub Actions for tests, scheduled jobs and encrypted backups

## Run it on your computer

You need Node.js 24 and MongoDB running on port 27017.

```bash
git clone https://github.com/Prashant00000000/Stayora.git
cd Stayora
npm install
cp .env.example .env
node init/index.js   # adds the sample stays to an empty database
npm start
```

Open http://localhost:3000. No outside accounts are needed: without keys, payments use the test checkout, photos are saved on disk, and emails are printed in the terminal, including the link that verifies a new account.

To open the admin pages, make your account an admin, then turn on 2-step verification in your profile:

```bash
node scripts/make-admin.js <username>
```

[.env.example](.env.example) explains every setting.

## Tests

More than 300 tests run on GitHub for every push.

| Command | What it checks |
|---|---|
| `npm test` | Prices, dates, refunds and other rules (unit tests) |
| `npm run test:int` | The real app with a local MongoDB: bookings, payments, admin, security |
| `npm run test:e2e` | Real pages in Chromium: sign up, book, pay, search, phone layout. Run `npx playwright install chromium` once before |
| `npm run typecheck` | Types across the server code |

## Folders

```
app.js       app setup, login, listings
routes/      bookings, host, admin, support, account ...
services/    booking, payment, refund and security logic
Models/      Mongoose models
utils/       pricing, encryption, PDF, email, roles ...
views/       EJS pages
public/      CSS, browser JavaScript, icons
tests/       unit, integration and browser tests
```

## Credits

Sample photos come from Unsplash and Wikimedia Commons; their authors are named in each photo gallery where the source asks for it. The maps use Leaflet and OpenStreetMap; the weather on the map comes from NASA POWER climate averages. Icons are from Font Awesome Free, and the heading font is Anek by Ek Type.
