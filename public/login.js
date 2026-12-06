let mode = 'player';
const form = document.querySelector('#loginForm');
const profile = document.querySelector('#profileForm');

document.querySelectorAll('.tab').forEach(button => button.addEventListener('click', () => {
  mode = button.dataset.mode;
  document.querySelectorAll('.tab').forEach(tab => tab.classList.toggle('active', tab === button));
  document.querySelector('#userLabel').textContent = mode === 'player' ? 'Team ID' : 'Username';
  document.querySelector('#username').value = '';
}));

form.addEventListener('submit', async event => {
  event.preventDefault();
  const message = document.querySelector('#message');
  message.textContent = 'Signing in…';
  const body = mode === 'player'
    ? { teamId: document.querySelector('#username').value, password: document.querySelector('#password').value }
    : { username: document.querySelector('#username').value, password: document.querySelector('#password').value };
  try {
    const response = await fetch(`/api/login/${mode}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'Sign in failed.');
    if (mode === 'admin') location.href = '/admin.html';
    else if (data.needsProfile) { form.hidden = true; profile.hidden = false; }
    else location.href = '/quiz.html';
  } catch (error) { message.textContent = error.message; }
});

profile.addEventListener('submit', async event => {
  event.preventDefault();
  const message = document.querySelector('#profileMessage');
  const body = {
    teamName: document.querySelector('#teamName').value,
    memberOne: document.querySelector('#memberOne').value,
    memberTwo: document.querySelector('#memberTwo').value
  };
  try {
    const response = await fetch('/api/player/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    location.href = '/quiz.html';
  } catch (error) { message.textContent = error.message; }
});
