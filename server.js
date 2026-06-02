const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const { randomUUID } = require("crypto");

const PORT = Number(process.env.PORT || 3000);
const PUBLIC_DIR = path.join(__dirname, "public");
const DATA_DIR = path.join(__dirname, "data");
const DEFAULT_DATA_FILE = process.env.EXPENSE_DATA_FILE || path.join(DATA_DIR, "expenses.json");

const categories = ["Food", "Transport", "Shopping", "Bills", "Entertainment", "Other"];

function cents(value) {
  return Math.round(Number(value) * 100) / 100;
}

function currentMonthRange(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth();
  const from = new Date(year, month, 1).toISOString().slice(0, 10);
  const to = new Date(year, month + 1, 0).toISOString().slice(0, 10);
  return { from, to };
}

function currentYearRange(now = new Date()) {
  const year = now.getFullYear();
  return { from: `${year}-01-01`, to: `${year}-12-31` };
}

function isValidDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00`));
}

async function ensureStore(dataFile = DEFAULT_DATA_FILE) {
  await fs.mkdir(path.dirname(dataFile), { recursive: true });
  try {
    await fs.access(dataFile);
  } catch {
    await fs.writeFile(dataFile, "[]\n");
  }
}

async function readExpenses(dataFile = DEFAULT_DATA_FILE) {
  await ensureStore(dataFile);
  const raw = await fs.readFile(dataFile, "utf8");
  const expenses = JSON.parse(raw || "[]");
  return expenses.map((expense) => ({
    ...expense,
    title: expense.title || expense.description || expense.notes || "Untitled expense",
    note: expense.note || expense.notes || "",
    amount: cents(expense.amount)
  }));
}

async function writeExpenses(expenses, dataFile = DEFAULT_DATA_FILE) {
  await ensureStore(dataFile);
  await fs.writeFile(dataFile, JSON.stringify(expenses, null, 2) + "\n");
}

function sendJson(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

async function parseBody(req) {
  let body = "";
  for await (const chunk of req) body += chunk;
  try {
    return body ? JSON.parse(body) : {};
  } catch {
    const error = new Error("Request body must be valid JSON.");
    error.statusCode = 400;
    throw error;
  }
}

function validateExpense(input) {
  const title = String(input.title || "").trim();
  const note = String(input.note || "").trim();
  const amount = Number(input.amount);
  const category = String(input.category || "").trim();
  const date = String(input.date || "").trim();

  if (!title) return "Title is required.";
  if (title.length > 160) return "Title must be 160 characters or fewer.";
  if (note.length > 500) return "Note must be 500 characters or fewer.";
  if (!Number.isFinite(amount) || amount <= 0) return "Amount must be a positive number.";
  if (!categories.includes(category)) return "Category is invalid.";
  if (!isValidDate(date)) return "Date must be a valid YYYY-MM-DD date.";
  return null;
}

function normalizeExpense(input, existing = {}) {
  return {
    id: existing.id || randomUUID(),
    title: String(input.title).trim(),
    amount: cents(input.amount),
    category: String(input.category).trim(),
    date: String(input.date).trim(),
    note: String(input.note || "").trim(),
    createdAt: existing.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
}

function sortByNewest(expenses) {
  return [...expenses].sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
}

function applyFilters(expenses, query) {
  let from = query.get("from") || "";
  let to = query.get("to") || "";
  const category = query.get("category") || "All";
  const title = String(query.get("title") || "").trim().toLowerCase();

  if (query.get("currentMonth") === "true") {
    ({ from, to } = currentMonthRange());
  }
  if (query.get("currentYear") === "true") {
    ({ from, to } = currentYearRange());
  }

  return expenses.filter((expense) => {
    if (title && !expense.title.toLowerCase().includes(title)) return false;
    if (category !== "All" && expense.category !== category) return false;
    if (from && expense.date < from) return false;
    if (to && expense.date > to) return false;
    return true;
  });
}

function monthlySummary(expenses, now = new Date()) {
  const { from, to } = currentMonthRange(now);
  const monthExpenses = expenses.filter((expense) => expense.date >= from && expense.date <= to);
  const categoryMap = new Map();
  let totalSpent = 0;

  for (const expense of monthExpenses) {
    totalSpent += expense.amount;
    categoryMap.set(expense.category, cents((categoryMap.get(expense.category) || 0) + expense.amount));
  }

  return {
    totalSpent: cents(totalSpent),
    categories: [...categoryMap.entries()]
      .map(([category, amount]) => ({ category, amount: cents(amount) }))
      .sort((a, b) => b.amount - a.amount || a.category.localeCompare(b.category))
  };
}

async function handleApi(req, res, url, dataFile) {
  const expenses = await readExpenses(dataFile);

  if (req.method === "GET" && url.pathname === "/api/categories") {
    return sendJson(res, 200, { categories });
  }

  if (req.method === "GET" && url.pathname === "/api/expenses/summary/current-month") {
    return sendJson(res, 200, monthlySummary(expenses));
  }

  if (req.method === "GET" && url.pathname === "/api/expenses") {
    return sendJson(res, 200, { expenses: sortByNewest(applyFilters(expenses, url.searchParams)) });
  }

  if (req.method === "POST" && url.pathname === "/api/expenses") {
    const body = await parseBody(req);
    const error = validateExpense(body);
    if (error) return sendError(res, 400, error);
    const expense = normalizeExpense(body);
    await writeExpenses([expense, ...expenses], dataFile);
    return sendJson(res, 201, { expense });
  }

  const match = url.pathname.match(/^\/api\/expenses\/([^/]+)$/);
  if (match && req.method === "PATCH") {
    const index = expenses.findIndex((expense) => expense.id === match[1]);
    if (index === -1) return sendError(res, 404, "Expense not found.");
    const body = await parseBody(req);
    const error = validateExpense(body);
    if (error) return sendError(res, 400, error);
    expenses[index] = normalizeExpense(body, expenses[index]);
    await writeExpenses(expenses, dataFile);
    return sendJson(res, 200, { expense: expenses[index] });
  }

  if (match && req.method === "DELETE") {
    const next = expenses.filter((expense) => expense.id !== match[1]);
    if (next.length === expenses.length) return sendError(res, 404, "Expense not found.");
    await writeExpenses(next, dataFile);
    return sendJson(res, 200, { success: true });
  }

  sendError(res, 404, "Route not found.");
}

async function serveStatic(req, res, url) {
  const requested = url.pathname === "/" ? "/index.html" : url.pathname;
  const filePath = path.normalize(path.join(PUBLIC_DIR, requested));
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end("Forbidden");
  }

  try {
    const content = await fs.readFile(filePath);
    const ext = path.extname(filePath);
    const type = { ".html": "text/html", ".css": "text/css", ".js": "application/javascript" }[ext] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

function createServer({ dataFile = DEFAULT_DATA_FILE } = {}) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${req.headers.host}`);
    try {
      if (url.pathname.startsWith("/api/")) {
        await handleApi(req, res, url, dataFile);
      } else {
        await serveStatic(req, res, url);
      }
    } catch (error) {
      sendError(res, error.statusCode || 500, error.statusCode ? error.message : "Server error.");
    }
  });
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, async () => {
    await ensureStore();
    console.log(`Expense tracker running at http://127.0.0.1:${PORT}`);
  });
}

module.exports = {
  applyFilters,
  categories,
  createServer,
  monthlySummary,
  normalizeExpense,
  sortByNewest,
  validateExpense
};
