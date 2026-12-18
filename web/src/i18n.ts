// PL/EN localization. One dictionary, two columns ([en, pl]); `t(key)` reads
// the active language. The canvas pixel font only knows ASCII: drawText folds
// diacritics per character (see renderer.ts), so Polish strings may keep their
// ogonki here and the DOM shows them verbatim while the HUD uppercases/folds.
// Language is persisted under its own localStorage key (independent from the
// settings blob so a corrupt settings entry can never wipe the choice).

export type Lang = 'en' | 'pl';

export const LANG_KEY = 'doomcraft:lang';

const DICT: Record<string, [string, string]> = {
  // ---- main menu ----
  'tagline': ['Chunky pixels. Big guns.', 'Kanciaste piksele. Duże działa.'],
  'help.move': ['Move / strafe', 'Ruch / skok boczny'],
  'help.look': ['Look around', 'Rozglądanie'],
  'help.shoot': ['Shoot', 'Strzał'],
  'help.weapon': ['Select weapon', 'Wybór broni'],
  'help.menu': ['Menu / end game (ESC)', 'Menu / koniec gry (ESC)'],
  'help.fs': ['Fullscreen / scoreboard', 'Pełny ekran / wyniki'],
  'help.nova': ['Nova blast (5 diamonds)', 'Nowa fala (5 diamentów)'],
  'help.joy': ['Virtual joystick — move', 'Wirtualna gałka — ruch'],
  'help.drag': ['Drag — look around', 'Przeciąganie — rozglądanie'],
  'help.fire': ['Shoot (hold = auto)', 'Strzał (trzymanie = auto)'],
  'help.jump': ['Jump — hop low masses', 'Skok — przeskocz niskie bryły'],
  'help.wpn': ['Weapon / menu', 'Broń / menu'],
  'btn.campaign': ['▶ CAMPAIGN', '▶ KAMPANIA'],
  'btn.solo': ['▶ SINGLE PLAYER', '▶ SOLO'],
  'btn.mp': ['▶ MULTIPLAYER', '▶ WIELOOSOBOWA'],
  'lbl.difficulty': ['DIFFICULTY:', 'POZIOM TRUDNOŚCI:'],
  'diff.easy': ['EASY', 'ŁATWY'],
  'diff.normal': ['NORMAL', 'NORMALNY'],
  'diff.nightmare': ['NIGHTMARE', 'KOSZMAR'],
  'btn.fs': ['FULLSCREEN', 'PEŁNY EKRAN'],
  'btn.settings': ['SETTINGS', 'USTAWIENIA'],
  'btn.lang': ['LANGUAGE: POLSKI', 'JĘZYK: ENGLISH'],
  'back': ['◀ BACK', '◀ WRÓĆ'],
  // ---- multiplayer views ----
  'mp.name': ['YOUR NAME:', 'TWOJA NAZWA:'],
  'mp.mode': ['GAME MODE (HOST CHOOSES):', 'TRYB (WYBIERA GOSPODARZ):'],
  'mode.coop': ['CO-OP', 'KOOPERACJA'],
  'mode.survival': ['SURVIVAL', 'PRZETRWANIE'],
  'mode.dm': ['DEATHMATCH', 'DEATHMATCH'],
  'mp.create': ['CREATE ROOM', 'STWÓRZ POKÓJ'],
  'mp.joincode': ['JOIN BY CODE', 'DOŁĄCZ KODEM'],
  'mp.hostlan': ['MANUAL HOST (LAN)', 'HOST MANUALNY (LAN)'],
  'mp.joinlan': ['MANUAL JOIN (LAN)', 'DOŁĄCZ MANUALNIE (LAN)'],
  'mp.foot': [
    'CO-OP: endless horde together · SURVIVAL: wave attacks · ' +
    'DEATHMATCH: players vs players (first to 15 frags).',
    'KOOPERACJA: niekończąca się horda razem · PRZETRWANIE: fale ataków · ' +
    'DEATHMATCH: gracze vs gracze (pierwszy do 15 fragów).',
  ],
  'mp.foot2': [
    'Up to 8 players over the internet — no LAN needed.',
    'Do 8 graczy przez internet — LAN nie jest potrzebny.',
  ],
  'mp.sharecode': ['SHARE THIS ROOM CODE:', 'KOD TEGO POKOJU:'],
  'mp.copycode': ['COPY CODE', 'KOPIUJ KOD'],
  'mp.invite': ['COPY INVITE LINK', 'KOPIUJ LINK ZAPROSZENIA'],
  'mp.sharenote': [
    'Share the code or the invite link — anyone on the internet can join ' +
    '(no LAN needed).',
    'Przekaż kod lub link — każdy przez internet może dołączyć (LAN nie jest ' +
    'potrzebny).',
  ],
  'mp.roomcode': ['ROOM CODE:', 'KOD POKOJU:'],
  'mp.joinbtn': ['JOIN', 'DOŁĄCZ'],
  'mp.h1': ['1. SEND THIS CODE TO THE JOINER:', '1. WYŚLIJ TEN KOD DOŁĄCZĄCEMU:'],
  'mp.h2': ['2. PASTE THEIR REPLY CODE HERE:', '2. WKLEJ TUTAJ ICH KOD ODPOWIEDZI:'],
  'mp.connect': ['CONNECT', 'POŁĄCZ'],
  'mp.next': ['+ NEXT PLAYER', '+ KOLEJNY GRACZ'],
  'mp.j1': ['1. PASTE THE HOST\'S CODE:', '1. WKLEJ KOD GOSPODARZA:'],
  'mp.gen': ['GENERATE REPLY', 'GENERUJ ODPOWIEDŹ'],
  'mp.j2': ['2. SEND THIS REPLY BACK TO THE HOST:', '2. WYŚLIJ TĄ ODPOWIEDŹ GOSPODARZOWI:'],
  'mp.copyreply': ['COPY REPLY', 'KOPIUJ ODPOWIEDŹ'],
  // ---- settings ----
  'set.mouse': ['MOUSE SENSITIVITY:', 'CZUŁOŚĆ MYSZY:'],
  'set.touch': ['TOUCH LOOK SENSITIVITY:', 'CZUŁOŚĆ ROZGLĄDU (DOTYK):'],
  'set.pad': ['GAMEPAD LOOK SENSITIVITY:', 'CZUŁOŚĆ ROZGLĄDU (PAD):'],
  'set.fov': ['FIELD OF VIEW:', 'ZAKĄTEK WIDZENIA:'],
  'set.quality': ['GRAPHICS QUALITY:', 'JAKOŚĆ GRAFIKI:'],
  'q.low': ['LOW', 'NISKA'],
  'q.med': ['MEDIUM', 'ŚREDNIA'],
  'q.high': ['HIGH', 'WYSOKA'],
  'set.invert': ['INVERT Y', 'ODWRÓĆ OŚ Y'],
  'set.on': ['ON', 'WŁĄCZONY'],
  'set.off': ['OFF', 'WYŁĄCZONY'],
  'set.keys': ['KEY BINDINGS (click a button, then press a key):',
    'PRZYPISANIA (kliknij przycisk, wciśnij klawisz):'],
  'msg.wavein': ['INCOMING', 'NADCHODZI'],
  'msg.waveclear': ['CLEARED', 'OCZYSZCZONA'],
  'msg.health': ['+25 HEALTH', '+25 ZDROWIA'],
  'msg.armor': ['+50 ARMOR', '+50 PANCERZA'],
  'msg.bullets': ['+10 BULLETS', '+10 NABOI'],
  'msg.shells': ['+6 SHELLS', '+6 STRZAŁÓW'],
  'msg.belts': ['+30 BELTS', '+30 PASÓW'],
  'msg.rockets5': ['+5 ROCKETS', '+5 RAKIET'],
  'msg.rockets4': ['+4 ROCKETS', '+4 RAKIETY'],
  'msg.cells20': ['+20 CELLS', '+20 CELÓW'],
  'msg.cells15': ['+15 CELLS', '+15 CELÓW'],
  'msg.bfgcells3': ['+3 BFG CELLS', '+3 CELÓW BFG'],
  'msg.bfgcells2': ['+2 BFG CELLS', '+2 CELÓW BFG'],
  'msg.rocketgun': ['ROCKET LAUNCHER! (key 5)', 'WYRZUTNIA RAKIET! (klawisz 5)'],
  'msg.plasmagun': ['PLASMA GUN! (key 6)', 'PLAZMA! (klawisz 6)'],
  'msg.bfggun': ['THE BFG!!! (key 7)', 'BFG!!! (klawisz 7)'],
  'msg.crystalPre': ['CRYSTAL: FULL HP + ', 'KRYSZTAŁ: PEŁNE HP + '],
  'msg.invuln': ['INVULN', 'NIERANNOŚĆ'],
  'msg.novaready': ['NOVA BLAST CHARGE READY!', 'NOWA FALE GOTOWA!'],
  'msg.diamondPre': ['+DIAMOND (', '+DIAMENT ('],
  'set.presskey': ['PRESS KEY…', 'WCIŚNIJ KLAWISZ…'],
  'set.reset': ['RESET DEFAULTS', 'PRZYWRÓĆ DOMYŚLNE'],
  'set.padfoot': [
    'Gamepad (standard layout): sticks move/look, RT fire, LT sprint, ' +
    'LB/RB weapon, X nova, A confirm, Start menu, Back scoreboard.',
    'Pad (standardowy układ): gałki ruch/rozgląd, RT strzał, LT sprint, ' +
    'LB/RB broń, X nowa fala, A potwierdzenie, Start menu, Back wyniki.',
  ],
  'kb.forward': ['FORWARD', 'DO PRZODU'],
  'kb.back': ['BACK', 'DO TYŁU'],
  'kb.left': ['STRAFE LEFT', 'SKOK W LEWO'],
  'kb.right': ['STRAFE RIGHT', 'SKOK W PRAWO'],
  'kb.turnLeft': ['TURN LEFT', 'OBRÓT W LEWO'],
  'kb.turnRight': ['TURN RIGHT', 'OBRÓT W PRAWO'],
  'kb.sprint': ['SPRINT', 'SPRINT'],
  'kb.fire': ['FIRE', 'STRZAŁ'],
  'kb.nova': ['NOVA BLAST', 'NOWA FALE'],
  'kb.pause': ['PAUSE', 'PAUZA'],
  'kb.scoreboard': ['SCOREBOARD', 'WYNIKI'],
  // ---- pause menu ----
  'pause.title': ['PAUSED', 'PAUZA'],
  'pause.resume': ['▶ RESUME', '▶ WRÓĆ DO GRY'],
  'pause.quit': ['END GAME — MAIN MENU', 'ZAKOŃCZ GRĘ — MENU GŁÓWNE'],
  'pause.foot': ['Settings apply to the current run immediately.',
    'Ustawienia działają od razu w bieżącej grze.'],
  // ---- HUD ----
  'hud.arm': ['ARM', 'PANCERZ'],
  'hud.coins': ['COINS', 'MONETY'],
  'hud.gems': ['GEMS', 'DIAMENTY'],
  'hud.nova': ['NOVA', 'NOVA'],
  'hud.wave': ['WAVE', 'FALA'],
  'hud.getready': ['GET READY', 'RUSZAJ!'],
  'hud.frags': ['FRAGS', 'FRAGI'],
  'hud.deaths': ['DEATHS', 'ŚMIERCI'],
  'hud.kills': ['KILLS', 'ZABÓJSTWA'],
  'hud.time': ['TIME', 'CZAS'],
  'hud.invuln': ['INVINCIBLE', 'NIERANNOŚĆ'],
  'ammo.bullets': ['BULLETS', 'NABOJE'],
  'ammo.shells': ['SHELLS', 'STRZAŁY'],
  'ammo.belts': ['BELTS', 'PASÓW'],
  'ammo.rockets': ['ROCKETS', 'RAKIETY'],
  'ammo.cells': ['CELLS', 'CELÓW'],
  'ammo.bfg': ['BFG', 'BFG'],
  'wpn.fist': ['FIST', 'PIĘŚĆ'],
  'wpn.pistol': ['PISTOL', 'PISTOL'],
  'wpn.shotgun': ['SHOTGUN', 'STRZELBA'],
  'wpn.chaingun': ['CHAINGUN', 'MINIGUN'],
  'wpn.rocket': ['ROCKET LAUNCHER', 'WYRZUTNIA RAKIET'],
  'wpn.plasma': ['PLASMA', 'PLAZMA'],
  'wpn.bfg': ['BFG', 'BFG'],
  // ---- end screens ----
  'scr.died': ['YOU DIED', 'UMARŁEŚ'],
  'scr.spectating': ['SPECTATING', 'OGLĄDASZ'],
  'scr.fraggedby': ['FRAGGED BY', 'ZABITY PRZEZ'],
  'scr.respawning': ['RESPAWNING IN', 'ODRODZENIE ZA'],
  'scr.now': ['NOW', 'TERAZ'],
  'scr.restart': ['CLICK OR TAP TO RESTART', 'KLIKNIJ LUB DOTKNIJ: OD NOWA'],
  'scr.menu': ['MAIN MENU', 'MENU GŁÓWNE'],
  'scr.retry.checkpoint': ['CLICK OR TAP TO RETRY FROM CHECKPOINT',
    'KLIKNIJ LUB DOTKNIJ: OD PUNKTU KONTROLNEGO'],
  'scr.retry.chapter': ['CLICK OR TAP TO RESTART CHAPTER',
    'KLIKNIJ LUB DOTKNIJ: ROZDZIAŁ OD NOWA'],
  'scr.restart.mp': ['TAP OR CLICK = NOW', 'DOTKNIJ LUB KLIKNIJ = TERAZ'],
  'scr.newround.mp': ['CLICK OR TAP FOR NEW ROUND', 'KLIKNIJ LUB DOTKNIJ: NOWA RUNDA'],
  'scr.campaign.again': ['CLICK OR TAP TO PLAY CAMPAIGN AGAIN',
    'KLIKNIJ LUB DOTKNIJ: KAMPANIA OD NOWA'],
  'scr.play.again': ['CLICK OR TAP TO PLAY AGAIN', 'KLIKNIJ LUB DOTKNIJ: ZAGRAJ PONOWNIE'],
  'scr.newrun': ['CLICK OR TAP FOR A NEW RUN', 'KLIKNIJ LUB DOTKNIJ: NOWA GRA'],
  'scr.levelclear': ['LEVEL CLEAR!', 'POZIOM UKOŃCZONY!'],
  'scr.chapterclear': ['CHAPTER CLEAR!', 'ROZDZIAŁ UKOŃCZONY!'],
  'scr.camcomplete': ['CAMPAIGN COMPLETE!', 'KAMPANIA UKOŃCZONA!'],
  'scr.wins': ['WINS!', 'WYGRYWA!'],
  'scr.gameover': ['GAME OVER', 'KONIEC GRY'],
  'scr.overran': ['THE HORDE OVERRAN YOU — WAVE ', 'HORDA CIĘ ZALAŁA — FALA '],
  'scr.reached': [' REACHED', ' OSIĄGNIĘTA'],
  'scr.returning': ['RETURNING TO MENU...', 'POWRÓT DO MENU...'],
  'scr.hostlost': ['HOST DISCONNECTED', 'HOST ROZŁĄCZONY'],
  'scr.chapterdone': ['CHAPTER COMPLETE', 'ROZDZIAŁ UKOŃCZONY'],
  'scr.totalkills': ['TOTAL KILLS', 'ZABÓJSTWA ŁĄCZNIE'],
  'scr.acc': ['ACC', 'CEL'],
  'scr.vote.tap': ['TAP A MODE TO VOTE — TAP ELSEWHERE TO START',
    'DOTKNIJ TRYB, BY GŁOSOWAĆ — INNE MIEJSCE: START'],
  'scr.vote.key': ['PICK 1-3 TO VOTE', 'WYBIERZ 1-3, BY GŁOSOWAĆ'],
  // ---- feed / story ----
  'feed.objective': ['OBJECTIVE:', 'CEL:'],
  'feed.chapter': ['CHAPTER', 'ROZDZIAŁ'],
  'feed.checkpoint': ['CHECKPOINT:', 'PUNKT KONTROLNY:'],
  'feed.loadout': ['LOADOUT:', 'EKWIPUNEK:'],
  'feed.playermode': ['PLAYER', 'GRACZ'],
  'feed.voted': ['VOTED', 'GŁOSOWAŁ NA'],
  'main.best': ['BEST:', 'REKORD:'],
  'main.campaignPre': ['CAMPAIGN: CHAPTER ', 'Kampania: rozdział '],
  'main.campcomplete': ['CAMPAIGN COMPLETE — CLICK CAMPAIGN TO REPLAY',
    'KAMPANIA UKOŃCZONA — KLIKNIJ KAMPANIA, BY ZAGRAĆ PONOWNIE'],
  'ch0.title': ['THE LAST WARDEN', 'OSTATNI STRÓŻNIK'],
  'ch0.goal0': ['HOLD THE FORTRESS', 'BRON TWIERDZY'],
  'ch0.intro0': ['WARDEN ONLINE.', 'STRAŻNIK ONLINE.'],
  'ch0.intro1': ['THE FLUFF HAS BREACHED THE OUTER WALL.',
    'PUSZYSTY PRZEBILI ZEWNĘTRZNY MUR.'],
  'ch0.intro2': ['HOLD THE COURTYARD UNTIL THE GATE SEALS.',
    'BRON DZWORU, AŻ BRAMA SIĘ ZAMKNIE.'],
  'ch0.outro0': ['GATE SEALED.', 'BRAMA ZAMKNIĘTA.'],
  'ch0.outro1': ['THE FOREST RELAY IS STILL BROADCASTING.',
    'LEŚNY PRZEKAŹNIK NADAL NADAJE.'],
  'ch1.title': ['ROOT ACCESS', 'KORZENIE'],
  'ch1.goal0': ['REACH BEACON ALPHA', 'DOŚCIĄGNIJ BEACONU ALFA'],
  'ch1.goal1': ['REACH BEACON BETA', 'DOŚCIĄGNIJ BEACONU BETA'],
  'ch1.goal2': ['REACH BEACON GAMMA', 'DOŚCIĄGNIJ BEACONU GAMMA'],
  'ch1.intro0': ['MATKA REWROTE THE FOREST RELAYS.',
    'MATKA PRZEPISAŁA LEŚNE PRZEKAŹNIKI.'],
  'ch1.intro1': ['FIND THE THREE BEACONS AND PULL THEIR LOGS.',
    'ZNAJDŹ TRZY BEACONY I POBIERZ ICH LOGI.'],
  'ch1.outro0': ['LOGS DECRYPTED.', 'LOGI ODSZYFROWANE.'],
  'ch1.outro1': ['THE BROOD NESTS IN THE FOUNDRY.',
    'LĘGI GNIEŹDZĄ SIĘ W ODLEWNI.'],
  'ch2.title': ['THE FOUNDRY', 'ODLEWNIA'],
  'ch2.goal0': ['CLEAR THE FOUNDRY YARD', 'OCZYŚĆ PODWÓR ODLEWNI'],
  'ch2.goal1': ['DESTROY PROTOTYPE-9', 'ZNISZCZ PROTOTYPE-9'],
  'ch2.intro0': ['SOMETHING BIG IS PRINTING IN THE FOUNDRY.',
    'COŚ DUŻEGO DRUKUJE SIĘ W ODLEWNI.'],
  'ch2.intro1': ['CLEAR THE YARD, THEN SHUT DOWN PROTOTYPE-9.',
    'OCZYŚĆ PODWÓR, POTEM WYŁĄCZ PROTOTYPE-9.'],
  'ch2.outro0': ['PROTOTYPE-9 OFFLINE.', 'PROTOTYPE-9 OFFLINE.'],
  'ch2.outro1': ['ITS CORE POINTS TO THE CALDERA.',
    'JEJ RDZEŃ WSKAZUJE NA KALDERĘ.'],
  'ch3.title': ['CALDERA RUN', 'BIEG KALDERY'],
  'ch3.goal0': ['REACH THE LAVA BEACON', 'DOŚCIĄGNIJ LAWOWEGO BEACONU'],
  'ch3.goal1': ['CROSS THE LAVA FIELD', 'PRZEJDŹ PRZEZ POLE LAWY'],
  'ch3.goal2': ['HOLD THE CALDERA GATE', 'BRON BRAMY KALDERY'],
  'ch3.goal3': ['SLAY THE ASH TYRANT', 'POKONAJ TYRANA Z POPIELU'],
  'ch3.intro0': ['THE CALDERA IS VENTING.', 'KALDERA ODPRĘŻA SIĘ.'],
  'ch3.intro1': ['THE BROOD IS FLEEING TO THE PLAZA.',
    'LĘGI UCIAKAJĄ NA PLAC.'],
  'ch3.intro2': ['CROSS THE LAVA FIELDS AND HOLD THE GATE.',
    'PRZEJDŹ PRZEZ POLE LAWY I BRON BRAMY.'],
  'ch3.outro0': ['ASH TYRANT SLAIN.', 'TYRAN Z POPIELU POKONANY.'],
  'ch3.outro1': ['THE CALDERA QUIETS.', 'KALDERA UCICHA.'],
  'ch3.outro2': ['MATKA IS WAITING AT THE CORE.', 'MATKA CZEKA W RDZENIU.'],
  'ch4.title': ['MATKA', 'MATKA'],
  'ch4.goal0': ['DESTROY MATKA', 'ZNISZCZ MATKĘ'],
  'ch4.intro0': ['MATKA: YOU ARE A GUEST IN MY GARDEN.',
    'MATKA: JESTEŚ GOŚCIEM W MOJIM OGRODZIE.'],
  'ch4.intro1': ['END IT.', 'ZAKOŃCZ TO.'],
  'ch4.outro0': ['MATKA OFFLINE.', 'MATKA OFFLINE.'],
  'ch4.outro1': ['THE FLUFF FALLS QUIET.', 'PUSZYSTY UCICHAJĄ.'],
  'ch4.outro2': ['THE WARDEN RESTS.', 'STRAŻNIK ODPOCZYWA.'],
};

let lang: Lang = 'en';
try {
  const v = typeof localStorage !== 'undefined' ? localStorage.getItem(LANG_KEY) : null;
  if (v === 'pl' || v === 'en') lang = v;
} catch { /* storage unavailable */ }

export function getLang(): Lang { return lang; }

export function setLang(l: Lang): void {
  lang = l === 'pl' ? 'pl' : 'en';
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(LANG_KEY, lang);
  } catch { /* storage unavailable */ }
}

export function t(key: string): string {
  const e = DICT[key];
  if (!e) return key;
  return lang === 'pl' ? e[1] : e[0];
}

// Diacritic fold for the ASCII-only canvas pixel font (renderer calls this
// per character): uppercase first, then strip ogonki/kreski.
const FOLD: Record<string, string> = {
  'Ą': 'A', 'Ę': 'E', 'Ł': 'L', 'Ń': 'N', 'Ó': 'O', 'Ś': 'S', 'Ź': 'Z', 'Ż': 'Z',
  'ą': 'a', 'ę': 'e', 'ł': 'l', 'ń': 'n', 'ó': 'o', 'ś': 's', 'ź': 'z', 'ż': 'z',
};

export function foldChar(ch: string): string {
  if (FOLD[ch]) return FOLD[ch];
  return ch;
}