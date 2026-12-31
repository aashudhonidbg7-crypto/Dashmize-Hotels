/* Shared table layout: cover dynamically rendered registers without changing data. */
(() => {
    function prepareTables() {
        document.querySelectorAll('#appShell table, .modal table').forEach(table => {
            if (table.closest('.invoice-print, .dm-table-scroll, .table-responsive, .g2b-table-wrap, #roomLogTable, .panel, .dm-register-scroll, .dm-tax-table, .fb-table, .booking-file-table, .dm-police-table, .dm-ops-table-wrap, .exp-register, .guest-table-wrap, .booking-table-wrap, .dm-bulk-grid-scroll, .dm-extra-preview, .dm-bank-candidates, .dm-bill-review-preview')) return;
            const wrapper = document.createElement('div');
            wrapper.className = 'dm-table-scroll';
            table.before(wrapper);
            wrapper.append(table);
        });
    }
    const observer = new MutationObserver(prepareTables);
    observer.observe(document.body, { childList: true, subtree: true });
    prepareTables();
})();
