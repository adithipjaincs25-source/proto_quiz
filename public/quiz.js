const QUESTION_BUDGET_MS = 120000;
let questions = [];
let state = null;
let currentQuestionId = null;
let currentUsedMs = 0;
let questionSegmentStart = 0;
let serverOffset = 0;
let attemptActive = false;
let proctorTriggered = false;
let fullscreenWasEntered = false;
let saveChain = Promise.resolve();
let heartbeatChain = Promise.resolve();
let navigationChain = Promise.resolve();
let switchingQuestion = false;
let pendingProctorTimer = null;
let pendingProctorReason = 'tab_switch';
const pendingSaves = new Map();
const locallyLocked = new Set();

const $ = selector => document.querySelector(selector);
const readyPanel = $('#readyPanel');
const quizPanel = $('#quizPanel');
const resultPanel = $('#resultPanel');
const notice = $('#notice');

async function api(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  let data = {};
  try { data = await response.json(); } catch {}
  if (response.status === 403) { location.href = '/'; throw new Error('Please sign in again.'); }
  if (!response.ok) {
    const error = new Error(data.error || 'Request failed.');
    error.status = response.status;
    error.data = data;
    throw error;
  }
  return data;
}

function formatTime(milliseconds) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function showOnly(panel) {
  readyPanel.hidden = panel !== readyPanel;
  quizPanel.hidden = panel !== quizPanel;
  resultPanel.hidden = panel !== resultPanel;
}

function renderResult(nextState, auto = false) {
  state = nextState;
  attemptActive = false;
  clearInterval(window.quizLobbyTimer);
  clearInterval(window.quizHeartbeatTimer);
  clearInterval(window.quizDisplayTimer);
  notice.hidden = true;
  $('#timerBar').hidden = true;
  showOnly(resultPanel);
  $('#resultText').textContent = nextState.result || 'Quiz submitted.';
  $('#resultNote').textContent = auto ? 'Quiz auto-submitted: you left the quiz page' : '';
}

function showReady(nextState) {
  state = nextState;
  showOnly(readyPanel);
  $('#timerBar').hidden = true;
  $('#startButton').disabled = !nextState.quizOpen;
  $('#startButton').textContent = nextState.quizOpen ? 'Start quiz' : 'Waiting for the quiz to open';
}

async function loadState() {
  const nextState = await api('/api/player/state');
  if (nextState.serverTime) serverOffset = nextState.serverTime - Date.now();
  state = nextState;
  $('#teamLabel').textContent = nextState.teamName ? `Team: ${nextState.teamName}` : '';
  notice.hidden = true;
  if (nextState.submittedAt) {
    renderResult(nextState);
  } else if (nextState.startedAt) {
    const data = await api('/api/player/questions');
    questions = data.questions;
    state.answers ||= {};
    state.usedMs ||= {};
    beginAttempt(true);
    await goToQuestion(1);
  } else {
    showReady(nextState);
    clearInterval(window.quizLobbyTimer);
    window.quizLobbyTimer = setInterval(async () => {
      if (attemptActive || state?.startedAt) return;
      try {
        const latest = await api('/api/player/state');
        if (latest.submittedAt) renderResult(latest);
        else if (latest.startedAt) loadState();
        else showReady(latest);
      } catch {}
    }, 3000);
  }
}

async function startAttempt() {
  const startButton = $('#startButton');
  const supportsFullscreen = document.fullscreenEnabled && document.documentElement.requestFullscreen;
  startButton.disabled = true;
  $('#startMessage').textContent = '';
  if (supportsFullscreen) {
    try {
      await document.documentElement.requestFullscreen();
      fullscreenWasEntered = Boolean(document.fullscreenElement);
    } catch {
      $('#startMessage').textContent = 'Enter fullscreen to begin the quiz.';
      startButton.disabled = false;
      return;
    }
  }
  try {
    state = await api('/api/player/start', { method: 'POST' });
    const data = await api('/api/player/questions');
    questions = data.questions;
    state.answers ||= {};
    state.usedMs ||= {};
    if (state.submittedAt) return renderResult(state);
    beginAttempt(false);
    await goToQuestion(1);
  } catch (error) {
    $('#startMessage').textContent = error.message;
    startButton.disabled = false;
  }
}

function beginAttempt(resumed) {
  attemptActive = true;
  clearInterval(window.quizLobbyTimer);
  proctorTriggered = false;
  $('#timerBar').hidden = false;
  showOnly(quizPanel);
  updateTimers();
  clearInterval(window.quizHeartbeatTimer);
  clearInterval(window.quizDisplayTimer);
  window.quizHeartbeatTimer = setInterval(() => {
    if (currentQuestionId && attemptActive && !switchingQuestion) sendHeartbeat(currentQuestionId);
  }, 5000);
  window.quizDisplayTimer = setInterval(updateTimers, 250);
  if (resumed && document.fullscreenElement) fullscreenWasEntered = true;
}

function questionLocked(id) {
  return locallyLocked.has(id) || Number(state.usedMs?.[id] || 0) >= QUESTION_BUDGET_MS;
}

function updateNavigator() {
  const nav = $('#navigator');
  nav.replaceChildren();
  for (const q of questions) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'nav-button';
    button.textContent = String(q.id);
    button.setAttribute('aria-label', `Question ${q.id}${questionLocked(q.id) ? ', locked' : state.answers?.[q.id] ? ', answered' : ', unanswered'}`);
    if (q.id === currentQuestionId) button.classList.add('current');
    if (questionLocked(q.id)) button.classList.add('locked');
    else if (String(state.answers?.[q.id] || '').trim()) button.classList.add('answered');
    button.addEventListener('click', () => {
      navigationChain = navigationChain.then(() => goToQuestion(q.id)).catch(() => {});
    });
    nav.append(button);
  }
}

function setAnswerControlsDisabled(disabled) {
  $('#answerArea').querySelectorAll('input').forEach(input => { input.disabled = disabled; });
}

function applyLock() {
  locallyLocked.add(currentQuestionId);
  setAnswerControlsDisabled(true);
  $('#questionTimer').textContent = '00:00';
  updateNavigator();
}

function renderQuestion(question) {
  $('#questionNumber').textContent = `Question ${question.id} of ${questions.length}`;
  $('#questionText').textContent = question.text;
  const area = $('#answerArea');
  area.replaceChildren();
  const saved = String(state.answers?.[question.id] || '');
  const locked = questionLocked(question.id);
  if (question.type === 'mcq') {
    const group = document.createElement('fieldset');
    group.className = 'choices';
    const legend = document.createElement('legend');
    legend.textContent = 'Choose one answer';
    group.append(legend);
    question.options.forEach((option, index) => {
      const label = document.createElement('label');
      label.className = 'choice';
      const radio = document.createElement('input');
      radio.type = 'radio'; radio.name = 'answer'; radio.value = String.fromCharCode(65 + index);
      radio.checked = saved === radio.value; radio.disabled = locked;
      const letter = document.createElement('span');
      letter.className = 'choice-letter'; letter.textContent = radio.value;
      const optionText = document.createElement('span');
      optionText.className = 'choice-text'; optionText.textContent = option;
      radio.addEventListener('change', () => { if (radio.checked) queueSave(question.id, radio.value); });
      label.append(radio, letter, optionText);
      group.append(label);
    });
    area.append(group);
  } else {
    const label = document.createElement('label');
    label.className = 'answer-label'; label.htmlFor = 'fillAnswer'; label.textContent = 'Your answer';
    const input = document.createElement('input');
    input.id = 'fillAnswer'; input.type = 'text'; input.autocomplete = 'off'; input.maxLength = 500;
    input.value = saved; input.disabled = locked;
    input.addEventListener('input', () => scheduleSave(question.id, input.value));
    input.addEventListener('change', () => queueSave(question.id, input.value));
    area.append(label, input);
  }
  $('#saveStatus').textContent = locked ? 'This question is locked. Your saved answer remains viewable.' : '';
  updateNavigator();
}

async function goToQuestion(id) {
  if (!attemptActive || !questions.some(q => q.id === id)) return;
  if (currentQuestionId === id) return;
  switchingQuestion = true;
  try {
    await flushSaves();
    const result = await queuedHeartbeat(id);
    if (result.serverTime) serverOffset = result.serverTime - Date.now();
    if (result.locked) locallyLocked.add(id);
    currentQuestionId = id;
    currentUsedMs = result.usedMs;
    questionSegmentStart = performance.now();
    const question = questions.find(q => q.id === id);
    renderQuestion(question);
    updateTimers();
  } catch (error) {
    if (error.data?.state?.submittedAt) renderResult(error.data.state, error.data.state.submitReason !== 'manual');
    else $('#saveStatus').textContent = error.message;
  } finally { switchingQuestion = false; }
}

function queuedHeartbeat(id) {
  const request = heartbeatChain.then(() => api('/api/player/heartbeat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ questionId: id })
  }));
  heartbeatChain = request.catch(() => {});
  return request;
}

function sendHeartbeat(id) {
  queuedHeartbeat(id).then(result => {
    if (result.serverTime) serverOffset = result.serverTime - Date.now();
    if (id !== currentQuestionId || !attemptActive) return;
    currentUsedMs = result.usedMs;
    questionSegmentStart = performance.now();
    if (result.locked) applyLock();
    updateTimers();
  }).catch(error => {
    if (error.data?.state?.submittedAt) renderResult(error.data.state);
  });
}

function scheduleSave(id, answer) {
  if (questionLocked(id)) return;
  const pending = pendingSaves.get(id);
  if (pending) clearTimeout(pending.timer);
  const item = { answer, timer: setTimeout(() => queueSave(id, answer), 350) };
  pendingSaves.set(id, item);
  $('#saveStatus').textContent = 'Saving…';
}

function queueSave(id, answer) {
  const pending = pendingSaves.get(id);
  if (pending) clearTimeout(pending.timer);
  pendingSaves.delete(id);
  saveChain = saveChain.then(async () => {
    if (!attemptActive || questionLocked(id)) return;
    const result = await api(`/api/player/answers/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ answer })
    });
    state.answers[id] = answer;
    state.usedMs[id] = result.usedMs;
    if (currentQuestionId === id) {
      currentUsedMs = result.usedMs;
      questionSegmentStart = performance.now();
      $('#saveStatus').textContent = 'Saved';
      updateTimers();
    }
    updateNavigator();
  }).catch(error => {
    if (error.status === 409) locallyLocked.add(id);
    if (currentQuestionId === id) $('#saveStatus').textContent = error.status === 409 ? 'This question is locked.' : `Save failed: ${error.message}`;
    updateNavigator();
  });
  return saveChain;
}

async function flushSaves() {
  for (const [id, item] of [...pendingSaves]) queueSave(id, item.answer);
  await saveChain;
}

function updateTimers() {
  if (!attemptActive || !state?.deadlineAt) return;
  const serverNow = Date.now() + serverOffset;
  const totalRemaining = state.deadlineAt - serverNow;
  $('#totalTimer').textContent = formatTime(totalRemaining);
  if (totalRemaining <= 0) { refreshAfterSubmit(); return; }
  const used = currentUsedMs + Math.max(0, performance.now() - questionSegmentStart);
  const remaining = QUESTION_BUDGET_MS - used;
  $('#questionTimer').textContent = formatTime(remaining);
  if (remaining <= 0 && !questionLocked(currentQuestionId)) applyLock();
}

let refreshing = false;
async function refreshAfterSubmit() {
  if (refreshing) return;
  refreshing = true;
  try {
    const latest = await api('/api/player/state');
    if (latest.submittedAt) renderResult(latest);
  } catch {} finally { refreshing = false; }
}

function proctorEvent(reason, useBeacon = false) {
  if (!attemptActive || proctorTriggered) return;
  proctorTriggered = true;
  attemptActive = false;
  clearInterval(window.quizHeartbeatTimer);
  clearInterval(window.quizDisplayTimer);
  const body = JSON.stringify({ reason });
  if (useBeacon && navigator.sendBeacon) {
    navigator.sendBeacon('/api/player/proctor-event', new Blob([body], { type: 'application/json' }));
    $('#resultText').textContent = '';
    $('#resultNote').textContent = 'Quiz auto-submitted: you left the quiz page';
    $('#timerBar').hidden = true;
    notice.hidden = true;
    showOnly(resultPanel);
    return;
  }
  fetch('/api/player/proctor-event', {
    method: 'POST', credentials: 'same-origin', keepalive: true,
    headers: { 'Content-Type': 'application/json' }, body
  }).then(response => response.json()).then(data => {
    $('#timerBar').hidden = true;
    notice.hidden = true;
    showOnly(resultPanel);
    $('#resultText').textContent = data.result || '';
    $('#resultNote').textContent = 'Quiz auto-submitted: you left the quiz page';
  }).catch(() => {
    $('#timerBar').hidden = true;
    showOnly(resultPanel);
    $('#resultNote').textContent = 'Quiz auto-submitted: you left the quiz page';
  });
}

$('#startButton').addEventListener('click', startAttempt);
$('#submitButton').addEventListener('click', async () => {
  if (!attemptActive || !confirm('Submit your quiz now? You cannot change your answers afterward.')) return;
  await flushSaves();
  attemptActive = false;
  try { renderResult(await api('/api/player/submit')); }
  catch (error) { $('#saveStatus').textContent = error.message; attemptActive = true; }
});
$('#questionArea').addEventListener('contextmenu', event => event.preventDefault());
for (const eventName of ['copy', 'cut', 'paste']) $('#questionArea').addEventListener(eventName, event => event.preventDefault());
function deferProctorEvent(reason) {
  if (!attemptActive) return;
  if (!pendingProctorTimer || reason === 'fullscreen_exit') pendingProctorReason = reason;
  if (!pendingProctorTimer) pendingProctorTimer = setTimeout(() => {
    pendingProctorTimer = null;
    proctorEvent(pendingProctorReason);
  }, 120);
}
document.addEventListener('visibilitychange', () => { if (document.hidden) deferProctorEvent('tab_switch'); });
window.addEventListener('blur', () => deferProctorEvent('tab_switch'));
document.addEventListener('fullscreenchange', () => {
  if (attemptActive && fullscreenWasEntered && !document.fullscreenElement) deferProctorEvent('fullscreen_exit');
});
window.addEventListener('pagehide', () => {
  if (pendingProctorTimer) clearTimeout(pendingProctorTimer);
  pendingProctorTimer = null;
  proctorEvent('page_closed', true);
});
$('#logoutButton').addEventListener('click', async () => {
  if (attemptActive && !confirm('Leaving the quiz page submits your attempt. Continue?')) return;
  if (attemptActive) {
    attemptActive = false;
    if (pendingProctorTimer) clearTimeout(pendingProctorTimer);
    clearInterval(window.quizHeartbeatTimer);
    try {
      await fetch('/api/player/proctor-event', {
        method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'page_closed' })
      });
    } catch { navigator.sendBeacon('/api/player/proctor-event', new Blob([JSON.stringify({ reason: 'page_closed' })], { type: 'application/json' })); }
  }
  await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
  location.href = '/';
});

loadState().catch(error => { notice.textContent = error.message; });
