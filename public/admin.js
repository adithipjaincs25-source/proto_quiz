const $ = selector => document.querySelector(selector);
let latestCredentials = [];
let selectedTeamId = null;
let quizOpen = false;
let refreshing = false;

async function requestJSON(url, options = {}) {
  const response = await fetch(url, { credentials: 'same-origin', ...options });
  let data = {};
  try { data = await response.json(); } catch {}
  if (response.status === 403) { location.href = '/'; throw new Error('Please sign in again.'); }
  if (!response.ok) throw new Error(data.error || 'Request failed.');
  return data;
}

function setMessage(text) { $('#message').textContent = text; }
function formatDuration(milliseconds) {
  if (milliseconds == null) return '—';
  const seconds = Math.max(0, Math.floor(milliseconds / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
function setQuizState(isOpen) {
  quizOpen = isOpen;
  $('#quizState').textContent = isOpen ? 'Open' : 'Closed';
  $('#quizState').className = `status-pill ${isOpen ? 'is-open' : 'is-closed'}`;
  $('#quizToggle').textContent = isOpen ? 'Close quiz' : 'Open quiz';
  $('#quizToggle').disabled = false;
}

function renderLeaderboard(teams) {
  const body = $('#leaderboardRows');
  body.replaceChildren();
  if (teams.length === 0) {
    const row = document.createElement('tr'), cell = document.createElement('td');
    cell.colSpan = 7; cell.className = 'muted'; cell.textContent = 'No teams have been generated yet.';
    row.append(cell); body.append(row); return;
  }
  teams.forEach((team, index) => {
    const row = document.createElement('tr');
    const values = [String(index + 1), null, `${team.memberOne || '—'} · ${team.memberTwo || '—'}`, team.score == null ? '—' : `${team.score} / 10`, formatDuration(team.totalTimeMs), team.status, team.submitReason || '—'];
    values.forEach((value, column) => {
      const cell = document.createElement('td');
      if (column === 1) {
        const button = document.createElement('button');
        button.type = 'button'; button.className = 'team-link';
        button.textContent = team.teamName ? `${team.teamId} · ${team.teamName}` : team.teamId;
        button.addEventListener('click', () => selectTeam(team.teamId));
        cell.append(button);
      } else cell.textContent = value;
      if (column === 5) cell.className = `status-cell status-${team.status.replaceAll(' ', '-')}`;
      row.append(cell);
    });
    body.append(row);
  });
}

async function selectTeam(teamId) {
  selectedTeamId = teamId;
  $('#detailPanel').hidden = false;
  await refreshDetail();
  $('#detailPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
}

async function refreshDetail() {
  if (!selectedTeamId || $('#detailPanel').hidden) return;
  const details = await requestJSON(`/api/admin/results/${encodeURIComponent(selectedTeamId)}`);
  const team = details.team;
  $('#detailTitle').textContent = team.teamName ? `${team.teamId} · ${team.teamName}` : team.teamId;
  $('#detailMembers').textContent = [team.memberOne, team.memberTwo].filter(Boolean).join(' · ') || 'No member names entered';
  $('#detailSummary').textContent = `Status: ${team.submittedAt ? 'submitted' : team.startedAt ? 'in progress' : 'not started'} · Score: ${team.score == null ? '—' : `${team.score} / 10`} · Total time: ${formatDuration(team.totalTimeMs)} · Submit reason: ${team.submitReason || '—'}`;
  $('#forceSubmit').disabled = !team.startedAt || Boolean(team.submittedAt);
  $('#resetAttempt').disabled = !team.startedAt && !team.submittedAt;
  const rows = $('#resultRows');
  rows.replaceChildren();
  for (const result of details.questions) {
    const row = document.createElement('tr');
    const questionCell = document.createElement('td');
    questionCell.className = 'question-result-text'; questionCell.textContent = `${result.id}. ${result.text}`;
    const given = document.createElement('td'); given.textContent = result.givenAnswer || '—';
    const correctAnswer = document.createElement('td'); correctAnswer.textContent = result.correctAnswer;
    const correctness = document.createElement('td'); correctness.textContent = result.correct ? 'Correct' : 'Incorrect';
    correctness.className = result.correct ? 'correct-cell' : 'incorrect-cell';
    const time = document.createElement('td'); time.textContent = formatDuration(result.timeSpentMs);
    row.append(questionCell, given, correctAnswer, correctness, time);
    rows.append(row);
  }
  const violations = $('#violationRows');
  violations.replaceChildren();
  if (!details.violations.length) {
    const item = document.createElement('li'); item.textContent = 'No violations recorded.'; violations.append(item);
  } else {
    for (const violation of details.violations) {
      const item = document.createElement('li');
      const timestamp = new Date(violation.occurred_at).toLocaleString();
      item.textContent = `${timestamp} · ${violation.kind}${violation.details ? ` · ${violation.details}` : ''}`;
      violations.append(item);
    }
  }
}

async function refreshDashboard() {
  if (refreshing) return;
  refreshing = true;
  try {
    const [status, leaderboard] = await Promise.all([
      requestJSON('/api/admin/status'), requestJSON('/api/admin/leaderboard')
    ]);
    setQuizState(status.open);
    renderLeaderboard(leaderboard.teams);
    if (selectedTeamId) await refreshDetail();
  } catch (error) { setMessage(error.message); }
  finally { refreshing = false; }
}

function renderCredentials(items) {
  const body = $('#credentialRows');
  body.replaceChildren();
  for (const item of items) {
    const row = document.createElement('tr');
    for (const text of [item.teamId, item.password]) {
      const cell = document.createElement('td'); cell.textContent = text; row.append(cell);
    }
    body.append(row);
  }
}

$('#quizToggle').addEventListener('click', async () => {
  $('#quizToggle').disabled = true;
  try {
    const status = await requestJSON('/api/admin/status', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ open: !quizOpen })
    });
    setQuizState(status.open);
    setMessage(status.open ? 'Quiz opened.' : 'Quiz closed to new attempts.');
  } catch (error) { setMessage(error.message); $('#quizToggle').disabled = false; }
});

$('#generateForm').addEventListener('submit', async event => {
  event.preventDefault();
  $('#credentialMessage').textContent = 'Generating accounts…';
  try {
    const result = await requestJSON('/api/admin/teams', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ count: Number($('#count').value) })
    });
    latestCredentials = result.teams;
    renderCredentials(latestCredentials);
    $('#downloadCredentials').disabled = !latestCredentials.length;
    $('#credentialMessage').textContent = `${latestCredentials.length} team accounts generated. Save this list before leaving the page.`;
    await refreshDashboard();
  } catch (error) { $('#credentialMessage').textContent = error.message; }
});

$('#downloadCredentials').addEventListener('click', () => {
  const quote = value => `"${String(value).replaceAll('"', '""')}"`;
  const csv = ['Team ID,Password', ...latestCredentials.map(team => `${quote(team.teamId)},${quote(team.password)}`)].join('\r\n');
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'team-credentials.csv'; anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('#exportResults').addEventListener('click', async () => {
  try {
    const response = await fetch('/api/admin/results.csv', { credentials: 'same-origin' });
    if (response.status === 403) { location.href = '/'; return; }
    if (!response.ok) throw new Error('Could not export results.');
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = 'protocol-quiz-results.csv'; anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (error) { setMessage(error.message); }
});

$('#forceSubmit').addEventListener('click', async () => {
  if (!selectedTeamId || !confirm(`Force-submit ${selectedTeamId}? The attempt will be graded and locked.`)) return;
  try {
    await requestJSON(`/api/admin/teams/${encodeURIComponent(selectedTeamId)}/force-submit`, { method: 'POST' });
    setMessage(`${selectedTeamId} was force-submitted.`);
    await refreshDashboard();
  } catch (error) { setMessage(error.message); }
});

$('#resetAttempt').addEventListener('click', async () => {
  if (!selectedTeamId || !confirm(`Reset ${selectedTeamId}'s attempt? This clears answers, timing, submit reason, and violation records.`)) return;
  try {
    await requestJSON(`/api/admin/teams/${encodeURIComponent(selectedTeamId)}/reset`, { method: 'POST' });
    setMessage(`${selectedTeamId}'s attempt was reset.`);
    await refreshDashboard();
  } catch (error) { setMessage(error.message); }
});

$('#logout').addEventListener('click', async () => {
  await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
  location.href = '/';
});

refreshDashboard();
window.setInterval(refreshDashboard, 3000);
