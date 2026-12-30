let receiverUpdate;
if (window.receiver) {
  const ui = $('#pairing'),
    form = $('#join-form'),
    ip = $('#laptop-ip'),
    action = $('#join-action');
  const audio = $('#receiver-audio');
  const chimes = [new Audio('../assets/inbox.wav'), new Audio('../assets/dispatch.wav')];
  let sound = true;
  function silence() {
    chimes.forEach((clip) => clip.pause());
  }
  function toggle(enabled) {
    sound = enabled;
    audio.textContent = sound ? 'Sound on' : 'Sound off';
    audio.setAttribute('aria-pressed', String(sound));
    if (!sound) silence();
  }
  $('#receiver-bar').hidden = false;
  $('header').insertBefore($('#receiver-bar'), $('#signal'));
  audio.onclick = () => toggle(!sound);
  const messages = {
    idle: [
      'Connect this display',
      'On the laptop, open Manage displays → Another PC and start sharing. Enter the address shown there.',
    ],
    connecting: ['Finding your laptop', 'Keep both devices on the same private network.'],
    confirm: [
      'Check the code',
      'Compare this code with the one on the laptop. If they match, click Allow on the laptop.',
    ],
    syncing: ['Connected', 'Waiting for the latest operations data…'],
    stopped: ['Sharing ended', 'Start sharing on the laptop to connect this display again.'],
    reconnecting: [
      'Reconnecting',
      'The connection was interrupted. Trying to reach the same laptop automatically…',
    ],
    busy: ['Display already paired', 'Stop sharing on the laptop, then start again to switch PCs.'],
    invalid: ['Check the address', 'Enter the private IPv4 address shown on the laptop, without a port.'],
    error: [
      'Unable to connect',
      'Check the address, private network and firewall. If needed, restart sharing on the laptop.',
    ],
  };
  function show({ phase, code }) {
    $('#signal').dataset.phase =
      { connecting: 'Connecting', confirm: 'Pairing', syncing: 'Syncing', reconnecting: 'Reconnecting' }[
        phase
      ] || 'Standby';
    resetReceiver();
    silence();
    ui.hidden = false;
    const busy = ['connecting', 'confirm', 'syncing', 'reconnecting'].includes(phase);
    $('#join-title').textContent = messages[phase][0];
    $('#join-help').textContent = messages[phase][1];
    $('#join-address').hidden = ip.disabled = busy;
    $('#pair-code').hidden = !code;
    $('#pair-code').textContent = code || '';
    action.textContent = busy ? 'Cancel' : 'Connect to laptop';
    action.classList.toggle('cancel', busy);
    if (!busy) ip.focus();
  }
  form.onsubmit = (e) => {
    e.preventDefault();
    window.receiver.join(ip.disabled ? null : ip.value.trim());
  };
  receiverUpdate = ({ alert }) => {
    if (!alert) {
      ui.hidden = true;
      $('#operations').hidden = false;
    } else if (sound) {
      silence();
      const clip = chimes[Number(alert.urgent)];
      clip.currentTime = 0;
      clip.play().catch((error) => {
        if (error.name !== 'AbortError') toggle(false);
      });
    }
  };
  window.receiver.onState(show);
  show({ phase: 'idle' });
}
