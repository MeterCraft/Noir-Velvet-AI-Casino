const savedCasino = (() => {
  try { return JSON.parse(localStorage.getItem('nv-casino-save') || '{}'); }
  catch (_) { return {}; }
})();

const state = {
  balance: Number.isFinite(Number(savedCasino.balance)) ? Number(savedCasino.balance) : 2500,
  rounds: Number(savedCasino.rounds) || 0,
  bestWin: Number(savedCasino.bestWin) || 0,
  sound: true,
  slotsBet: 25,
  rouletteBet: 25,
  bjBet: 25,
  diceBet: 25,
  hiloBet: 25,
  rouletteChoice: null,
  diceChoice: null
};

let sharedAdminMode = 'normal';
let sharedStartingBalance = 2500;
let lastAppliedStartingBalance = null;
let sharedEnabledGames = { slots:true, roulette:true, blackjack:true, dice:true, hilo:true };
const currentAdminMode = () => sharedAdminMode;
async function refreshSharedAdminMode() {
  try {
    const response = await fetch('/admin.json', { cache: 'no-store' });
    if (!response.ok) return;
    const config = await response.json();
    if (['normal', 'lucky', 'unlucky'].includes(config.mode)) sharedAdminMode = config.mode;
    if (Number.isFinite(Number(config.startingBalance))) {
      sharedStartingBalance = Number(config.startingBalance);
      if (lastAppliedStartingBalance === null && localStorage.getItem('nv-casino-save') === null) {
        state.balance = sharedStartingBalance;
        updateBalance();
      }
      lastAppliedStartingBalance = sharedStartingBalance;
    }
    if (config.enabledGames) {
      sharedEnabledGames = config.enabledGames;
      document.querySelectorAll('[data-game]').forEach(el => {
        el.hidden = sharedEnabledGames[el.dataset.game] === false;
      });
      const enabledCount = Object.values(sharedEnabledGames).filter(Boolean).length;
      const count = $('#gameCount');
      if (count) count.textContent = `● ${enabledCount} GAMES AVAILABLE`;
    }
    if (Number.isFinite(Number(config.dailyBonus))) {
      const el = $('#dailyBonusAmount');
      if (el) el.textContent = `₵${money(config.dailyBonus)}`;
    }
    if (Number.isFinite(Number(config.jackpotSeed))) {
      const el = $('#jackpotAmount');
      if (el) el.textContent = `₵${money(Number(config.jackpotSeed) + state.rounds * 17)}`;
    }
    const announcement = $('#lobbyAnnouncement');
    if (announcement) announcement.hidden = config.announcements === false;
    const maintenance = $('#maintenanceBanner');
    if (maintenance) maintenance.hidden = !config.maintenanceMode;
    document.body.classList.toggle('maintenance', Boolean(config.maintenanceMode));
    document.body.classList.toggle('reduced-motion', Boolean(config.reducedMotion));
  } catch (_) {
    // Keep the last successfully loaded mode if the server is temporarily unavailable.
  }
}
const $ = (selector, parent = document) => parent.querySelector(selector);
const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

refreshSharedAdminMode();
setInterval(refreshSharedAdminMode, 2000);

$('#claimDaily').addEventListener('click', () => {
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem('nv-daily-claim') === today) {
    toast('Daily credit already claimed');
    return;
  }
  const amount = Number(document.querySelector('#dailyBonusAmount').textContent.replace(/[^\d]/g,'')) || 250;
  state.balance += amount;
  localStorage.setItem('nv-daily-claim', today);
  updateBalance();
  document.querySelector('#claimDaily').textContent = 'CLAIMED';
  document.querySelector('#claimDaily').disabled = true;
  toast(`Daily credit added: ₵${money(amount)}`);
});
const today = new Date().toISOString().slice(0, 10);
if (localStorage.getItem('nv-daily-claim') === today) {
  document.querySelector('#claimDaily').textContent = 'CLAIMED';
  document.querySelector('#claimDaily').disabled = true;
}

const money = n => Math.max(0, Math.round(n)).toLocaleString('en-US');

function updateBalance() {
  $('#balance').textContent = money(state.balance);
  $('#roundCount').textContent = state.rounds;
  $('#bestWin').textContent = `₵${money(state.bestWin)}`;
  const balanceAmount = $('.wallet strong');
  if (balanceAmount) {
    balanceAmount.classList.remove('balance-pop');
    void balanceAmount.offsetWidth;
    balanceAmount.classList.add('balance-pop');
    clearTimeout(updateBalance.popTimer);
    updateBalance.popTimer = setTimeout(() => balanceAmount.classList.remove('balance-pop'), 260);
  }
  localStorage.setItem('nv-casino-save', JSON.stringify({
    balance: state.balance,
    rounds: state.rounds,
    bestWin: state.bestWin
  }));
}

function toast(message) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 2200);
}

function charge(amount) {
  if (amount > state.balance) { toast('Not enough virtual coins'); return false; }
  state.balance -= amount;
  updateBalance();
  return true;
}

function win(amount) {
  state.balance += amount;
  state.bestWin = Math.max(state.bestWin, amount);
  state.rounds++;
  updateBalance();
}

function showView(name) {
  $$('.view').forEach(v => v.classList.remove('active'));
  const view = $(`#${name}View`);
  if (view) view.classList.add('active');
  $$('.nav-item').forEach(n => n.classList.toggle('active', n.dataset.view === name));
  $('#viewTitle').textContent = name === 'lobby' ? 'Lobby' : name[0].toUpperCase() + name.slice(1);
  $('.sidebar').classList.remove('open');
  window.scrollTo(0, 0);
}

$$('[data-view]').forEach(el => el.addEventListener('click', () => showView(el.dataset.view)));
$$('[data-open]').forEach(el => el.addEventListener('click', () => showView(el.dataset.open)));
$('.mobile-menu').addEventListener('click', () => $('.sidebar').classList.toggle('open'));
$('#soundButton').addEventListener('click', e => {
  state.sound = !state.sound;
  e.currentTarget.textContent = state.sound ? '♪' : '×';
  e.currentTarget.style.opacity = state.sound ? '1' : '.45';
});
$('#walletButton').addEventListener('click', () => toast('Virtual chips only — no purchases or payouts'));
$('#privateEntrance').addEventListener('click', () => { window.location.href = 'admin.html'; });

// Slots
const slotSymbols = ['7', '◆', '♠', '♣', '●'];
let slotsBusy = false;
function adjustBet(key, direction, el, min = 5) {
  const stateKey = `${key}Bet`;
  state[stateKey] = Math.max(min, state[stateKey] + (direction === '+' ? 25 : -25));
  el.textContent = state[stateKey];
}
$$('[data-bet-step]').forEach(button => button.addEventListener('click', () => adjustBet('slots', button.dataset.betStep, $('#slotsBet'))));
$('#spinButton').addEventListener('click', () => {
  if (slotsBusy) return;
  if (!charge(state.slotsBet)) return;
  slotsBusy = true;
  const reelEls = $$('#slotsReels div');
  $('#slotsStatus').textContent = 'The reels are turning…';
  let symbols;
  const mode = currentAdminMode();
  if (mode === 'lucky') symbols = ['7', '7', '7'];
  else if (mode === 'unlucky') symbols = ['7', '◆', '♠'];
  else symbols = reelEls.map(() => slotSymbols[Math.floor(Math.random() * slotSymbols.length)]);

  reelEls.forEach((reel, index) => {
    reel.classList.remove('landing');
    reel.classList.add('spinning');
    const ticker = setInterval(() => {
      reel.textContent = slotSymbols[Math.floor(Math.random() * slotSymbols.length)];
    }, 68);
    setTimeout(() => {
      clearInterval(ticker);
      reel.classList.remove('spinning');
      reel.textContent = symbols[index];
      reel.classList.add('landing');
      setTimeout(() => reel.classList.remove('landing'), 420);
    }, 620 + index * 260);
  });

  setTimeout(() => {
    let payout = 0;
    if (symbols.every(s => s === symbols[0])) payout = symbols[0] === '7' ? state.slotsBet * 20 : symbols[0] === '◆' ? state.slotsBet * 10 : state.slotsBet * 5;
    else if (symbols[0] === symbols[1] || symbols[0] === symbols[2] || symbols[1] === symbols[2]) payout = state.slotsBet * 2;
    if (payout) {
      win(payout);
      $('#slotsStatus').textContent = `Winner — ${payout} virtual coins!`;
    } else {
      state.rounds++;
      updateBalance();
      $('#slotsStatus').textContent = 'Not this time. Try another spin.';
    }
    slotsBusy = false;
  }, 1180);
});

// Roulette
const european = [0,32,15,19,4,21,2,25,17,34,6,27,13,36,11,30,8,23,10,5,24,16,33,1,20,14,31,9,22,18,29,7,28,12,35,3,26];
const redNumbers = new Set([1,3,5,7,9,12,14,16,18,19,21,23,25,27,30,32,34,36]);
const numberGrid = $('#numberGrid');
[0,...Array.from({length:36},(_,i)=>i+1)].forEach(n => {
  const b = document.createElement('button');
  b.textContent = n;
  b.className = n === 0 ? 'green' : redNumbers.has(n) ? 'red' : 'black';
  b.dataset.number = n;
  numberGrid.appendChild(b);
});
let rouletteChoice = null;
function selectRoulette(choice) {
  rouletteChoice = choice;
  $$('.roulette-options button').forEach(b => b.classList.toggle('selected', b.dataset.roulette === choice));
  $$('#numberGrid button').forEach(b => b.classList.toggle('selected', b.dataset.number === String(choice)));
}
$$('[data-roulette]').forEach(b => b.addEventListener('click', () => selectRoulette(b.dataset.roulette)));
$$('#numberGrid button').forEach(b => b.addEventListener('click', () => selectRoulette(Number(b.dataset.number))));
$$('[data-roulette-bet]').forEach(b => b.addEventListener('click', () => adjustBet('roulette', b.dataset.rouletteBet, $('#rouletteBet'))));
let rouletteBusy = false;
$('#spinRoulette').addEventListener('click', () => {
  if (rouletteBusy) return;
  if (rouletteChoice === null) { toast('Choose red, black, even, odd or a number'); return; }
  if (!charge(state.rouletteBet)) return;
  rouletteBusy = true;
  let resultIndex = Math.floor(Math.random() * european.length);
  const mode = currentAdminMode();
  if (mode === 'lucky' || mode === 'unlucky') {
    const matching = european.map((n, i) => ({n,i})).filter(({n}) => {
      if (typeof rouletteChoice === 'number') return n === rouletteChoice;
      if (rouletteChoice === 'red') return redNumbers.has(n);
      if (rouletteChoice === 'black') return n !== 0 && !redNumbers.has(n);
      if (rouletteChoice === 'even') return n !== 0 && n % 2 === 0;
      if (rouletteChoice === 'odd') return n % 2 === 1;
      return false;
    });
    const pool = mode === 'lucky' ? matching : european.map((n,i) => ({n,i})).filter(({n}) => {
      if (typeof rouletteChoice === 'number') return n !== rouletteChoice;
      if (rouletteChoice === 'red') return !redNumbers.has(n);
      if (rouletteChoice === 'black') return n === 0 || redNumbers.has(n);
      if (rouletteChoice === 'even') return n === 0 || n % 2 === 1;
      if (rouletteChoice === 'odd') return n % 2 === 0;
      return false;
    });
    if (mode === 'lucky' && matching.length) resultIndex = matching[Math.floor(Math.random() * matching.length)].i;
    else if (mode === 'unlucky' && pool.length) resultIndex = pool[Math.floor(Math.random() * pool.length)].i;
  }
  const number = european[resultIndex];
  $('#rouletteWheel').style.transition = 'transform 2s cubic-bezier(.12,.65,.18,1)';
  $('#rouletteWheel').style.transform = `rotate(${1440 + resultIndex * (360 / european.length)}deg)`;
  $('#rouletteBall').style.transition = 'transform 2s cubic-bezier(.12,.65,.18,1)';
  $('#rouletteBall').style.transform = `rotate(${-1440 - resultIndex * (360 / european.length)}deg)`;
  setTimeout(() => {
    let winBet = false;
    if (typeof rouletteChoice === 'number') winBet = number === rouletteChoice;
    else if (rouletteChoice === 'red') winBet = redNumbers.has(number);
    else if (rouletteChoice === 'black') winBet = number !== 0 && !redNumbers.has(number);
    else if (rouletteChoice === 'even') winBet = number !== 0 && number % 2 === 0;
    else if (rouletteChoice === 'odd') winBet = number % 2 === 1;
    if (winBet) {
      const payout = typeof rouletteChoice === 'number' ? state.rouletteBet * 36 : state.rouletteBet * 2;
      win(payout);
      $('#rouletteResult').textContent = `${number} — Win! +₵${money(payout)}`;
    } else {
      state.rounds++;
      updateBalance();
      $('#rouletteResult').textContent = `${number} — No win`;
    }
    rouletteBusy = false;
  }, 2050);
});

// Blackjack
const ranks = ['A','2','3','4','5','6','7','8','9','10','J','Q','K'];
const suits = ['♠','♥','♦','♣'];
const deck = () => suits.flatMap(s => ranks.map(r => ({rank:r,suit:s})));
let bjDeck, playerHand, dealerHand, bjActive = false;
function bjValue(hand) {
  let total = hand.reduce((s,c) => s + (['J','Q','K'].includes(c.rank) ? 10 : c.rank === 'A' ? 11 : Number(c.rank)), 0);
  let aces = hand.filter(c => c.rank === 'A').length;
  while (total > 21 && aces) { total -= 10; aces--; }
  return total;
}
function renderCard(card, hidden = false) {
  const el = document.createElement('div');
  el.className = hidden ? 'card back' : `card ${['♥','♦'].includes(card.suit) ? 'red' : ''}`;
  if (!hidden) el.innerHTML = `${card.rank}<br>${card.suit}`;
  return el;
}
function renderHands(hideDealer = false) {
  $('#playerCards').replaceChildren(...playerHand.map(c => renderCard(c)));
  $('#dealerCards').replaceChildren(...dealerHand.map((c,i) => renderCard(c, hideDealer && i === 1)));
  $('#playerScore').textContent = bjValue(playerHand);
  $('#dealerScore').textContent = hideDealer ? '?' : bjValue(dealerHand);
}
$$('[data-bj-bet]').forEach(b => b.addEventListener('click', () => adjustBet('bj', b.dataset.bjBet, $('#bjBet'))));
function bjEnd(message, payout = 0) {
  bjActive = false;
  renderHands(false);
  $('#hitButton').disabled = true;
  $('#standButton').disabled = true;
  $('#dealButton').disabled = false;
  if (payout > 0) win(payout);
  else { state.rounds++; updateBalance(); }
  $('#bjMessage').textContent = message;
}
$('#dealButton').addEventListener('click', () => {
  if (bjActive) return;
  if (!charge(state.bjBet)) return;
  bjDeck = deck().sort(() => Math.random() - .5);
  const mode = currentAdminMode();
  const card = (rank, suit) => ({rank, suit});
  if (mode === 'lucky') {
    playerHand = [card('A', '♠'), card('K', '♥')];
    dealerHand = [card('10', '♣'), card('7', '♦')];
  } else if (mode === 'unlucky') {
    playerHand = [card('2', '♠'), card('3', '♥')];
    dealerHand = [card('10', '♣'), card('K', '♦')];
  } else {
    playerHand = [bjDeck.pop(), bjDeck.pop()];
    dealerHand = [bjDeck.pop(), bjDeck.pop()];
  }
  bjActive = true;
  $('#dealButton').disabled = true;
  $('#hitButton').disabled = false;
  $('#standButton').disabled = false;
  renderHands(true);
  $('#bjMessage').textContent = 'Hit or stand';
  if (bjValue(playerHand) === 21) bjEnd('Blackjack!', state.bjBet * 2.5);
});
$('#hitButton').addEventListener('click', () => {
  if (!bjActive) return;
  playerHand.push(bjDeck.pop());
  renderHands(true);
  if (bjValue(playerHand) > 21) bjEnd('Bust — dealer wins');
  else if (bjValue(playerHand) === 21) $('#standButton').click();
});
$('#standButton').addEventListener('click', () => {
  if (!bjActive) return;
  while (bjValue(dealerHand) < 17) dealerHand.push(bjDeck.pop());
  const pv = bjValue(playerHand), dv = bjValue(dealerHand);
  if (dv > 21 || pv > dv) bjEnd('You win!', state.bjBet * 2);
  else if (pv === dv) bjEnd('Push — bet returned', state.bjBet);
  else bjEnd('Dealer wins');
});

// Dice
$$('[data-dice]').forEach(b => b.addEventListener('click', () => {
  state.diceChoice = b.dataset.dice;
  $$('.dice-options button').forEach(x => x.classList.toggle('selected', x === b));
}));
$$('[data-dice-bet]').forEach(b => b.addEventListener('click', () => adjustBet('dice', b.dataset.diceBet, $('#diceBet'))));
const diceFaces = ['⚀','⚁','⚂','⚃','⚄','⚅'];
let diceBusy = false;
$('#rollButton').addEventListener('click', () => {
  if (diceBusy) return;
  if (!state.diceChoice) { toast('Choose over or under'); return; }
  if (!charge(state.diceBet)) return;
  diceBusy = true;
  let ticks = 0;
  const tumble = setInterval(() => {
    $('#dieOne').textContent = diceFaces[Math.floor(Math.random()*6)];
    $('#dieTwo').textContent = diceFaces[Math.floor(Math.random()*6)];
    if (++ticks > 10) {
      clearInterval(tumble);
      let d1 = Math.floor(Math.random()*6)+1, d2 = Math.floor(Math.random()*6)+1;
      const mode = currentAdminMode();
      if (mode === 'lucky') {
        if (state.diceChoice === 'under') { d1 = 1; d2 = 2; }
        else { d1 = 5; d2 = 5; }
      } else if (mode === 'unlucky') {
        if (state.diceChoice === 'under') { d1 = 5; d2 = 5; }
        else { d1 = 1; d2 = 2; }
      }
      $('#dieOne').textContent = diceFaces[d1-1];
      $('#dieTwo').textContent = diceFaces[d2-1];
      const total = d1+d2;
      if (total === 7) { win(state.diceBet); $('#diceTotal').textContent = `${total} — Push, bet returned`; }
      else if ((state.diceChoice === 'under' && total < 7) || (state.diceChoice === 'over' && total > 7)) {
        win(state.diceBet * 2);
        $('#diceTotal').textContent = `${total} — Winner!`;
      } else { state.rounds++; updateBalance(); $('#diceTotal').textContent = `${total} — No win`; }
      diceBusy = false;
    }
  }, 70);
});

// Hi-Lo
const hiloRanks = ['2','3','4','5','6','7','8','9','10','J','Q','K','A'];
const hiloSuits = ['♠','♥','♦','♣'];
let hiloChoice = null;
let hiloCurrent = 8;
let hiloBusy = false;
function hiloRankValue(rank) { return hiloRanks.indexOf(rank) + 2; }
function hiloDisplay(rankIndex) {
  const rank = hiloRanks[rankIndex];
  const suit = hiloSuits[Math.floor(Math.random() * hiloSuits.length)];
  const red = suit === '♥' || suit === '♦';
  $('#hiloCurrent').textContent = `${rank} ${suit}`;
  $('#hiloCurrent').classList.toggle('red', red);
  return rankIndex + 2;
}
hiloDisplay(hiloRanks.indexOf('8'));
$$('[data-hilo]').forEach(button => button.addEventListener('click', () => {
  hiloChoice = button.dataset.hilo;
  $$('.game-controls [data-hilo]').forEach(x => x.classList.toggle('selected', x === button));
}));
$$('[data-hilo-bet]').forEach(button => button.addEventListener('click', () => adjustBet('hilo', button.dataset.hiloBet, $('#hiloBet'))));
$('#hiloButton').addEventListener('click', () => {
  if (hiloBusy) return;
  if (!hiloChoice) { toast('Choose higher or lower'); return; }
  if (!charge(state.hiloBet)) return;
  hiloBusy = true;
  let nextIndex = Math.floor(Math.random() * hiloRanks.length);
  const mode = currentAdminMode();
  if (mode === 'lucky') nextIndex = hiloChoice === 'higher' ? hiloRanks.indexOf(hiloRanks.find((_, i) => i + 2 > hiloCurrent) || 'A') : hiloRanks.findIndex((_, i) => i + 2 < hiloCurrent);
  if (mode === 'unlucky') nextIndex = hiloChoice === 'higher' ? hiloRanks.findIndex((_, i) => i + 2 <= hiloCurrent) : hiloRanks.indexOf(hiloRanks.find((_, i) => i + 2 >= hiloCurrent) || 'A');
  if (nextIndex < 0) nextIndex = 0;
  const nextValue = hiloDisplay(nextIndex);
  let wins = hiloChoice === 'higher' ? nextValue > hiloCurrent : nextValue < hiloCurrent;
  if (nextValue === hiloCurrent) wins = false;
  if (wins) {
    win(state.hiloBet * 2);
    $('#hiloStatus').textContent = 'You called it — winner!';
  } else {
    state.rounds++;
    updateBalance();
    $('#hiloStatus').textContent = nextValue === hiloCurrent ? 'Tie — no win.' : 'Wrong call.';
  }
  hiloCurrent = nextValue;
  hiloBusy = false;
});

updateBalance();
