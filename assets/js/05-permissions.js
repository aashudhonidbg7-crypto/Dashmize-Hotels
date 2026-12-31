/* ================= APPLY PERMISSIONS ================= */
function applyPermissionsToUI() {
  document.querySelectorAll('.nav-link[data-module]').forEach(nav => { nav.style.display = can(nav.dataset.module, 'view') ? 'flex' : 'none'; });
  document.getElementById('userAccessMenuBtn').style.display = currentUser.role === 'Owner' ? 'block' : 'none';
  document.getElementById('businessSettingsMenuBtn').style.display = currentUser.role === 'Owner' ? 'block' : 'none';
  document.getElementById('expenseApprovalMenuBtn').style.display = currentUser.role === 'Owner' ? 'block' : 'none';
  document.getElementById('paymentSettingsMenuBtn').style.display = can('paymentSettings','view') ? 'block' : 'none';
  document.getElementById('whatsappSettingsMenuBtn').style.display = can('whatsappSettings','view') ? 'block' : 'none';
  toggleEl('addRoomBtn', can('rooms','create'));
  toggleEl('roomMasterBtn', can('rooms','create') || can('rooms','edit') || can('rooms','delete'));
  toggleEl('dmGuestCreateGroup', can('guests','create'));
  toggleEl('addBookingBtn', can('bookings','create'));
  toggleEl('dmBookingExcelUpload', can('bookings','create'));
  const firstAllowed = ['dashboard','rooms','guests','bookings','billing','expenses','reports'].find(m => can(m,'view'));
  if (firstAllowed && !can('dashboard','view')) showPage(firstAllowed);
}
function toggleEl(id, visible) { const el = document.getElementById(id); if (el) el.style.display = visible ? '' : 'none'; }

function showPage(page) {
  const permMap = { paymentsAdmin:'paymentSettings', whatsappAdmin:'whatsappSettings' };
  const permKey = permMap[page] || page;
  if (!can(permKey, 'view')) { showToast('You do not have access to this section.', true); return; }
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.querySelectorAll('.nav-link[data-page]').forEach(n => n.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  const navEl = document.querySelector(`.nav-link[data-page="${page}"]`);
  if (navEl) navEl.classList.add('active');
  if (page === 'dashboard') renderDashboard();
  if (page === 'rooms') renderRooms();
  if (page === 'guests') renderGuests();
  if (page === 'bookings') renderBookings();
  if (page === 'billing') { renderBillingQueue(); renderInvoiceList(); }
  if (page === 'expenses') loadExpensePageDefaults();
  if (page === 'reports') toggleReportViewOptions();
  if (page === 'paymentsAdmin') renderPaymentSettingsPage();
  if (page === 'whatsappAdmin') renderWhatsAppSettingsPage();
}
function initApp() {
  applyHotelName();
  applyUserMenu();
  applyPermissionsToUI();
  // Registers render when opened; only the dashboard is needed to enter the workspace.
  renderDashboard();
  document.getElementById('exp_date') && (document.getElementById('exp_date').value = new Date().toISOString().slice(0,10));
}
