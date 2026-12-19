// COPY of the live dashboard's task rules, for the parity tests ONLY. Live keeps these inside browser code and an API
// handler, so they cannot be imported; each function below says which live file and lines it was copied from, so a
// reviewer can diff them. Behaviour is unchanged except the two marked "INJECTED": live reads the browser clock and the
// signed-in person / screen filters from the page; here they are parameters. If live's files change, re-copy and
// regenerate with scripts/parity/gen-tasks-fixtures.mjs.
//
// Dates: live compares in the BROWSER's time zone. The parity tests run with TZ=Asia/Karachi (the shops' zone), which is
// what a Pakistani browser gives.

// finance-dashboard/api/tasks/save.js:14-16
export const VALID_STATUSES = ["todo", "doing", "done", "blocked"];
export const VALID_PRIORITIES = ["low", "medium", "high"];
export const VALID_DEPARTMENTS = ["finance", "ecom", "planning", "retail", "marketing", "warehouse", "hr", "consultant", "treasury", "general", "all"];

// finance-dashboard/tasks/index.html:234-237 (isOverdue). INJECTED: `now` replaces `new Date()`.
export function isOverdue(s, now) {
  if (!s) return false;
  try { const due = new Date(s); due.setHours(23, 59, 59); return due < now; } catch { return false; }
}

// finance-dashboard/tasks/index.html:276-291 (computeKpis), the counting only. INJECTED: `me` is the signed-in email,
// `now` replaces `new Date()` / `Date.now()`. Returns the six numbers the page shows plus the ids behind "overdue".
export function computeKpis(allTasks, me, now) {
  const overdueTasks = allTasks.filter(t => t.status !== 'done' && isOverdue(t.due_date, now));
  const overdue = overdueTasks.length;
  const todo = allTasks.filter(t => t.status === 'todo').length;
  const doing = allTasks.filter(t => t.status === 'doing').length;
  const blocked = allTasks.filter(t => t.status === 'blocked').length;
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const done = allTasks.filter(t => t.status === 'done' && t.completed_at && new Date(t.completed_at) > thirtyDaysAgo).length;
  const mine = allTasks.filter(t => t.assigned_to === me && t.status !== 'done').length;
  return { overdue, todo, doing, blocked, done, mine, overdueIds: overdueTasks.map(t => String(t.id)) };
}

// finance-dashboard/tasks/index.html:301-325 (render: filters and sorting; the HTML building at :327-348 is not copied).
// INJECTED: `f` = { search, assignee, dept, status, priority, sort } are the screen's controls (live's defaults:
// status "open" at :129, sort "due" at :143, assignee = the signed-in person at :259-261, the rest empty).
export function renderRows(allTasks, f) {
  const search = (f.search || '').toLowerCase();
  const assignee = f.assignee;
  const dept = f.dept;
  const status = f.status;
  const priority = f.priority;
  const sort = f.sort;

  let rows = allTasks.slice();
  if (search) rows = rows.filter(t =>
    (t.title || '').toLowerCase().includes(search) ||
    (t.description || '').toLowerCase().includes(search) ||
    (t.notes || '').toLowerCase().includes(search));
  if (assignee) rows = rows.filter(t => t.assigned_to === assignee);
  if (dept) rows = rows.filter(t => t.department === dept);
  if (status === 'open') rows = rows.filter(t => t.status !== 'done');
  else if (status) rows = rows.filter(t => t.status === status);
  if (priority) rows = rows.filter(t => t.priority === priority);

  const prioRank = { high: 0, medium: 1, low: 2 };
  if (sort === 'due') {
    rows.sort((a, b) => {
      const aDue = a.due_date ? new Date(a.due_date).getTime() : Infinity;
      const bDue = b.due_date ? new Date(b.due_date).getTime() : Infinity;
      return aDue - bDue;
    });
  } else if (sort === 'priority') {
    rows.sort((a, b) => (prioRank[a.priority] ?? 1) - (prioRank[b.priority] ?? 1));
  } else if (sort === 'created') {
    rows.sort((a, b) => (new Date(b.created_at)) - (new Date(a.created_at)));
  } else if (sort === 'updated') {
    rows.sort((a, b) => (new Date(b.updated_at || b.created_at)) - (new Date(a.updated_at || a.created_at)));
  }
  return rows;
}

// finance-dashboard/api/tasks/save.js:32-43 (validation of a new task). Returns null when accepted, else the error text.
// Also the stored values at :95-111 that matter for comparison: title is trimmed, not cut; priority/status/department
// are lower-cased; the stored object is returned as `stored`.
export function validateNew(body) {
  if (!body.title || typeof body.title !== 'string' || body.title.trim().length === 0) return { error: 'title is required' };
  if (!body.assigned_to || typeof body.assigned_to !== 'string') return { error: 'assigned_to (email) is required' };
  const status = (body.status || 'todo').toLowerCase();
  if (!VALID_STATUSES.includes(status)) return { error: `status must be one of ${VALID_STATUSES.join(', ')}` };
  const priority = (body.priority || 'medium').toLowerCase();
  if (!VALID_PRIORITIES.includes(priority)) return { error: `priority must be one of ${VALID_PRIORITIES.join(', ')}` };
  const department = (body.department || 'general').toLowerCase();
  if (!VALID_DEPARTMENTS.includes(department)) return { error: `department must be one of ${VALID_DEPARTMENTS.join(', ')}` };
  return { stored: { title: String(body.title).trim(), assigned_to: String(body.assigned_to).toLowerCase(), department, priority, status, due_date: body.due_date || null } };
}

/** The whole live answer for one task book: what the tests save in the fixture and compare. */
export function runLiveTasks({ tasks, me, nowIso, validations }) {
  const now = new Date(nowIso);
  const kpis = computeKpis(tasks, me, now);
  const view = (f) => renderRows(tasks, f).map(t => String(t.id));
  return {
    kpis,
    views: {
      default: view({ assignee: me, status: 'open', sort: 'due' }),
      openAll: view({ status: 'open', sort: 'due' }),
      openByPriority: view({ status: 'open', sort: 'priority' }),
      doneAll: view({ status: 'done', sort: 'due' }),
    },
    validations: (validations || []).map(v => ({ name: v.name, ...validateNew(v.body) })),
  };
}
