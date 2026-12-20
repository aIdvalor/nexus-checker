// A v2 only: "See every state" (and the state link in Details) opens the closed state list before jumping to it. Sends nothing.
const d = document.getElementById('states-d');
function openStates() { if (d && !d.open) d.open = true; }
document.addEventListener('click', e => { const a = e.target.closest('a[href="#bars"]'); if (a) { openStates(); requestAnimationFrame(() => document.getElementById('bars').scrollIntoView({ block: 'start' })); } });
addEventListener('hashchange', () => { if (location.hash === '#bars') openStates(); });
if (location.hash === '#bars') openStates();
const sd = document.getElementById('share-d');
document.addEventListener('click', e => { if (e.target.closest('a[href="#summary"]') && sd && !sd.open) sd.open = true; });
