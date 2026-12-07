const sections = [
  {
    name: "xodimlar",
    label: "Xodimlar",
    description: "Tizimdagi xodimlar ro'yxati va ma'lumotlari.",
    tableName: "xodimlar",
    schema: "public",
    icon: "staff",
  },
  {
    name: "mahalla_amaliy",
    label: "Mahallalar",
    description: "Mahallalar haqidagi ma'lumotlarni boshqaring.",
    tableName: "mahalla_amaliy",
    schema: "public",
    icon: "home",
  },
  {
    name: "loyihalar",
    label: "Loyihalar",
    description: "Mahallalarda amalga oshirilayotgan loyihalar.",
    tableName: "loyihalar",
    schema: "public",
    icon: "project",
  },
  {
    name: "murojaatlar",
    label: "Murojaatlar",
    description: "Fuqarolardan kelib tushgan murojaatlar.",
    tableName: "murojaatlar",
    schema: "public",
    icon: "mail",
  },
  {
    name: "qarorlar",
    label: "Qarorlar",
    description: "Qabul qilingan qarorlar ro'yxati.",
    tableName: "qarorlar",
    schema: "public",
    icon: "decision",
  },
];

const pageSize = 100;
const state = {
  section: sections[0].name,
  columns: [],
  records: [],
  offset: 0,
  editing: null,
  pendingDelete: null,
  requestId: 0,
  search: "",
  mahallas: [],
  mahallaError: null,
  employeeRequestId: 0,
};

const elements = {
  navigation: document.querySelector("#navigation"),
  title: document.querySelector("#page-title"),
  description: document.querySelector("#page-description"),
  breadcrumb: document.querySelector("#breadcrumb"),
  tableTitle: document.querySelector("#table-title"),
  table: document.querySelector("table"),
  recordCount: document.querySelector("#record-count"),
  tableHead: document.querySelector("#table-head"),
  tableBody: document.querySelector("#table-body"),
  dataCard: document.querySelector(".data-card"),
  pageContent: document.querySelector(".page-content"),
  fetchProgress: document.querySelector("#fetch-progress"),
  emptyState: document.querySelector("#empty-state"),
  notice: document.querySelector("#notice"),
  dialog: document.querySelector("#record-dialog"),
  form: document.querySelector("#record-form"),
  fields: document.querySelector("#form-fields"),
  dialogTitle: document.querySelector("#dialog-title"),
  dialogSubtitle: document.querySelector("#dialog-subtitle"),
  formError: document.querySelector("#form-error"),
  saveButton: document.querySelector("#save-record"),
  deleteDialog: document.querySelector("#delete-dialog"),
  deleteDescription: document.querySelector("#delete-description"),
  deleteError: document.querySelector("#delete-error"),
  confirmDelete: document.querySelector("#confirm-delete"),
  employeeDialog: document.querySelector("#employee-dialog"),
  employeeDetails: document.querySelector("#employee-details"),
  employeeLoading: document.querySelector("#employee-loading"),
  employeeError: document.querySelector("#employee-error"),
  connectionStatus: document.querySelector("#connection-status"),
  statusDot: document.querySelector(".status-dot"),
  previousPage: document.querySelector("#previous-page"),
  nextPage: document.querySelector("#next-page"),
  pageIndicator: document.querySelector("#page-indicator"),
  summaryRecords: document.querySelector("#summary-records"),
  summaryFields: document.querySelector("#summary-fields"),
  summarySource: document.querySelector("#summary-source"),
  summarySchema: document.querySelector("#summary-schema"),
  search: document.querySelector("#record-search"),
};

const navigationIcons = {
  staff: '<circle cx="12" cy="8" r="3.2"></circle><path d="M5.5 19a6.5 6.5 0 0 1 13 0M18 5.5a3 3 0 0 1 0 5.8M19 14a5 5 0 0 1 2.5 4.3"></path>',
  home: '<path d="m3.5 10 8.5-7 8.5 7"></path><path d="M5.5 9v11h13V9M9 20v-6h6v6"></path>',
  project: '<path d="m12 3 9 5-9 5-9-5z"></path><path d="m3 12 9 5 9-5M3 16l9 5 9-5"></path>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"></rect><path d="m4 7 8 6 8-6"></path>',
  decision: '<path d="M6 3.5h9l4 4V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V4.5a1 1 0 0 1 1-1Z"></path><path d="M14 4v5h5M8 13h8M8 17h8"></path>',
};

const columnLabels = {
  fio: "FIO",
  lavozim: "LAVOZIM",
  telefon: "TELEFON",
  mahalla_id: "MAHALLA",
  sana: "SANA",
  holati: "HOLATI",
  hudud: "HUDUD",
  aholi_soni: "AHOLI SONI",
  murojaat_turi: "MUROJAAT TURI",
  qaror_raqami: "QAROR RAQAMI",
  qaror_nomi: "QAROR NOMI",
  loyiha_nomi: "LOYIHA NOMI",
  yonalish: "YO'NALISH",
  boshlanish_sanasi: "BOSHLANISH SANASI",
  byudjet: "BYUDJET",
  xodim_id: "XODIM",
  qaror_id: "QAROR",
};

const formLabels = {
  fio: "FIO",
  lavozim: "Lavozim",
  telefon: "Telefon",
  mahalla_id: "Mahalla",
};

const avatarColors = ["avatar-mint", "avatar-lilac", "avatar-peach", "avatar-sky", "avatar-rose"];

function currentSection() {
  return sections.find((section) => section.name === state.section);
}

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: {
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body.detail || `So'rov bajarilmadi (${response.status})`);
  }
  return body;
}

function showNotice(message) {
  elements.notice.textContent = message;
  elements.notice.hidden = false;
}

function clearNotice() {
  elements.notice.textContent = "";
  elements.notice.hidden = true;
}

function renderNavigation() {
  elements.navigation.replaceChildren(
    ...sections.map((section) => {
      const link = document.createElement("a");
      link.className = `nav-link${section.name === state.section ? " active" : ""}`;
      link.href = `#${section.name}`;
      link.innerHTML = `<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true">${navigationIcons[section.icon]}</svg><span>${section.label}</span>`;
      if (section.name === state.section) {
        link.setAttribute("aria-current", "page");
      }
      link.addEventListener("click", (event) => {
        event.preventDefault();
        if (state.section === section.name) return;
        state.section = section.name;
        state.offset = 0;
        state.search = "";
        elements.search.value = "";
        renderNavigation();
        animatePageContent();
        loadRecords();
      });
      return link;
    }),
  );
}

function renderTable() {
  const visibleColumns = state.columns.filter((column) => !column.generated);
  const search = state.search.trim().toLocaleLowerCase("uz");
  const filteredRecords = search
    ? state.records.filter((record) =>
        searchableValues(record).some((value) => value.toLocaleLowerCase("uz").includes(search)),
      )
    : state.records;
  elements.tableHead.replaceChildren();
  elements.tableBody.replaceChildren();

  const headingRow = document.createElement("tr");
  for (const column of visibleColumns) {
    const heading = document.createElement("th");
    heading.scope = "col";
    heading.textContent = columnLabels[column.name] || column.name.replaceAll("_", " ").toLocaleUpperCase("uz");
    headingRow.append(heading);
  }
  const actionHeading = document.createElement("th");
  actionHeading.className = "actions-cell";
  actionHeading.scope = "col";
  actionHeading.textContent = "Amallar";
  headingRow.append(actionHeading);
  elements.tableHead.append(headingRow);

  for (const [rowIndex, record] of filteredRecords.entries()) {
    const row = document.createElement("tr");
    row.style.setProperty("--row-index", String(rowIndex));
    for (const column of visibleColumns) {
      const cell = document.createElement("td");
      cell.title = formatValue(record.values[column.name]);
      if (state.section === "xodimlar" && column.name === "fio") {
        const identity = document.createElement("span");
        identity.className = "staff-identity";
        const avatar = document.createElement("span");
        avatar.className = `staff-avatar ${avatarColors[rowIndex % avatarColors.length]}`;
        avatar.setAttribute("aria-hidden", "true");
        avatar.textContent = initials(record.values[column.name]);
        const name = document.createElement("span");
        name.className = "staff-name";
        name.textContent = formatValue(record.values[column.name]);
        identity.append(avatar, name);
        cell.append(identity);
      } else if (state.section === "xodimlar" && column.name === "lavozim") {
        const badge = document.createElement("span");
        badge.className = "role-badge";
        badge.textContent = formatValue(record.values[column.name]);
        cell.append(badge);
      } else if (state.section === "loyihalar" && column.name === "qaror_id") {
        cell.textContent = formatLoyihaQaror(record.values);
        cell.title = record.values.qaror_nomi || cell.textContent;
      } else if (state.section === "qarorlar" && column.name === "xodim_id") {
        const employeeId = record.values[column.name];
        if (employeeId === null || employeeId === undefined || employeeId === "") {
          cell.textContent = "—";
        } else {
          const button = document.createElement("button");
          button.className = "employee-id-button";
          button.type = "button";
          button.textContent = formatValue(employeeId);
          button.setAttribute("aria-label", `Xodim ${employeeId} ma'lumotlarini ko'rish`);
          button.title = "Xodim ma'lumotlarini ko'rish uchun bosing";
          button.addEventListener("click", () => showEmployeeDetails(employeeId));
          cell.append(button);
        }
      } else if (column.name === "mahalla_id") {
        const chip = document.createElement("span");
        chip.className = "mahalla-chip";
        chip.textContent = resolveMahallaName(record.values[column.name]);
        cell.append(chip);
      } else if (/status|holat|hudud|region/i.test(column.name) && record.values[column.name] != null) {
        const badge = document.createElement("span");
        badge.className = `status-badge ${
          /hudud|region/i.test(column.name) ? "is-region" : statusTone(record.values[column.name])
        }`;
        badge.textContent = formatValue(record.values[column.name]);
        cell.append(badge);
      } else {
        cell.textContent = formatValue(record.values[column.name]);
      }
      row.append(cell);
    }
    const actions = document.createElement("td");
    actions.className = "actions-cell";
    if (record.id) {
      actions.append(
        createActionButton("Tahrirlash", "edit", () => openForm(record)),
        createActionButton("O'chirish", "delete", () => deleteRecord(record)),
      );
    } else {
      actions.textContent = "—";
    }
    row.append(actions);
    elements.tableBody.append(row);
  }

  const section = currentSection();
  const searchPlaceholders = {
    xodimlar: "Xodimni qidirish",
    mahalla_amaliy: "Mahallani qidirish",
    loyihalar: "Loyihani qidirish",
    murojaatlar: "Murojaatni qidirish",
    qarorlar: "Qarorni qidirish",
  };
  elements.search.placeholder = searchPlaceholders[section.name] || "Yozuvni qidirish";
  elements.title.textContent = section.label;
  elements.table.setAttribute("aria-label", `${section.label} ro'yxati`);
  elements.breadcrumb.textContent = section.label;
  elements.description.textContent = section.description;
  elements.tableTitle.textContent =
    `Barcha ${section.label.toLowerCase()} · ${section.schema}.${section.tableName}`;
  elements.recordCount.textContent = search
    ? `${filteredRecords.length} ta natija topildi`
    : state.records.length
      ? `${state.records.length} ta yozuv ko'rsatilmoqda`
      : "Yozuvlar topilmadi";
  elements.emptyState.hidden = filteredRecords.length > 0;
  const emptyHeading = elements.emptyState.querySelector("h3");
  const emptyDescription = elements.emptyState.querySelector("p");
  emptyHeading.textContent = search ? "Mos yozuv topilmadi" : "Hozircha yozuvlar yo'q";
  emptyDescription.textContent = search
    ? "Boshqa ism, telefon yoki qiymat bilan qidirib ko'ring."
    : "Birinchi yozuvni qo'shish uchun yuqoridagi tugmani bosing.";
  elements.pageIndicator.textContent = `${Math.floor(state.offset / pageSize) + 1}-sahifa`;
  elements.previousPage.disabled = state.offset === 0;
  elements.nextPage.disabled = state.records.length < pageSize;
  elements.summaryRecords.textContent =
    Number.isInteger(section.rowCount) ? section.rowCount.toLocaleString("uz-UZ") : "—";
  elements.summaryFields.textContent = String(state.columns.length || 0);
  elements.summarySource.textContent = section.tableName || "—";
  elements.summarySource.title = section.tableName || "";
  elements.summarySchema.textContent = section.schema
    ? `Schema: ${section.schema}`
    : "Ma'lumotlar bazasi";
}

function resolveMahallaName(id) {
  if (id === null || id === undefined || id === "") return "—";
  const mahalla = state.mahallas.find((item) => String(item.id) === String(id));
  return mahalla?.name || `ID ${formatValue(id)}`;
}

function formatLoyihaQaror(loyiha) {
  return formatValue(loyiha.qaror_raqami || loyiha.qaror_id);
}

function searchableValues(record) {
  const values = Object.values(record.values).map((value) => String(value ?? ""));
  if (Object.hasOwn(record.values, "mahalla_id")) {
    values.push(resolveMahallaName(record.values.mahalla_id));
  }
  return values;
}

function initials(value) {
  const parts = String(value || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return parts.slice(0, 2).map((part) => part[0].toLocaleUpperCase("uz")).join("");
}

function statusTone(value) {
  const status = String(value).toLocaleLowerCase("uz");
  if (/yakun|bajarildi|faol|tasdiq|ijobiy|hal qilindi/.test(status)) {
    return "is-positive";
  }
  if (/yangi|kutil|jarayon|ko'rib|ko‘rib/.test(status)) {
    return "is-pending";
  }
  if (/rad|bekor|muammo|salbiy/.test(status)) {
    return "is-negative";
  }
  return "";
}

function animatePageContent() {
  elements.pageContent.classList.remove("is-entering");
  void elements.pageContent.offsetWidth;
  elements.pageContent.classList.add("is-entering");
}

function createActionButton(label, kind, action) {
  const button = document.createElement("button");
  button.className = `row-action${kind === "delete" ? " delete" : ""}`;
  button.type = "button";
  button.setAttribute("aria-label", label);
  const icon = document.createElement("svg");
  icon.setAttribute("viewBox", "0 0 24 24");
  icon.setAttribute("aria-hidden", "true");
  icon.innerHTML =
    kind === "edit"
      ? '<path d="m14 5 5 5M4 20l4.2-.9L19 8.3a2.1 2.1 0 0 0-3-3L5.2 16.1 4 20Z"></path>'
      : '<path d="M4 7h16M10 11v6M14 11v6M5.5 7l1 13h11l1-13M9 7V4h6v3"></path>';
  const text = document.createElement("span");
  text.textContent = label;
  button.append(icon, text);
  button.addEventListener("click", action);
  return button;
}

async function showEmployeeDetails(employeeId) {
  const requestId = ++state.employeeRequestId;
  elements.employeeDetails.replaceChildren();
  elements.employeeDetails.hidden = true;
  elements.employeeError.textContent = "";
  elements.employeeError.hidden = true;
  elements.employeeLoading.hidden = false;
  elements.employeeDialog.showModal();

  try {
    const employee = await request(`/api/xodim/${encodeURIComponent(employeeId)}`);
    if (requestId !== state.employeeRequestId) return;
    const details = [
      ["Ism-familiyasi", employee.fish],
      ["Lavozimi", employee.lavozim],
      ["Mahallasi", employee.mahalla],
      ["Telefon raqami", employee.telefon],
    ];
    for (const [label, value] of details) {
      const row = document.createElement("div");
      row.className = "employee-detail-row";
      const term = document.createElement("dt");
      term.textContent = label;
      const description = document.createElement("dd");
      description.textContent = formatValue(value);
      row.append(term, description);
      elements.employeeDetails.append(row);
    }
    elements.employeeLoading.hidden = true;
    elements.employeeDetails.hidden = false;
  } catch (error) {
    if (requestId !== state.employeeRequestId) return;
    elements.employeeLoading.hidden = true;
    elements.employeeError.textContent = error.message;
    elements.employeeError.hidden = false;
  }
}

function formatValue(value) {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "object") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) {
    return new Intl.NumberFormat("uz-UZ", {
      maximumFractionDigits: 2,
    }).format(value);
  }
  return String(value);
}

async function loadRecords() {
  const requestId = ++state.requestId;
  clearNotice();
  elements.recordCount.textContent = "Ma'lumotlar yuklanmoqda...";
  elements.dataCard.classList.add("is-loading");
  elements.dataCard.setAttribute("aria-busy", "true");
  elements.fetchProgress.classList.add("is-active");
  try {
    const query = new URLSearchParams({
      limit: String(pageSize),
      offset: String(state.offset),
    });
    const data = await request(`/api/tables/${state.section}?${query}`);
    if (requestId !== state.requestId) return;
    state.columns = data.columns;
    state.records = data.records;
    renderTable();
    elements.connectionStatus.textContent = "Ma'lumotlar bazasiga ulangan";
    elements.statusDot.classList.add("connected");
    if (
      state.mahallaError &&
      state.columns.some((column) => column.name === "mahalla_id")
    ) {
      showNotice(`Mahalla nomlarini yuklab bo'lmadi; ID ko'rsatilmoqda. ${state.mahallaError}`);
    }
  } catch (error) {
    if (requestId !== state.requestId) return;
    state.columns = [];
    state.records = [];
    renderTable();
    elements.recordCount.textContent = "Ma'lumotlarni yuklab bo'lmadi";
    elements.connectionStatus.textContent = "Ulanishda xatolik";
    elements.statusDot.classList.remove("connected");
    showNotice(error.message);
  } finally {
    if (requestId === state.requestId) {
      elements.dataCard.classList.remove("is-loading");
      elements.dataCard.removeAttribute("aria-busy");
      elements.fetchProgress.classList.remove("is-active");
    }
  }
}

async function loadTableMappings() {
  const tables = await request("/api/tables");
  for (const table of tables) {
    const section = sections.find((item) => item.name === table.key);
    if (!section) continue;
    section.tableName = table.name || section.name;
    section.schema = table.schema || "topilmadi";
    section.rowCount = table.rows;
  }
}

async function loadMahallaOptions() {
  const section = sections.find((item) => item.name === "mahalla_amaliy");
  if (!section?.tableName || section.schema === "topilmadi") {
    state.mahallas = [];
    state.mahallaError = "Mahallalar jadvali topilmadi.";
    return;
  }

  try {
    const mahallas = [];
    let offset = 0;
    while (true) {
      const query = new URLSearchParams({ limit: "500", offset: String(offset) });
      const data = await request(`/api/tables/mahalla_amaliy?${query}`);
      mahallas.push(
        ...data.records
          .map(({ values }) => ({
            id: values.mahalla_id,
            name: values.mahalla_nomi,
          }))
          .filter((mahalla) => mahalla.id !== null && mahalla.id !== undefined && mahalla.name),
      );
      if (data.records.length < 500) break;
      offset += data.records.length;
    }
    state.mahallas = mahallas;
    state.mahallaError = null;
  } catch (error) {
    state.mahallas = [];
    state.mahallaError = error.message;
  }
}

function inputTypeFor(column) {
  const type = column.type.toLowerCase();
  if (type.includes("bool")) return "checkbox";
  if (type.includes("date") && !type.includes("time")) return "date";
  if (type.includes("timestamp")) return "datetime-local";
  if (type.includes("time")) return "time";
  if (
    type.includes("int") ||
    type.includes("numeric") ||
    type.includes("decimal") ||
    type.includes("float") ||
    type.includes("double") ||
    type.includes("real")
  ) {
    return "number";
  }
  return "text";
}

function openForm(record = null) {
  state.editing = record;
  const section = currentSection();
  const singularNames = {
    xodimlar: "xodim",
    mahalla_amaliy: "mahalla",
    loyihalar: "loyiha",
    murojaatlar: "murojaat",
    qarorlar: "qaror",
  };
  const editTitles = {
    xodimlar: "Xodimni tahrirlash",
    mahalla_amaliy: "Mahallani tahrirlash",
    loyihalar: "Loyihani tahrirlash",
    murojaatlar: "Murojaatni tahrirlash",
    qarorlar: "Qarorni tahrirlash",
  };
  const singular = singularNames[section.name] || "yozuv";
  elements.dialogTitle.textContent = record
    ? editTitles[section.name] || "Yozuvni tahrirlash"
    : `Yangi ${singular}`;
  elements.dialogSubtitle.textContent = `${section.schema}.${section.tableName} jadvaliga yangi yozuv qo'shing.`;
  elements.formError.hidden = true;
  elements.formError.textContent = "";
  elements.saveButton.disabled = false;
  elements.saveButton.textContent = "Saqlash";
  elements.fields.replaceChildren();

  for (const column of state.columns) {
    if (column.generated) continue;
    const wrapper = document.createElement("div");
    wrapper.className = "form-field";
    const label = document.createElement("label");
    label.htmlFor = `field-${column.name}`;
    label.textContent = `${formLabels[column.name] || columnLabels[column.name] || column.name.replaceAll("_", " ").toLocaleUpperCase("uz")}${column.nullable ? "" : " *"}`;
    wrapper.append(label);

    const inputType = inputTypeFor(column);
    let input;
    if (column.name === "mahalla_id") {
      input = document.createElement("select");
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Mahallani tanlang";
      input.append(placeholder);

      const selectedId = record?.values[column.name];
      const hasSelectedMahalla = state.mahallas.some(
        (mahalla) => String(mahalla.id) === String(selectedId),
      );
      if (selectedId !== null && selectedId !== undefined && !hasSelectedMahalla) {
        const missingMahalla = document.createElement("option");
        missingMahalla.value = String(selectedId);
        missingMahalla.textContent = resolveMahallaName(selectedId);
        input.append(missingMahalla);
      }
      for (const mahalla of state.mahallas) {
        const option = document.createElement("option");
        option.value = String(mahalla.id);
        option.textContent = mahalla.name;
        input.append(option);
      }
      if (selectedId !== null && selectedId !== undefined) {
        input.value = String(selectedId);
      }
    } else if (column.type.toLowerCase().includes("json")) {
      input = document.createElement("textarea");
    } else {
      input = document.createElement("input");
      input.type = inputType;
      if (inputType === "number") input.step = "any";
      if (inputType === "checkbox") input.checked = Boolean(record?.values[column.name]);
    }
    input.id = `field-${column.name}`;
    input.name = column.name;
    input.dataset.type = column.type.toLowerCase();
    input.dataset.checkbox = String(inputType === "checkbox");
    input.required = !column.nullable && !column.primary_key;
    input.disabled = Boolean(record && column.primary_key && column.name !== "mahalla_id");
    if (inputType !== "checkbox") {
      input.value = formatInputValue(record?.values[column.name], inputType);
    }
    wrapper.append(input);
    if (column.nullable) {
      const hint = document.createElement("span");
      hint.className = "field-hint";
      hint.textContent = "Ixtiyoriy";
      wrapper.append(hint);
    }
    elements.fields.append(wrapper);
  }

  elements.dialog.showModal();
  elements.fields.querySelector("input:not(:disabled), select:not(:disabled), textarea")?.focus();
}

function formatInputValue(value, type) {
  if (value === null || value === undefined) return "";
  const text = String(value);
  if (type === "datetime-local") return text.slice(0, 16);
  return text;
}

function readFormValues() {
  const values = {};
  for (const input of elements.form.querySelectorAll("[name]")) {
    if (input.disabled) continue;
    if (input.dataset.checkbox === "true") {
      values[input.name] = input.checked;
      continue;
    }
    if (input.value === "") {
      values[input.name] = null;
      continue;
    }
    const type = input.dataset.type;
    if (type.includes("int")) {
      values[input.name] = Number.parseInt(input.value, 10);
    } else if (type.includes("numeric") || type.includes("decimal") || type.includes("float") || type.includes("real")) {
      values[input.name] = Number(input.value);
    } else if (type.includes("json")) {
      try {
        values[input.name] = JSON.parse(input.value);
      } catch {
        throw new Error(`${input.name} maydoniga to'g'ri JSON kiriting.`);
      }
    } else {
      values[input.name] = input.value;
    }
  }
  return values;
}

async function saveRecord(event) {
  event.preventDefault();
  elements.saveButton.disabled = true;
  elements.saveButton.textContent = "Saqlanmoqda...";
  elements.formError.hidden = true;

  try {
    const editingMahallas = state.section === "mahalla_amaliy";
    const values = readFormValues();
    const path = `/api/tables/${state.section}${state.editing ? `/${encodeURIComponent(state.editing.id)}` : ""}`;
    await request(path, {
      method: state.editing ? "PATCH" : "POST",
      body: JSON.stringify({ values }),
    });
    if (!state.editing) {
      const section = currentSection();
      section.rowCount = (section.rowCount || 0) + 1;
    }
    if (editingMahallas) {
      await loadMahallaOptions();
    }
    await closeDialog(elements.dialog);
    await loadRecords();
  } catch (error) {
    elements.formError.textContent = error.message;
    elements.formError.hidden = false;
  } finally {
    elements.saveButton.disabled = false;
    elements.saveButton.textContent = "Saqlash";
  }
}

async function deleteRecord(record) {
  const section = currentSection();
  state.pendingDelete = record;
  elements.deleteDescription.textContent = Object.entries(record.values)
    .slice(0, 3)
    .map(([key, value]) => `${key}: ${formatValue(value)}`)
    .join(" · ");
  elements.deleteError.hidden = true;
  elements.deleteError.textContent = "";
  elements.confirmDelete.disabled = false;
  elements.confirmDelete.textContent = "O'chirish";
  elements.deleteDialog.showModal();
}

async function confirmDeleteRecord() {
  if (!state.pendingDelete) return;
  const record = state.pendingDelete;
  elements.confirmDelete.disabled = true;
  elements.confirmDelete.textContent = "O'chirilmoqda...";
  try {
    const deletingMahalla = state.section === "mahalla_amaliy";
    await request(`/api/tables/${state.section}/${encodeURIComponent(record.id)}`, {
      method: "DELETE",
    });
    const section = currentSection();
    section.rowCount = Math.max(0, (section.rowCount || 0) - 1);
    if (state.records.length === 1 && state.offset > 0) {
      state.offset = Math.max(0, state.offset - pageSize);
    }
    if (deletingMahalla) {
      await loadMahallaOptions();
    }
    state.pendingDelete = null;
    await closeDialog(elements.deleteDialog);
    await loadRecords();
  } catch (error) {
    elements.deleteError.textContent = error.message;
    elements.deleteError.hidden = false;
    elements.confirmDelete.disabled = false;
    elements.confirmDelete.textContent = "O'chirish";
  }
}

function closeDialog(dialog) {
  if (!dialog.open) return Promise.resolve();
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    dialog.close();
    return Promise.resolve();
  }
  dialog.classList.add("is-closing");
  return new Promise((resolve) => {
    window.setTimeout(() => {
      if (dialog.open) dialog.close();
      dialog.classList.remove("is-closing");
      resolve();
    }, 160);
  });
}

document.querySelector("#add-record").addEventListener("click", () => openForm());
elements.search.addEventListener("input", () => {
  state.search = elements.search.value;
  renderTable();
});
document.querySelector("#refresh-records").addEventListener("click", loadRecords);
document.querySelector("#previous-page").addEventListener("click", () => {
  state.offset = Math.max(0, state.offset - pageSize);
  loadRecords();
});
document.querySelector("#next-page").addEventListener("click", () => {
  if (state.records.length < pageSize) return;
  state.offset += pageSize;
  loadRecords();
});
document.querySelector("#close-dialog").addEventListener("click", () => closeDialog(elements.dialog));
document.querySelector("#cancel-dialog").addEventListener("click", () => closeDialog(elements.dialog));
document.querySelector("#cancel-delete").addEventListener("click", () => closeDialog(elements.deleteDialog));
document.querySelector("#close-employee-dialog").addEventListener("click", () => closeDialog(elements.employeeDialog));
document.querySelector("#close-employee-dialog-footer").addEventListener("click", () => closeDialog(elements.employeeDialog));
elements.confirmDelete.addEventListener("click", confirmDeleteRecord);
for (const dialog of [elements.dialog, elements.deleteDialog, elements.employeeDialog]) {
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    closeDialog(dialog);
  });
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) closeDialog(dialog);
  });
}
elements.form.addEventListener("submit", saveRecord);
window.addEventListener("hashchange", () => {
  const requestedSection = window.location.hash.slice(1);
  if (sections.some((section) => section.name === requestedSection)) {
    state.section = requestedSection;
    state.offset = 0;
    state.search = "";
    elements.search.value = "";
    renderNavigation();
    animatePageContent();
    loadRecords();
  }
});

const hashSection = window.location.hash.slice(1);
if (sections.some((section) => section.name === hashSection)) {
  state.section = hashSection;
}
async function initialize() {
  renderNavigation();
  try {
    await loadTableMappings();
    await loadMahallaOptions();
    renderNavigation();
  } catch (error) {
    showNotice(error.message);
  }
  await loadRecords();
}

initialize();
