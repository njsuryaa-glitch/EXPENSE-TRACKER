const state = {
  categories: [],
  expenses: []
};

const els = {
  form: document.querySelector("#expenseForm"),
  formTitle: document.querySelector("#formTitle"),
  expenseId: document.querySelector("#expenseId"),
  title: document.querySelector("#title"),
  amount: document.querySelector("#amount"),
  category: document.querySelector("#category"),
  date: document.querySelector("#date"),
  note: document.querySelector("#note"),
  message: document.querySelector("#message"),
  filterTitle: document.querySelector("#filterTitle"),
  filterCategory: document.querySelector("#filterCategory"),
  filterFrom: document.querySelector("#filterFrom"),
  filterTo: document.querySelector("#filterTo"),
  filterMonth: document.querySelector("#filterMonth"),
  filterYear: document.querySelector("#filterYear"),
  clearFilters: document.querySelector("#clearFilters"),
  totalSpent: document.querySelector("#totalSpent"),
  categoryBreakdown: document.querySelector("#categoryBreakdown"),
  expenseRows: document.querySelector("#expenseRows"),
  cancelEdit: document.querySelector("#cancelEdit")
};

function money(value) {
  return Number(value).toLocaleString(undefined, { style: "currency", currency: "USD" });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function fillSelect(select, options, includeAll = false) {
  select.innerHTML = "";
  if (includeAll) select.append(new Option("All", "All"));
  for (const option of options) select.append(new Option(option, option));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...options
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Something went wrong.");
  return data;
}

async function loadCategories() {
  const data = await api("/api/categories");
  state.categories = data.categories;
  fillSelect(els.category, state.categories);
  fillSelect(els.filterCategory, state.categories, true);
}

function buildFilterParams() {
  const params = new URLSearchParams();
  if (els.filterTitle.value.trim()) params.set("title", els.filterTitle.value.trim());
  if (els.filterCategory.value && els.filterCategory.value !== "All") params.set("category", els.filterCategory.value);
  if (els.filterFrom.value) params.set("from", els.filterFrom.value);
  if (els.filterTo.value) params.set("to", els.filterTo.value);
  if (els.filterMonth.checked) params.set("currentMonth", "true");
  if (els.filterYear.checked) params.set("currentYear", "true");
  return params;
}

async function loadExpenses() {
  const params = buildFilterParams();
  const data = await api(`/api/expenses?${params}`);
  state.expenses = data.expenses;
  renderExpenses();
}

async function loadSummary() {
  const summary = await api("/api/expenses/summary/current-month");
  renderSummary(summary);
}

function renderSummary(summary) {
  els.totalSpent.textContent = money(summary.totalSpent);
  if (summary.categories.length === 0) {
    els.categoryBreakdown.innerHTML = '<p class="empty-small">No spending this month.</p>';
    return;
  }

  els.categoryBreakdown.innerHTML = summary.categories.map((item) => {
    const percent = summary.totalSpent > 0 ? Math.round((item.amount / summary.totalSpent) * 100) : 0;
    return `
      <div class="breakdown-row">
        <div class="breakdown-line">
          <strong>${escapeHtml(item.category)}</strong>
          <span>${money(item.amount)} (${percent}%)</span>
        </div>
        <div class="bar"><span style="width:${percent}%"></span></div>
      </div>
    `;
  }).join("");
}

function renderExpenses() {
  if (state.expenses.length === 0) {
    els.expenseRows.innerHTML = '<tr><td colspan="6" class="empty-cell">No expenses match the current filters.</td></tr>';
    return;
  }

  els.expenseRows.innerHTML = state.expenses.map((expense) => `
    <tr>
      <td>${escapeHtml(expense.title)}</td>
      <td>${money(expense.amount)}</td>
      <td>${escapeHtml(expense.category)}</td>
      <td>${escapeHtml(expense.date)}</td>
      <td>${expense.note ? escapeHtml(expense.note) : "-"}</td>
      <td>
        <div class="expense-actions">
          <button type="button" data-action="edit" data-id="${expense.id}">Edit</button>
          <button type="button" class="danger" data-action="delete" data-id="${expense.id}">Delete</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function validatePayload(payload) {
  if (!payload.title.trim()) return "Title is required.";
  if (payload.note.length > 500) return "Note must be 500 characters or fewer.";
  if (!Number.isFinite(Number(payload.amount)) || Number(payload.amount) <= 0) return "Amount must be a positive number.";
  if (!payload.category) return "Category is required.";
  if (!payload.date) return "Date is required.";
  return "";
}

function resetForm() {
  els.form.reset();
  els.date.value = new Date().toISOString().slice(0, 10);
  els.expenseId.value = "";
  els.formTitle.textContent = "Add expense";
  els.cancelEdit.hidden = true;
  els.message.textContent = "";
}

function editExpense(id) {
  const expense = state.expenses.find((item) => item.id === id);
  if (!expense) return;
  els.expenseId.value = expense.id;
  els.title.value = expense.title;
  els.amount.value = expense.amount;
  els.category.value = expense.category;
  els.date.value = expense.date;
  els.note.value = expense.note || "";
  els.formTitle.textContent = "Edit expense";
  els.cancelEdit.hidden = false;
  els.title.focus();
}

async function deleteExpense(id) {
  if (!confirm("Delete this expense?")) return;
  const previous = [...state.expenses];
  state.expenses = state.expenses.filter((expense) => expense.id !== id);
  renderExpenses();
  try {
    await api(`/api/expenses/${id}`, { method: "DELETE" });
    await loadSummary();
  } catch (error) {
    state.expenses = previous;
    renderExpenses();
    els.message.textContent = error.message;
  }
}

els.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  els.message.textContent = "";

  const payload = {
    title: els.title.value,
    amount: els.amount.value,
    category: els.category.value,
    date: els.date.value,
    note: els.note.value
  };
  const validation = validatePayload(payload);
  if (validation) {
    els.message.textContent = validation;
    return;
  }

  try {
    const id = els.expenseId.value;
    const data = await api(id ? `/api/expenses/${id}` : "/api/expenses", {
      method: id ? "PATCH" : "POST",
      body: JSON.stringify(payload)
    });
    if (id) {
      state.expenses = state.expenses.map((expense) => expense.id === id ? data.expense : expense);
      renderExpenses();
    } else {
      await loadExpenses();
    }
    resetForm();
    await loadSummary();
  } catch (error) {
    els.message.textContent = error.message;
  }
});

els.expenseRows.addEventListener("click", async (event) => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === "edit") editExpense(id);
  if (action === "delete") await deleteExpense(id);
});

for (const el of [els.filterTitle, els.filterCategory, els.filterFrom, els.filterTo, els.filterMonth, els.filterYear]) {
  el.addEventListener("change", loadExpenses);
}
els.filterTitle.addEventListener("input", loadExpenses);

els.clearFilters.addEventListener("click", () => {
  els.filterTitle.value = "";
  els.filterCategory.value = "All";
  els.filterFrom.value = "";
  els.filterTo.value = "";
  els.filterMonth.checked = false;
  els.filterYear.checked = false;
  loadExpenses();
});

els.cancelEdit.addEventListener("click", resetForm);

async function init() {
  resetForm();
  await loadCategories();
  await Promise.all([loadExpenses(), loadSummary()]);
}

init().catch((error) => {
  els.message.textContent = error.message;
});
