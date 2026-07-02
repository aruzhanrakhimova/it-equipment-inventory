/* =========================================================
   Инвентаризация оборудования — логика на SQLite (sql.js)
   База данных живёт в памяти браузера и сохраняется в
   localStorage (в виде бинарного слепка .sqlite) после
   каждого изменения. Также доступен экспорт/импорт
   настоящего файла .sqlite.
   ========================================================= */

const STORAGE_KEY = "it_inventory_sqlite_db_v1";

let SQL = null;      // sql.js module
let db = null;        // текущая база данных
let sortState = { field: "name", dir: "asc" };
let editingId = null;
let pendingDeleteId = null;

const el = (id) => document.getElementById(id);

// ---------- Инициализация ----------

async function init() {
  SQL = await initSqlJs({
    locateFile: (file) => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.10.3/${file}`
  });

  const saved = loadFromLocalStorage();
  if (saved) {
    db = new SQL.Database(saved);
  } else {
    db = new SQL.Database();
    createSchema();
    seedExampleData();
    persist();
  }

  bindEvents();
  refreshFilterOptions();
  render();
}

function createSchema() {
  db.run(`
    CREATE TABLE IF NOT EXISTS equipment (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT,
      inv_number TEXT,
      serial_number TEXT,
      location TEXT,
      responsible TEXT,
      status TEXT,
      purchase_date TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}

function seedExampleData() {
  const rows = [
    ["Ноутбук Dell Latitude 5540", "Ноутбук", "INV-00101", "SN-DL5540-771", "Каб. 305", "Иванов А.П.", "В эксплуатации", "2024-03-12", ""],
    ["Монитор LG 27\"", "Монитор", "INV-00102", "SN-LG27-334", "Каб. 305", "Иванов А.П.", "В эксплуатации", "2024-03-12", ""],
    ["МФУ Kyocera ECOSYS", "Принтер / МФУ", "INV-00050", "SN-KYO-9982", "2 этаж, коридор", "—", "На складе", "2022-11-01", "Требуется заправка картриджа"],
    ["Сервер HP ProLiant DL380", "Сервер", "INV-00010", "SN-HP-DL380-001", "Серверная", "Петров С.И.", "В эксплуатации", "2021-06-20", ""]
  ];
  const stmt = db.prepare(`INSERT INTO equipment
    (name, category, inv_number, serial_number, location, responsible, status, purchase_date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  for (const r of rows) stmt.run(r);
  stmt.free();
}

// ---------- Персистентность ----------

function persist() {
  const data = db.export(); // Uint8Array
  let binary = "";
  const chunkSize = 8192; // избегаем переполнения стека на apply() для больших баз
  for (let i = 0; i < data.length; i += chunkSize) {
    binary += String.fromCharCode.apply(null, data.subarray(i, i + chunkSize));
  }
  const base64 = btoa(binary);
  try {
    localStorage.setItem(STORAGE_KEY, base64);
  } catch (e) {
    console.error("Не удалось сохранить базу данных в localStorage:", e);
  }
}

function loadFromLocalStorage() {
  const base64 = localStorage.getItem(STORAGE_KEY);
  if (!base64) return null;
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
  } catch (e) {
    console.error("Не удалось прочитать сохранённую базу данных:", e);
    return null;
  }
}

// ---------- Запросы к БД ----------

function queryAll({ search = "", category = "", status = "" } = {}) {
  const clauses = [];
  const params = [];

  if (search.trim()) {
    const like = `%${search.trim()}%`;
    clauses.push(`(name LIKE ? OR inv_number LIKE ? OR serial_number LIKE ? OR responsible LIKE ? OR location LIKE ? OR notes LIKE ?)`);
    params.push(like, like, like, like, like, like);
  }
  if (category) {
    clauses.push(`category = ?`);
    params.push(category);
  }
  if (status) {
    clauses.push(`status = ?`);
    params.push(status);
  }

  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const orderCol = ["name", "category", "inv_number", "serial_number", "location", "responsible", "status", "purchase_date"]
    .includes(sortState.field) ? sortState.field : "name";
  const orderDir = sortState.dir === "desc" ? "DESC" : "ASC";

  const sql = `SELECT * FROM equipment ${where} ORDER BY ${orderCol} COLLATE NOCASE ${orderDir}`;
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const rows = [];
  while (stmt.step()) rows.push(stmt.getAsObject());
  stmt.free();
  return rows;
}

function getById(id) {
  const stmt = db.prepare(`SELECT * FROM equipment WHERE id = ?`);
  stmt.bind([id]);
  let row = null;
  if (stmt.step()) row = stmt.getAsObject();
  stmt.free();
  return row;
}

function insertEquipment(data) {
  const stmt = db.prepare(`INSERT INTO equipment
    (name, category, inv_number, serial_number, location, responsible, status, purchase_date, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  stmt.run([
    data.name, data.category, data.inv_number, data.serial_number,
    data.location, data.responsible, data.status, data.purchase_date, data.notes
  ]);
  stmt.free();
  persist();
}

function updateEquipment(id, data) {
  const stmt = db.prepare(`UPDATE equipment SET
    name = ?, category = ?, inv_number = ?, serial_number = ?,
    location = ?, responsible = ?, status = ?, purchase_date = ?, notes = ?
    WHERE id = ?`);
  stmt.run([
    data.name, data.category, data.inv_number, data.serial_number,
    data.location, data.responsible, data.status, data.purchase_date, data.notes, id
  ]);
  stmt.free();
  persist();
}

function deleteEquipment(id) {
  db.run(`DELETE FROM equipment WHERE id = ?`, [id]);
  persist();
}

function getDistinctValues(col) {
  const stmt = db.prepare(`SELECT DISTINCT ${col} FROM equipment WHERE ${col} IS NOT NULL AND ${col} != '' ORDER BY ${col}`);
  const values = [];
  while (stmt.step()) values.push(stmt.getAsObject()[col]);
  stmt.free();
  return values;
}

function getStats() {
  const total = db.exec(`SELECT COUNT(*) AS c FROM equipment`)[0].values[0][0];
  const byStatus = {};
  const res = db.exec(`SELECT status, COUNT(*) AS c FROM equipment GROUP BY status`);
  if (res.length) {
    for (const [status, count] of res[0].values) byStatus[status] = count;
  }
  return { total, byStatus };
}

// ---------- Рендеринг ----------

function statusBadgeClass(status) {
  switch (status) {
    case "В эксплуатации": return "badge--use";
    case "На складе": return "badge--stock";
    case "В ремонте": return "badge--repair";
    case "Списано": return "badge--off";
    default: return "badge--off";
  }
}

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function render() {
  renderStats();
  const rows = queryAll({
    search: el("searchInput").value,
    category: el("filterCategory").value,
    status: el("filterStatus").value
  });
  renderTable(rows);
}

function renderStats() {
  const { total, byStatus } = getStats();
  const cards = [
    { label: "Всего единиц", value: total },
    { label: "В эксплуатации", value: byStatus["В эксплуатации"] || 0 },
    { label: "На складе", value: byStatus["На складе"] || 0 },
    { label: "В ремонте", value: byStatus["В ремонте"] || 0 },
    { label: "Списано", value: byStatus["Списано"] || 0 }
  ];
  el("stats").innerHTML = cards.map(c => `
    <div class="stat-card">
      <div class="stat-card__value">${c.value}</div>
      <div class="stat-card__label">${c.label}</div>
    </div>
  `).join("");
}

function renderTable(rows) {
  const tbody = el("tableBody");
  const emptyState = el("emptyState");

  if (!rows.length) {
    tbody.innerHTML = "";
    emptyState.hidden = false;
    return;
  }
  emptyState.hidden = true;

  tbody.innerHTML = rows.map(r => `
    <tr>
      <td class="cell-name">${escapeHtml(r.name)}</td>
      <td>${escapeHtml(r.category)}</td>
      <td class="cell-muted">${escapeHtml(r.inv_number)}</td>
      <td class="cell-muted">${escapeHtml(r.serial_number)}</td>
      <td>${escapeHtml(r.location)}</td>
      <td>${escapeHtml(r.responsible)}</td>
      <td><span class="badge ${statusBadgeClass(r.status)}">${escapeHtml(r.status)}</span></td>
      <td class="cell-muted">${escapeHtml(r.purchase_date)}</td>
      <td>
        <div class="row-actions">
          <button class="icon-btn" title="Редактировать" onclick="openEditModal(${r.id})">✎</button>
          <button class="icon-btn icon-btn--danger" title="Удалить" onclick="openDeleteModal(${r.id})">🗑</button>
        </div>
      </td>
    </tr>
  `).join("");
}

function refreshFilterOptions() {
  const categories = getDistinctValues("category");
  const statuses = getDistinctValues("status");

  const catSelect = el("filterCategory");
  const currentCat = catSelect.value;
  catSelect.innerHTML = `<option value="">Все категории</option>` +
    categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join("");
  catSelect.value = currentCat;

  const statSelect = el("filterStatus");
  const currentStat = statSelect.value;
  statSelect.innerHTML = `<option value="">Все статусы</option>` +
    statuses.map(s => `<option value="${escapeHtml(s)}">${escapeHtml(s)}</option>`).join("");
  statSelect.value = currentStat;
}

// ---------- Модальное окно добавления/редактирования ----------

function openAddModal() {
  editingId = null;
  el("modalTitle").textContent = "Добавить оборудование";
  el("equipmentForm").reset();
  el("fieldId").value = "";
  el("fieldCategory").value = "Компьютер";
  el("fieldStatus").value = "В эксплуатации";
  el("modalBackdrop").hidden = false;
  el("fieldName").focus();
}

function openEditModal(id) {
  const row = getById(id);
  if (!row) return;
  editingId = id;
  el("modalTitle").textContent = "Редактировать оборудование";
  el("fieldId").value = row.id;
  el("fieldName").value = row.name || "";
  el("fieldCategory").value = row.category || "Другое";
  el("fieldStatus").value = row.status || "В эксплуатации";
  el("fieldInvNumber").value = row.inv_number || "";
  el("fieldSerialNumber").value = row.serial_number || "";
  el("fieldLocation").value = row.location || "";
  el("fieldResponsible").value = row.responsible || "";
  el("fieldPurchaseDate").value = row.purchase_date || "";
  el("fieldNotes").value = row.notes || "";
  el("modalBackdrop").hidden = false;
  el("fieldName").focus();
}

function closeModal() {
  el("modalBackdrop").hidden = true;
  editingId = null;
}

function handleFormSubmit(e) {
  e.preventDefault();
  const data = {
    name: el("fieldName").value.trim(),
    category: el("fieldCategory").value,
    inv_number: el("fieldInvNumber").value.trim(),
    serial_number: el("fieldSerialNumber").value.trim(),
    location: el("fieldLocation").value.trim(),
    responsible: el("fieldResponsible").value.trim(),
    status: el("fieldStatus").value,
    purchase_date: el("fieldPurchaseDate").value,
    notes: el("fieldNotes").value.trim()
  };

  if (!data.name) {
    showToast("Укажите наименование оборудования");
    return;
  }

  if (editingId) {
    updateEquipment(editingId, data);
    showToast("Изменения сохранены");
  } else {
    insertEquipment(data);
    showToast("Оборудование добавлено");
  }

  closeModal();
  refreshFilterOptions();
  render();
}

// ---------- Удаление ----------

function openDeleteModal(id) {
  const row = getById(id);
  if (!row) return;
  pendingDeleteId = id;
  el("deleteText").innerHTML = `Вы уверены, что хотите удалить «<strong>${escapeHtml(row.name)}</strong>»? Это действие нельзя отменить.`;
  el("deleteBackdrop").hidden = false;
}

function closeDeleteModal() {
  el("deleteBackdrop").hidden = true;
  pendingDeleteId = null;
}

function confirmDelete() {
  if (pendingDeleteId != null) {
    deleteEquipment(pendingDeleteId);
    showToast("Оборудование удалено");
  }
  closeDeleteModal();
  refreshFilterOptions();
  render();
}

// ---------- Экспорт / импорт файла .sqlite ----------

function exportDatabase() {
  const data = db.export();
  const blob = new Blob([data], { type: "application/x-sqlite3" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `it_inventory_${stamp}.sqlite`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  showToast("Файл базы данных скачан");
}

function importDatabase(file) {
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const bytes = new Uint8Array(e.target.result);
      const newDb = new SQL.Database(bytes);
      // проверим, что в базе есть нужная таблица
      newDb.exec(`SELECT 1 FROM equipment LIMIT 1`);
      db = newDb;
      persist();
      refreshFilterOptions();
      render();
      showToast("База данных импортирована");
    } catch (err) {
      console.error(err);
      showToast("Не удалось импортировать файл — проверьте формат");
    }
  };
  reader.readAsArrayBuffer(file);
}

// ---------- Toast ----------

let toastTimer = null;
function showToast(message) {
  const toast = el("toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { toast.hidden = true; }, 2600);
}

// ---------- Сортировка ----------

function handleSort(field) {
  if (sortState.field === field) {
    sortState.dir = sortState.dir === "asc" ? "desc" : "asc";
  } else {
    sortState.field = field;
    sortState.dir = "asc";
  }
  render();
}

// ---------- События ----------

function bindEvents() {
  el("btnAdd").addEventListener("click", openAddModal);
  el("modalClose").addEventListener("click", closeModal);
  el("btnCancel").addEventListener("click", closeModal);
  el("modalBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "modalBackdrop") closeModal();
  });
  el("equipmentForm").addEventListener("submit", handleFormSubmit);

  el("deleteCancel").addEventListener("click", closeDeleteModal);
  el("deleteConfirm").addEventListener("click", confirmDelete);
  el("deleteBackdrop").addEventListener("click", (e) => {
    if (e.target.id === "deleteBackdrop") closeDeleteModal();
  });

  el("searchInput").addEventListener("input", render);
  el("filterCategory").addEventListener("change", render);
  el("filterStatus").addEventListener("change", render);

  document.querySelectorAll("th[data-sort]").forEach(th => {
    th.addEventListener("click", () => handleSort(th.dataset.sort));
  });

  el("btnExport").addEventListener("click", exportDatabase);
  el("fileImport").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (file) importDatabase(file);
    e.target.value = "";
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (!el("modalBackdrop").hidden) closeModal();
      if (!el("deleteBackdrop").hidden) closeDeleteModal();
    }
  });
}

// Экспортируем в глобальную область для inline onclick в таблице
window.openEditModal = openEditModal;
window.openDeleteModal = openDeleteModal;

init();
