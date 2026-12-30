/* ═══ Reader timer — the small clock in the dock ═══
   Counts time spent reading and adds minutes to today's page statistics when it
   stops. One timer per reader session. */
import { $, faDigits } from './utils.js';
import { recordDay } from './week.js';
import { addToday, updateGoalBar } from './reader-goal.js';

export function createReaderTimer({ getBook }) {
  const timer = { running: false, start: 0, interval: null };

function toggleTimer() {
  const btn = $('#readTimerBtn');
  if (!timer.running) {
    timer.running = true;
    timer.start = Date.now();
    btn.classList.add('on');
    btn.setAttribute('aria-pressed', 'true');
    btn.title = 'پایان تایمر مطالعه';
    $('#timerText').textContent = faDigits('0:00');
    timer.interval = setInterval(() => {
      const s = Math.floor((Date.now() - timer.start) / 1000);
      $('#timerText').textContent = faDigits(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
    }, 1000);
  } else {
    stopTimerSession();
  }
}

function stopTimerSession() {
  const curBook = getBook();
  const ms = Date.now() - timer.start;
  clearInterval(timer.interval);
  timer.running = false;
  const btn = $('#readTimerBtn');
  if (btn) {
    btn.classList.remove('on');
    btn.setAttribute('aria-pressed', 'false');
    btn.title = 'شروع تایمر مطالعه';
  }
  const s = Math.floor(ms / 1000);
  const txt = $('#timerText');
  if (txt) txt.textContent = faDigits(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
  const m = ms >= 30000 ? Math.round(ms / 60000) : 0;
  if (m > 0 && curBook) addToday(curBook, 'minutes', m);
  if (ms >= 30000) recordDay();
  updateGoalBar(curBook);
}

  return { timer, toggleTimer, stopTimerSession };
}
