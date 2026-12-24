/* Shared table layout: cover dynamically rendered registers without changing data. */
(() => {
    function prepareTables() {
        document.querySelectorAll('#appShell table, .modal table').forEach(table => {
            if (table.closest('.invoice-print, .dm-table-scroll, .table-responsive, .g2b-table-wrap, #roomLogTable, .panel')) return;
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
