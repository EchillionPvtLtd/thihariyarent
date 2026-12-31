# Thihariya Rent

A simple, clean community rental directory for **vehicles and houses** in **Thihariya, Gampaha District, Western Province, Sri Lanka** (including Kalagedihena, Nittambuwa, and Udugoda).

## Theme & Design
- Black, white, and road-yellow classic WordPress-directory style UI
- Clean, minimal cards and typography with zero decorative clutter

## Features
- **Home Page**:
  - Hero banner with **Vehicles (default)** / **Houses** switcher and tailored search fields
  - Editable **Ad Banner slots** between sections (`after-hero`, `after-featured-shops`, `after-featured-listings`)
  - **Featured Rent Shops**, **Featured Vehicles / Houses**, **New Listings**, and **Browse by Area**
- **Interactive Community Map (`/map`)**:
  - Leaflet map densely centered on Thihariya, Kalagedihena, Nittambuwa, and Udugoda
  - Distinct pins for Vehicles (yellow) and Houses (black) with popups and synced sidebar list
- **User Accounts & Public Pages (`/register`, `/dashboard`, `/users/:id`)**:
  - Account registration with **profile image upload**, name, phone, area, optional shop name & bio
  - Users can upload multiple vehicles and houses with photos and exact map pin placement
  - **Admin-controlled upload quotas**: default `3` vehicles per user, `3` houses per user, and `3` images per listing (enforced both on the UI and server-side API)
- **Admin Panel (`/admin`)**:
  - Edit global **Max Vehicles per User**, **Max Houses per User**, and **Max Images per Listing**
  - Manage per-user custom quota overrides and toggle **Featured Rent Shops**
  - Edit **map coordinates** of every listing using numeric lat/lng inputs or a draggable map pin
  - Full CRUD for **Provinces, Districts, and Areas** (with default map center coordinates)
  - Full CRUD for **Ad Banners** (with image upload or styled yellow/black/white banner)
  - View/manage **Contact Us** messages
- **About Us (`/about`)** and **Contact Us (`/contact`)** pages

## Running Locally
```bash
npm start
```
Then open `http://localhost:3000`.

### Default Seeded Accounts
- **Admin**: `admin@thihariyarent.lk` / `Admin@123`
- **Thihariya Auto Care**: `kamal@thihariyarent.lk` / `Demo@123`
- **Nittambuwa Wheels**: `roshan@thihariyarent.lk` / `Demo@123`
- **Kalagedihena Homes**: `fathima@thihariyarent.lk` / `Demo@123`
- **Udugoda Rentals & Lands**: `nuwan@thihariyarent.lk` / `Demo@123`

To reset/re-seed the database: delete `data/thihariya-rent.sqlite` and run `npm start` (or run `npm run seed`).
