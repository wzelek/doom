// Multiplayer module (P3 #15 split, module 4): message queue drain, snapshot
// send/apply, host/client handlers, welcome, remote glide, client reset.
// Pure functions over the Game instance; the handful of methods the test
// suites patch on the instance (mpSendSnap/mpApplySnap/mpHostHandle) are
// called back through g.* so those hooks keep working.
import type { Game } from './game.js';
import { t } from './i18n.js';
import { RemotePlayer } from './game.js';
import { Player } from './player.js';
import { fireWeapon } from './combat.js';
import {
  ENTITY_DYING, ENTITY_DEAD, ENTITY_WALKING, ENTITY_ATTACKING,
  ENEMY_STATS, ENEMY_BUNNY,
  MODE_DM, MODE_SURVIVAL, MODE_COOP, MODE_NAMES, MAX_ENEMIES, FRAG_LIMIT,
  MAX_PLAYERS, MAP_W, MAP_H,
  DM_RESPAWN_DELAY, COOP_RESPAWN_DELAY, WEAPON_FIRE_RATE,
  WEAPON_ROCKET_LAUNCHER, WEAPON_PLASMA, HITSCAN_PARAMS, PI, TRACER_COLORS,
} from './types.js';
import { PLAYER_START, rayHit, bodyFree } from './map.js';
import { activeThemeId, type ThemeId } from './themes.js';
import { Projectile } from './entities.js';
import { blastShove } from './combat.js';
const MODE_KEY = ['mode.coop', 'mode.survival', 'mode.dm'];

// Message types the flood guard never drops: control messages fire once
// and their loss breaks the game (a dropped 'respawn' would leave a
// client dead forever — respawn() runs exactly once per death).
const MP_CTRL_TYPES = new Set(['join', 'respawn', 'vote', 'newgame', 'pickup', 'dead']);

export function mpProcess(g: Game, dt: number) {
    if (!g.mpActive || !g.net) return;
    if (g.hostLost) return; // host gone: nothing left to talk to
    while (g.mpQueue.length) {
      const { id, msg } = g.mpQueue.shift()!;
      g.mpHandle(id, msg);
    }
    // Host: push a 20 Hz snapshot of the whole world to the clients
    if (g.mpHost) {
      g.mpTimer -= dt;
      if (g.mpTimer <= 0 && g.net.peers.length > 0) {
        // += keeps the overshoot: resetting to a flat 0.05 let float drift
        // stretch the cadence to ~15 Hz when dt lands on exact 1/60 ticks
        g.mpTimer += 0.05;
        g.mpSendSnap();
      }
    } else {
      // Client: push our transform at 20 Hz (host uses it for enemy targeting)
      g.mpTimer -= dt;
      if (g.mpTimer <= 0 && g.net.peers.length > 0) {
        g.mpTimer += 0.05;
        const p = g.player;
        g.net!.send({
          t: 'pos', x: +p.x.toFixed(2), y: +p.y.toFixed(2), a: Math.round(p.angle),
          j: +p.jumpZ.toFixed(2),
        });
      }
    }
    // Remote players glide toward their latest known positions (both sides)
    g.mpTickRemotes(dt);
  }

  // Client: receive our id + the session roster/mode, then the game auto-starts
export function mpHandleWelcome(g: Game, msg: any) {
    g.myId = msg.id;
    if (typeof msg.mode === 'number') g.mpMode = msg.mode;
    // host difficulty propagates (backlog P0 #2): validated to the three
    // known bands so a garbage/old-host packet can't corrupt the local pick
    if (msg.diff === 0 || msg.diff === 1 || msg.diff === 2) g.difficulty = msg.diff;
    // map identity rides along too: the joiner boots into the host's world
    // (setTheme validates the id and regenerates before the game starts)
    if (typeof msg.theme === 'string') g.setTheme(msg.theme as ThemeId);
    // seat ourselves where the host put us (host-authoritative spawn)
    if (typeof msg.x === 'number' && typeof msg.y === 'number' &&
        Number.isFinite(msg.x) && Number.isFinite(msg.y)) {
      g.player.x = msg.x;
      g.player.y = msg.y;
    }
    g.addMessage(t('feed.playermode') + ' ' + g.myId + ' — ' + (MODE_KEY[g.mpMode] ? t(MODE_KEY[g.mpMode]) : ''),
      0xff60e060);
    g.onClientReady?.();
  }

  // Client: smooth remote players toward their latest snapshot positions
export function mpTickRemotes(g: Game, dt: number) {
    const f = Math.min(1, dt * 12);
    for (const rm of g.remotes) {
      if (rm.id === g.myId) continue;
      rm.px = rm.rx; rm.py = rm.ry;
      rm.rx += (rm.tx - rm.rx) * f;
      rm.ry += (rm.ty - rm.ry) * f;
      rm.animT += dt;
      rm.frame = (rm.animT * 6) % 2 < 1 ? 0 : 1;
    }
    // Client enemies: glide toward snapshot targets, run death/anim timers
    const ef = Math.min(1, dt * 12);
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      if (!e.inPlay) continue;
      if (i >= g.enTgtX.length) break;
      e.x += (g.enTgtX[i] - e.x) * ef;
      e.y += (g.enTgtY[i] - e.y) * ef;
      if (e.state === ENTITY_DYING) {
        e.deathTimer -= dt;
        if (e.deathTimer <= 0) e.state = ENTITY_DEAD;
      }
      if (e.state === ENTITY_WALKING || e.state === ENTITY_ATTACKING)
        e.animPhase += dt * 6;
      if (e.hitFlash > 0) e.hitFlash -= dt;
    }
  }

  // Host: full-world snapshot over the fast channel.
  // Player row: [id, x, y, angle, hp, alive, name, frags, jumpZ]
  // Enemy row:  [slot, x, y, state, hp, type, elite]  (sparse — see es below)
export function mpSendSnap(g: Game, ) {
    const ps: any[][] = [];
    const all: (Player | RemotePlayer)[] = [g.player, ...g.remotes.filter(r => r.id !== g.myId)];
    for (const t of all) {
      const isLocal = t instanceof Player;
      const alive = isLocal ? t.health > 0 : t.alive;
      const hp = isLocal ? t.health : t.hp;
      const frags = isLocal ? g.player.frags : (t as RemotePlayer).frags;
      ps.push([isLocal ? g.myId : (t as RemotePlayer).id,
        +t.x.toFixed(2), +t.y.toFixed(2), Math.round(t.angle * 10) / 10,
        Math.round(hp), alive ? 1 : 0,
        isLocal ? g.myName : (t as RemotePlayer).name, frags,
        isLocal ? +g.player.jumpZ.toFixed(2) : +((t as RemotePlayer).jz || 0).toFixed(2)]);
    }
    // Sparse enemy rows: [slot, x, y, state, hp, type, elite] for live slots
    // only — the old format sent all 60 slots every tick (mostly dead), which
    // dominated the bandwidth on mobile networks.
    const es: number[][] = [];
    g.enemies.forEach((e, i) => {
      if (!e.inPlay) return;
      es.push([i, +e.x.toFixed(2), +e.y.toFixed(2), e.state, Math.round(e.health),
        e.type, e.elite ? 1 : 0]);
    });
    const pr: number[][] = g.projectiles.filter(p => p.active).map(p =>
      [+p.x.toFixed(2), +p.y.toFixed(2), +p.dx.toFixed(2), +p.dy.toFixed(2), p.type, p.owner]);
    const pk: number[][] = [];
    g.pickups.forEach((p, i) => { if (p.active) pk.push([i, p.type]); });
    g.net!.send({ t: 'snap', ps, es, pr, wv: g.wave, pk }, -1, false);
  }

  // Message types the flood guard never drops: control messages fire once
  // and their loss breaks the game (a dropped 'respawn' would leave a
  // client dead forever — respawn() runs exactly once per death).

export function mpHandle(g: Game, fromId: number, msg: any) {
    if (!msg || typeof msg.t !== 'string') return;
    // Host: per-peer flood guard — a runaway/cheating client gets dropped
    // messages instead of taking the whole simulation down with them.
    // Only the chatty types count against the limit; control messages
    // (join/respawn/vote/...) always pass.
    if (g.mpHost && !MP_CTRL_TYPES.has(msg.t) && !g.mpAllow(fromId)) return;
    if (g.mpHost) g.mpHostHandle(fromId, msg);
    else g.mpClientHandle(msg);
  }

  // Host: cheap per-peer rate limit on the chatty types. A legit client
  // sends 'pos' at 20 Hz plus a handful of events — 45 msgs/s is generous;
  // beyond that we drop.
export function mpAllow(g: Game, id: number): boolean {
    const now = performance.now();
    if (now - (g.mpRateT[id] ?? 0) >= 1000) { g.mpRateT[id] = now; g.mpRateN[id] = 0; }
    if ((g.mpRateN[id] ?? 0) >= 45) return false;
    g.mpRateN[id] = (g.mpRateN[id] ?? 0) + 1;
    return true;
  }

  // ---- host: authoritative handlers for client requests -----------------------

export function mpHostHandle(g: Game, id: number, msg: any) {
    switch (msg.t) {
      case 'join': {
        let rp = g.remotes.find(r => r.id === id);
        if (!rp) {
          // room full? tell them and drop the connection
          if (g.remotes.length >= MAX_PLAYERS - 1) {
            g.net!.send({ t: 'full' }, id);
            setTimeout(() => g.net?.kick(id), 200);
            break;
          }
          rp = new RemotePlayer(id, String(msg.name || ('P' + (id - 1))).slice(0, 8));
          if (g.mpMode === MODE_DM) {
            // spread deathmatch players over the whole map
            const pt = g.pickRespawnPoint();
            rp.x = rp.px = rp.tx = rp.rx = pt.x;
            rp.y = rp.py = rp.ty = rp.ry = pt.y;
          } else {
            rp.x = rp.px = rp.tx = rp.rx = PLAYER_START.x + ((id % 3) - 1) * 0.8;
            rp.y = rp.py = rp.ty = rp.ry = PLAYER_START.y - 1.2;
          }
          // the seat must be walkable at the token radius the pos walkability
          // check uses, or the joiner's very first packets would be rejected
          // forever and the remote would freeze at the seat
          if (!bodyFree(rp.x, rp.y, 0.1)) {
            const pt = g.pickRespawnPoint();
            rp.x = rp.px = rp.tx = rp.rx = pt.x;
            rp.y = rp.py = rp.ty = rp.ry = pt.y;
          }
          g.remotes.push(rp);
          g.addMessage(rp.name + ' JOINED (' + (g.remotes.length + 1) + '/' + MAX_PLAYERS + ')',
            0xff60e060);
        }
        // host-authoritative spawn seat: the client seats itself here on
        // welcome, so its first 'pos' packets are small steps — the position
        // plausibility check can never lock out a joiner whose local start
        // point disagreed with the host's placement. The host's difficulty
        // rides along too: joiners fight the same horde scaling the host ran.
        g.net!.send({ t: 'welcome', id, mode: g.mpMode, fragLimit: FRAG_LIMIT,
          diff: g.difficulty, theme: activeThemeId(),
          x: +rp.x.toFixed(2), y: +rp.y.toFixed(2) }, id);
        break;
      }
      case 'pos': {
        const rp = g.remotes.find(r => r.id === id);
        if (!rp) break;
        const x = msg.x, y = msg.y, a = msg.a;
        // shape check: finite numbers inside the map, or the packet is garbage
        if (typeof x !== 'number' || typeof y !== 'number' || typeof a !== 'number' ||
            !Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(a)) break;
        if (x < 0 || x >= MAP_W || y < 0 || y >= MAP_H) break;
        // plausibility: allow sprint (~4.5 u/s) plus latency margin, reject
        // instant teleports. The stamp only advances on ACCEPTANCE, so a
        // rejected packet widens the window for the next one — a burst of
        // drops can never lock a legit client out (no death spiral). The
        // window opens generously for the first packet and after a respawn
        // re-seats rp at the new point.
        const now = performance.now();
        const dt = Math.min(5, (now - (g.mpLastPosT[id] ?? 0)) / 1000);
        if (Math.hypot(x - rp.x, y - rp.y) > 6 * dt + 1.5) break;
        // walkability (backlog P1 #8): the distance window stops teleports,
        // not wall-clipping — the claimed point must be free even at a token
        // radius (0.1 rejects standing inside geometry, tolerates grazing),
        // evaluated at the claimed foot height so hops over mounds pass.
        if (!bodyFree(x, y, 0.1, typeof msg.j === 'number' ? msg.j : 0)) break;
        g.mpLastPosT[id] = now;
        rp.x = x; rp.y = y; rp.angle = ((a % 360) + 360) % 360;
        rp.tx = x; rp.ty = y; // glide target for the host's rendering
        // hop height for peers' rendering (0 when the packet predates hops)
        rp.jz = typeof msg.j === 'number' ? msg.j : 0;
        break;
      }
      case 'shot': {
        // Hitscan from a remote player: host validates + applies (+ PvP in DM)
        // + re-broadcasts FX
        const w = msg.w;
        if (typeof w !== 'number' || w < 0 || w > 6 || (w | 0) !== w) break;
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y) || !Number.isFinite(msg.a)) break;
        // fire-rate cap: 20% slack over the weapon's real cooldown
        const now = performance.now();
        const minMs = (WEAPON_FIRE_RATE[w] ?? 0.3) * 800;
        if (now - (g.mpLastShot[id] ?? 0) < minMs) break;
        g.mpLastShot[id] = now;
        fireWeapon(g, w, id, msg.x, msg.y, msg.a);
        // relay with the origin so peers can draw the same wall impact
        g.net!.send({ t: 'shotfx', by: id, w, x: msg.x, y: msg.y, a: msg.a }, -1);
        break;
      }
      case 'proj': {
        if (msg.kind !== 0 && msg.kind !== 1) break;
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y) ||
            !Number.isFinite(msg.dx) || !Number.isFinite(msg.dy)) break;
        if (Math.hypot(msg.dx, msg.dy) > 12) break; // garbage / speed hack
        const now = performance.now();
        const minMs = (WEAPON_FIRE_RATE[msg.kind === 0 ? WEAPON_ROCKET_LAUNCHER : WEAPON_PLASMA] ?? 0.5) * 800;
        if (now - (g.mpLastShot[id] ?? 0) < minMs) break;
        g.mpLastShot[id] = now;
        const p = new Projectile();
        p.x = msg.x; p.y = msg.y; p.dx = msg.dx; p.dy = msg.dy;
        if (msg.kind === 0) { p.speed = 6; p.damage = 50; p.lifetime = 6; p.type = 0; }
        else { p.speed = 10; p.damage = 15; p.lifetime = 4.5; p.type = 1; }
        p.active = true; p.owner = id;
        g.projectiles.push(p);
        g.net!.send({ t: 'shotfx', by: id, w: msg.kind === 0 ? WEAPON_ROCKET_LAUNCHER : WEAPON_PLASMA }, -1);
        break;
      }
      case 'nova': {
        // client spent a nova charge: host is authoritative for the damage
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) break;
        g.applyNova(msg.x, msg.y, id);
        g.net!.send({ t: 'novafx', x: msg.x, y: msg.y }, -1);
        break;
      }
      case 'pickup': {
        const i = msg.i;
        if (typeof i !== 'number' || (i | 0) !== i || i < 0 || i >= g.pickups.length) break;
        const pk = g.pickups[i];
        if (pk && pk.active) {
          pk.active = false;
          // the taken slot rests a while before the director refills it
          g.pkCooldown[msg.i] = g.gameTime + 6;
          g.net!.send({ t: 'pkup', i: msg.i }, -1);
        }
        break;
      }
      case 'dead': {
        const rp = g.remotes.find(r => r.id === id);
        if (rp && rp.alive) g.hostKillRemote(rp, rp.lastHitBy);
        break;
      }
      case 'respawn': {
        const rp = g.remotes.find(r => r.id === id);
        if (rp) {
          rp.alive = true; rp.hp = 100; rp.lastHitBy = 0;
          rp.lavaBurnT = 0; rp.pendingHits.length = 0;
          // claimed respawn seat: finite and inside the map or we keep the old one
          if (typeof msg.x === 'number' && Number.isFinite(msg.x) && Number.isFinite(msg.y) &&
              msg.x >= 0 && msg.x < MAP_W && msg.y >= 0 && msg.y < MAP_H) {
            rp.x = rp.px = rp.tx = rp.rx = msg.x;
            rp.y = rp.py = rp.ty = rp.ry = msg.y;
            g.mpLastPosT[id] = performance.now(); // reopen the pos window
          }
          g.addMessage(rp.name + ' RESPAWNED', 0xff60e060);
          g.net!.send({ t: 'respawn', p: id, x: rp.x, y: rp.y }, -1);
        }
        break;
      }
      case 'newgame':
        g.mpNewGame(); // host resets the world and broadcasts 'reset'
        break;
      case 'vote': {
        // DM round-end vote (P1 #9): tally by player id, announce the pick
        const m = msg.m | 0;
        if (m >= 1 && m <= 3 && g.victoryScreen) {
          g.votes[id] = m;
          g.addMessage(g.playerName(id) + ' ' + t('feed.voted') + ' ' + (MODE_KEY[m - 1] ? t(MODE_KEY[m - 1]) : ''), 0xff50e050);
        }
        break;
      }
    }
  }

  // ---- client: apply authoritative events --------------------------------------

export function mpClientHandle(g: Game, msg: any) {
    switch (msg.t) {
      case 'dmg': {
        const e = g.enemies[msg.e];
        if (!e) break;
        e.health = msg.hp;
        e.hitFlash = 0.15;
        if (msg.dead && e.state < ENTITY_DYING) {
          e.state = ENTITY_DYING;
          // mirrors host: the death topple plays out over the species' dying
          // duration before the corpse settles
          e.deathTimer = ENEMY_STATS[e.type]?.[7] ?? 1.0;
          g.soundManager.playEnemyDeathAt(e.x, e.y);
          g.spawnCritterPop(e);
          if (msg.by === g.myId && !e.killCounted) {
            e.killCounted = true;
            g.player.kills++;
          }
        }
        break;
      }
      case 'phit': {
        if (msg.p === g.myId) {
          g.damagePlayer(msg.amt, msg.x, msg.y, msg.by ?? 0);
        } else {
          const rm = g.remotes.find(r => r.id === msg.p);
          if (rm) rm.hp = Math.max(0, rm.hp - msg.amt);
        }
        break;
      }
      case 'novafx': {
        g.novaFx(msg.x, msg.y);
        break;
      }
      case 'boom': {
        g.soundManager.playExplosionAt(msg.x, msg.y);
        g.spawnExplosion(msg.x, msg.y);
        g.shakeTimer = 0.3; g.shakeMag = 3.0;
        blastShove(g, msg.x, msg.y);
        break;
      }
      case 'shotfx': {
        if (msg.by !== g.myId) {
          // distant gunfire: pan/attenuate from the shooter's position
          const sh = g.remotes.find(r => r.id === msg.by);
          if (sh) g.soundManager.playShootAt(msg.w, sh.x, sh.y);
          else g.soundManager.playShoot(msg.w);
          // hitscan weapon with a known origin/angle: reproduce the shooter's
          // wall impact locally (cosmetic only — damage rides dmg/dmkill)
          if (HITSCAN_PARAMS[msg.w] && Number.isFinite(msg.x) &&
              Number.isFinite(msg.y) && Number.isFinite(msg.a)) {
            const rad = (msg.a as number) * PI / 180;
            const dx = Math.cos(rad), dy = Math.sin(rad);
            const hp = HITSCAN_PARAMS[msg.w];
            const hit = rayHit(msg.x, msg.y, dx, dy, hp[1]);
            const ex = hit ? hit.x : msg.x + dx * hp[1] * 0.85;
            const ey = hit ? hit.y : msg.y + dy * hp[1] * 0.85;
            if (hit) g.spawnImpactFx(hit.x, hit.y, 0.5, hit.mat, dx, dy);
            if (hp[1] >= 5)
              g.tracerFx(msg.x + dx * 0.4, msg.y + dy * 0.4, 0.5, ex, ey, 0.45,
                TRACER_COLORS[msg.w] ?? 0xffe9a8);
          }
        }
        break;
      }
      case 'impfx': {
        // projectile impact relayed by the host (plasma / fireball sparks):
        // validate the point, then burst it with the host's material code
        if (!Number.isFinite(msg.x) || !Number.isFinite(msg.y)) break;
        if (msg.x < 0 || msg.x >= MAP_W || msg.y < 0 || msg.y >= MAP_H) break;
        const m = typeof msg.m === 'number' && Number.isFinite(msg.m)
          ? Math.max(0, Math.min(7, msg.m | 0)) : 4;
        g.spawnImpactFx(msg.x, msg.y, 0.4, m, 0, 0);
        break;
      }
      case 'pkup': {
        // host confirmed a pickup is gone (clears the local pending guard)
        g.pkPending.delete(msg.i);
        const pk = g.pickups[msg.i];
        if (pk && !msg.on) pk.active = false;
        break;
      }
      case 'dmkill': {
        const vr = g.remotes.find(r => r.id === msg.v);
        if (vr) { vr.alive = false; vr.hp = 0; }
        if (msg.v === g.myId) {
          // I got fragged: death screen + auto-respawn countdown
          g.killerName = msg.kn || '';
          if (!g.deathScreen) {
            g.player.health = 0;
            g.player.deaths++;
            g.deathScreen = true;
            g.respawnTimer = DM_RESPAWN_DELAY;
          }
          g.soundManager.playHurt();
        } else if (msg.k === g.myId) {
          g.player.frags++;
          g.hitMarker = 0.3;
          g.soundManager.playHit();
          g.addMessage('FRAGGED ' + (msg.vn || '?') + '!', 0xffff8040);
        } else {
          g.addMessage((msg.kn || '?') + ' FRAGGED ' + (msg.vn || '?'), 0xffff8040);
        }
        break;
      }
      case 'dmwin': {
        g.winnerName = msg.name || '?';
        if (!g.victoryScreen) {
          g.victoryScreen = true;
          g.deathScreen = false;
          g.saveBest();
          g.soundManager.playVictory();
          g.myVote = 0; // fresh vote window
        }
        break;
      }
      case 'gameover': {
        if (typeof msg.wv === 'number') g.wave = msg.wv;
        if (!g.gameOverScreen) {
          g.gameOverScreen = true;
          g.deathScreen = false;
          g.saveBest(); // client side: keep our own record too
          g.soundManager.playEnemyDeath();
        }
        break;
      }
      case 'full': {
        g.addMessage('ROOM FULL', 0xffe06060);
        setTimeout(() => window.location.reload(), 1500);
        break;
      }
      case 'victory': {
        if (!g.victoryScreen) {
          g.victoryScreen = true;
          g.soundManager.playVictory();
        }
        break;
      }
      case 'left': {
        const i = g.remotes.findIndex(r => r.id === msg.p);
        if (i >= 0) {
          g.addMessage(g.remotes[i].name + ' LEFT', 0xff6060e0);
          g.remotes.splice(i, 1);
        }
        break;
      }
      case 'dead': {
        const rm = g.remotes.find(r => r.id === msg.p);
        if (rm && rm.alive) {
          rm.alive = false;
          g.addMessage(rm.name + ' DIED', 0xffe06060);
        }
        break;
      }
      case 'respawn': {
        if (msg.p === g.myId) break; // our own respawn echo
        const rm = g.remotes.find(r => r.id === msg.p);
        if (rm) {
          rm.alive = true; rm.hp = 100;
          rm.lavaBurnT = 0;
          if (msg.x !== undefined) {
            rm.x = rm.px = rm.rx = rm.tx = msg.x;
            rm.y = rm.py = rm.ry = rm.ty = msg.y;
          }
        }
        break;
      }
      case 'reset':
        // the host may have switched mode via the round-end vote
        if (typeof msg.mode === 'number' && msg.mode >= 0 && msg.mode <= 2)
          g.mpMode = msg.mode;
        g.mpClientReset();
        break;
      case 'snap':
        g.mpApplySnap(msg);
        break;
    }
  }

  // Client: rebuild the world from a host snapshot (players interpolate,
  // enemies glide, projectiles are replaced wholesale).
export function mpApplySnap(g: Game, msg: any) {
    const first = g.enTgtX.length === 0;
    if (typeof msg.wv === 'number' && msg.wv !== g.wave) {
      g.wave = msg.wv;
      if (g.wave > 0) g.addMessage('WAVE ' + g.wave, 0xff60e060);
    }
    for (const row of msg.ps as any[][]) {
      const [id, x, y, ang, hp, alive, name, frags] = row;
      if (id === g.myId) {
        // No position reconciliation: the host never simulates our player —
        // its snapshot just echoes back our last reported transform. Movement
        // is client-authoritative.
        continue;
      }
      let rm = g.remotes.find(r => r.id === id);
      if (!rm) {
        rm = new RemotePlayer(id, String(name || ('P' + (id - 1))).slice(0, 8));
        g.remotes.push(rm);
      }
      rm.hp = hp; rm.alive = !!alive; rm.angle = ang;
      if (typeof frags === 'number') rm.frags = frags;
      rm.jz = typeof row[8] === 'number' ? row[8] : 0;
      if (first || (rm.tx - x) * (rm.tx - x) + (rm.ty - y) * (rm.ty - y) > 4) {
        rm.x = rm.px = rm.rx = rm.tx = x;
        rm.y = rm.py = rm.ry = rm.ty = y;
      } else {
        rm.tx = x; rm.ty = y;
      }
    }
    // Sparse enemy rows [slot, x, y, state, hp, type, elite]: slots missing
    // from the list are dead/unused this tick. Mark "seen" first so a still
    // DYING enemy keeps its local death animation (the state gate below only
    // overwrites states below ENTITY_DYING).
    const seen = g.enSeen;
    seen.fill(0);
    for (const row of msg.es as number[][]) {
      const i = row[0];
      if (i >= 0 && i < g.enemies.length) seen[i] = 1;
    }
    for (let i = 0; i < g.enemies.length; i++) {
      const e = g.enemies[i];
      if (e.inPlay && !seen[i]) { e.inPlay = false; e.state = ENTITY_DEAD; }
    }
    for (const row of msg.es as number[][]) {
      const i = row[0];
      if (i < 0 || i >= g.enemies.length) continue;
      const [, x, y, st, hp, tp, el] = row;
      const e = g.enemies[i];
      e.inPlay = true;
      e.type = tp;                              // species + elite size sync
      e.elite = !!el;
      // Clients never run Enemy.reset(): derive maxHealth from the species so
      // 3D health bars show the right fraction (elite x4 mirrors applyElite;
      // difficulty never scales HP, so base stats are exact).
      e.maxHealth = Math.round(
        (ENEMY_STATS[tp] ?? ENEMY_STATS[ENEMY_BUNNY])[0] * (el ? 4 : 1));
      if (first) { e.x = x; e.y = y; }
      g.enTgtX[i] = x; g.enTgtY[i] = y;
      if (e.state < ENTITY_DYING) e.state = st;
      else if (st < ENTITY_DYING) {
        // Slot reuse: the horde director recycled this slot — the host now
        // runs a live critter in it while our local copy still holds the
        // previous death animation. Drop the stale state or the sprite
        // stays invisible on this client.
        e.state = st;
        e.deathTimer = 0;
        // Fresh occupant: the previous killer's killCounted would swallow
        // this critter's kill credit ('dmg' handler gates kills++ on it),
        // and the slot should snap to the host position instead of gliding
        // in from the old corpse spot (same threshold as remote players).
        e.killCounted = false;
        if ((e.x - x) * (e.x - x) + (e.y - y) * (e.y - y) > 4) { e.x = x; e.y = y; }
      }
      e.health = hp;
    }
    // pickup stash sync (host-authoritative: which slots are active AND
    // which item they rolled; locally taken items stay hidden until the
    // host confirms the deactivation)
    if (Array.isArray(msg.pk)) {
      // (plain array, not Map: the grid facade class shadows the builtin)
      const types: (number | undefined)[] = new Array(g.pickups.length).fill(undefined);
      for (const row of msg.pk as number[][]) types[row[0]] = row[1];
      g.pickups.forEach((p, i) => {
        const t = types[i];
        if (t !== undefined) p.type = t;
        p.active = t !== undefined && !g.pkPending.has(i);
      });
    }
    const projs: Projectile[] = [];
    for (const row of msg.pr as number[][]) {
      const [x, y, dx, dy, tp, owner] = row;
      const p = new Projectile();
      p.x = x; p.y = y; p.dx = dx; p.dy = dy; p.type = tp; p.owner = owner;
      p.speed = tp === 0 ? 6 : tp === 1 ? 10 : 4.5;
      p.damage = tp === 0 ? 50 : tp === 1 ? 15 : 10;
      p.lifetime = 5; p.active = true;
      projs.push(p);
    }
    g.projectiles = projs;
  }

  // Client: fresh round on host 'reset' — keep connections and roster
export function mpClientReset(g: Game, ) {
    const remotes = g.remotes.slice(); // resetGame() empties the array in place
    g.resetGame();
    g.remotes = remotes;
    if (g.mpMode === MODE_DM) {
      // deathmatch: fresh scoreboard + a random starting spot
      g.player.frags = 0; g.player.deaths = 0;
      const pt = g.pickRespawnPoint();
      g.player.x = pt.x; g.player.y = pt.y;
      g.net!.send({
        t: 'pos', x: +g.player.x.toFixed(2), y: +g.player.y.toFixed(2),
        a: Math.round(g.player.angle),
      });
    }
    g.addMessage('NEW ROUND', 0xff60e060);
  }
