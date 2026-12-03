/* ==========================================================================
   ACCELERATOR — Complete Offline-First PWA Application Engine (app.js)
   Zero Demo Data | Offline Sync Queue | Conflict Resolver | PIN Lock | AI
   ========================================================================== */

const STORAGE_KEYS = {
  DB: 'accelerator_local_db_v1',
  QUEUE: 'accelerator_sync_queue_v1',
  CONFIG: 'accelerator_config_v1',
  LAST_ROLLOVER: 'accelerator_last_rollover_date'
};

const EMPTY_DB = {
  Tasks: [], Daily_Schedule: [], Appointments: [], Reminders: [],
  Exercise_Plans: [], Family_Profiles: [], Health_Reminders: [],
  Personal_Finance_Lists: [], Goals: [], Goal_Milestones: [],
  Habits: [], Habit_History: [], Notebook: [], AI_Insights: [],
  Settings: [], Sync_Queue: [], Conflict_Records: [],
  Activity_History: [], Backup_Logs: []
};

const QUOTES = [
  "Small daily improvements over time lead to stunning results.",
  "Discipline is choosing between what you want now and what you want most.",
  "Focus on being productive instead of busy.",
  "Your future is created by what you do today, not tomorrow.",
  "Clarity precedes mastery. Plan your day with intention."
];

let state = {
  db: loadLocalDB(),
  queue: loadSyncQueue(),
  config: loadConfig(),
  pinHash: sessionStorage.getItem('acc_pin_hash') || '',
  pinBuffer: '',
  syncStatus: 'SYNCED', // SYNCED | WAITING | SYNC FAILED
  activeView: 'home',
  plannerDate: todayStr(),
  plannerSubtab: 'tasks',
  reminderTab: 'upcoming',
  healthTab: 'exercise',
  financeTab: 'Short Buying List',
  goalsTab: 'Short-term',
  goalReportPeriod: 'daily',
  reportRange: 'daily',
  editingContext: null,
  lastAiSuggestion: '',
  inactivityTimer: null
};

/* ==================== INITIALIZATION ==================== */
document.addEventListener('DOMContentLoaded', () => {
  applyTheme(state.config.theme || 'auto');
  registerServiceWorker();
  setupLockScreen();
  setupNavigation();
  setupFormsAndModals();
  setupSettingsHandlers();
  setupAIHandlers();
  startClockAndRolloverLoop();

  if (state.pinHash) {
    unlockAppShell();
  } else {
    document.getElementById('lock-screen').classList.remove('hidden');
    if (!state.config.scriptUrl) {
      document.getElementById('setup-url-box').classList.remove('hidden');
    }
  }
  refreshIcons();
});

function refreshIcons() {
  if (window.lucide) window.lucide.createIcons();
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

/* ==================== LOCAL STORAGE HELPERS ==================== */
function loadLocalDB() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DB);
    return raw ? Object.assign({}, EMPTY_DB, JSON.parse(raw)) : JSON.parse(JSON.stringify(EMPTY_DB));
  } catch (e) {
    return JSON.parse(JSON.stringify(EMPTY_DB));
  }
}

function saveLocalDB() {
  localStorage.setItem(STORAGE_KEYS.DB, JSON.stringify(state.db));
}

function loadSyncQueue() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEYS.QUEUE) || '[]');
  } catch (e) {
    return [];
  }
}

function saveSyncQueue() {
  localStorage.setItem(STORAGE_KEYS.QUEUE, JSON.stringify(state.queue));
  updateSyncPill();
}

function loadConfig() {
  try {
    return Object.assign({
      scriptUrl: '',
      displayName: 'Anwar',
      theme: 'auto',
      lockMinutes: 5,
      aiEnabled: true,
      sleepBedtime: '23:00',
      sleepWaketime: '06:00',
      sleepReminder: false
    }, JSON.parse(localStorage.getItem(STORAGE_KEYS.CONFIG) || '{}'));
  } catch (e) {
    return { scriptUrl: '', displayName: 'Anwar', theme: 'auto', lockMinutes: 5, aiEnabled: true };
  }
}

function saveConfig() {
  localStorage.setItem(STORAGE_KEYS.CONFIG, JSON.stringify(state.config));
}

function todayStr() {
  const d = new Date();
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function tomorrowStr() {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function uid(prefix = 'REC') {
  return prefix + '_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6);
}

async function sha256(text) {
  const buf = new TextEncoder().encode(text);
  const hashBuf = await crypto.subtle.digest('SHA-256', buf);
  return Array.from(new Uint8Array(hashBuf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(el._t);
  el._t = setTimeout(() => el.classList.add('hidden'), 2800);
}

/* ==================== PIN SECURITY & AUTO-LOCK ==================== */
function setupLockScreen() {
  const urlInput = document.getElementById('apps-script-url');
  urlInput.value = state.config.scriptUrl || '';

  document.getElementById('btn-toggle-url').addEventListener('click', () => {
    document.getElementById('setup-url-box').classList.toggle('hidden');
  });

  document.querySelectorAll('.key-btn[data-key]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (state.pinBuffer.length < 4) {
        state.pinBuffer += btn.dataset.key;
        renderPinDots();
        if (state.pinBuffer.length === 4) verifyEnteredPin();
      }
    });
  });

  document.getElementById('btn-pin-backspace').addEventListener('click', () => {
    state.pinBuffer = state.pinBuffer.slice(0, -1);
    renderPinDots();
  });

  document.getElementById('btn-pin-recovery').addEventListener('click', () => {
    alert(
      'SAFE PIN RECOVERY:\n\n' +
      'Your PIN hash is stored privately inside your Google Sheet\'s Apps Script Properties (never in GitHub).\n\n' +
      'To reset if forgotten:\n' +
      '1. Open your Google Sheet (ACCELERATOR_DB).\n' +
      '2. Click Extensions > Apps Script > Project Settings (Gear icon).\n' +
      '3. Under Script Properties, delete PIN_HASH and re-run setupAcceleratorDatabase() to reset PIN to 1234.'
    );
  });

  document.getElementById('btn-lock-now').addEventListener('click', lockAppShell);
}

function renderPinDots() {
  const dots = document.querySelectorAll('#pin-dots span');
  dots.forEach((d, i) => d.classList.toggle('filled', i < state.pinBuffer.length));
}

async function verifyEnteredPin() {
  const enteredUrl = document.getElementById('apps-script-url').value.trim();
  if (enteredUrl) {
    state.config.scriptUrl = enteredUrl;
    saveConfig();
  }

  const hash = await sha256(state.pinBuffer);
  const errEl = document.getElementById('pin-error');
  errEl.classList.add('hidden');

  const localSavedHash = localStorage.getItem('acc_device_pin_hash');

  if (!navigator.onLine && localSavedHash && localSavedHash === hash) {
    state.pinHash = hash;
    sessionStorage.setItem('acc_pin_hash', hash);
    state.pinBuffer = '';
    renderPinDots();
    unlockAppShell();
    return;
  }

  if (!state.config.scriptUrl) {
    const defaultHash = await sha256('1234');
    if (hash === defaultHash || (localSavedHash && hash === localSavedHash)) {
      state.pinHash = hash;
      localStorage.setItem('acc_device_pin_hash', hash);
      sessionStorage.setItem('acc_pin_hash', hash);
      state.pinBuffer = '';
      renderPinDots();
      unlockAppShell();
      showToast('Unlocked locally. Add Google Script URL in Settings to sync.');
      return;
    }
  }

  try {
    const res = await fetch(state.config.scriptUrl, {
      method: 'POST',
      body: JSON.stringify({ action: 'verify_pin', pin_hash: hash })
    });
    const json = await res.json();
    if (json.ok) {
      state.pinHash = hash;
      localStorage.setItem('acc_device_pin_hash', hash);
      sessionStorage.setItem('acc_pin_hash', hash);
      state.pinBuffer = '';
      renderPinDots();
      unlockAppShell();
      syncWithServer(true);
    } else {
      throw new Error('Invalid PIN');
    }
  } catch (e) {
    if (localSavedHash && localSavedHash === hash) {
      state.pinHash = hash;
      sessionStorage.setItem('acc_pin_hash', hash);
      state.pinBuffer = '';
      renderPinDots();
      unlockAppShell();
      showToast('Offline mode unlocked');
    } else {
      state.pinBuffer = '';
      renderPinDots();
      errEl.classList.remove('hidden');
    }
  }
}

function unlockAppShell() {
  document.getElementById('lock-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');
  runAutomaticPendingRollover();
  renderAllViews();
  resetInactivityTimer();
  ['click', 'touchstart', 'keydown'].forEach(evt =>
    document.addEventListener(evt, resetInactivityTimer, { passive: true })
  );
}

function lockAppShell() {
  state.pinHash = '';
  state.pinBuffer = '';
  sessionStorage.removeItem('acc_pin_hash');
  renderPinDots();
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('lock-screen').classList.remove('hidden');
}

function resetInactivityTimer() {
  clearTimeout(state.inactivityTimer);
  const mins = Number(state.config.lockMinutes || 5);
  state.inactivityTimer = setTimeout(lockAppShell, mins * 60 * 1000);
}

/* ==================== DATA MUTATION & OFFLINE SYNC ENGINE ==================== */
function upsertRecord(tableName, recordObj, logSummary = '') {
  const now = new Date().toISOString();
  const table = state.db[tableName] || [];
  const idx = table.findIndex(r => String(r.id) === String(recordObj.id));
  const baseVersion = idx >= 0 ? Number(table[idx].version || 1) : 0;

  const fullRecord = Object.assign(
    {
      id: recordObj.id || uid(tableName.slice(0, 3).toUpperCase()),
      created_at: idx >= 0 ? table[idx].created_at : now,
      updated_at: now,
      version: baseVersion + 1,
      status: 'ACTIVE',
      is_deleted: false
    },
    idx >= 0 ? table[idx] : {},
    recordObj,
    { updated_at: now, version: baseVersion + 1 }
  );

  if (idx >= 0) table[idx] = fullRecord;
  else table.push(fullRecord);

  state.db[tableName] = table;

  if (logSummary) {
    state.db.Activity_History.push({
      id: uid('ACT'),
      created_at: now,
      updated_at: now,
      version: 1,
      status: 'LOGGED',
      module: tableName,
      action_type: idx >= 0 ? 'UPDATE' : 'CREATE',
      summary: logSummary,
      record_date: todayStr(),
      is_deleted: false
    });
  }

  saveLocalDB();

  state.queue.push({
    sync_id: uid('SYNC'),
    table_name: tableName,
    record: fullRecord,
    base_version: baseVersion,
    op: idx >= 0 ? 'UPDATE' : 'CREATE'
  });
  saveSyncQueue();
  renderAllViews();
  syncWithServer(false);
}

function softDeleteRecord(tableName, id, label = 'Record') {
  if (!confirm(`Delete "${label}"?`)) return;
  upsertRecord(tableName, { id: id, is_deleted: true, status: 'DELETED' }, `Deleted ${label}`);
  showToast('Deleted');
}

function updateSyncPill() {
  const pill = document.getElementById('sync-status-pill');
  const txt = document.getElementById('sync-status-text');
  const detail = document.getElementById('settings-sync-detail');

  pill.classList.remove('status-synced', 'status-waiting', 'status-failed');

  if (state.syncStatus === 'SYNC FAILED') {
    pill.classList.add('status-failed');
    txt.textContent = 'SYNC FAILED';
  } else if (state.queue.length > 0 || !navigator.onLine) {
    pill.classList.add('status-waiting');
    txt.textContent = `WAITING (${state.queue.length})`;
  } else {
    pill.classList.add('status-synced');
    txt.textContent = 'SYNCED';
  }
  if (detail) detail.textContent = txt.textContent;
}

async function syncWithServer(fullPull = false) {
  if (!state.config.scriptUrl || !state.pinHash) {
    updateSyncPill();
    return;
  }
  if (!navigator.onLine) {
    state.syncStatus = 'WAITING';
    updateSyncPill();
    return;
  }

  try {
    if (state.queue.length > 0) {
      const batch = [...state.queue];
      const res = await fetch(state.config.scriptUrl, {
        method: 'POST',
        body: JSON.stringify({
          action: 'sync_batch',
          pin_hash: state.pinHash,
          changes: batch
        })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Sync failed');

      const sentIds = new Set(batch.map(b => b.sync_id));
      state.queue = state.queue.filter(q => !sentIds.has(q.sync_id));
      if (json.data) state.db = Object.assign({}, EMPTY_DB, json.data);
      saveLocalDB();
      saveSyncQueue();
    } else if (fullPull) {
      const res = await fetch(state.config.scriptUrl, {
        method: 'POST',
        body: JSON.stringify({ action: 'pull_all', pin_hash: state.pinHash })
      });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error || 'Pull failed');
      if (json.data) {
        state.db = Object.assign({}, EMPTY_DB, json.data);
        saveLocalDB();
      }
    }

    state.syncStatus = 'SYNCED';
    updateSyncPill();
    renderAllViews();
  } catch (err) {
    state.syncStatus = 'SYNC FAILED';
    updateSyncPill();
  }
}

window.addEventListener('online', () => {
  showToast('Internet connected — syncing...');
  syncWithServer(true);
});
window.addEventListener('offline', updateSyncPill);

/* ==================== AUTOMATIC END-OF-DAY PENDING ROLLOVER ==================== */
function runAutomaticPendingRollover() {
  const today = todayStr();
  let changed = false;

  (state.db.Tasks || []).forEach(task => {
    if (!isDeleted(task) && task.status === 'ACTIVE' && task.assigned_date && task.assigned_date < today) {
      task.status = 'PENDING';
      upsertRecord('Tasks', { id: task.id, status: 'PENDING' }, `Moved unfinished task to Pending: ${task.title}`);
      changed = true;
    }
  });

  if (changed) showToast('Unfinished past tasks moved to Pending Tasks');
}

function isDeleted(r) {
  return r.is_deleted === true || String(r.is_deleted).toUpperCase() === 'TRUE';
}

/* ==================== CLOCK, GREETING & REMINDER CHECKER ==================== */
function startClockAndRolloverLoop() {
  const tick = () => {
    const now = new Date();
    document.getElementById('personal-greeting').textContent = `Hello, ${state.config.displayName || 'Anwar'}! 👋`;
    document.getElementById('live-date').textContent = now.toLocaleDateString('en-US', {
      weekday: 'short', month: 'short', day: 'numeric', year: 'numeric'
    });
    document.getElementById('live-clock').textContent = now.toLocaleTimeString('en-US', {
      hour: '2-digit', minute: '2-digit'
    });

    const dayIndex = now.getDate() % QUOTES.length;
    document.getElementById('daily-quote').textContent = `"${QUOTES[dayIndex]}"`;

    checkDueReminders(now);
  };
  tick();
  setInterval(tick, 30000);
}

function checkDueReminders(now) {
  const nowIso = now.toISOString().slice(0, 16);
  (state.db.Reminders || []).forEach(rem => {
    if (isDeleted(rem) || rem.status !== 'UPCOMING') return;
    if (rem.remind_at && rem.remind_at <= nowIso && !rem._notified) {
      rem._notified = true;
      showToast(`Reminder: ${rem.title}`);
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('ACCELERATOR Reminder', { body: rem.title });
      }
    }
  });
}

/* ==================== NAVIGATION & TABS ==================== */
function setupNavigation() {
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.target));
  });

  document.querySelectorAll('.more-tile').forEach(tile => {
    tile.addEventListener('click', () => switchView(tile.dataset.module));
  });

  document.querySelectorAll('[data-back]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.back));
  });
  document.querySelectorAll('[data-nav]').forEach(btn => {
    btn.addEventListener('click', () => switchView(btn.dataset.nav));
  });

  document.getElementById('btn-open-ai').addEventListener('click', () => switchView('ai'));
  document.getElementById('sync-status-pill').addEventListener('click', () => {
    showToast('Syncing with Google Sheets...');
    syncWithServer(true);
  });

  const datePicker = document.getElementById('planner-date-picker');
  datePicker.value = state.plannerDate;
  datePicker.addEventListener('change', e => {
    state.plannerDate = e.target.value || todayStr();
    renderPlannerView();
  });

  document.querySelectorAll('#planner-subtabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#planner-subtabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.plannerSubtab = pill.dataset.subtab;
      document.querySelectorAll('#view-planner .subtab-panel').forEach(panel => panel.classList.add('hidden'));
      document.getElementById(`planner-tab-${state.plannerSubtab}`).classList.remove('hidden');
      renderPlannerView();
    });
  });

  document.getElementById('btn-quick-add-task').addEventListener('click', () => {
    const inp = document.getElementById('quick-task-input');
    const title = inp.value.trim();
    if (!title) return;
    const sameDayTasks = getTasksForDate(state.plannerDate);
    const nextSerial = String(sameDayTasks.length + 1).padStart(2, '0');
    upsertRecord('Tasks', {
      title: title,
      assigned_date: state.plannerDate,
      serial_no: nextSerial,
      status: 'ACTIVE',
      notes: ''
    }, `Added task: ${title}`);
    inp.value = '';
  });

  document.querySelectorAll('#reminder-subtabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#reminder-subtabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.reminderTab = pill.dataset.remtab;
      renderRemindersView();
    });
  });

  document.querySelectorAll('#health-subtabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#health-subtabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.healthTab = pill.dataset.htab;
      document.querySelectorAll('#view-health .subtab-panel').forEach(p => p.classList.add('hidden'));
      document.getElementById(`health-tab-${state.healthTab}`).classList.remove('hidden');
      renderHealthView();
    });
  });

  document.querySelectorAll('#finance-subtabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#finance-subtabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.financeTab = pill.dataset.ftab;
      renderFinanceView();
    });
  });

  document.querySelectorAll('#goals-subtabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#goals-subtabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.goalsTab = pill.dataset.gtab;
      const isRep = state.goalsTab === 'Reports';
      document.getElementById('goals-main-panel').classList.toggle('hidden', isRep);
      document.getElementById('goals-reports-panel').classList.toggle('hidden', !isRep);
      renderGoalsView();
    });
  });

  document.querySelectorAll('#goal-report-period .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#goal-report-period .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.goalReportPeriod = pill.dataset.period;
      renderGoalReports();
    });
  });

  document.querySelectorAll('#report-range-tabs .pill').forEach(pill => {
    pill.addEventListener('click', () => {
      document.querySelectorAll('#report-range-tabs .pill').forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      state.reportRange = pill.dataset.rrange;
      document.getElementById('custom-report-dates').classList.toggle('hidden', state.reportRange !== 'custom');
      renderReportsView();
    });
  });

  ['report-search', 'report-module-filter', 'report-start-date', 'report-end-date'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderReportsView);
  });

  ['notebook-search', 'notebook-category-filter'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderNotebookView);
  });

  ['task-history-search', 'task-history-date'].forEach(id => {
    document.getElementById(id).addEventListener('input', renderPlannerView);
  });

  document.getElementById('btn-review-conflicts').addEventListener('click', openConflictModal);
  document.getElementById('btn-close-conflict-modal').addEventListener('click', () => {
    document.getElementById('conflict-modal').classList.add('hidden');
  });
}

function switchView(viewName) {
  state.activeView = viewName;
  document.querySelectorAll('.view').forEach(v => v.classList.add('hidden'));
  const target = document.getElementById(`view-${viewName}`);
  if (target) target.classList.remove('hidden');

  const mainTabs = ['home', 'planner', 'reminders', 'more'];
  document.querySelectorAll('.nav-item').forEach(n => {
    const activeTarget = mainTabs.includes(viewName) ? viewName : 'more';
    n.classList.toggle('active', n.dataset.target === activeTarget);
  });

  renderAllViews();
}

/* ==================== RENDERING ALL MODULES ==================== */
function renderAllViews() {
  renderConflictBanner();
  renderHomeDashboard();
  renderPlannerView();
  renderRemindersView();
  renderHealthView();
  renderFinanceView();
  renderGoalsView();
  renderHabitsView();
  renderNotebookView();
  renderReportsView();
  renderSettingsView();
  refreshIcons();
}

function renderConflictBanner() {
  const unresolved = (state.db.Conflict_Records || []).filter(c => !isDeleted(c) && c.status === 'UNRESOLVED');
  const banner = document.getElementById('conflict-banner');
  if (unresolved.length > 0) {
    banner.classList.remove('hidden');
    document.getElementById('conflict-count-text').textContent = `${unresolved.length} record(s) need your review`;
  } else {
    banner.classList.add('hidden');
  }
}

/* --- 1. HOME DASHBOARD --- */
function renderHomeDashboard() {
  const today = todayStr();
  const circumference = 213.6;

  // Habits % & Donut Ring
  const habits = (state.db.Habits || []).filter(h => !isDeleted(h));
  const todayLogs = (state.db.Habit_History || []).filter(l => !isDeleted(l) && l.completed_date === today);
  const completedHabitIds = new Set(todayLogs.map(l => l.habit_id));
  const habitPct = habits.length ? Math.round((completedHabitIds.size / habits.length) * 100) : 0;

  document.getElementById('dash-habit-pct').textContent = `${habitPct}%`;
  document.getElementById('dash-habit-bar').style.width = `${habitPct}%`;
  const habitRing = document.getElementById('dash-habit-ring');
  if (habitRing) habitRing.style.strokeDashoffset = circumference - (habitPct / 100) * circumference;

  document.getElementById('dash-habit-sub').textContent = habits.length
    ? `${completedHabitIds.size} of ${habits.length} habits completed today`
    : 'No habits recorded today';

  // Active Goals % & Donut Ring
  const activeGoals = (state.db.Goals || []).filter(g => !isDeleted(g) && g.status !== 'COMPLETED');
  const avgGoalPct = activeGoals.length
    ? Math.round(activeGoals.reduce((acc, g) => acc + Number(g.progress_pct || 0), 0) / activeGoals.length)
    : 0;

  document.getElementById('dash-goal-pct').textContent = `${avgGoalPct}%`;
  document.getElementById('dash-goal-bar').style.width = `${avgGoalPct}%`;
  const goalRing = document.getElementById('dash-goal-ring');
  if (goalRing) goalRing.style.strokeDashoffset = circumference - (avgGoalPct / 100) * circumference;
  document.getElementById('dash-goal-sub').textContent = `${activeGoals.length} active goal(s)`;

  // 4-Card Activity Snapshot
  const doneCount = (state.db.Tasks || []).filter(t => !isDeleted(t) && t.status === 'COMPLETED').length;
  const pendCount = (state.db.Tasks || []).filter(t => !isDeleted(t) && t.status === 'PENDING').length;
  const remCount = (state.db.Reminders || []).filter(r => !isDeleted(r) && r.status === 'UPCOMING').length;
  document.getElementById('stat-tasks-done').textContent = doneCount;
  document.getElementById('stat-tasks-pending').textContent = pendCount;
  document.getElementById('stat-reminders-count').textContent = remCount;
  document.getElementById('stat-habits-count').textContent = habits.length;

  // Today's Priority Tasks (Top 5)
  const todayTasks = getTasksForDate(today).slice(0, 5);
  const dashTasksEl = document.getElementById('dash-tasks-list');
  dashTasksEl.innerHTML = todayTasks.length
    ? todayTasks.map(t => renderTaskCardHTML(t, false)).join('')
    : '<div class="empty-box">No tasks scheduled for today. Tap + or Add Task above.</div>';

  // Upcoming Reminders (Top 4)
  const upcomingRems = (state.db.Reminders || [])
    .filter(r => !isDeleted(r) && r.status === 'UPCOMING')
    .sort((a, b) => String(a.remind_at).localeCompare(String(b.remind_at)))
    .slice(0, 4);

  const dashRemEl = document.getElementById('dash-reminders-list');
  dashRemEl.innerHTML = upcomingRems.length
    ? upcomingRems.map(r => `
      <div class="record-card">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(r.title)}</div>
            <div class="record-meta">${formatDateTime(r.remind_at)} • ${escapeHtml(r.repeat_type || 'One-time')}</div>
          </div>
        </div>
        <button type="button" class="mini-btn" onclick="completeReminder('${r.id}')" title="Done">✓</button>
      </div>
    `).join('')
    : '<div class="empty-box">No upcoming reminders.</div>';
}

/* --- 2. DAILY PLANNER --- */
function getTasksForDate(dateStr) {
  return (state.db.Tasks || [])
    .filter(t => !isDeleted(t) && t.assigned_date === dateStr && (t.status === 'ACTIVE' || t.status === 'COMPLETED'))
    .sort((a, b) => Number(a.serial_no || 99) - Number(b.serial_no || 99));
}

function renderPlannerView() {
  const selDate = state.plannerDate;

  // A. Tasks
  const tasks = getTasksForDate(selDate);
  const tasksEl = document.getElementById('planner-tasks-list');
  tasksEl.innerHTML = tasks.length
    ? tasks.map((t, idx) => renderTaskCardHTML(t, true, idx, tasks.length)).join('')
    : '<div class="empty-box">No tasks for this date. Add at least 5 priority tasks above.</div>';

  // B. Daily Schedule
  const scheds = (state.db.Daily_Schedule || [])
    .filter(s => !isDeleted(s) && s.schedule_date === selDate)
    .sort((a, b) => String(a.start_time).localeCompare(String(b.start_time)));

  document.getElementById('planner-schedule-list').innerHTML = scheds.length
    ? scheds.map(s => `
      <div class="record-card ${s.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <input type="checkbox" ${s.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleRecordDone('Daily_Schedule', '${s.id}', this.checked)" />
          <div>
            <div class="record-title">${escapeHtml(s.activity)}</div>
            <div class="record-meta">${escapeHtml(s.start_time)} – ${escapeHtml(s.end_time)} ${s.notes ? '• ' + escapeHtml(s.notes) : ''}</div>
          </div>
        </div>
        <div class="record-actions">
          <button type="button" class="mini-btn" onclick="openEditModal('schedule', '${s.id}')">✎</button>
          <button type="button" class="mini-btn" onclick="softDeleteRecord('Daily_Schedule', '${s.id}', '${escapeAttr(s.activity)}')">✕</button>
        </div>
      </div>
    `).join('')
    : '<div class="empty-box">No schedule blocks for this date.</div>';

  // C. Appointments
  const appts = (state.db.Appointments || [])
    .filter(a => !isDeleted(a) && String(a.date_time).startsWith(selDate))
    .sort((a, b) => String(a.date_time).localeCompare(String(b.date_time)));

  document.getElementById('planner-appointments-list').innerHTML = appts.length
    ? appts.map(a => `
      <div class="record-card">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(a.title)}</div>
            <div class="record-meta">${formatDateTime(a.date_time)} ${a.location ? '• 📍 ' + escapeHtml(a.location) : ''}</div>
            ${a.notes ? `<div class="record-meta">${escapeHtml(a.notes)}</div>` : ''}
          </div>
        </div>
        <div class="record-actions">
          <button type="button" class="mini-btn" onclick="openEditModal('appointment', '${a.id}')">✎</button>
          <button type="button" class="mini-btn" onclick="softDeleteRecord('Appointments', '${a.id}', '${escapeAttr(a.title)}')">✕</button>
        </div>
      </div>
    `).join('')
    : '<div class="empty-box">No appointments on this date.</div>';

  // D. Pending Tasks
  const pending = (state.db.Tasks || []).filter(t => !isDeleted(t) && t.status === 'PENDING');
  const badge = document.getElementById('pending-badge');
  badge.textContent = pending.length;
  badge.classList.toggle('hidden', pending.length === 0);

  document.getElementById('planner-pending-list').innerHTML = pending.length
    ? pending.map(t => `
      <div class="record-card">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(t.title)}</div>
            <div class="record-meta">Originally: ${escapeHtml(t.assigned_date || 'Unscheduled')}</div>
            <div class="btn-row mt-8">
              <button type="button" class="btn-sm btn-primary" onclick="reschedulePendingTask('${t.id}', '${todayStr()}')">Move to Today</button>
              <button type="button" class="btn-sm btn-secondary" onclick="reschedulePendingTask('${t.id}', '${tomorrowStr()}')">Tomorrow</button>
            </div>
            <div class="mt-8">
              <input type="date" onchange="if(this.value) reschedulePendingTask('${t.id}', this.value)" />
            </div>
          </div>
        </div>
      </div>
    `).join('')
    : '<div class="empty-box">Zero pending tasks. Everything is caught up!</div>';

  // E. Task History
  const q = (document.getElementById('task-history-search').value || '').toLowerCase();
  const dFilter = document.getElementById('task-history-date').value;
  const histTasks = (state.db.Tasks || []).filter(t => {
    if (isDeleted(t)) return false;
    if (q && !String(t.title).toLowerCase().includes(q)) return false;
    if (dFilter && t.assigned_date !== dFilter) return false;
    return true;
  }).sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));

  document.getElementById('planner-history-list').innerHTML = histTasks.length
    ? histTasks.map(t => `
      <div class="record-card ${t.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(t.title)}</div>
            <div class="record-meta">Date: ${escapeHtml(t.assigned_date)} • Status: ${escapeHtml(t.status)}</div>
          </div>
        </div>
      </div>
    `).join('')
    : '<div class="empty-box">No matching task history found.</div>';
}

function renderTaskCardHTML(t, showControls = true, index = 0, total = 1) {
  const isDone = t.status === 'COMPLETED';
  const serial = String(t.serial_no || index + 1).padStart(2, '0');
  return `
    <div class="record-card ${isDone ? 'completed' : ''}">
      <div class="record-left">
        <input type="checkbox" ${isDone ? 'checked' : ''} onchange="toggleTaskComplete('${t.id}', this.checked)" />
        <span class="serial-tag">${serial}</span>
        <div>
          <div class="record-title">${escapeHtml(t.title)}</div>
          ${t.notes ? `<div class="record-meta">${escapeHtml(t.notes)}</div>` : ''}
        </div>
      </div>
      ${showControls ? `
        <div class="record-actions">
          ${index > 0 ? `<button type="button" class="mini-btn" onclick="moveTaskOrder('${t.id}', -1)" title="Move Up">▲</button>` : ''}
          ${index < total - 1 ? `<button type="button" class="mini-btn" onclick="moveTaskOrder('${t.id}', 1)" title="Move Down">▼</button>` : ''}
          <button type="button" class="mini-btn" onclick="openEditModal('task', '${t.id}')">✎</button>
          <button type="button" class="mini-btn" onclick="softDeleteRecord('Tasks', '${t.id}', '${escapeAttr(t.title)}')">✕</button>
        </div>
      ` : ''}
    </div>
  `;
}

window.toggleTaskComplete = function(id, checked) {
  upsertRecord('Tasks', { id, status: checked ? 'COMPLETED' : 'ACTIVE' }, checked ? 'Completed task' : 'Reopened task');
};

window.toggleRecordDone = function(table, id, checked) {
  upsertRecord(table, { id, status: checked ? 'COMPLETED' : 'ACTIVE' }, `Updated ${table} status`);
};

window.moveTaskOrder = function(id, direction) {
  const tasks = getTasksForDate(state.plannerDate);
  const idx = tasks.findIndex(t => t.id === id);
  if (idx < 0 || idx + direction < 0 || idx + direction >= tasks.length) return;

  const swapIdx = idx + direction;
  const temp = tasks[idx];
  tasks[idx] = tasks[swapIdx];
  tasks[swapIdx] = temp;

  tasks.forEach((task, i) => {
    const newSerial = String(i + 1).padStart(2, '0');
    if (task.serial_no !== newSerial) {
      upsertRecord('Tasks', { id: task.id, serial_no: newSerial });
    }
  });
};

window.reschedulePendingTask = function(id, targetDate) {
  const existing = getTasksForDate(targetDate);
  const nextSerial = String(existing.length + 1).padStart(2, '0');
  upsertRecord('Tasks', {
    id,
    assigned_date: targetDate,
    status: 'ACTIVE',
    serial_no: nextSerial
  }, `Rescheduled pending task to ${targetDate}`);
  showToast(`Moved to ${targetDate}`);
};

/* --- 3. REMINDERS --- */
function renderRemindersView() {
  const nowIso = new Date().toISOString().slice(0, 16);
  const all = (state.db.Reminders || []).filter(r => !isDeleted(r));

  all.forEach(r => {
    if (r.status === 'UPCOMING' && r.remind_at && r.remind_at < nowIso && r.repeat_type === 'One-time') {
      r.status = 'MISSED';
    }
  });

  const missedCount = all.filter(r => r.status === 'MISSED').length;
  const mBadge = document.getElementById('missed-rem-badge');
  mBadge.textContent = missedCount;
  mBadge.classList.toggle('hidden', missedCount === 0);

  const filtered = all.filter(r => r.status.toLowerCase() === state.reminderTab);
  const listEl = document.getElementById('reminders-list');

  listEl.innerHTML = filtered.length
    ? filtered.map(r => `
      <div class="record-card ${r.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(r.title)}</div>
            <div class="record-meta">${formatDateTime(r.remind_at)} • ${escapeHtml(r.repeat_type)}</div>
            ${r.notes ? `<div class="record-meta">${escapeHtml(r.notes)}</div>` : ''}
          </div>
        </div>
        <div class="record-actions">
          ${r.status !== 'COMPLETED' ? `<button type="button" class="mini-btn" onclick="completeReminder('${r.id}')" title="Complete">✓</button>` : ''}
          ${r.status === 'UPCOMING' ? `<button type="button" class="mini-btn" onclick="togglePauseReminder('${r.id}', 'PAUSED')" title="Pause">❚❚</button>` : ''}
          ${r.status === 'PAUSED' ? `<button type="button" class="mini-btn" onclick="togglePauseReminder('${r.id}', 'UPCOMING')" title="Resume">▶</button>` : ''}
          <button type="button" class="mini-btn" onclick="openEditModal('reminder', '${r.id}')">✎</button>
          <button type="button" class="mini-btn" onclick="softDeleteRecord('Reminders', '${r.id}', '${escapeAttr(r.title)}')">✕</button>
        </div>
      </div>
    `).join('')
    : `<div class="empty-box">No ${state.reminderTab} reminders.</div>`;
}

window.completeReminder = function(id) {
  const rem = (state.db.Reminders || []).find(r => r.id === id);
  if (!rem) return;

  if (rem.repeat_type && rem.repeat_type !== 'One-time' && rem.remind_at) {
    const nextDate = new Date(rem.remind_at);
    if (rem.repeat_type === 'Daily') nextDate.setDate(nextDate.getDate() + 1);
    if (rem.repeat_type === 'Weekly') nextDate.setDate(nextDate.getDate() + 7);
    if (rem.repeat_type === 'Monthly') nextDate.setMonth(nextDate.getMonth() + 1);

    upsertRecord('Reminders', {
      id,
      remind_at: nextDate.toISOString().slice(0, 16),
      status: 'UPCOMING'
    }, `Completed recurring reminder: ${rem.title}`);
    showToast('Completed & scheduled next occurrence');
  } else {
    upsertRecord('Reminders', { id, status: 'COMPLETED' }, `Completed reminder: ${rem.title}`);
    showToast('Reminder marked completed');
  }
};

window.togglePauseReminder = function(id, status) {
  upsertRecord('Reminders', { id, status }, `Reminder ${status.toLowerCase()}`);
};

/* --- 4. HEALTH & FITNESS --- */
function renderHealthView() {
  const today = todayStr();

  const exercises = (state.db.Exercise_Plans || []).filter(e => !isDeleted(e) && e.category === 'TODAY_EXERCISE');
  document.getElementById('health-exercise-list').innerHTML = exercises.length
    ? exercises.map(e => `
      <div class="record-card ${e.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <input type="checkbox" ${e.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleRecordDone('Exercise_Plans', '${e.id}', this.checked)" />
          <div>
            <div class="record-title">${escapeHtml(e.name)}</div>
            <div class="record-meta">${e.duration_mins ? e.duration_mins + ' mins • ' : ''}${escapeHtml(e.log_date || today)}</div>
          </div>
        </div>
        <button type="button" class="mini-btn" onclick="softDeleteRecord('Exercise_Plans', '${e.id}', '${escapeAttr(e.name)}')">✕</button>
      </div>
    `).join('')
    : '<div class="empty-box">No exercises added yet.</div>';

  const steps = (state.db.Exercise_Plans || []).filter(e => !isDeleted(e) && e.category === 'WORKOUT_PLAN');
  document.getElementById('health-workout-list').innerHTML = steps.length
    ? steps.map((s, idx) => `
      <div class="record-card ${s.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <input type="checkbox" ${s.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleRecordDone('Exercise_Plans', '${s.id}', this.checked)" />
          <span class="serial-tag">${String(idx + 1).padStart(2, '0')}</span>
          <div>
            <div class="record-title">${escapeHtml(s.name)} (${s.duration_mins || 10} min)</div>
            <div class="record-meta">${escapeHtml(s.description || '')}</div>
          </div>
        </div>
        <button type="button" class="mini-btn" onclick="softDeleteRecord('Exercise_Plans', '${s.id}', '${escapeAttr(s.name)}')">✕</button>
      </div>
    `).join('')
    : '<div class="empty-box">Build your editable step-by-step workout plan above.</div>';

  document.getElementById('sleep-bedtime').value = state.config.sleepBedtime || '23:00';
  document.getElementById('sleep-waketime').value = state.config.sleepWaketime || '06:00';
  document.getElementById('sleep-reminder-toggle').checked = !!state.config.sleepReminder;

  const members = (state.db.Family_Profiles || []).filter(m => !isDeleted(m));
  document.getElementById('family-profiles-bar').innerHTML = members.map(m =>
    `<span class="pill active">${escapeHtml(m.member_name)} (${escapeHtml(m.relation || 'Family')})</span>`
  ).join('');

  const hRems = (state.db.Health_Reminders || []).filter(h => !isDeleted(h));
  document.getElementById('health-family-reminders-list').innerHTML = hRems.length
    ? hRems.map(h => `
      <div class="record-card ${h.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <input type="checkbox" ${h.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleRecordDone('Health_Reminders', '${h.id}', this.checked)" />
          <div>
            <div class="record-title">${escapeHtml(h.member_name)}: ${escapeHtml(h.title)}</div>
            <div class="record-meta">${escapeHtml(h.reminder_type)} • ${formatDateTime(h.remind_at)}</div>
          </div>
        </div>
        <button type="button" class="mini-btn" onclick="softDeleteRecord('Health_Reminders', '${h.id}', '${escapeAttr(h.title)}')">✕</button>
      </div>
    `).join('')
    : '<div class="empty-box">No family medicine or BP check reminders yet.</div>';
}

/* --- 5. PERSONAL FINANCE PLANNING --- */
function renderFinanceView() {
  const items = (state.db.Personal_Finance_Lists || [])
    .filter(f => !isDeleted(f) && f.list_type === state.financeTab);

  document.getElementById('finance-items-list').innerHTML = items.length
    ? items.map(f => `
      <div class="record-card ${f.status === 'COMPLETED' ? 'completed' : ''}">
        <div class="record-left">
          <input type="checkbox" ${f.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleRecordDone('Personal_Finance_Lists', '${f.id}', this.checked)" />
          <div>
            <div class="record-title">${escapeHtml(f.item_name)}</div>
            <div class="record-meta">
              ${f.budget ? 'Budget: ' + escapeHtml(f.budget) + ' • ' : ''}
              ${f.target_date ? 'Target: ' + escapeHtml(f.target_date) : ''}
            </div>
            ${f.notes ? `<div class="record-meta">${escapeHtml(f.notes)}</div>` : ''}
          </div>
        </div>
        <div class="record-actions">
          <button type="button" class="mini-btn" onclick="openEditModal('buying', '${f.id}')">✎</button>
          <button type="button" class="mini-btn" onclick="softDeleteRecord('Personal_Finance_Lists', '${f.id}', '${escapeAttr(f.item_name)}')">✕</button>
        </div>
      </div>
    `).join('')
    : `<div class="empty-box">No items in ${state.financeTab}.</div>`;
}

/* --- 6. GOALS & MILESTONES --- */
function renderGoalsView() {
  if (state.goalsTab === 'Reports') {
    renderGoalReports();
    return;
  }

  const goals = (state.db.Goals || []).filter(g => !isDeleted(g) && g.goal_type === state.goalsTab);
  const milestones = (state.db.Goal_Milestones || []).filter(m => !isDeleted(m));

  document.getElementById('goals-list').innerHTML = goals.length
    ? goals.map(g => {
      const gMiles = milestones.filter(m => m.goal_id === g.id);
      const pct = Number(g.progress_pct || 0);
      return `
        <div class="section-card">
          <div class="section-header">
            <h3>${escapeHtml(g.name)}</h3>
            <div class="record-actions">
              <button type="button" class="mini-btn" onclick="openAddMilestoneModal('${g.id}')" title="Add Milestone">+M</button>
              <button type="button" class="mini-btn" onclick="openEditModal('goal', '${g.id}')">✎</button>
              <button type="button" class="mini-btn" onclick="softDeleteRecord('Goals', '${g.id}', '${escapeAttr(g.name)}')">✕</button>
            </div>
          </div>
          <p class="record-meta">${escapeHtml(g.description || '')}</p>
          <p class="record-meta">Target: ${escapeHtml(g.target_date || 'Open')} ${g.budget ? '• Budget: ' + escapeHtml(g.budget) : ''}</p>
          <div class="progress-bar mt-8"><div class="progress-fill teal" style="width:${pct}%"></div></div>
          <div class="section-header mt-8">
            <small>Progress: <strong>${pct}%</strong> (${escapeHtml(g.progress_mode || 'Manual')})</small>
            <input type="range" min="0" max="100" value="${pct}" style="width:120px;min-height:24px"
              onchange="updateGoalManualProgress('${g.id}', this.value)" />
          </div>
          ${gMiles.length ? `
            <div class="item-list mt-8">
              ${gMiles.map(m => `
                <label class="checkbox-row">
                  <input type="checkbox" ${m.status === 'COMPLETED' ? 'checked' : ''} onchange="toggleMilestone('${g.id}', '${m.id}', this.checked)" />
                  <span>${escapeHtml(m.title)}</span>
                </label>
              `).join('')}
            </div>
          ` : ''}
        </div>
      `;
    }).join('')
    : `<div class="empty-box">No ${state.goalsTab} goals yet.</div>`;
}

window.updateGoalManualProgress = function(goalId, val) {
  const pct = Number(val);
  upsertRecord('Goals', {
    id: goalId,
    progress_pct: pct,
    status: pct >= 100 ? 'COMPLETED' : 'ACTIVE'
  }, `Updated goal progress to ${pct}%`);
};

window.toggleMilestone = function(goalId, mileId, checked) {
  upsertRecord('Goal_Milestones', { id: mileId, status: checked ? 'COMPLETED' : 'ACTIVE' });
  const allMiles = (state.db.Goal_Milestones || []).filter(m => !isDeleted(m) && m.goal_id === goalId);
  if (allMiles.length > 0) {
    const done = allMiles.filter(m => (m.id === mileId ? checked : m.status === 'COMPLETED')).length;
    const autoPct = Math.round((done / allMiles.length) * 100);
    upsertRecord('Goals', {
      id: goalId,
      progress_pct: autoPct,
      progress_mode: 'Automatic (Milestones)',
      status: autoPct >= 100 ? 'COMPLETED' : 'ACTIVE'
    }, `Auto-calculated goal progress: ${autoPct}%`);
  }
};

function renderGoalReports() {
  const goals = (state.db.Goals || []).filter(g => !isDeleted(g));
  const avg = goals.length ? Math.round(goals.reduce((s, g) => s + Number(g.progress_pct || 0), 0) / goals.length) : 0;
  const completed = goals.filter(g => Number(g.progress_pct || 0) >= 100).length;

  document.getElementById('goal-report-output').innerHTML = `
    <h4>${state.goalReportPeriod.toUpperCase()} GOAL SUMMARY</h4>
    <p class="mt-8">Total Tracked Goals: <strong>${goals.length}</strong></p>
    <p>Completed Goals: <strong>${completed}</strong></p>
    <p>Average Completion Rate: <strong>${avg}%</strong></p>
  `;
}

/* --- 7. HABITS & STREAKS (Never penalizes unrecorded days) --- */
function renderHabitsView() {
  const today = todayStr();
  const habits = (state.db.Habits || []).filter(h => !isDeleted(h));
  const logs = (state.db.Habit_History || []).filter(l => !isDeleted(l));

  document.getElementById('habits-list').innerHTML = habits.length
    ? habits.map(h => {
      const hLogs = logs.filter(l => l.habit_id === h.id).map(l => l.completed_date).sort();
      const uniqueDates = [...new Set(hLogs)];
      const doneToday = uniqueDates.includes(today);
      const streak = calculateRecordedStreak(uniqueDates);

      return `
        <div class="record-card ${doneToday ? 'completed' : ''}">
          <div class="record-left">
            <input type="checkbox" ${doneToday ? 'checked' : ''} onchange="toggleHabitToday('${h.id}', this.checked)" />
            <div>
              <div class="record-title">${escapeHtml(h.name)}</div>
              <div class="record-meta">🔥 Recorded Streak: <strong>${streak}</strong> • Total Completions: <strong>${uniqueDates.length}</strong></div>
            </div>
          </div>
          <div class="record-actions">
            <button type="button" class="mini-btn" onclick="openEditModal('habit', '${h.id}')">✎</button>
            <button type="button" class="mini-btn" onclick="softDeleteRecord('Habits', '${h.id}', '${escapeAttr(h.name)}')">✕</button>
          </div>
        </div>
      `;
    }).join('')
    : '<div class="empty-box">No habits created yet. Add a positive habit to start tracking.</div>';

  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    last7.push(d.toISOString().slice(0, 10));
  }
  const weekLogs = logs.filter(l => last7.includes(l.completed_date));
  document.getElementById('habits-weekly-review').innerHTML = `
    <p class="record-meta">Recorded completions in the last 7 days: <strong>${weekLogs.length}</strong></p>
    <p class="record-meta">Active habits tracked: <strong>${habits.length}</strong></p>
  `;
}

function calculateRecordedStreak(sortedUniqueDates) {
  if (!sortedUniqueDates.length) return 0;
  return sortedUniqueDates.length;
}

window.toggleHabitToday = function(habitId, checked) {
  const today = todayStr();
  const existing = (state.db.Habit_History || []).find(
    l => !isDeleted(l) && l.habit_id === habitId && l.completed_date === today
  );

  if (checked && !existing) {
    upsertRecord('Habit_History', {
      habit_id: habitId,
      completed_date: today,
      status: 'COMPLETED'
    }, 'Completed habit for today');
  } else if (!checked && existing) {
    upsertRecord('Habit_History', { id: existing.id, is_deleted: true, status: 'REMOVED' }, 'Unmarked today habit');
  }
};

/* --- 8. MY NOTEBOOK --- */
function renderNotebookView() {
  const q = (document.getElementById('notebook-search').value || '').toLowerCase();
  const cat = document.getElementById('notebook-category-filter').value;

  const notes = (state.db.Notebook || []).filter(n => {
    if (isDeleted(n)) return false;
    if (cat !== 'ALL' && n.category !== cat) return false;
    if (q && !(`${n.title} ${n.content} ${n.url || ''}`).toLowerCase().includes(q)) return false;
    return true;
  }).sort((a, b) => (b.is_favorite ? 1 : 0) - (a.is_favorite ? 1 : 0));

  document.getElementById('notebook-list').innerHTML = notes.length
    ? notes.map(n => `
      <div class="section-card">
        <div class="section-header">
          <h3>${n.is_favorite ? '★ ' : ''}${escapeHtml(n.title)}</h3>
          <div class="record-actions">
            <button type="button" class="mini-btn" onclick="toggleNoteFav('${n.id}', ${!n.is_favorite})">★</button>
            <button type="button" class="mini-btn" onclick="openEditModal('note', '${n.id}')">✎</button>
            <button type="button" class="mini-btn" onclick="softDeleteRecord('Notebook', '${n.id}', '${escapeAttr(n.title)}')">✕</button>
          </div>
        </div>
        <div class="record-meta">${escapeHtml(n.category)} ${n.is_sensitive ? '• 🔒 Private (Excluded from AI)' : ''}</div>
        <p class="mt-8" style="white-space:pre-wrap;font-size:0.92rem">${escapeHtml(n.content || '')}</p>
        ${n.url ? `<p class="mt-8"><a href="${escapeAttr(n.url)}" target="_blank" rel="noopener" style="color:var(--teal-600)">🔗 ${escapeHtml(n.url_desc || n.url)}</a></p>` : ''}
        <div class="record-meta mt-8">Created: ${formatDateTime(n.created_at)} • Updated: ${formatDateTime(n.updated_at)}</div>
      </div>
    `).join('')
    : '<div class="empty-box">No notebook entries match your filter.</div>';
}

window.toggleNoteFav = function(id, fav) {
  upsertRecord('Notebook', { id, is_favorite: fav });
};

/* --- 9. COMPLETE HISTORY & REPORTS --- */
function renderReportsView() {
  const q = (document.getElementById('report-search').value || '').toLowerCase();
  const mod = document.getElementById('report-module-filter').value;
  const today = todayStr();

  const tasksDone = (state.db.Tasks || []).filter(t => !isDeleted(t) && t.status === 'COMPLETED');
  const tasksPending = (state.db.Tasks || []).filter(t => !isDeleted(t) && t.status === 'PENDING');
  const missedRems = (state.db.Reminders || []).filter(r => !isDeleted(r) && r.status === 'MISSED');

  document.getElementById('reports-summary-cards').innerHTML = `
    <div class="metric-card"><div class="metric-header"><span>Completed Tasks</span></div><div class="metric-value">${tasksDone.length}</div></div>
    <div class="metric-card"><div class="metric-header"><span>Pending / Missed</span></div><div class="metric-value">${tasksPending.length + missedRems.length}</div></div>
  `;

  let logs = (state.db.Activity_History || []).filter(a => !isDeleted(a));
  if (state.reportRange === 'daily') logs = logs.filter(a => a.record_date === today);
  if (q) logs = logs.filter(a => String(a.summary).toLowerCase().includes(q));
  if (mod === 'TASKS_DONE') logs = logs.filter(a => a.module === 'Tasks' && String(a.summary).includes('Completed'));
  if (mod === 'TASKS_PENDING') logs = logs.filter(a => a.module === 'Tasks' && String(a.summary).includes('Pending'));
  if (mod === 'REMINDERS_MISSED') logs = logs.filter(a => a.module === 'Reminders');
  if (mod === 'HABITS') logs = logs.filter(a => a.module === 'Habit_History');
  if (mod === 'GOALS') logs = logs.filter(a => a.module === 'Goals');

  document.getElementById('reports-records-list').innerHTML = logs.length
    ? logs.slice().reverse().map(l => `
      <div class="record-card">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(l.summary)}</div>
            <div class="record-meta">${escapeHtml(l.module)} • ${formatDateTime(l.created_at)}</div>
          </div>
        </div>
      </div>
    `).join('')
    : '<div class="empty-box">No historical activity records for this filter.</div>';
}

/* --- 10. GEMINI AI LIFE ASSISTANT (With Privacy Guard & Approval Gate) --- */
function setupAIHandlers() {
  document.querySelectorAll('.chip-btn[data-aiprompt]').forEach(chip => {
    chip.addEventListener('click', () => {
      document.getElementById('ai-custom-prompt').value = chip.dataset.aiprompt;
      sendPromptToGemini();
    });
  });

  document.getElementById('btn-send-ai').addEventListener('click', sendPromptToGemini);

  document.getElementById('btn-approve-ai-plan').addEventListener('click', () => {
    if (!state.lastAiSuggestion) return;
    const tomorrow = tomorrowStr();
    const existing = getTasksForDate(tomorrow);
    upsertRecord('Tasks', {
      title: 'AI Suggested Plan Review',
      assigned_date: tomorrow,
      serial_no: String(existing.length + 1).padStart(2, '0'),
      status: 'ACTIVE',
      notes: state.lastAiSuggestion.slice(0, 400)
    }, 'Approved AI suggestion into tomorrow\'s planner');
    showToast('Approved & added to tomorrow\'s tasks!');
  });
}

async function sendPromptToGemini() {
  if (!state.config.aiEnabled) {
    showToast('AI access is turned off in Settings.');
    return;
  }
  const prompt = document.getElementById('ai-custom-prompt').value.trim();
  if (!prompt) return;

  const outBox = document.getElementById('ai-response-container');
  const outText = document.getElementById('ai-response-text');
  const approveBtn = document.getElementById('btn-approve-ai-plan');

  outBox.classList.remove('hidden');
  outText.textContent = 'Thinking with Gemini...';
  approveBtn.classList.add('hidden');

  const safeContext = {
    today: todayStr(),
    tasks: (state.db.Tasks || []).filter(t => !isDeleted(t)).map(t => ({ title: t.title, date: t.assigned_date, status: t.status })),
    schedule: (state.db.Daily_Schedule || []).filter(s => !isDeleted(s)),
    appointments: (state.db.Appointments || []).filter(a => !isDeleted(a)),
    reminders: (state.db.Reminders || []).filter(r => !isDeleted(r) && r.status !== 'COMPLETED'),
    goals: (state.db.Goals || []).filter(g => !isDeleted(g)),
    habits: (state.db.Habits || []).filter(h => !isDeleted(h)),
    nonSensitiveNotes: (state.db.Notebook || [])
      .filter(n => !isDeleted(n) && !n.is_sensitive && n.category !== 'Personal Records')
      .map(n => ({ title: n.title, category: n.category }))
  };

  if (!state.config.scriptUrl || !navigator.onLine) {
    outText.textContent = 'Gemini AI requires an active internet connection and your Google Apps Script URL. All offline features continue working normally.';
    return;
  }

  try {
    const res = await fetch(state.config.scriptUrl, {
      method: 'POST',
      body: JSON.stringify({
        action: 'ask_gemini',
        pin_hash: state.pinHash,
        prompt: prompt,
        context_data: safeContext
      })
    });
    const json = await res.json();
    state.lastAiSuggestion = json.reply || 'No response received.';
    outText.textContent = state.lastAiSuggestion;
    approveBtn.classList.remove('hidden');
  } catch (e) {
    outText.textContent = 'Could not reach Gemini right now. Your local and Google Sheet data are completely safe.';
  }
}

/* --- 11. CONFLICT RESOLUTION MODAL --- */
function openConflictModal() {
  const unresolved = (state.db.Conflict_Records || []).filter(c => !isDeleted(c) && c.status === 'UNRESOLVED');
  if (!unresolved.length) return;
  const conf = unresolved[0];
  const clientObj = JSON.parse(conf.client_json || '{}');
  const serverObj = JSON.parse(conf.server_json || '{}');

  document.getElementById('conflict-comparison-body').innerHTML = `
    <div class="section-card mt-8">
      <strong>Offline Version (Your Phone)</strong>
      <pre style="font-size:0.78rem;overflow-x:auto">${escapeHtml(JSON.stringify(clientObj, null, 2))}</pre>
      <button type="button" class="btn-primary btn-block mt-8" onclick="resolveConflict('${conf.id}', 'CLIENT')">Keep Offline Version</button>
    </div>
    <div class="section-card">
      <strong>Online Version (Google Sheet)</strong>
      <pre style="font-size:0.78rem;overflow-x:auto">${escapeHtml(JSON.stringify(serverObj, null, 2))}</pre>
      <button type="button" class="btn-secondary btn-block mt-8" onclick="resolveConflict('${conf.id}', 'SERVER')">Keep Online Version</button>
    </div>
  `;
  document.getElementById('conflict-modal').classList.remove('hidden');
}

window.resolveConflict = function(conflictId, choice) {
  const conf = (state.db.Conflict_Records || []).find(c => c.id === conflictId);
  if (!conf) return;
  const chosen = choice === 'CLIENT' ? JSON.parse(conf.client_json) : JSON.parse(conf.server_json);

  upsertRecord(conf.table_name, chosen, `Resolved sync conflict (${choice})`);
  upsertRecord('Conflict_Records', { id: conflictId, status: 'RESOLVED' });
  document.getElementById('conflict-modal').classList.add('hidden');
  showToast('Conflict resolved');
};

/* --- 12. UNIVERSAL QUICK ADD, QUICK STRIP & DYNAMIC MODAL FORMS --- */
function setupFormsAndModals() {
  const quickSheet = document.getElementById('quick-add-sheet');
  const formModal = document.getElementById('form-modal');

  document.getElementById('fab-quick-add').addEventListener('click', () => quickSheet.classList.remove('hidden'));
  document.getElementById('btn-close-quick-sheet').addEventListener('click', () => quickSheet.classList.add('hidden'));

  document.querySelectorAll('.quick-option').forEach(btn => {
    btn.addEventListener('click', () => {
      quickSheet.classList.add('hidden');
      openCreateModal(btn.dataset.quick);
    });
  });

  // 5-Tile Pastel Quick-Action Strip on Dashboard
  document.querySelectorAll('[data-quick-trigger]').forEach(btn => {
    btn.addEventListener('click', () => openCreateModal(btn.dataset.quickTrigger));
  });

  // Module Add Buttons
  document.getElementById('btn-add-schedule').addEventListener('click', () => openCreateModal('schedule'));
  document.getElementById('btn-add-appointment').addEventListener('click', () => openCreateModal('appointment'));
  document.getElementById('btn-add-reminder').addEventListener('click', () => openCreateModal('reminder'));
  document.getElementById('btn-add-exercise').addEventListener('click', () => openCreateModal('exercise'));
  document.getElementById('btn-add-workout-step').addEventListener('click', () => openCreateModal('workout_step'));
  document.getElementById('btn-add-family-member').addEventListener('click', () => openCreateModal('family_member'));
  document.getElementById('btn-add-health-reminder').addEventListener('click', () => openCreateModal('health_reminder'));
  document.getElementById('btn-add-finance-item').addEventListener('click', () => openCreateModal('buying'));
  document.getElementById('btn-add-goal').addEventListener('click', () => openCreateModal('goal'));
  document.getElementById('btn-add-habit').addEventListener('click', () => openCreateModal('habit'));
  document.getElementById('btn-add-note').addEventListener('click', () => openCreateModal('note'));

  document.getElementById('btn-close-form-modal').addEventListener('click', () => formModal.classList.add('hidden'));
  document.getElementById('btn-cancel-form').addEventListener('click', () => formModal.classList.add('hidden'));

  document.getElementById('dynamic-form').addEventListener('submit', e => {
    e.preventDefault();
    handleDynamicFormSubmit(new FormData(e.target));
    formModal.classList.add('hidden');
  });
}

function openCreateModal(type) {
  state.editingContext = { mode: 'CREATE', type, record: {} };
  renderDynamicForm(type, {});
  document.getElementById('form-modal').classList.remove('hidden');
}

window.openEditModal = function(type, id) {
  const map = {
    task: 'Tasks', schedule: 'Daily_Schedule', appointment: 'Appointments',
    reminder: 'Reminders', buying: 'Personal_Finance_Lists', goal: 'Goals',
    habit: 'Habits', note: 'Notebook'
  };
  const rec = (state.db[map[type]] || []).find(r => r.id === id) || {};
  state.editingContext = { mode: 'EDIT', type, record: rec };
  renderDynamicForm(type, rec);
  document.getElementById('form-modal').classList.remove('hidden');
};

window.openAddMilestoneModal = function(goalId) {
  state.editingContext = { mode: 'CREATE', type: 'milestone', record: { goal_id: goalId } };
  renderDynamicForm('milestone', { goal_id: goalId });
  document.getElementById('form-modal').classList.remove('hidden');
};

function renderDynamicForm(type, r) {
  const titleEl = document.getElementById('modal-title');
  const fieldsEl = document.getElementById('dynamic-form-fields');
  const isEdit = state.editingContext.mode === 'EDIT';

  const schemas = {
    task: {
      title: isEdit ? 'Edit Task' : 'Add Task',
      html: `
        <div class="form-group"><label>Task Title</label><input name="title" required value="${escapeAttr(r.title || '')}" /></div>
        <div class="form-group"><label>Assigned Date</label><input type="date" name="assigned_date" required value="${escapeAttr(r.assigned_date || state.plannerDate)}" /></div>
        <div class="form-group"><label>Serial Number (01, 02, 03...)</label><input name="serial_no" value="${escapeAttr(r.serial_no || '01')}" /></div>
        <div class="form-group"><label>Notes</label><textarea name="notes" rows="2">${escapeHtml(r.notes || '')}</textarea></div>
      `
    },
    schedule: {
      title: isEdit ? 'Edit Schedule' : 'Add Schedule Activity',
      html: `
        <div class="form-group"><label>Activity</label><input name="activity" required value="${escapeAttr(r.activity || '')}" /></div>
        <div class="form-group"><label>Date</label><input type="date" name="schedule_date" required value="${escapeAttr(r.schedule_date || state.plannerDate)}" /></div>
        <div class="btn-row">
          <div class="form-group"><label>Start Time</label><input type="time" name="start_time" required value="${escapeAttr(r.start_time || '09:00')}" /></div>
          <div class="form-group"><label>End Time</label><input type="time" name="end_time" required value="${escapeAttr(r.end_time || '10:00')}" /></div>
        </div>
        <div class="form-group"><label>Notes</label><textarea name="notes" rows="2">${escapeHtml(r.notes || '')}</textarea></div>
      `
    },
    appointment: {
      title: isEdit ? 'Edit Appointment' : 'Add Appointment',
      html: `
        <div class="form-group"><label>Appointment Title</label><input name="title" required value="${escapeAttr(r.title || '')}" /></div>
        <div class="form-group"><label>Date & Time</label><input type="datetime-local" name="date_time" required value="${escapeAttr(r.date_time || state.plannerDate + 'T10:00')}" /></div>
        <div class="form-group"><label>Location</label><input name="location" value="${escapeAttr(r.location || '')}" /></div>
        <div class="form-group"><label>Notes</label><textarea name="notes" rows="2">${escapeHtml(r.notes || '')}</textarea></div>
      `
    },
    reminder: {
      title: isEdit ? 'Edit Reminder' : 'Add Reminder',
      html: `
        <div class="form-group"><label>Reminder Title</label><input name="title" required value="${escapeAttr(r.title || '')}" /></div>
        <div class="form-group"><label>Repeat Frequency</label>
          <select name="repeat_type">
            ${['One-time', 'Daily', 'Weekly', 'Monthly'].map(opt => `<option value="${opt}" ${r.repeat_type === opt ? 'selected' : ''}>${opt}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Date & Time</label><input type="datetime-local" name="remind_at" required value="${escapeAttr(r.remind_at || todayStr() + 'T09:00')}" /></div>
        <div class="form-group"><label>Notes</label><textarea name="notes" rows="2">${escapeHtml(r.notes || '')}</textarea></div>
      `
    },
    exercise: {
      title: 'Add Today\'s Exercise',
      html: `
        <div class="form-group"><label>Exercise Name</label><input name="name" required placeholder="e.g., Dumbbell & Freehand" /></div>
        <div class="form-group"><label>Duration (Minutes)</label><input type="number" name="duration_mins" value="30" /></div>
        <div class="form-group"><label>Date</label><input type="date" name="log_date" value="${todayStr()}" /></div>
      `
    },
    workout_step: {
      title: 'Add Workout Plan Step',
      html: `
        <div class="form-group"><label>Step Name</label><input name="name" required /></div>
        <div class="form-group"><label>Description</label><textarea name="description" rows="2"></textarea></div>
        <div class="form-group"><label>Duration (Minutes)</label><input type="number" name="duration_mins" value="15" /></div>
      `
    },
    family_member: {
      title: 'Add Family Member',
      html: `
        <div class="form-group"><label>Name</label><input name="member_name" required /></div>
        <div class="form-group"><label>Relation</label><input name="relation" placeholder="e.g., Mother, Son, Spouse" /></div>
      `
    },
    health_reminder: {
      title: 'Add Medicine / BP Reminder',
      html: `
        <div class="form-group"><label>Family Member Name</label><input name="member_name" required /></div>
        <div class="form-group"><label>Type</label>
          <select name="reminder_type"><option>Medicine</option><option>BP Check</option><option>General Checkup</option></select>
        </div>
        <div class="form-group"><label>Reminder Details</label><input name="title" required placeholder="e.g., Morning BP Check" /></div>
        <div class="form-group"><label>Date & Time</label><input type="datetime-local" name="remind_at" required value="${todayStr()}T08:00" /></div>
      `
    },
    buying: {
      title: isEdit ? 'Edit Finance Item' : 'Add Finance Planning Item',
      html: `
        <div class="form-group"><label>Category</label>
          <select name="list_type">
            ${['Short Buying List', 'Expensive Buying List', 'Savings Targets', 'Home Décor Planning', 'Money Reminders'].map(c =>
              `<option value="${c}" ${(r.list_type || state.financeTab) === c ? 'selected' : ''}>${c}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group"><label>Item Name</label><input name="item_name" required value="${escapeAttr(r.item_name || '')}" /></div>
        <div class="form-group"><label>Optional Budget</label><input name="budget" value="${escapeAttr(r.budget || '')}" placeholder="e.g., ₹2,500" /></div>
        <div class="form-group"><label>Optional Target Date</label><input type="date" name="target_date" value="${escapeAttr(r.target_date || '')}" /></div>
        <div class="form-group"><label>Notes</label><textarea name="notes" rows="2">${escapeHtml(r.notes || '')}</textarea></div>
      `
    },
    goal: {
      title: isEdit ? 'Edit Goal' : 'Create Goal',
      html: `
        <div class="form-group"><label>Goal Type</label>
          <select name="goal_type">
            ${['Short-term', 'Long-term', 'Learning New Skills'].map(t => `<option value="${t}" ${(r.goal_type || state.goalsTab) === t ? 'selected' : ''}>${t}</option>`).join('')}
          </select>
        </div>
        <div class="form-group"><label>Goal Name</label><input name="name" required value="${escapeAttr(r.name || '')}" /></div>
        <div class="form-group"><label>Description</label><textarea name="description" rows="2">${escapeHtml(r.description || '')}</textarea></div>
        <div class="btn-row">
          <div class="form-group"><label>Start Date</label><input type="date" name="start_date" value="${escapeAttr(r.start_date || todayStr())}" /></div>
          <div class="form-group"><label>Target Date</label><input type="date" name="target_date" value="${escapeAttr(r.target_date || '')}" /></div>
        </div>
        <div class="form-group"><label>Optional Budget</label><input name="budget" value="${escapeAttr(r.budget || '')}" /></div>
        <div class="form-group"><label>Progress %</label><input type="number" min="0" max="100" name="progress_pct" value="${Number(r.progress_pct || 0)}" /></div>
      `
    },
    milestone: {
      title: 'Add Goal Milestone',
      html: `
        <div class="form-group"><label>Milestone Title</label><input name="title" required /></div>
        <div class="form-group"><label>Target Date</label><input type="date" name="target_date" value="${todayStr()}" /></div>
      `
    },
    habit: {
      title: isEdit ? 'Edit Habit' : 'Add Good Habit',
      html: `
        <div class="form-group"><label>Habit Name</label><input name="name" required value="${escapeAttr(r.name || '')}" /></div>
        <div class="form-group"><label>Description / Intention</label><textarea name="description" rows="2">${escapeHtml(r.description || '')}</textarea></div>
      `
    },
    note: {
      title: isEdit ? 'Edit Notebook Entry' : 'New Notebook Entry',
      html: `
        <div class="form-group"><label>Category</label>
          <select name="category">
            ${['Important Notes', 'Ideas and Thoughts', 'Important Information', 'Future Plans', 'Personal Records', 'Important URL Links'].map(c =>
              `<option value="${c}" ${r.category === c ? 'selected' : ''}>${c}</option>`
            ).join('')}
          </select>
        </div>
        <div class="form-group"><label>Title</label><input name="title" required value="${escapeAttr(r.title || '')}" /></div>
        <div class="form-group"><label>Detailed Text</label><textarea name="content" rows="4">${escapeHtml(r.content || '')}</textarea></div>
        <div class="form-group"><label>Optional URL Link</label><input type="url" name="url" value="${escapeAttr(r.url || '')}" /></div>
        <div class="form-group"><label>URL Description</label><input name="url_desc" value="${escapeAttr(r.url_desc || '')}" /></div>
        <label class="checkbox-row">
          <input type="checkbox" name="is_sensitive" ${r.is_sensitive ? 'checked' : ''} />
          <span>Mark Sensitive / Private (Block from AI Assistant)</span>
        </label>
      `
    }
  };

  titleEl.textContent = schemas[type].title;
  fieldsEl.innerHTML = schemas[type].html;
}

function handleDynamicFormSubmit(formData) {
  const { mode, type, record } = state.editingContext;
  const obj = Object.fromEntries(formData.entries());
  if (mode === 'EDIT') obj.id = record.id;

  if (type === 'task') upsertRecord('Tasks', obj, `${mode === 'EDIT' ? 'Updated' : 'Added'} task: ${obj.title}`);
  if (type === 'schedule') upsertRecord('Daily_Schedule', obj, `Scheduled: ${obj.activity}`);
  if (type === 'appointment') upsertRecord('Appointments', obj, `Appointment: ${obj.title}`);
  if (type === 'reminder') {
    obj.status = 'UPCOMING';
    upsertRecord('Reminders', obj, `Set reminder: ${obj.title}`);
  }
  if (type === 'exercise') {
    obj.category = 'TODAY_EXERCISE';
    upsertRecord('Exercise_Plans', obj, `Added exercise: ${obj.name}`);
  }
  if (type === 'workout_step') {
    obj.category = 'WORKOUT_PLAN';
    upsertRecord('Exercise_Plans', obj, `Added workout step: ${obj.name}`);
  }
  if (type === 'family_member') upsertRecord('Family_Profiles', obj, `Added family member: ${obj.member_name}`);
  if (type === 'health_reminder') upsertRecord('Health_Reminders', obj, `Added health reminder: ${obj.title}`);
  if (type === 'buying') upsertRecord('Personal_Finance_Lists', obj, `Finance planning: ${obj.item_name}`);
  if (type === 'goal') upsertRecord('Goals', obj, `Goal: ${obj.name}`);
  if (type === 'milestone') {
    obj.goal_id = record.goal_id;
    upsertRecord('Goal_Milestones', obj, `Added milestone: ${obj.title}`);
  }
  if (type === 'habit') upsertRecord('Habits', obj, `Habit: ${obj.name}`);
  if (type === 'note') {
    obj.is_sensitive = formData.get('is_sensitive') === 'on' || obj.category === 'Personal Records';
    upsertRecord('Notebook', obj, `Saved note: ${obj.title}`);
  }

  showToast('Saved');
}

/* --- 13. SETTINGS, BACKUP & RESTORE --- */
function setupSettingsHandlers() {
  document.getElementById('btn-save-account').addEventListener('click', () => {
    state.config.displayName = document.getElementById('settings-display-name').value.trim() || 'Anwar';
    state.config.scriptUrl = document.getElementById('settings-script-url').value.trim();
    saveConfig();
    renderHomeDashboard();
    showToast('Connection settings saved');
  });

  document.getElementById('settings-theme').addEventListener('change', e => {
    state.config.theme = e.target.value;
    saveConfig();
    applyTheme(state.config.theme);
  });

  document.getElementById('btn-request-notif').addEventListener('click', async () => {
    if (!('Notification' in window)) {
      showToast('Notifications not supported in this browser');
      return;
    }
    const perm = await Notification.requestPermission();
    showToast(`Notification permission: ${perm}`);
  });

  document.getElementById('btn-update-security').addEventListener('click', async () => {
    state.config.lockMinutes = Number(document.getElementById('settings-lock-timeout').value || 5);
    saveConfig();
    resetInactivityTimer();

    const newPin = document.getElementById('settings-new-pin').value.trim();
    if (newPin) {
      if (!/^\d{4}$/.test(newPin)) {
        showToast('PIN must be exactly 4 digits');
        return;
      }
      const newHash = await sha256(newPin);
      if (state.config.scriptUrl && navigator.onLine) {
        const res = await fetch(state.config.scriptUrl, {
          method: 'POST',
          body: JSON.stringify({ action: 'change_pin', pin_hash: state.pinHash, new_pin_hash: newHash })
        });
        const json = await res.json();
        if (!json.ok) {
          showToast('Failed to update PIN on server');
          return;
        }
      }
      state.pinHash = newHash;
      localStorage.setItem('acc_device_pin_hash', newHash);
      sessionStorage.setItem('acc_pin_hash', newHash);
      document.getElementById('settings-new-pin').value = '';
      showToast('4-Digit PIN updated securely');
    } else {
      showToast('Auto-lock duration saved');
    }
  });

  document.getElementById('btn-save-sleep').addEventListener('click', () => {
    state.config.sleepBedtime = document.getElementById('sleep-bedtime').value;
    state.config.sleepWaketime = document.getElementById('sleep-waketime').value;
    state.config.sleepReminder = document.getElementById('sleep-reminder-toggle').checked;
    saveConfig();
    showToast('Sleep schedule saved');
  });

  document.getElementById('btn-settings-sync').addEventListener('click', () => {
    showToast('Syncing...');
    syncWithServer(true);
  });

  document.getElementById('btn-settings-backup').addEventListener('click', async () => {
    if (!state.config.scriptUrl || !navigator.onLine) {
      showToast('Internet and Google Script URL required for Drive backup');
      return;
    }
    showToast('Creating Google Drive backup...');
    const res = await fetch(state.config.scriptUrl, {
      method: 'POST',
      body: JSON.stringify({ action: 'backup_now', pin_hash: state.pinHash })
    });
    const json = await res.json();
    if (json.ok) {
      showToast('Backup saved in Google Drive!');
      syncWithServer(true);
    }
  });

  document.getElementById('btn-export-json').addEventListener('click', () => {
    const blob = new Blob([JSON.stringify(state.db, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `ACCELERATOR_Export_${todayStr()}.json`;
    a.click();
  });

  document.getElementById('settings-ai-enabled').addEventListener('change', e => {
    state.config.aiEnabled = e.target.checked;
    saveConfig();
  });

  document.getElementById('btn-sign-out').addEventListener('click', lockAppShell);
}

function renderSettingsView() {
  document.getElementById('settings-display-name').value = state.config.displayName || '';
  document.getElementById('settings-script-url').value = state.config.scriptUrl || '';
  document.getElementById('settings-theme').value = state.config.theme || 'auto';
  document.getElementById('settings-lock-timeout').value = String(state.config.lockMinutes || 5);
  document.getElementById('settings-ai-enabled').checked = state.config.aiEnabled !== false;

  const backups = (state.db.Backup_Logs || []).filter(b => !isDeleted(b));
  document.getElementById('backup-history-list').innerHTML = backups.length
    ? backups.slice().reverse().map(b => `
      <div class="record-card">
        <div class="record-left">
          <div>
            <div class="record-title">${escapeHtml(b.file_name)}</div>
            <div class="record-meta">${escapeHtml(b.status)} • ${escapeHtml(b.trigger_type)} • ${formatDateTime(b.created_at)}</div>
          </div>
        </div>
        ${b.file_id ? `<button type="button" class="btn-sm btn-warning" onclick="triggerRestoreBackup('${b.file_id}', '${escapeAttr(b.file_name)}')">Restore</button>` : ''}
      </div>
    `).join('')
    : '<div class="empty-box">No backups recorded yet. Tap "Backup Now" above.</div>';
}

window.triggerRestoreBackup = async function(fileId, fileName) {
  if (!confirm(`Restore database from "${fileName}"?\n\nACCELERATOR will automatically create a safety backup of your current database before restoring.`)) {
    return;
  }
  showToast('Creating safety backup & restoring...');
  const res = await fetch(state.config.scriptUrl, {
    method: 'POST',
    body: JSON.stringify({ action: 'restore_backup', pin_hash: state.pinHash, file_id: fileId })
  });
  const json = await res.json();
  if (json.ok) {
    if (json.data) {
      state.db = Object.assign({}, EMPTY_DB, json.data);
      saveLocalDB();
    }
    renderAllViews();
    showToast('Database restored safely!');
  } else {
    showToast('Restore failed');
  }
};

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
}

/* ==================== UTILITIES ==================== */
function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, m => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[m]));
}

function escapeAttr(str) {
  return escapeHtml(str);
}

function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
