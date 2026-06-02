const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createServer, monthlySummary, applyFilters } = require("../server");

function request(baseUrl, pathname, options = {}) {
  return fetch(`${baseUrl}${pathname}`, {
    headers: { "Content-Type": "application/json" },
    ...options
  }).then(async (response) => ({
    status: response.status,
    body: await response.json()
  }));
}

async function withServer(run) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "expense-api-"));
  const dataFile = path.join(tempDir, "expenses.json");
  const server = createServer({ dataFile });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  try {
    await run(`http://127.0.0.1:${port}`, dataFile);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await fs.rm(tempDir, { recursive: true, force: true });
  }
}

test("edits an expense", async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, "/api/expenses", {
      method: "POST",
      body: JSON.stringify({ title: "Coffee", amount: 5, category: "Food", date: "2026-06-01" })
    });

    const edited = await request(baseUrl, `/api/expenses/${created.body.expense.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Dinner", amount: 25.5, category: "Entertainment", date: "2026-06-02" })
    });

    assert.equal(edited.status, 200);
    assert.equal(edited.body.expense.title, "Dinner");
    assert.equal(edited.body.expense.amount, 25.5);
    assert.equal(edited.body.expense.category, "Entertainment");
  });
});

test("deletes an expense", async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, "/api/expenses", {
      method: "POST",
      body: JSON.stringify({ title: "Bus", amount: 3, category: "Transport", date: "2026-06-01" })
    });

    const deleted = await request(baseUrl, `/api/expenses/${created.body.expense.id}`, { method: "DELETE" });
    const list = await request(baseUrl, "/api/expenses");

    assert.equal(deleted.status, 200);
    assert.deepEqual(deleted.body, { success: true });
    assert.equal(list.body.expenses.length, 0);
  });
});

test("calculates monthly summary and category breakdown", () => {
  const summary = monthlySummary([
    { title: "Groceries", amount: 100, category: "Food", date: "2026-06-01" },
    { title: "Train", amount: 50, category: "Transport", date: "2026-06-02" },
    { title: "Dinner", amount: 25, category: "Food", date: "2026-06-03" },
    { title: "Old", amount: 999, category: "Bills", date: "2026-05-30" }
  ], new Date("2026-06-15T12:00:00Z"));

  assert.equal(summary.totalSpent, 175);
  assert.deepEqual(summary.categories, [
    { category: "Food", amount: 125 },
    { category: "Transport", amount: 50 }
  ]);
});

test("filters by category and date range", () => {
  const expenses = [
    { title: "Groceries", amount: 100, category: "Food", date: "2026-06-01" },
    { title: "Train", amount: 50, category: "Transport", date: "2026-06-02" },
    { title: "Dinner", amount: 25, category: "Food", date: "2026-06-10" }
  ];
  const query = new URLSearchParams({ category: "Food", from: "2026-06-02", to: "2026-06-30" });

  assert.deepEqual(applyFilters(expenses, query), [
    { title: "Dinner", amount: 25, category: "Food", date: "2026-06-10" }
  ]);
});

test("rejects invalid edits", async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, "/api/expenses", {
      method: "POST",
      body: JSON.stringify({ title: "Coffee", amount: 5, category: "Food", date: "2026-06-01" })
    });

    const edited = await request(baseUrl, `/api/expenses/${created.body.expense.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "", amount: 5, category: "Food", date: "2026-06-01" })
    });

    assert.equal(edited.status, 400);
    assert.equal(edited.body.error, "Title is required.");
  });
});

test("creates an expense with a note", async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, "/api/expenses", {
      method: "POST",
      body: JSON.stringify({
        title: "Coffee at Starbucks",
        amount: 5.5,
        category: "Food",
        date: "2026-06-02",
        note: "Meeting with client before work"
      })
    });

    assert.equal(created.status, 201);
    assert.equal(created.body.expense.title, "Coffee at Starbucks");
    assert.equal(created.body.expense.note, "Meeting with client before work");
  });
});

test("edits a note", async () => {
  await withServer(async (baseUrl) => {
    const created = await request(baseUrl, "/api/expenses", {
      method: "POST",
      body: JSON.stringify({ title: "Uber Ride", amount: 18, category: "Transport", date: "2026-06-02", note: "" })
    });

    const edited = await request(baseUrl, `/api/expenses/${created.body.expense.id}`, {
      method: "PATCH",
      body: JSON.stringify({ title: "Uber Ride", amount: 18, category: "Transport", date: "2026-06-02", note: "Airport trip" })
    });

    assert.equal(edited.body.expense.note, "Airport trip");
  });
});

test("filters by title with case-insensitive partial matching", () => {
  const expenses = [
    { title: "Coffee at Starbucks", amount: 5, category: "Food", date: "2026-06-01" },
    { title: "Morning coffee", amount: 4, category: "Food", date: "2026-06-02" },
    { title: "Uber Ride", amount: 20, category: "Transport", date: "2026-06-03" }
  ];

  assert.deepEqual(applyFilters(expenses, new URLSearchParams({ title: "COFFEE" })).map((item) => item.title), [
    "Coffee at Starbucks",
    "Morning coffee"
  ]);
});
