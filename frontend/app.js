const $ = selector => document.querySelector(selector);
const board = $('#board');
const LEVELS = [1, 2, 3, 5, 10, 20, 30, 60]; // Seconds the engine can think per move
const VALUES = { p: 1, n: 3, b: 3, r: 5, q: 9 };

let game = null;       // { moves, color, seconds, resigned }, also kept in localStorage
let state = null;      // The server's last answer
let ply = 0;           // The move shown on the board
let flipped = false;
let selected = null;   // Square of the chosen piece
let premove = null;    // Move to play as soon as the engine has answered
let heard = NaN;       // Number of moves that already made their sound
let request = null;    // Lets us stop the engine
let problem = '';      // Shown when the server can't be reached
let pieces = [];       // { el, type, square }
let shapes = [];       // Right-click arrows and circles
let level = 3;

// ---------- Server ----------
async function ask(path) {
  request?.abort();
  const mine = request = new AbortController();
  problem = '';
  try {
    const answer = await fetch(`/api/${path}?moves=${game.moves}&seconds=${game.seconds}`, { signal: mine.signal });
    if (!answer.ok) throw new Error((await answer.json()).error);
    const next = await answer.json();
    if (mine !== request) return false;
    state = next;
    game.moves = state.moves;
    ply = game.moves.length;
    // A piece picked up while the engine was thinking stays picked up, unless it was taken
    if (path !== 'engine' || !isMine(typeAt(selected))) selected = null;
    if (ply === heard + 1) sound(state.result ? 'end' : /\+/.test(state.san[ply - 1]) ? 'check' : /x/.test(state.san[ply - 1]) ? 'capture' : 'move');
    heard = ply;
    save();
    return true;
  } catch (error) {
    if (mine === request) problem = error instanceof TypeError ? 'Can\'t reach the server. Is it still running?' : error.message;
    return false;
  } finally {
    if (mine === request) { request = null; render(); }
  }
}

const save = () => localStorage.setItem('chess', JSON.stringify(game));
const over = () => game.resigned || state.result;
const myTurn = () => !over() && !request && !problem && state.turn === game.color && ply === game.moves.length;
const canPremove = () => !over() && request && state.turn !== game.color && ply === state.moves.length;
const typeAt = square => square && state.boards[ply][(8 - square[1]) * 8 + square.charCodeAt(0) - 97];
const isMine = type => type && type !== '.' && (type < 'a' ? 'w' : 'b') === game.color;

// Every square the piece could reach if nothing was in its way, because the board will change before a premove is played
function premoveSquares(from) {
  const type = typeAt(from).toLowerCase(), up = game.color === 'w' ? 1 : -1, home = game.color === 'w' ? '1' : '8';
  const squares = [...'abcdefgh'].flatMap(file => [...'12345678'].map(rank => file + rank));
  return squares.filter(to => {
    const x = to.charCodeAt(0) - from.charCodeAt(0), y = to[1] - from[1], ax = Math.abs(x), ay = Math.abs(y);
    if (!ax && !ay) return false;
    const straight = !ax || !ay, diagonal = ax === ay;
    return {
      p: (ax <= 1 && y === up) || (!ax && y === 2 * up && from[1] === (up > 0 ? '2' : '7')),
      n: ax * ay === 2,
      b: diagonal,
      r: straight,
      q: straight || diagonal,
      k: (ax <= 1 && ay <= 1) || (from === 'e' + home && ax === 2 && !ay),
    }[type];
  });
}
const targets = from => !from ? [] : myTurn() ? state.legal.filter(m => m.startsWith(from)).map(m => m.slice(2)) : canPremove() ? premoveSquares(from) : [];

// Shows the position after game.moves, then lets the engine answer if it is its turn
async function refresh() {
  if (!await ask('state')) return;
  if (!over() && state.turn !== game.color) { const thinking = ask('engine'); render(); if (!await thinking) return; }
  const move = premove;
  premove = null;
  if (move && myTurn() && state.legal.includes(move)) play(move); else if (move) drawMarks();
}

// Plays the move, or keeps it for later while the engine is thinking
function choose(move) {
  if (myTurn()) return play(move);
  premove = move;
  selected = null;
  drawMarks();
}

function play(move) {
  shapes = [];
  game.moves = [...game.moves, move];
  refresh();
}

function start(color) {
  request?.abort();
  game = { moves: [], color: color === 'r' ? 'wb'[Math.random() * 2 | 0] : color, seconds: LEVELS[level], resigned: false };
  flipped = game.color === 'b';
  shapes = [];
  premove = null;
  heard = 0;
  $('#setup').close();
  refresh();
}

function takeback() {
  const left = game.moves.length - (state.turn === game.color ? 2 : 1);
  if (left < (game.color === 'b' ? 1 : 0)) return;
  game.moves = state.moves.slice(0, left);
  premove = null;
  game.resigned = false;
  refresh();
}

// ---------- Drawing ----------
const xy = square => {
  const x = square.charCodeAt(0) - 97, y = 8 - square[1];
  return flipped ? [7 - x, 7 - y] : [x, y];
};
const place = (el, square) => { const [x, y] = xy(square); el.style.transform = `translate(${x * 100}%, ${y * 100}%)`; };
const squareAt = event => {
  const box = board.getBoundingClientRect();
  let x = Math.floor((event.clientX - box.left) / box.width * 8), y = Math.floor((event.clientY - box.top) / box.height * 8);
  if (x < 0 || y < 0 || x > 7 || y > 7) return null;
  if (flipped) x = 7 - x, y = 7 - y;
  return 'abcdefgh'[x] + (8 - y);
};
const add = (className, square) => {
  const el = document.createElement('div');
  el.className = className;
  if (square) place(el, square);
  board.append(el);
  return el;
};

function drawPieces() {
  const wanted = [];
  [...state.boards[ply]].forEach((type, i) => { if (type !== '.') wanted.push({ type, square: 'abcdefgh'[i % 8] + (8 - (i >> 3)) }); });
  // Keep pieces that stay, slide the ones that moved, and add or remove the rest
  const free = pieces.filter(p => {
    const i = wanted.findIndex(w => w.square === p.square && w.type === p.type);
    if (i < 0) return true;
    wanted.splice(i, 1);
    if (drag?.piece !== p) place(p.el, p.square);
    return false;
  });
  for (const { type, square } of wanted) {
    const i = free.findIndex(p => p.type === type);
    const piece = i < 0 ? { type, el: add('piece') } : free.splice(i, 1)[0];
    if (i < 0) {
      piece.el.style.backgroundImage = `url(pieces/${type < 'a' ? 'w' : 'b'}${type.toUpperCase()}.svg)`;
      pieces.push(piece);
    }
    piece.square = square;
    place(piece.el, square);
  }
  free.forEach(p => p.el.remove());
  pieces = pieces.filter(p => !free.includes(p));
}

function drawMarks() {
  board.querySelectorAll('div:not(.piece)').forEach(el => el.remove());
  const last = game.moves[ply - 1];
  if (last && ply <= state.moves.length) [last.slice(0, 2), last.slice(2)].forEach(s => add('last', s));
  if (state.checks[ply]) add('check', pieces.find(p => p.type === (ply % 2 ? 'k' : 'K')).square);
  if (premove && ply === state.moves.length) [premove.slice(0, 2), premove.slice(2)].forEach(s => add('premove', s));
  if (selected && (myTurn() || canPremove())) {
    add('selected', selected);
    const later = myTurn() ? '' : ' later';
    for (const to of targets(selected)) add((typeAt(to) === '.' ? 'dot' : 'dot take') + later, to).dataset.square = to;
  }
  for (let i = 0; i < 8; i++) {
    const file = add(`coord ${i % 2 ? 'onLight' : 'onDark'}`), rank = add(`coord ${i % 2 ? 'onLight' : 'onDark'}`);
    file.textContent = 'abcdefgh'[flipped ? 7 - i : i];
    file.style.cssText = `left:${i * 12.5 + .6}%;bottom:.2%`;
    rank.textContent = flipped ? i + 1 : 8 - i;
    rank.style.cssText = `right:.5%;top:${i * 12.5 + .3}%`;
  }
}

function drawShapes(extra) {
  $('#board svg')?.remove();
  let out = '';
  for (const { from, to, color } of extra ? [...shapes, extra] : shapes) {
    const [x1, y1] = xy(from).map(v => v + .5), [x2, y2] = xy(to).map(v => v + .5);
    if (from === to) { out += `<circle cx="${x1}" cy="${y1}" r=".46" fill="none" stroke="${color}" stroke-width=".07"/>`; continue; }
    const length = Math.hypot(x2 - x1, y2 - y1), dx = (x2 - x1) / length, dy = (y2 - y1) / length;
    const bx = x2 - dx * .42, by = y2 - dy * .42; // Where the arrow head begins
    out += `<path d="M${x1} ${y1}L${bx} ${by}" stroke="${color}" stroke-width=".16" stroke-linecap="round"/>
      <path d="M${x2} ${y2}L${bx - dy * .24} ${by + dx * .24}L${bx + dy * .24} ${by - dx * .24}Z" fill="${color}"/>`;
  }
  if (out) board.insertAdjacentHTML('beforeend', `<svg viewBox="0 0 8 8">${out}</svg>`);
}

function drawPlayers() {
  const count = {};
  for (const type of state.boards[ply]) count[type] = (count[type] || 0) + 1;
  const start = { p: 8, n: 2, b: 2, r: 2, q: 1 };
  let score = 0;
  for (const t in VALUES) score += ((count[t.toUpperCase()] || 0) - (count[t] || 0)) * VALUES[t];
  for (const [id, color] of [['#top', flipped ? 'w' : 'b'], ['#bottom', flipped ? 'b' : 'w']]) {
    const mine = color === game.color, lead = color === 'w' ? score : -score, enemy = color === 'w' ? 'b' : 'w';
    let taken = '';
    for (const t in VALUES) {
      const left = count[enemy === 'w' ? t.toUpperCase() : t] || 0;
      taken += `<img src="pieces/${enemy}${t.toUpperCase()}.svg" alt="">`.repeat(Math.max(0, start[t] - left));
    }
    const seconds = game.seconds + (game.seconds === 1 ? ' second' : ' seconds');
    $(id).innerHTML = `<b>${mine ? 'You' : `Engine (${seconds})`}</b><div class="taken">${taken}${lead > 0 ? `<span>+${lead}</span>` : ''}</div>`;
    $(id).className = `player${!over() && state.turn === color ? ' active' : ''}${!mine && request ? ' thinking' : ''}`;
  }
}

function drawPanel() {
  const list = $('#moves');
  list.replaceChildren();
  state.san.forEach((san, i) => {
    if (i % 2 === 0) list.append(Object.assign(document.createElement('span'), { textContent: i / 2 + 1 }));
    list.append(Object.assign(document.createElement('button'), { textContent: san, className: i + 1 === ply ? 'current' : '', onclick: () => show(i + 1) }));
  });
  const current = list.querySelector('.current');
  if (current) list.scrollTop = current.offsetTop - list.offsetTop - list.clientHeight / 2; else if (!ply) list.scrollTop = 0;

  const winner = game.resigned ? (game.color === 'w' ? 'b' : 'w') : state.winner;
  let text = state.turn === game.color ? 'Your turn' : 'Engine is thinking…';
  if (over()) text = (game.resigned ? 'You resigned' : state.result[0].toUpperCase() + state.result.slice(1)) + (winner ? (winner === 'w' ? ' • White wins' : ' • Black wins') : ' • Draw');
  else if (ply < game.moves.length) text = 'Viewing an earlier move';
  else if (state.checks[ply] && state.turn === game.color) text = 'You are in check';
  $('#status').textContent = problem || text;
  $('#status').className = over() ? 'over' : '';
  if (problem) $('#status').append(' ', Object.assign(document.createElement('button'), { textContent: 'Try again', onclick: refresh }));

  $('#resign').disabled = !!over();
  $('#takeback').disabled = game.moves.length - (state.turn === game.color ? 2 : 1) < (game.color === 'b' ? 1 : 0);
  document.querySelectorAll('#nav [data-go]').forEach(b => b.disabled = /first|back/.test(b.dataset.go) ? ply === 0 : ply === state.moves.length);
}

function render() {
  if (!state) { $('#status').textContent = problem; return; }
  ply = Math.min(ply, state.moves.length);
  drawPieces();
  drawMarks();
  drawShapes();
  drawPlayers();
  drawPanel();
}

function show(n) {
  ply = Math.max(0, Math.min(state.moves.length, n));
  selected = null;
  shapes = [];
  render();
}

// ---------- Sounds, made in code so there are no audio files ----------
let audio = null, speaker, noise, nextSound = 0;
let muted = localStorage.getItem('muted') === 'true';

function openAudio() { // Browsers only allow sound after a click or key press
  if (audio) return audio.resume();
  audio = new AudioContext();
  speaker = audio.createGain();
  speaker.connect(audio.destination);
  noise = audio.createBuffer(1, audio.sampleRate / 10, audio.sampleRate);
  noise.getChannelData(0).forEach((_, i, data) => data[i] = Math.random() * 2 - 1);
}
function fade(source, time, volume, length, filter) {
  const gain = audio.createGain();
  gain.gain.setValueAtTime(volume, time);
  gain.gain.exponentialRampToValueAtTime(.001, time + length);
  (filter ? source.connect(filter) : source).connect(gain).connect(speaker);
  source.start(time);
  source.stop(time + length);
}
const tone = (time, pitch, volume, length) => fade(new OscillatorNode(audio, { frequency: pitch }), time, volume, length);
function knock(time, pitch, volume) { // A wooden piece touching the board
  const filter = new BiquadFilterNode(audio, { type: 'bandpass', frequency: pitch * 6, Q: 1 });
  fade(new AudioBufferSourceNode(audio, { buffer: noise }), time, volume * 1.5, .05, filter);
  tone(time, pitch, volume, .08);
}
function sound(kind) {
  if (muted || audio?.state !== 'running') return;
  const time = nextSound = Math.max(audio.currentTime, nextSound + .15); // Keeps a premove apart from the engine's move
  if (kind === 'capture') { knock(time, 300, .5); knock(time + .05, 200, .5); } else knock(time, 220, .5);
  if (kind === 'check') tone(time + .04, 880, .15, .25);
  if (kind === 'end') [523, 659, 784].forEach((pitch, i) => tone(time + .1 + i * .12, pitch, .15, .6));
}
function drawMute() {
  $('#mute').textContent = muted ? '\u{1F507}' : '\u{1F50A}';
  $('#mute').title = $('#mute').ariaLabel = `Sound is ${muted ? 'off' : 'on'} (M)`;
}
function mute() {
  muted = !muted;
  localStorage.setItem('muted', muted);
  drawMute();
  sound('move');
}
addEventListener('pointerdown', openAudio, true);
addEventListener('keydown', openAudio, true);

// ---------- Mouse and touch ----------
const COLORS = event => event.shiftKey || event.ctrlKey ? '#882020' : event.altKey ? '#003088' : '#15781b';
let drag = null; // { piece, from, wasSelected } for pieces, { from, color } for arrows

board.oncontextmenu = event => event.preventDefault();
board.onpointerdown = event => {
  const square = squareAt(event);
  if (!state || !square || drag) return;
  if (premove) { // Any click cancels the premove
    premove = null;
    drawMarks();
    if (event.button === 2) return;
  }
  if (event.button === 2) { drag = { from: square, color: COLORS(event) }; board.setPointerCapture(event.pointerId); return; }
  if (event.button) return;
  if (shapes.length) { shapes = []; drawShapes(); }
  if (!myTurn() && !canPremove()) return;
  if (targets(selected).includes(square)) return choose(selected + square);
  const piece = pieces.find(p => p.square === square && isMine(p.type));
  if (!piece) { selected = null; return drawMarks(); }
  drag = { piece, from: square, wasSelected: selected === square };
  selected = square;
  board.setPointerCapture(event.pointerId);
  drawMarks();
};
board.onpointermove = event => {
  if (!drag) return;
  const square = squareAt(event);
  if (!drag.piece) { if (square) drawShapes({ ...drag, to: square }); return; }
  const box = board.getBoundingClientRect(), size = box.width / 8;
  drag.moved ||= square !== drag.from;
  drag.piece.el.classList.add('dragging');
  drag.piece.el.style.transform = `translate(${event.clientX - box.left - size / 2}px, ${event.clientY - box.top - size / 2}px)`;
  board.querySelectorAll('.dot').forEach(dot => dot.classList.toggle('over', dot.dataset.square === square));
};
board.onpointerup = event => {
  if (!drag) return;
  const { piece, from, color, wasSelected, moved } = drag, square = squareAt(event);
  drag = null;
  if (!piece) {
    if (!square) return drawShapes();
    const same = shapes.findIndex(s => s.from === from && s.to === square);
    if (same >= 0) shapes.splice(same, 1); else shapes.push({ from, to: square, color });
    return drawShapes();
  }
  if (square && myTurn() && targets(from).includes(square)) {
    place(piece.el, square); // Drop it without sliding
    setTimeout(() => piece.el.classList.remove('dragging'), 50);
    return play(from + square);
  }
  piece.el.classList.remove('dragging');
  place(piece.el, from);
  if (square && targets(from).includes(square)) return choose(from + square); // Premove
  if (wasSelected && !moved) selected = null; // Second click on the same piece
  drawMarks();
};
board.onpointercancel = () => { if (drag?.piece) { drag.piece.el.classList.remove('dragging'); place(drag.piece.el, drag.from); } drag = null; drawShapes(); };

// ---------- Buttons and keys ----------
const go = { first: () => show(0), back: () => show(ply - 1), next: () => show(ply + 1), last: () => show(Infinity) };
const flip = () => { flipped = !flipped; render(); };
document.querySelectorAll('#nav [data-go]').forEach(b => b.onclick = go[b.dataset.go]);
$('#flip').onclick = flip;
$('#mute').onclick = mute;
drawMute();
$('#takeback').onclick = takeback;
$('#resign').onclick = () => {
  if (!confirm('Resign this game?')) return;
  request?.abort();
  request = null;
  game.resigned = true;
  premove = selected = null;
  sound('end');
  save();
  render();
};
$('#new').onclick = () => $('#setup').showModal();
document.onkeydown = event => {
  if (!state || $('#setup').open || event.metaKey || event.ctrlKey || event.altKey) return;
  const action = { ArrowLeft: go.back, ArrowRight: go.next, ArrowUp: go.first, ArrowDown: go.last, f: flip, m: mute }[event.key];
  if (action) { event.preventDefault(); action(); }
};

function drawLevels() {
  $('#levels').replaceChildren(...LEVELS.map((seconds, i) => {
    const button = Object.assign(document.createElement('button'), { textContent: i + 1, onclick: () => { level = i; drawLevels(); $('#levels').children[i].focus(); } });
    button.setAttribute('role', 'radio');
    button.setAttribute('aria-checked', i === level);
    return button;
  }));
  $('#levelText').textContent = `Level ${level + 1}: the engine thinks up to ${LEVELS[level]} second${LEVELS[level] === 1 ? '' : 's'} per move`;
}
document.querySelectorAll('#colors button').forEach(b => b.onclick = () => start(b.dataset.color));
$('#setup').oncancel = event => { if (!game) event.preventDefault(); }; // The first game needs a choice

try { game = JSON.parse(localStorage.getItem('chess')); } catch { }
if (game) { level = Math.max(0, LEVELS.indexOf(game.seconds)); flipped = game.color === 'b'; refresh(); }
drawLevels();
if (!game) $('#setup').showModal();
