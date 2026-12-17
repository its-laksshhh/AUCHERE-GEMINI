# AucHere

Build a full-stack web application that simulates a live cricket auction system inspired by the Indian Premier League.

🎯 Core Concept

The platform allows an admin to host a live auction where multiple team owners join a room and bid on players in real time using a points-based system.

👤 User Roles

Admin (Auctioneer)

Create and manage auction rooms

Upload or manually add player lists

Control auction flow (start, pause, next player)

Set base price and bid increments

Enable/disable timer

Assign players to slots (Slot 1, Slot 2, etc.)

View all bids live

Manually override bids if needed

Team Owners (Users)

Join auction room using room code

Have fixed budget (points/credits)

Place bids (preset + manual)

View remaining budget and squad

See live bidding updates

🧠 Auction Logic

Each player has:

Name

Base price

Category (optional)

Slot (e.g., Slot 1, Slot 2)

Bidding System:

Predefined bid increments (e.g., 200 → 400 → 600)

Manual bid input option

Prevent bids higher than available budget

Highlight highest bidder in real time

Timer System:

Countdown timer (e.g., 15 seconds)

Auto-reset when new bid is placed

When timer ends → player is SOLD to highest bidder

🧩 Slot System

Divide players into slots:

Example: Slot 1 (10 players), Slot 2 (10 players)

Admin can switch between slots

UI should clearly show current slot and remaining players

🖥️ UI/UX Requirements

Cricket-themed modern UI (stadium vibes, scoreboard feel)

Clean dashboard with:

Live bidding panel

Player card (image, base price, current bid)

Timer animation

Team panels showing budgets + players

Use:

Dark theme with neon highlights (green, gold, blue)

Smooth animations for bids and timer

Real-time updates (WebSockets or similar)

⚙️ Features to Include

Real-time bidding (low latency)

Room-based multiplayer system

Budget tracking for each team

Player sold history log

Undo/redo last action (admin)

Sound effects (optional: bid sound, countdown beep)

Mobile responsive design

🔐 Backend Requirements

Authentication (basic login for admin & team owners)

Database for:

Players

Teams

Bids

Rooms

Real-time sync using WebSockets or Firebase

🧪 Extra Enhancements (Important)

Auto-save auction state (in case of refresh)

Export results (CSV or PDF)

Leaderboard for best team (based on logic)

Chat feature for team owners

Admin controls to:

Skip player

Re-auction player

🧱 Tech Stack Suggestion

Frontend: React / Next.js

Backend: Node.js / Firebase

Real-time: WebSockets / Firebase Realtime DB

Styling: Tailwind CSS

🎨 Final Goal

Create a smooth, realistic, and engaging auction experience that feels like a live cricket league auction with professional UI, real-time interaction, and strong admin control.

This project was built with [Lovable](https://lovable.dev).

**Live app**: https://auchere.lovable.app

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/108a6281-47ee-4348-8127-54eb2f976244).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```
