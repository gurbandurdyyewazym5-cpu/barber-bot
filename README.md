# Barbershop Booking Bot

A Telegram bot that lets clients book a barbershop appointment in a few taps. The client picks a service, a date and a time slot, enters their name and confirms. The booking is saved, and the shop owner gets an instant notification.

## Features

**For clients**
- `/start` — welcome message with a menu: **Book**, **My bookings**, **Price list** (button labels are in Russian)
- **Price list** — all services with prices
- **Book** — step-by-step flow on inline buttons: service → date (next 7 days) → time → name → confirmation
  - hourly slots from 10:00 to 19:00
  - already booked and past slots are hidden
  - double booking of the same slot is prevented, even if two clients confirm at the same moment
- **My bookings** — the client's upcoming appointments, each with a **Cancel** button; a cancelled slot becomes available again

**For the owner**
- Notification about every new and every cancelled booking (service, date, time, client name)
- `/list` — all upcoming bookings sorted by date and time (owner only; other users get "no access")
- `/myid` — replies with the sender's Telegram ID (used to set up `OWNER_ID`)

**Reliability**
- Clear console message if the bot token is missing or invalid, instead of a stack trace
- Bookings are written atomically, so the data file is never left half-written

## Tech stack

- [Node.js](https://nodejs.org/) (v18+)
- [grammY](https://grammy.dev/) — Telegram Bot API framework
- [dotenv](https://github.com/motdotla/dotenv) — configuration from `.env`
- Storage: a single JSON file (`data/bookings.json`) via the built-in `fs` module, no database required

```
barber-bot/
├── src/
│   ├── index.js      # bot startup and all handlers
│   ├── services.js   # services and prices (edit to customize)
│   └── storage.js    # reading/writing bookings, free slot calculation
├── data/             # created automatically, git-ignored
├── .env.example
└── package.json
```

## Installation

1. Install [Node.js](https://nodejs.org/) 18 or newer.
2. Clone the repository and install dependencies:
   ```bash
   git clone <repo-url>
   cd barber-bot
   npm install
   ```
3. Create a bot with [@BotFather](https://t.me/BotFather) (`/newbot`) and copy the token.
4. Copy `.env.example` to `.env` and fill it in:
   ```
   BOT_TOKEN=123456789:AAE...your-token
   OWNER_ID=
   ```
5. To find your `OWNER_ID`: start the bot, send it `/myid`, put the number into `.env`, and restart the bot.

## Running

```bash
npm start
```

Stop the bot with `Ctrl+C`.

The owner must send `/start` to the bot at least once — Telegram does not allow bots to message users who never started a chat with them.

To change services or prices, edit `src/services.js`. Working hours and the booking window are constants at the top of `src/storage.js`. All dates and times use the clock of the machine the bot runs on.
