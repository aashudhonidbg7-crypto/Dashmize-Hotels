function refreshCleaningRooms() {
    if (!currentUser) return;
    let changed=false;
    roomAutomationRunning=true;
    try {
        for (const room of DB.rooms) {
            if (room.status !== 'cleaning') continue;
            if (!room.cleaningUntil) { room.cleaningUntil=Date.now()+3600000;changed=true; }
            if (room.cleaningUntil <= Date.now() && !DB.bookings.some(b=>b.roomId===room.id && b.status==='checked_in')) { room.status='vacant';changed=true; }
        }
        if (changed) { saveDB(DB);renderRooms();renderRoomLogs(); }
    } finally { roomAutomationRunning=false; }
}
setInterval(refreshCleaningRooms,1000);
window.addEventListener('focus',refreshCleaningRooms);
refreshCleaningRooms();
