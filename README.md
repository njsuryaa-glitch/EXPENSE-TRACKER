# Minimal Expense Tracker

A small web app for tracking expenses. It includes a Node backend, a plain HTML/CSS/JavaScript frontend, and JSON-file persistence.

## Features

- Add expenses with amount, category, date, and notes
- View expenses sorted by date, amount, or category
- Edit and delete existing expenses
- Filter the list by category
- Show the current month's total
- Persist data in `data/expenses.json`

## Run

```bash
npm start
```

Then open:

```text
http://localhost:3000
```

You can also choose another port:

```bash
PORT=4000 npm start
```

On Windows PowerShell:

```powershell
$env:PORT=4000; npm start
```

## Project Structure

```text
server.js              Backend API and static file server
public/index.html      App markup
public/styles.css      App styling
public/app.js          Frontend behavior
data/expenses.json     Created automatically when the server starts
```

## API

- `GET /api/categories`
- `GET /api/expenses?category=All&sort=date`
- `POST /api/expenses`
- `PUT /api/expenses/:id`
- `DELETE /api/expenses/:id`

## Edge Cases Handled

- Rejects non-positive or invalid amounts
- Rejects invalid categories
- Requires valid `YYYY-MM-DD` dates
- Handles empty expense lists
- Returns clear errors for missing records
